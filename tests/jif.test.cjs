const assert = require('node:assert/strict');
const test = require('node:test');

require('../jif.js');
require('../data/jif.js');
require('../resolver.js');
require('../data/catalog.js');

test('the snapshot uses the 2025 metric year and the Clarivate correction list', () => {
  const snapshot = ScholarJifSnapshot;
  assert.equal(snapshot.year, 2025);
  assert.equal(snapshot.correctedCount, 336);
  const lookup = ScholarRanks.createResolver({ jif: ScholarJif.toDataset(snapshot) });
  assert.equal(lookup({ issns: ['0950-7051'] })[0].text, 'IF 8.0（2025）');
  const corrected = lookup({ venue: 'Acta Ecologica Sinica' })[0];
  assert.equal(corrected.text, 'IF 5.0（2025）');
  assert.match(corrected.source, /journalcitationreports\.zendesk\.com/);
  assert.deepEqual(lookup({ venue: 'CVPR', type: 'conference' }), []);
});

test('CSV quotes, explicit corrections and suppressed factors are handled independently', () => {
  const file = { year: 2025, sha: '0'.repeat(40) };
  const csv = 'Journal,ISSN,EISSN,IF(2025)\r\n"Journal, A & B",1234-123X,N/A,0.9\nLow Factor,0000-0001,N/A,<0.1\nSuppressed,N/A,N/A,N/A';
  const article = {
    updated_at: '2026-10-14',
    body: '<table><tr><th>Full Title</th><th>Reload JIF</th></tr><tr><td>Journal, A &amp; B</td><td>1.0</td></tr></table>',
  };
  const snapshot = ScholarJif.makeSnapshot(csv, file, article);
  assert.deepEqual(snapshot.rows, [
    ['Journal, A & B', ['1234-123X'], '1.0', true],
    ['Low Factor', ['0000-0001'], '<0.1'],
  ]);
});

test('the visible labels show the subject, venue type and Top status', () => {
  const lookup = ScholarRanks.createResolver(ScholarRankCatalog);
  const display = (record) => lookup(record).map(ScholarRanks.displayText);
  assert.deepEqual(display({ venue: 'KBS' }), ['人工智能 · CCF C 类期刊', '计算机科学 · 中科院 1 区 TOP']);
  assert.deepEqual(display({ venue: 'CVPR' }), ['人工智能 · CCF A 类会议']);
});

test('HTML correction cells decode uppercase entities and preserve word separation across block tags', () => {
  assert.equal(ScholarJif.toPlainText('<p>Journal</p><p>A &AMP; B</p>'), 'Journal A & B');
  assert.equal(ScholarJif.toPlainText('Journal<br>Name&NBSP;II'), 'Journal Name II');

  const file = { year: 2025, sha: '1'.repeat(40) };
  const csv = 'Journal,ISSN,EISSN,IF(2025)\n"Journal A & B",1234-5678,N/A,2.0\n';
  const article = {
    updated_at: '2026-10-20T00:00:00Z',
    body: '<table><tr><th>Full Title</th><th>Reload JIF</th></tr><tr><td><p>Journal</p><p>A &AMP; B</p></td><td>3.5</td></tr></table>',
  };
  const snapshot = ScholarJif.makeSnapshot(csv, file, article);
  assert.deepEqual(snapshot.rows, [['Journal A & B', ['1234-5678'], '3.5', true]]);
});

test('snapshot precedence compares year, correctionRevision, correctedCount, and fetchedAt', () => {
  const base = { year: 2025, sha: 'a'.repeat(40), correctionRevision: '2026-10-14T00:00:00Z', correctedCount: 336, rows: [['X', [], '1.0']] };
  const newerRev = { ...base, correctionRevision: '2026-11-01T00:00:00Z' };
  const olderRev = { ...base, correctionRevision: '2026-09-01T00:00:00Z' };
  const higherCount = { ...base, correctedCount: 340 };
  const newerYear = { ...olderRev, year: 2026 };

  assert.equal(ScholarJif.pickSnapshot(olderRev, base), base);
  assert.equal(ScholarJif.pickSnapshot(newerRev, base), newerRev);
  assert.equal(ScholarJif.pickSnapshot(higherCount, base), higherCount);
  assert.equal(ScholarJif.pickSnapshot(newerYear, base), newerYear);
  assert.equal(ScholarJif.sameSnapshot(base, { ...base }), true);
  assert.equal(ScholarJif.sameSnapshot(base, newerRev), false);
});
