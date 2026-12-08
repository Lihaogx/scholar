const assert = require('node:assert/strict');
const test = require('node:test');

require('../data/catalog.js');
require('../data/scholar-publications.js');
require('../resolver.js');
const resolve = ScholarRanks.createResolver(ScholarRankCatalog);
const labels = (record) => resolve(record).map((row) => row.text);

test('Knowledge-Based Systems matches by title, shorthand, punctuation, and ISSN', () => {
  for (const record of [
    { venue: 'Knowledge-Based Systems' },
    { venue: 'KBS', type: 'journal' },
    { venue: 'Knowl. Based Syst.', type: 'journal' },
    { type: 'journal', issns: ['1872-7409'] },
  ]) {
    assert.deepEqual(labels(record), ['CCF C', '中科院 1 区']);
  }
  assert.deepEqual(labels({ venue: 'Knowledge-Based Systems', type: 'journal', issns: ['0028-0836'] }), []);
});

test('ResNet main conference names as displayed in DBLP and IEEE Xplore', () => {
  for (const venue of [
    'CVPR 2016', '2016 IEEE Conference on Computer Vision and Pattern Recognition (CVPR)',
    'Proceedings of the IEEE/CVF Conference on Computer Vision and Pattern Recognition',
  ]) {
    assert.deepEqual(labels({ venue, type: 'conference' }), ['CCF A']);
  }
});

test('CVPR Workshops and ACL Findings do not inherit the main conference rating', () => {
  for (const record of [
    { venue: 'CVPR Workshops 2024' },
    { venue: 'CVPR', track: '/db/conf/cvpr/cvprw2024.html' },
    { venue: 'CVPR', track: 'Workshop' },
    { venue: 'CVPR', track: 'Short paper' },
    { venue: 'Proceedings of the IEEE/CVF Conference on Computer Vision and Pattern Recognition Workshops (CVPR)' },
    { venue: 'Findings of the Association for Computational Linguistics: ACL 2024' },
    { venue: 'ACL', track: 'Findings of ACL' },
  ]) {
    assert.deepEqual(labels(record), []);
  }
});

test('a standalone workshop explicitly listed by CCF can receive its own grade', () => {
  assert.deepEqual(labels({ venue: 'Asia-Pacific Workshop on Networking', type: 'conference' }), ['CCF C']);
  assert.deepEqual(labels({ venue: 'APNet', type: 'conference', track: 'Asia-Pacific Workshop on Networking' }), ['CCF C']);
});

test('Scholar profiles remove volume, issue, article numbers and bidi controls', () => {
  const fromProfile = (track) => labels({ venue: ScholarRanks.scholarProfileVenue(track), track });
  assert.deepEqual(fromProfile('Neurocomputing 568, 127038\u200e'), ['CCF C', '中科院 2 区']);
  assert.deepEqual(fromProfile('Knowledge-Based Systems 278, 110855\u202c'), ['CCF C', '中科院 1 区']);
  assert.deepEqual(fromProfile('Proceedings of the AAAI Conference on Artificial Intelligence 39 (1), 388-396'), ['CCF A']);
  assert.deepEqual(fromProfile('Proceedings of the AAAI Conference on Artificial Intelligence 40 (45), 38862 …'), ['CCF A']);
  assert.deepEqual(fromProfile('Proceedings of the ACM on Web Conference 2025, 530-540'), ['CCF A']);
  assert.deepEqual(fromProfile('The International Conference on Learning Representations (ICLR)'), ['CCF A']);
  assert.equal(ScholarRanks.scholarProfileVenue('PloS one 8 (2), e56176'), 'PloS one');
  assert.equal(ScholarRanks.scholarProfileVenue('Journal of Hydrology 410 (3-4), 150–161'), 'Journal of Hydrology');
  assert.deepEqual(fromProfile('Proceedings of the ACM on Web Conference Workshops 2025, 530-540'), []);
  assert.deepEqual(fromProfile('Proceedings of the 30th ACM SIGKDD Conference on Knowledge Discovery and …'), []);
  assert.deepEqual(fromProfile('Proceedings of the 30th ACM SIGKDD Conference on Knowledge Discovery and Data Mining'), ['CCF A']);
  assert.deepEqual(fromProfile('arXiv preprint arXiv:2506.00453'), []);
});

