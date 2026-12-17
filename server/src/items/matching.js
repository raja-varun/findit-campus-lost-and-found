import { Item } from '../models/item.js';
import { openReports, reportData } from './reports.js';

const day = 86_400_000;
const maxDays = 30;
const maxResults = 10;
const minimumScore = 65;
const stopWords = new Set(['a', 'an', 'and', 'at', 'for', 'found', 'in', 'lost', 'of', 'on', 'the', 'with']);

function words(text) {
  return text.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function matchFields(report) {
  return { title: new Set(words(report.title).filter((word) => !stopWords.has(word))), location: words(report.location).join(' ') };
}

function scorePair(source, candidate, sourceFields) {
  const comparable = matchFields(candidate);
  const intersection = [...sourceFields.title].filter((word) => comparable.title.has(word)).length;
  const union = sourceFields.title.size + comparable.title.size - intersection;
  const title = union ? Math.floor(30 * intersection / union) : 0;
  const location = sourceFields.location && sourceFields.location === comparable.location ? 20 : 0;
  const gap = Math.abs(candidate.occurredOn - source.occurredOn) / day;
  const date = gap <= 7 ? 10 : 0;
  const signals = ['category'];
  if (title) signals.push('title');
  if (location) signals.push('location');
  if (date) signals.push('date');
  return { score: 40 + title + location + date, signals, gap };
}

export async function findMatches(source) {
  const lost = source.kind === 'lost';
  const occurredOn = source.occurredOn.getTime();
  const from = new Date(lost ? occurredOn : occurredOn - maxDays * day);
  const to = new Date(lost ? occurredOn + maxDays * day : occurredOn);
  const candidates = Item.find({
    ...openReports, category: source.category, kind: lost ? 'found' : 'lost',
    reporter: { $ne: source.reporter }, occurredOn: { $gte: from, $lte: to },
  }).maxTimeMS(3000).lean().cursor({ batchSize: 100 });

  const sourceFields = matchFields(source);
  const best = [];
  for await (const candidate of candidates) {
    const { score, signals, gap } = scorePair(source, candidate, sourceFields);
    if (score < minimumScore) continue;
    best.push({ item: reportData(candidate), score, signals, gap });
    best.sort((left, right) => right.score - left.score || left.gap - right.gap
      || Number(left.item.id > right.item.id) - Number(left.item.id < right.item.id));
    if (best.length > maxResults) best.pop();
  }
  return best.map(({ item, score, signals }) => ({ item, score, signals }));
}
