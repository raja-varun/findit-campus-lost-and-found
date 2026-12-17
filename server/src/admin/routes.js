import express, { Router } from 'express';
import { requireJson, requireSameOrigin } from '../auth/requests.js';
import { createSessionHandlers, requireRole } from '../auth/sessions.js';
import { databaseUnavailable, invalidInput } from '../http/errors.js';
import { imageStorage, sendImage } from '../items/images.js';
import { itemNotFound, reportData } from '../items/reports.js';
import { itemId, noQuery, parseListing } from '../items/requests.js';
import { Item } from '../models/item.js';
import { ModerationAction } from '../models/moderation-action.js';
import { moderateReport } from './workflow.js';

const newestFirst = { createdAt: -1, _id: -1 };

function moderationData(item) {
  const data = reportData(item, true);
  if (data.image) data.image.url = `/api/v1/admin/items/${data.id}/image`;
  const latest = item.moderation;
  return { ...data, moderation: latest ? {
    actorId: latest.actor.toString(), reason: latest.reason, changedAt: latest.changedAt,
    action: item.visibility === 'hidden' ? 'hide' : 'restore',
  } : null };
}

function parseModeration(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some((key) => !['visibility', 'reason'].includes(key))) {
    throw invalidInput([{ field: 'body', message: 'Send visibility and a moderation reason.' }]);
  }
  const { visibility } = body;
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  const details = [];
  if (!['visible', 'hidden'].includes(visibility)) details.push({ field: 'visibility', message: 'Choose visible or hidden.' });
  if (!reason.isWellFormed() || reason.length < 5 || reason.length > 300) {
    details.push({ field: 'reason', message: 'Enter a reason of 5–300 characters.' });
  }
  if (details.length) throw invalidInput(details);
  return { visibility, reason };
}

function sendList(response, documents, page, limit, map) {
  response.json({ data: documents.slice(0, limit).map(map), meta: { page, limit, hasMore: page < 100 && documents.length > limit } });
}

async function moderationStats() {
  const [reportCounts, actionCounts] = await Promise.all([
    Item.aggregate([
      { $project: { state: { $cond: [{ $ifNull: ['$withdrawnAt', false] }, 'withdrawn', '$visibility'] } } },
      { $group: { _id: '$state', count: { $sum: 1 } } },
    ]).option({ maxTimeMS: 2000 }),
    ModerationAction.aggregate([{ $group: { _id: '$action', count: { $sum: 1 } } }]).option({ maxTimeMS: 2000 }),
  ]);
  const reportCount = (state) => reportCounts.find(({ _id }) => _id === state)?.count ?? 0;
  const actionCount = (action) => actionCounts.find(({ _id }) => _id === action)?.count ?? 0;
  return {
    reports: { total: reportCounts.reduce((total, { count }) => total + count, 0), visible: reportCount('visible'), hidden: reportCount('hidden'), withdrawn: reportCount('withdrawn') },
    actions: { total: actionCount('hide') + actionCount('restore'), hide: actionCount('hide'), restore: actionCount('restore') },
  };
}

export function createAdminRouter({ trustedOrigin, secureCookies, isDatabaseConnected, uploadDirectory }) {
  const router = Router();
  const { authenticate } = createSessionHandlers(secureCookies);
  const sameOrigin = requireSameOrigin(trustedOrigin);
  const storage = imageStorage(uploadDirectory);
  const json = express.json({ limit: '16kb', inflate: false });

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (!isDatabaseConnected()) throw databaseUnavailable();
    next();
  }, authenticate, requireRole('admin'));

  router.get('/items', async (request, response) => {
    const { page, limit, filter } = parseListing(request.query, 'admin');
    const reports = await Item.find(filter).select('+moderation').sort(newestFirst)
      .skip((page - 1) * limit).limit(limit + 1).maxTimeMS(2000).lean();
    sendList(response, reports, page, limit, moderationData);
  });

  router.get('/items/:itemId/image', itemId, noQuery, async (request, response) => {
    const item = await Item.findById(request.params.itemId).select('+image.key').lean();
    if (!item || item.withdrawnAt) throw itemNotFound();
    await sendImage(storage, item.image?.key, response);
  });

  router.patch('/items/:itemId/visibility', sameOrigin, itemId, noQuery, requireJson, json, async (request, response) => {
    const { visibility, reason } = parseModeration(request.body);
    const report = await moderateReport(request.params.itemId, request.user._id, visibility, reason);
    response.json({ data: moderationData(report) });
  });

  router.get('/moderation/history', async (request, response) => {
    const { itemId: report, ...paging } = request.query;
    if (report !== undefined && (typeof report !== 'string' || !/^[a-f\d]{24}$/i.test(report))) {
      throw invalidInput([{ field: 'itemId', message: 'Enter a valid report ID.' }]);
    }
    const { page, limit } = parseListing(paging, false);
    const actions = await ModerationAction.find(report === undefined ? {} : { report }).sort(newestFirst)
      .skip((page - 1) * limit).limit(limit + 1).maxTimeMS(2000).lean();
    sendList(response, actions, page, limit, (action) => ({
      id: action._id.toString(), actorId: action.actor.toString(), itemId: action.report.toString(),
      action: action.action, reason: action.reason, createdAt: action.createdAt,
    }));
  });

  router.get('/moderation/stats', noQuery, async (_request, response) => {
    response.json({ data: await moderationStats() });
  });

  return router;
}
