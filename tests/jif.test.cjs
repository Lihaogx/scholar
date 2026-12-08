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
