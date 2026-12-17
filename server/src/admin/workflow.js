import { transaction } from '../config/transactions.js';
import { ApiError } from '../http/errors.js';
import { changeReport, changed, itemNotFound } from '../items/reports.js';
import { Claim } from '../models/claim.js';
import { Item, ITEM_STATUSES } from '../models/item.js';
import { ModerationAction } from '../models/moderation-action.js';

async function checkRestorable(item, session) {
  const needsClaim = item.kind === 'found' && item.status !== 'open';
  const validClaim = needsClaim === Boolean(item.acceptedClaim) && (!needsClaim || await Claim.exists({
    _id: item.acceptedClaim, item: item._id, status: 'accepted',
  }).session(session));
  if (!ITEM_STATUSES.includes(item.status) || (item.kind === 'lost' && item.status === 'claim_accepted')
      || (item.status === 'recovered') !== Boolean(item.recoveredAt) || !validClaim) {
    throw new ApiError(409, 'CONFLICT', 'This report has an inconsistent lifecycle and cannot be restored.');
  }
}

export function moderateReport(itemId, actor, visibility, reason) {
  return transaction(async (session) => {
    const item = await Item.findById(itemId).select('+claimRevision +moderation').session(session).lean();
    if (!item) throw itemNotFound();
    if (item.withdrawnAt) throw new ApiError(409, 'CONFLICT', 'Withdrawn reports cannot be moderated.');
    if (item.visibility === visibility) return item;

    if (visibility === 'visible') await checkRestorable(item, session);
    const changedAt = new Date();
    const moderation = { actor, reason, changedAt };
    const updated = await changeReport(item, { $set: { visibility, moderation } }, session);
    if (!updated) throw changed();

    const action = new ModerationAction({
      report: item._id, actor, reason, createdAt: changedAt, action: visibility === 'hidden' ? 'hide' : 'restore',
    });
    await action.save({ session });
    return { ...updated, moderation };
  });
}
