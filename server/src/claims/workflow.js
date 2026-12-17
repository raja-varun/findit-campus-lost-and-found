import mongoose from 'mongoose';
import { ApiError } from '../http/errors.js';
import { changeReport, changed, isVisible, itemNotFound } from '../items/reports.js';
import { Claim } from '../models/claim.js';
import { Item } from '../models/item.js';

export const claimNotFound = () => new ApiError(404, 'NOT_FOUND', 'Claim not found.');

function conflict(message) {
  return new ApiError(409, 'CONFLICT', message);
}

async function transaction(work) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session), {
      readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' },
    });
  } finally {
    await session.endSession();
  }
}

function loadReport(id, session) {
  return Item.findById(id).select('+claimRevision').session(session).lean();
}

export async function submitClaim(itemId, claimant, evidence) {
  try {
    return await transaction(async (session) => {
      const report = await loadReport(itemId, session);
      if (!isVisible(report)) throw itemNotFound();
      if (report.kind !== 'found' || report.status !== 'open') throw conflict('Only open found reports accept claims.');
      if (report.reporter.equals(claimant)) throw new ApiError(403, 'FORBIDDEN', 'You cannot claim your own report.');
      if (!await changeReport(report, {}, session)) throw changed();

      const claim = new Claim({ item: report._id, claimant, evidence });
      await claim.save({ session });
      return claim._id;
    });
  } catch (error) {
    if (error.code === 11000) throw conflict('You already have an active claim for this report.');
    throw error;
  }
}

export async function decideClaim(claimId, reviewer, decision, reviewNote) {
  return transaction(async (session) => {
    const claim = await Claim.findById(claimId).select('item status').session(session).lean();
    if (!claim) throw claimNotFound();
    const report = await loadReport(claim.item, session);
    if (!report?.reporter.equals(reviewer)) throw claimNotFound();
    if (!isVisible(report)) throw conflict('Claims on a hidden or withdrawn report cannot be decided.');
    if (claim.status === decision) return claim._id;
    if (claim.status !== 'pending' || report.kind !== 'found' || report.status !== 'open') {
      throw conflict('This claim can no longer be decided.');
    }

    const accepted = decision === 'accepted';
    const reportUpdate = accepted ? { $set: { status: 'claim_accepted', acceptedClaim: claim._id } } : {};
    if (!await changeReport(report, reportUpdate, session)) throw changed();

    const review = { reviewedBy: reviewer, reviewedAt: new Date() };
    const result = await Claim.updateOne({ _id: claim._id, status: 'pending' }, {
      $set: { status: decision, ...review, ...(reviewNote && { reviewNote }) },
    }, { session, runValidators: true });
    if (result.matchedCount !== 1) throw conflict('This claim changed. Reload it and try again.');

    if (accepted) {
      await Claim.updateMany({ item: report._id, status: 'pending' }, {
        $set: { status: 'rejected', ...review },
      }, { session, runValidators: true });
    }
    return claim._id;
  });
}