test('Scholar profile rows use verified metadata only when title, author, year and venue agree', () => {
  const kdd = {
    title: 'Dynamic neural dowker network: Approximating persistent homology in dynamic directed graphs',
    authors: 'H Li, H Jiang, F Jiajun, D Ye, L Du',
    year: '2024',
    source: 'Proceedings of the 30th ACM SIGKDD Conference on Knowledge Discovery and …',
  };
  const ksem = {
    title: 'ASL-BO: Bayesian Optimization with Large Language Models for Analog Circuit Sizing',
    authors: 'J Zhou, H Li, R Zhu, Y Gao, C Xu, H Jiang, W Zhou, M Lin',
    year: '2026',
    source: 'International Conference on Knowledge Science, Engineering and Management …',
  };
  const fromProfile = (record) => resolve(ScholarRanks.scholarProfileRecord(record));
  assert.deepEqual(fromProfile(kdd).map((item) => [item.text, item.doi]), [['CCF A', '10.1145/3637528.3671980']]);
  assert.deepEqual(fromProfile(ksem).map((item) => [item.text, item.doi]), [['CCF C', '10.1007/978-981-92-2852-2_30']]);
  for (const other of [
    { ...kdd, title: 'Unknown paper' }, { ...kdd, authors: 'A Zhang' }, { ...kdd, year: '2025' },
    { ...kdd, source: 'IEEE International Conference …' },
    { ...kdd, source: 'Proceedings of the 30th ACM SIGKDD Conference on Knowledge Discovery and Data Mining Workshops …' },
    { ...kdd, source: 'arXiv preprint arXiv:2408.09123' },
  ]) assert.deepEqual(fromProfile(other), []);
});

test('Scholar profile rows recognize ICML with a truncated volume citation', () => {
  const fromProfile = (track) => resolve({ venue: ScholarRanks.scholarProfileVenue(track), track });
  for (const track of [
    'Proceedings of the 43rd International Conference on Machine Learning 306\u00a0…',
    'Proceedings of the 42nd International Conference on Machine Learning 267\u00a0…',
    'International Conference on Machine Learning',
    'ICML 2025',
  ]) {
    assert.deepEqual(fromProfile(track).map(ScholarRanks.displayText), ['人工智能 · CCF A 类会议']);
  }
  for (const track of [
    'Proceedings of the 42nd International Conference on Machine Learning Workshops 267 …',
    'Proceedings of the 42nd International Conference on Machine …',
    'ICML 2025 …',
  ]) {
    assert.deepEqual(fromProfile(track), []);
  }
});

test('东岳论丛 and 软件学报 use distinct Chinese catalogs', () => {
  assert.deepEqual(labels({ venue: '东岳论丛' }), ['北大核心', 'CSSCI']);
  assert.deepEqual(labels({ venue: '软件学报' }), ['北大核心', 'CSCD 核心库']);
});

test('ambiguous aliases require independent identifying metadata', () => {
  const lookup = ScholarRanks.createResolver({
    example: {
      source: 'https://example.com', version: '2026', rows: [
        { kind: 'journal', name: 'First Journal', aliases: ['FJ'], issns: ['1000-100X'], label: 'A' },
        { kind: 'journal', name: 'Future Journal', aliases: ['FJ'], issns: ['2000-200X'], label: 'B' },
      ],
    },
  });
  assert.equal(lookup({ venue: 'FJ' }).length, 0);
  assert.equal(lookup({ venue: 'FJ', issns: ['2000-200X'] })[0].text, 'B');
  assert.deepEqual(labels({ venue: 'Proceedings of the IEEE conference on computer vision…' }), []);
  assert.deepEqual(labels({ venue: 'arXiv preprint arXiv:1512.03385' }), []);
  assert.deepEqual(labels({ venue: '2023 42nd Chinese Control Conference (CCC)' }), []);
  assert.deepEqual(labels({ venue: 'CCC', type: 'conference' }), ['CCF B']);
});

test('every deduplicated CCF row (677 total) resolves back to itself, including merged cross-listed journals', () => {
  assert.equal(ScholarRankCatalog.ccf.rows.length, 677);
  for (const raw of ScholarRankCatalog.ccf.rows) {
    const row = ScholarRanks.inflateRow(ScholarRankCatalog.ccf, raw);
    const matches = resolve({ venue: row.name, type: row.kind, issns: row.issns })
      .filter((entry) => entry.id === 'ccf');
    assert.equal(matches.length, 1, `Expected 1 CCF match for ${row.name}, got ${matches.length}`);
    assert.equal(matches[0].name, row.name);
    assert.equal(matches[0].text, row.label);
  }

  for (const [alias, expectedLabel, expectedFieldParts] of [
    ['TOMM', 'CCF B', ['计算机网络', '计算机图形学与多媒体']],
    ['DKE', 'CCF B', ['数据库/数据挖掘/内容检索', '人工智能']],
    ['IPL', 'CCF C', ['数据库/数据挖掘/内容检索', '计算机科学理论']],
    ['IJIS', 'CCF C', ['数据库/数据挖掘/内容检索', '人工智能']],
  ]) {
    const ccf = resolve({ venue: alias, type: 'journal' }).filter((entry) => entry.id === 'ccf');
    assert.equal(ccf.length, 1, `Expected cross-listed ${alias} to resolve`);
    assert.equal(ccf[0].text, expectedLabel);
    for (const part of expectedFieldParts) assert.ok(ccf[0].field.includes(part));
  }
});

