import express, { Router } from 'express';
import { createSessionHandlers } from '../auth/sessions.js';
import { requireEmptyBody, requireJson, requireSameOrigin } from '../auth/requests.js';
import { ApiError, databaseUnavailable } from '../http/errors.js';
import { Claim } from '../models/claim.js';
import { ITEM_STATUSES, Item } from '../models/item.js';
import { imageStorage, normalizeImage, parseImageUpload } from './images.js';
import { itemId, noQuery, parseListing, parseReport } from './requests.js';

const publicReports = { visibility: 'visible', withdrawnAt: null, status: { $in: ITEM_STATUSES } };
const itemNotFound = () => new ApiError(404, 'NOT_FOUND', 'Report not found.');
const changed = () => new ApiError(409, 'CONFLICT', 'This report changed. Reload it and try again.');

function reportData(item, owner = false) {
  const id = item._id.toString();
  const { kind, title, description, category, location, occurredOn, status, createdAt, updatedAt } = item;
  const image = item.image ? {
    url: `/api/v1/${owner ? 'me/' : ''}items/${id}/image`,
    alt: `Reported item: ${title}`,
    width: item.image.width,
    height: item.image.height,
  } : null;
  return {
    id, kind, title, description, category, location, occurredOn: occurredOn.toISOString().slice(0, 10),
    status, createdAt, updatedAt, recoveredAt: item.recoveredAt ?? null, image,
    ...(owner && { visibility: item.visibility, withdrawnAt: item.withdrawnAt ?? null }),
  };
}

async function listReports(request, response, owner) {
  const { page, limit, filter } = parseListing(request.query, !owner);
  const scope = owner ? { reporter: request.user._id } : publicReports;
  const reports = await Item.find({ ...scope, ...filter }).sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * limit).limit(limit + 1).maxTimeMS(2000).lean();
  response.json({ data: reports.slice(0, limit).map((item) => reportData(item, owner)), meta: { page, limit, hasMore: page < 100 && reports.length > limit } });
}

async function findOwned(request) {
  const item = await Item.findOne({ _id: request.params.itemId, reporter: request.user._id })
    .select('+image.key +claimRevision').lean();
  if (!item) throw itemNotFound();
  return item;
}

async function findPublic(request, image = false) {
  const query = Item.findOne({ ...publicReports, _id: request.params.itemId });
  if (image) query.select('+image.key');
  const item = await query.lean();
  if (!item) throw itemNotFound();
  return item;
}

function isVisible(item) {
  return item.visibility === 'visible' && !item.withdrawnAt;
}

async function requireEditable(item) {
  if (!isVisible(item) || item.status !== 'open') {
    throw new ApiError(409, 'CONFLICT', 'Only open, visible reports can be changed.');
  }
  if (await Claim.exists({ item: item._id, status: 'pending' })) {
    throw new ApiError(409, 'CONFLICT', 'A pending claim prevents changes to this report.');
  }
}

function changeReport(item, update) {
  return Item.findOneAndUpdate({
    _id: item._id,
    reporter: item.reporter,
    visibility: item.visibility,
    status: item.status,
    withdrawnAt: item.withdrawnAt ?? null,
    claimRevision: item.claimRevision ?? { $exists: false },
  }, { ...update, $inc: { claimRevision: 1 } }, { returnDocument: 'after', runValidators: true }).lean();
}

