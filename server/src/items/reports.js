import { ApiError } from '../http/errors.js';
import { Item } from '../models/item.js';

export const openReports = { visibility: 'visible', withdrawnAt: null, status: 'open' };
export const itemNotFound = () => new ApiError(404, 'NOT_FOUND', 'Report not found.');
export const changed = () => new ApiError(409, 'CONFLICT', 'This report changed. Reload it and try again.');

export function isVisible(item) {
  return item?.visibility === 'visible' && !item.withdrawnAt;
}

export function reportData(item, owner = false) {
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

export function changeReport(item, update = {}, session) {
  return Item.findOneAndUpdate({
    _id: item._id,
    reporter: item.reporter,
    visibility: item.visibility,
    status: item.status,
    withdrawnAt: item.withdrawnAt ?? null,
    claimRevision: item.claimRevision ?? { $exists: false },
  }, { ...update, $inc: { claimRevision: 1 } }, { returnDocument: 'after', runValidators: true, session }).lean();
}
