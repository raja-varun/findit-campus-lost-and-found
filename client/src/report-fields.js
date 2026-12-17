export const categories = ['electronics', 'accessories', 'clothing', 'bags', 'documents', 'keys', 'books', 'other'];

export const statuses = {
  open: 'Open',
  claim_accepted: 'Claim accepted',
  recovered: 'Recovered',
};

export function label(value) {
  return value[0].toUpperCase() + value.slice(1);
}

export function formatDate(value) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
}

export function statusLabel(item) {
  if (item.withdrawnAt) return 'Withdrawn';
  if (item.visibility === 'hidden') return 'Hidden';
  return statuses[item.status];
}

export function canMatch(item) {
  return item.visibility === 'visible' && !item.withdrawnAt && item.status === 'open';
}

export function canEdit(item) {
  return canMatch(item) && !item.hasPendingClaims;
}

export function canRecover(item) {
  return item.visibility === 'visible' && !item.withdrawnAt
    && ((item.kind === 'lost' && item.status === 'open') || (item.kind === 'found' && item.status === 'claim_accepted'));
}
