import express, { Router } from 'express';
import { requireJson, requireSameOrigin } from '../auth/requests.js';
import { createSessionHandlers } from '../auth/sessions.js';
import { databaseUnavailable, invalidInput } from '../http/errors.js';
import { isVisible, itemNotFound } from '../items/reports.js';
import { itemId, noQuery, parseListing } from '../items/requests.js';
import { Claim } from '../models/claim.js';
import { Item } from '../models/item.js';
import { claimNotFound, decideClaim, submitClaim } from './workflow.js';

const claimFields = '+evidence +reviewNote';
const claimContext = [
  { path: 'claimant', select: 'displayName' },
  { path: 'item', select: 'title reporter visibility withdrawnAt status kind', transform: (report, id) => report ?? { _id: id } },
];
const newestFirst = { createdAt: -1, _id: -1 };

function claimData(claim, viewer) {
  const report = claim.item;
  const owns = report.reporter?.equals(viewer) ?? false;
  const visible = isVisible(report);
  return {
    id: claim._id.toString(), itemId: report._id.toString(), claimantDisplayName: claim.claimant?.displayName ?? 'Former student',
    evidence: claim.evidence, status: claim.status, reviewNote: claim.reviewNote ?? null,
    reviewedAt: claim.reviewedAt ?? null, createdAt: claim.createdAt, updatedAt: claim.updatedAt,
    report: (owns || visible) && report.title ? { title: report.title, status: report.status, public: visible } : null,
    viewerRole: owns ? 'reporter' : 'claimant',
    canDecide: owns && visible && report.kind === 'found' && report.status === 'open' && claim.status === 'pending',
  };
}

async function getClaim(id, viewer) {
  const claim = await Claim.findById(id).select(claimFields).populate(claimContext).lean();
  if (!claim || !(claim.claimant?._id.equals(viewer) || claim.item.reporter?.equals(viewer))) throw claimNotFound();
  return claimData(claim, viewer);
}

function claimId(request, _response, next) {
  if (!/^[a-f\d]{24}$/i.test(request.params.claimId)) {
    throw invalidInput([{ field: 'claimId', message: 'Enter a valid claim ID.' }]);
  }
  next();
}

function requireFields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((field) => !allowed.includes(field))) {
    throw invalidInput([{ field: 'body', message: 'Send only the documented claim fields.' }]);
  }
}

function readText(value, field, minimum, maximum) {
  const text = typeof value === 'string' ? value.trim() : null;
  if (text === null || !text.isWellFormed() || text.length < minimum || text.length > maximum) {
    const message = minimum ? `Enter ${minimum}–${maximum} characters.` : `Enter up to ${maximum} characters.`;
    throw invalidInput([{ field, message }]);
  }
  return text;
}

function sendList(response, claims, user, page, limit) {
  response.json({ data: claims.slice(0, limit).map((claim) => claimData(claim, user)),
    meta: { page, limit, hasMore: page < 100 && claims.length > limit } });
}

async function listClaims(request, response, filter) {
  const { page, limit } = parseListing(request.query, false);
  const claims = await Claim.find(filter).select(claimFields).sort(newestFirst).skip((page - 1) * limit)
    .limit(limit + 1).maxTimeMS(2000).populate(claimContext).lean();
  sendList(response, claims, request.user._id, page, limit);
}

export function createClaimRouter({ trustedOrigin, secureCookies, isDatabaseConnected }) {
  const router = Router();
  const { authenticate } = createSessionHandlers(secureCookies);
  const sameOrigin = requireSameOrigin(trustedOrigin);
  const json = express.json({ limit: '16kb', inflate: false });

  function database(_request, response, next) {
    response.set('Cache-Control', 'no-store');
    if (!isDatabaseConnected()) throw databaseUnavailable();
    next();
  }

  router.post('/items/:itemId/claims', database, sameOrigin, itemId, noQuery, authenticate, requireJson, json, async (request, response) => {
    requireFields(request.body, ['evidence']);
    const evidence = readText(request.body.evidence, 'evidence', 20, 1500);
    const id = await submitClaim(request.params.itemId, request.user._id, evidence);
    response.status(201).location(`/api/v1/claims/${id}`).json({ data: await getClaim(id, request.user._id) });
  });

  router.get('/items/:itemId/claims', database, itemId, authenticate, async (request, response) => {
    const report = await Item.exists({ _id: request.params.itemId, reporter: request.user._id, kind: 'found' });
    if (!report) throw itemNotFound();
    await listClaims(request, response, { item: report._id });
  });

  router.get('/me/claims', database, authenticate, (request, response) => listClaims(request, response, { claimant: request.user._id }));

  router.get('/me/received-claims', database, authenticate, async (request, response) => {
    const { page, limit } = parseListing(request.query, false);
    const claims = await Claim.aggregate([
      { $lookup: { from: Item.collection.name, localField: 'item', foreignField: '_id', as: 'report' } },
      { $match: { 'report.reporter': request.user._id, 'report.kind': 'found' } },
      { $sort: newestFirst }, { $skip: (page - 1) * limit }, { $limit: limit + 1 }, { $unset: 'report' },
    ]).option({ maxTimeMS: 2000 });
    const populated = await Claim.populate(claims, claimContext.map((entry) => ({ ...entry, options: { lean: true } })));
    sendList(response, populated, request.user._id, page, limit);
  });

  router.get('/claims/:claimId', database, claimId, noQuery, authenticate, async (request, response) => {
    response.json({ data: await getClaim(request.params.claimId, request.user._id) });
  });

  router.patch('/claims/:claimId/decision', database, sameOrigin, claimId, noQuery, authenticate, requireJson, json, async (request, response) => {
    requireFields(request.body, ['decision', 'reviewNote']);
    const { decision, reviewNote } = request.body;
    if (!['accepted', 'rejected'].includes(decision)) {
      throw invalidInput([{ field: 'decision', message: 'Choose accepted or rejected.' }]);
    }
    const note = reviewNote === undefined ? '' : readText(reviewNote, 'reviewNote', 0, 300);
    const id = await decideClaim(request.params.claimId, request.user._id, decision, note);
    response.json({ data: await getClaim(id, request.user._id) });
  });

  return router;
}