test('all 8 CCF journals with & vs and titles have restored ISSNs matching CAS', () => {
  const restored = [
    ['Information Processing and Management', '0306-4573'],
    ['Computer Speech & Language', '0885-2308'],
    ['Software: Practice and Experience', '0038-0644'],
    ['Mobile Networks and Applications', '1383-469X'],
    ['Concurrency and Computation: Practice and Experience', '1532-0626'],
    ['Software Testing, Verification and Reliability', '0960-0833'],
    ['Computer animation & virtual worlds', '1546-4261'],
    ['Journal of Experimental and Theoretical Artificial Intelligence', '0952-813X'],
  ];
  for (const [title, issn] of restored) {
    const byIssn = resolve({ type: 'journal', issns: [issn] });
    assert.ok(byIssn.some((entry) => entry.id === 'ccf'), `Expected CCF ISSN match for ${title} (${issn})`);
    assert.ok(byIssn.some((entry) => entry.id === 'cas'), `Expected CAS ISSN match for ${title} (${issn})`);
  }
});

test('real-world conference phrasings, word ordinals, parentheticals, publisher prefixes, and standalone workshops', () => {
  const cases = [
    ['Proceedings of the IEEE/CVF International Conference on Computer Vision (ICCV)', 'CCF A'],
    ['IEEE/CVF International Conference on Computer Vision', 'CCF A'],
    ['Proceedings of the 62nd Annual Meeting of the Association for Computational Linguistics (Volume 1: Long Papers)', 'CCF A'],
    ['The Twelfth International Conference on Learning Representations', 'CCF A'],
    ['33rd USENIX Security Symposium (USENIX Security 24)', 'CCF A'],
    ['18th USENIX Symposium on Operating Systems Design and Implementation (OSDI 24)', 'CCF A'],
    ['2024 IEEE/ACM 46th International Conference on Software Engineering (ICSE)', 'CCF A'],
    ['Proceedings of the IEEE/ACM 46th International Conference on Software Engineering', 'CCF A'],
    ['Proceedings of the 2024 CHI Conference on Human Factors in Computing Systems', 'CCF A'],
    ['Proceedings of the 2024 on ACM SIGSAC Conference on Computer and Communications Security', 'CCF A'],
    ['Proceedings of the 2024 ACM SIGSAC Conference on Computer and Communications Security', 'CCF A'],
    ['Proceedings of the ACM SIGCOMM 2024 Conference', 'CCF A'],
    ['Proceedings of the 31st ACM Joint European Software Engineering Conference and Symposium on the Foundations of Software Engineering', 'CCF A'],
    ['Proceedings of the 22nd ACM Workshop on Hot Topics in Networks', 'CCF C'],
  ];
  for (const [venue, expected] of cases) {
    assert.deepEqual(labels({ venue, type: 'conference' }), [expected], `Failed on: ${venue}`);
  }

  // Non-main tracks remain rejected even with parentheticals or standalone workshop base names.
  assert.deepEqual(labels({
    venue: 'Proceedings of the 62nd Annual Meeting of the Association for Computational Linguistics (Volume 2: Short Papers)',
    type: 'conference',
  }), []);
  assert.deepEqual(labels({
    venue: 'Proceedings of the 22nd ACM Workshop on Hot Topics in Networks Posters',
    type: 'conference',
  }), []);
});

test('Scholar profile venue supports multi-letter e-locators, volume-only citations, and Surname, Initials safely', () => {
  assert.equal(ScholarRanks.scholarProfileVenue('Science 380 (6640), eadf1234'), 'Science');
  assert.equal(ScholarRanks.scholarProfileVenue('Science 380 (6640), eadf1234 …'), 'Science');
  assert.deepEqual(labels({ venue: ScholarRanks.scholarProfileVenue('Science 380 (6640), eadf1234') }), ['中科院 1 区']);

  assert.equal(
    ScholarRanks.scholarProfileVenue('Advances in Neural Information Processing Systems 36'),
    'Advances in Neural Information Processing Systems',
  );
  assert.deepEqual(
    labels({ venue: ScholarRanks.scholarProfileVenue('Advances in Neural Information Processing Systems 36') }),
    ['CCF A'],
  );

  // "Surname, Initials" author formatting matches verified publication records.
  const kddSurnameFirst = ScholarRanks.scholarProfileRecord({
    title: 'Dynamic neural dowker network: Approximating persistent homology in dynamic directed graphs',
    authors: 'Li, H.; Jiang, H.',
    year: '2024',
    source: 'Proceedings of the 30th ACM SIGKDD Conference on Knowledge Discovery and …',
  });
  assert.equal(kddSurnameFirst.doi, '10.1145/3637528.3671980');

  // Guard when globalThis.ScholarRankPublications is undefined.
  const savedPubs = globalThis.ScholarRankPublications;
  try {
    globalThis.ScholarRankPublications = undefined;
    const fallback = ScholarRanks.scholarProfileRecord({
      title: 'Some Paper',
      authors: undefined,
      year: '2024',
      source: 'Proceedings of the 30th ACM SIGKDD Conference on Knowledge Discovery and …',
    });
    assert.equal(fallback.doi, undefined);
  } finally {
    globalThis.ScholarRankPublications = savedPubs;
  }
});
