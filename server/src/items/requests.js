import { invalidInput } from '../http/errors.js';
import { ITEM_CATEGORIES, ITEM_KINDS, ITEM_STATUSES } from '../models/item.js';

const textFields = { title: [3, 100], description: [10, 1000], location: [2, 100] };
const editableFields = ['title', 'description', 'category', 'location', 'occurredOn'];
const searchFields = ['kind', 'category', 'status', 'location', 'from', 'to', 'q'];
const campusDateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short' });

function calendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return undefined;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : undefined;
}

function textValue(value, minimum, maximum) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.isWellFormed() && trimmed.length >= minimum && trimmed.length <= maximum ? trimmed : undefined;
}

export function parseReport(body, creating) {
  const fields = creating ? ['kind', ...editableFields] : editableFields;
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length
      || Object.keys(body).some((key) => !fields.includes(key))) {
    throw invalidInput([{ field: 'body', message: 'Send only the documented report fields.' }]);
  }

  const data = {};
  const details = [];
  for (const field of fields) {
    if (!creating && !Object.hasOwn(body, field)) continue;
    const value = body[field];
    if (Object.hasOwn(textFields, field)) {
      const [minimum, maximum] = textFields[field];
      data[field] = textValue(value, minimum, maximum);
      if (!data[field]) details.push({ field, message: `Enter ${minimum}–${maximum} characters.` });
    } else if (field === 'occurredOn') {
      data[field] = calendarDate(value);
      if (!data[field] || value > campusDateFormat.format(new Date())) {
        details.push({ field, message: 'Enter a valid date on or before today.' });
      }
    } else {
      const choices = field === 'kind' ? ITEM_KINDS : ITEM_CATEGORIES;
      if (!choices.includes(value)) details.push({ field, message: 'Choose one of the available options.' });
      data[field] = value;
    }
  }
  if (details.length) throw invalidInput(details);
  return data;
}

function literal(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pageNumber(value, fallback, maximum) {
  if (value === undefined) return fallback;
  return typeof value === 'string' && /^[1-9][0-9]{0,2}$/.test(value) && Number(value) <= maximum
    ? Number(value) : undefined;
}

export function parseListing(query, scope) {
  const admin = scope === 'admin';
  const allowed = ['page', 'limit', ...(scope ? searchFields : []), ...(admin ? ['visibility'] : [])];
  if (Object.keys(query).some((key) => !allowed.includes(key) || typeof query[key] !== 'string')) {
    throw invalidInput([{ field: 'query', message: 'Use each supported filter once.' }]);
  }
  const details = [];
  const page = pageNumber(query.page, 1, 100);
  const limit = pageNumber(query.limit, 20, 50);
  if (!page) details.push({ field: 'page', message: 'Enter a page from 1 to 100.' });
  if (!limit) details.push({ field: 'limit', message: 'Enter a limit from 1 to 50.' });

  const filter = {};
  if (scope) {
    if (!admin) filter.status = 'open';
    if (admin && query.visibility !== undefined) {
      if (query.visibility === 'withdrawn') filter.withdrawnAt = { $ne: null };
      else if (['visible', 'hidden'].includes(query.visibility)) Object.assign(filter, { visibility: query.visibility, withdrawnAt: null });
      else details.push({ field: 'visibility', message: 'Choose visible, hidden or withdrawn.' });
    }
    for (const [field, options] of [['kind', ITEM_KINDS], ['category', ITEM_CATEGORIES], ['status', ITEM_STATUSES]]) {
      if (query[field] === undefined) continue;
      if (options.includes(query[field])) filter[field] = query[field];
      else details.push({ field, message: 'Choose one of the available options.' });
    }
    for (const field of ['location', 'q']) {
      if (query[field] === undefined) continue;
      const value = textValue(query[field], 2, 100);
      if (!value) {
        details.push({ field, message: 'Enter 2–100 characters.' });
      } else if (field === 'location') {
        filter.location = new RegExp(`^${literal(value)}$`, 'i');
      } else {
        const search = new RegExp(literal(value), 'i');
        filter.$or = [{ title: search }, { description: search }];
      }
    }
    const from = calendarDate(query.from);
    const to = calendarDate(query.to);
    if (query.from !== undefined && !from) details.push({ field: 'from', message: 'Enter a valid start date.' });
    if (query.to !== undefined && !to) details.push({ field: 'to', message: 'Enter a valid end date.' });
    if (from && to && from > to) details.push({ field: 'to', message: 'End date must be on or after the start date.' });
    if (from || to) filter.occurredOn = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  }
  if (details.length) throw invalidInput(details);
  return { page, limit, filter };
}

export function itemId(request, _response, next) {
  if (!/^[a-f\d]{24}$/i.test(request.params.itemId)) {
    throw invalidInput([{ field: 'itemId', message: 'Enter a valid report ID.' }]);
  }
  next();
}

export function noQuery(request, _response, next) {
  if (Object.keys(request.query).length) {
    throw invalidInput([{ field: 'query', message: 'This request does not take query parameters.' }]);
  }
  next();
}