export function createItemRouter({ trustedOrigin, secureCookies, isDatabaseConnected, uploadDirectory }) {
  const router = Router();
  const { authenticate } = createSessionHandlers(secureCookies);
  const storage = imageStorage(uploadDirectory);
  const json = express.json({ limit: '16kb', inflate: false });

  function database(_request, response, next) {
    response.set('Cache-Control', 'no-store');
    if (!isDatabaseConnected()) throw databaseUnavailable();
    next();
  }

  const reader = [database, itemId, noQuery];
  const owner = [...reader, authenticate];
  const mutate = [database, requireSameOrigin(trustedOrigin), itemId, noQuery, authenticate];

  async function loadEditable(request, _response, next) {
    const item = await findOwned(request);
    await requireEditable(item);
    request.editableReport = item;
    next();
  }

  async function removeFile(key) {
    try {
      await storage.remove(key);
    } catch (error) {
      console.warn(`Image cleanup deferred (${error.code || error.name}) for ${key}.`);
    }
  }

  async function sendImage(item, response) {
    if (!item.image?.key) throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
    let bytes;
    try {
      bytes = await storage.read(item.image.key);
    } catch (error) {
      if (error.code === 'ENOENT') throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
      throw error;
    }
    response.set({ 'Content-Type': 'image/webp', 'X-Content-Type-Options': 'nosniff' }).send(bytes);
  }

  router.get('/items', database, (request, response) => listReports(request, response, false));
  router.get('/me/items', database, authenticate, (request, response) => listReports(request, response, true));

  router.get('/items/:itemId', reader, async (request, response) => {
    response.json({ data: reportData(await findPublic(request)) });
  });
  router.get('/me/items/:itemId', owner, async (request, response) => {
    response.json({ data: reportData(await findOwned(request), true) });
  });
  router.get('/items/:itemId/image', reader, async (request, response) => {
    await sendImage(await findPublic(request, true), response);
  });
  router.get('/me/items/:itemId/image', owner, async (request, response) => {
    await sendImage(await findOwned(request), response);
  });

  router.post('/items', database, requireSameOrigin(trustedOrigin), noQuery, authenticate, requireJson, json, async (request, response) => {
    const item = await Item.create({ ...parseReport(request.body, true), reporter: request.user._id });
    response.status(201).location(`/api/v1/items/${item.id}`).json({ data: reportData(item, true) });
  });

  router.patch('/items/:itemId', mutate, loadEditable, requireJson, json, async (request, response) => {
    const updated = await changeReport(request.editableReport, { $set: parseReport(request.body, false) });
    if (!updated) throw changed();
    response.json({ data: reportData(updated, true) });
  });

  router.delete('/items/:itemId', mutate, async (request, response) => {
    requireEmptyBody(request);
    const item = await findOwned(request);
    if (!item.withdrawnAt) {
      await requireEditable(item);
      const updated = await changeReport(item, { $set: { withdrawnAt: new Date() }, $unset: { image: 1 } });
      if (!updated && !(await findOwned(request)).withdrawnAt) throw changed();
      if (updated) await removeFile(item.image?.key);
    }
    response.status(204).end();
  });

  router.post('/items/:itemId/recover', mutate, async (request, response) => {
    requireEmptyBody(request);
    let item = await findOwned(request);
    if (!isVisible(item)) throw new ApiError(409, 'CONFLICT', 'Only visible reports can be marked recovered.');
    if (item.status !== 'recovered') {
      const openLostReport = item.kind === 'lost' && item.status === 'open';
      const acceptedFoundReport = item.kind === 'found' && item.status === 'claim_accepted' && item.acceptedClaim
        && await Claim.exists({ _id: item.acceptedClaim, item: item._id, status: 'accepted' });
      if (!openLostReport && !acceptedFoundReport) {
        throw new ApiError(409, 'CONFLICT', 'This report cannot be marked recovered in its current state.');
      }
      const updated = await changeReport(item, { $set: { status: 'recovered', recoveredAt: new Date() } });
      item = updated ?? await findOwned(request);
      if (!isVisible(item) || item.status !== 'recovered') throw changed();
    }
    response.json({ data: reportData(item, true) });
  });

  router.put('/items/:itemId/image', mutate, loadEditable, parseImageUpload, async (request, response) => {
    const item = request.editableReport;
    const file = await normalizeImage(request.file);
    await storage.write(file);
    // If MongoDB loses the write acknowledgement, reconciliation checks the reference before removing the new file.
    const updated = await changeReport(item, { $set: { image: file.metadata } });
    if (!updated) {
      await removeFile(file.metadata.key);
      throw changed();
    }
    await removeFile(item.image?.key);
    response.json({ data: reportData(updated, true) });
  });

  router.delete('/items/:itemId/image', mutate, async (request, response) => {
    requireEmptyBody(request);
    const item = await findOwned(request);
    await requireEditable(item);
    if (item.image) {
      const updated = await changeReport(item, { $unset: { image: 1 } });
      if (!updated) throw changed();
      await removeFile(item.image.key);
    }
    response.status(204).end();
  });

  return router;
}
