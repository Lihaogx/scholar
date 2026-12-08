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
