const date = (daysAgo) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo));
};

export const demoPeople = [
  { key: 'admin', displayName: 'Demo Moderator', email: 'moderator@findit.example.test', role: 'admin' },
  { key: 'mira', displayName: 'Mira Demo', email: 'mira@findit.example.test', role: 'user' },
  { key: 'sam', displayName: 'Sam Demo', email: 'sam@findit.example.test', role: 'user' },
  { key: 'riley', displayName: 'Riley Demo', email: 'riley@findit.example.test', role: 'user' },
];

export function demoReports() {
  return [
    { key: 'bottle', reporter: 'sam', kind: 'found', title: 'Teal water bottle', description: 'An insulated bottle left by the south-facing windows near the study tables.', category: 'accessories', location: 'Main Library', occurredOn: date(1), asset: 'bottle.webp' },
    { key: 'notebook', reporter: 'riley', kind: 'found', title: 'Navy zippered notebook', description: 'Spotted on a study table after the afternoon studio session.', category: 'books', location: 'Design Studio', occurredOn: date(2), asset: 'notebook.webp' },
    { key: 'umbrella', reporter: 'mira', kind: 'lost', title: 'Mustard folding umbrella', description: 'A compact yellow umbrella with a short strap. I may have left it by the bus stop.', category: 'accessories', location: 'North Gate', occurredOn: date(2), asset: 'umbrella.webp' },
    { key: 'lost-bottle', reporter: 'mira', kind: 'lost', title: 'Teal insulated water bottle', description: 'Last seen by the tables on the first floor. The bottle is matte teal with a carry loop.', category: 'accessories', location: 'Main Library', occurredOn: date(3) },
    { key: 'headphones', reporter: 'sam', kind: 'found', title: 'Cream wireless headphones', description: 'Folded headphones were left beside the reading chairs outside the lab.', category: 'electronics', location: 'Science Building', occurredOn: date(4), asset: 'headphones.webp' },
    { key: 'keys', reporter: 'riley', kind: 'lost', title: 'Keys on green lanyard', description: 'Three keys and a small ring, last seen after an evening practice.', category: 'keys', location: 'Sports Hall', occurredOn: date(3) },
    { key: 'bag', reporter: 'sam', kind: 'found', title: 'Canvas lunch bag', description: 'A small drawstring lunch bag beside the outside tables.', category: 'bags', location: 'Courtyard Café', occurredOn: date(5) },
    { key: 'scarf', reporter: 'mira', kind: 'lost', title: 'Ribbed grey scarf', description: 'Found by the reporter after checking the coat rack a second time.', category: 'clothing', location: 'Student Centre', occurredOn: date(6), status: 'recovered', recoveredAt: date(5) },
    { key: 'hidden', reporter: 'riley', kind: 'found', title: 'Duplicate studio notebook report', description: 'Fictional duplicate kept in the demo moderation queue.', category: 'books', location: 'Design Studio', occurredOn: date(2), visibility: 'hidden' },
  ].map((report, index) => ({ ...report, createdAt: new Date(Date.now() - index * 60_000) }));
}

export const demoClaims = [
  { item: 'bottle', claimant: 'mira', evidence: 'Fictional demo detail: the carry loop has a stitched silver repair.', status: 'pending' },
  { item: 'bottle', claimant: 'riley', evidence: 'Fictional demo detail: a paper label was taped beneath the base.', status: 'rejected', reviewNote: 'The sample label did not match the report.' },
  { item: 'headphones', claimant: 'riley', evidence: 'Fictional demo detail: the inside of the band has a small lavender dot.', status: 'accepted' },
];
