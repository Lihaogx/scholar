const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

require('../data/catalog.js');
require('../data/scholar-publications.js');
require('../data/jif.js');
require('../jif.js');
require('../resolver.js');

const contentCode = fs.readFileSync(path.join(__dirname, '../content.js'), 'utf8');

class MiniNode {
  constructor(nodeType, value = '') {
    this.nodeType = nodeType;
    this.nodeValue = value;
    this.parentNode = null;
  }
  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }
  get isConnected() {
    let cur = this;
    while (cur) {
      if (cur._isRoot) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  remove() {
    if (!this.parentNode) return;
    const parent = this.parentNode;
    const idx = parent.childNodes.indexOf(this);
    if (idx >= 0) parent.childNodes.splice(idx, 1);
    this.parentNode = null;
    parent._ownerDocument?._notifyMutation({ type: 'childList', target: parent, addedNodes: [], removedNodes: [this] });
  }
}

class MiniElement extends MiniNode {
  constructor(tagName, doc, attrs = {}) {
    super(1);
    this.tagName = tagName.toUpperCase();
    this._ownerDocument = doc;
    this.childNodes = [];
    this.attributes = new Map();
    this.dataset = {};
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') this.textContent = v;
      else this.setAttribute(k, v);
    }
  }
  get className() { return this.attributes.get('class') || ''; }
  set className(val) { this.attributes.set('class', String(val)); }
  get id() { return this.attributes.get('id') || ''; }
  set id(val) { this.attributes.set('id', String(val)); }
  get href() { return this.attributes.get('href') || ''; }
  set href(val) { this.attributes.set('href', String(val)); }
  get content() { return this.attributes.get('content') || ''; }
  set content(val) { this.attributes.set('content', String(val)); }
  get classList() {
    const classes = () => this.className.split(/\s+/).filter(Boolean);
    return { contains: (c) => classes().includes(c) };
  }
  setAttribute(name, value) {
    this.attributes.set(name.toLowerCase(), String(value));
  }
  getAttribute(name) {
    const v = this.attributes.get(name.toLowerCase());
    return v === undefined ? null : v;
  }
  hasAttribute(name) {
    return this.attributes.has(name.toLowerCase());
  }
  get textContent() {
    return this.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
  }
  set textContent(val) {
    this.childNodes = [];
    if (val !== '' && val !== null && val !== undefined) {
      const t = new MiniNode(3, String(val));
      t.parentNode = this;
      this.childNodes.push(t);
    }
  }
  append(...nodes) {
    const added = [];
    for (const node of nodes) {
      const child = typeof node === 'string' ? new MiniNode(3, node) : node;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.childNodes.push(child);
      added.push(child);
    }
    this._ownerDocument?._notifyMutation({ type: 'childList', target: this, addedNodes: added, removedNodes: [] });
  }
  after(...nodes) {
    if (!this.parentNode) return;
    const parent = this.parentNode;
    const idx = parent.childNodes.indexOf(this);
    const added = [];
    nodes.forEach((node, offset) => {
      const child = typeof node === 'string' ? new MiniNode(3, node) : node;
      if (child.parentNode) child.remove();
      child.parentNode = parent;
      parent.childNodes.splice(idx + 1 + offset, 0, child);
      added.push(child);
    });
    this._ownerDocument?._notifyMutation({ type: 'childList', target: parent, addedNodes: added, removedNodes: [] });
  }
  matches(selector) {
    return selector.split(',').some((part) => matchesComplex(this, part.trim()));
  }
  closest(selector) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelectorAll(selector) {
    const results = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          if (child.matches(selector)) results.push(child);
          walk(child);
        }
      }
    };
    walk(this);
    return results;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function matchesSimple(el, simple) {
  let rest = simple.trim();
  if (!rest) return false;
  const notMatches = [];
  rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => {
    notMatches.push(inner.trim());
    return '';
  });
  for (const neg of notMatches) {
    if (matchesSimple(el, neg)) return false;
  }
  const attrs = [];
  rest = rest.replace(/\[([^\]=]+?)(?:([*^$]?=)"([^"]*)"(?:\s*i)?)?\]/g, (_, name, op, val) => {
    attrs.push({ name: name.trim().toLowerCase(), op, val, ci: _.includes(' i]') });
    return '';
  });
  const classes = [];
  rest = rest.replace(/\.([A-Za-z0-9_-]+)/g, (_, cls) => {
    classes.push(cls);
    return '';
  });
  let id = null;
  rest = rest.replace(/#([A-Za-z0-9_-]+)/g, (_, idVal) => {
    id = idVal;
    return '';
  });
  const tag = rest.trim();
  if (tag && tag !== '*' && el.tagName !== tag.toUpperCase()) return false;
  if (id && el.id !== id) return false;
  for (const cls of classes) {
    if (!el.classList.contains(cls)) return false;
  }
  for (const { name, op, val, ci } of attrs) {
    if (!el.hasAttribute(name)) return false;
    if (op) {
      const actual = ci ? el.getAttribute(name).toLowerCase() : el.getAttribute(name);
      const expected = ci ? val.toLowerCase() : val;
      if (op === '=' && actual !== expected) return false;
      if (op === '*=' && !actual.includes(expected)) return false;
      if (op === '^=' && !actual.startsWith(expected)) return false;
      if (op === '$=' && !actual.endsWith(expected)) return false;
    }
  }
  return true;
}

function matchesComplex(el, selector) {
  const parts = selector.split(/\s*>\s*/);
  if (parts.length > 1) {
    let cur = el;
    for (let i = parts.length - 1; i >= 0; i--) {
      if (!cur || !matchesComplex(cur, parts[i])) return false;
      cur = cur.parentElement;
    }
    return true;
  }
  const tokens = selector.match(/(?:[^\s[\]]+|\[[^\]]*\])+/g) || [];
  if (!tokens.length || !matchesSimple(el, tokens[tokens.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = tokens.length - 2; i >= 0; i--) {
    while (cur && !matchesSimple(cur, tokens[i])) cur = cur.parentElement;
    if (!cur) return false;
    cur = cur.parentElement;
  }
  return true;
}

function createSandbox({ url, title = '', storedSnapshot = null, buildDom }) {
  const observers = [];
  const doc = {
    title,
    _observers: observers,
    _notifyMutation(record) {
      for (const obs of observers) obs._deliver(record);
    },
    createElement(tag) { return new MiniElement(tag, doc); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.documentElement._isRoot = true;
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.append(doc.head, doc.body);
  if (buildDom) buildDom(doc);

  let scheduledTimers = 0;
  let resolverBuilds = 0;
  const wrappedRanks = {
    ...ScholarRanks,
    createResolver(catalog) {
      resolverBuilds++;
      return ScholarRanks.createResolver(catalog);
    },
  };

  class FakeMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._active = false;
    }
    observe() {
      this._active = true;
      observers.push(this);
    }
    _deliver(record) {
      if (this._active) this._cb([record]);
    }
  }

  const parsed = new URL(url);
  const storageListeners = [];
  const context = {
    URL,
    Set,
    Map,
    JSON,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    document: doc,
    location: { hostname: parsed.hostname, pathname: parsed.pathname, href: parsed.href },
    MutationObserver: FakeMutationObserver,
    ScholarRankCatalog,
    ScholarRankPublications,
    ScholarJifSnapshot,
    ScholarJif,
    ScholarRanks: wrappedRanks,
    chrome: {
      storage: {
        local: {
          get: async () => (storedSnapshot ? { [ScholarJif.storageKey]: storedSnapshot } : {}),
        },
        onChanged: {
          addListener: (fn) => storageListeners.push(fn),
        },
      },
    },
    setTimeout: (fn) => {
      scheduledTimers++;
      return { fn };
    },
    clearTimeout: () => {},
  };
  context.globalThis = context;
  vm.runInNewContext(contentCode, context);
  return {
    context,
    doc,
    getScheduledTimers: () => scheduledTimers,
    getResolverBuilds: () => resolverBuilds,
    triggerStorageChange: (newValue) => {
      for (const fn of storageListeners) fn({ [ScholarJif.storageKey]: { newValue } }, 'local');
    },
  };
}

test('CAS->JIF ISSN fallback rescues all 44 CAS journals whose titles differ in JIF when page lacks ISSN', () => {
  const { context } = createSandbox({ url: 'https://scholar.google.com/scholar?q=surgery' });
  const { resolveLabels } = context.ScholarRankPage;

  const bjs = resolveLabels({ venue: 'British Journal of Surgery' });
  assert.ok(bjs.some((l) => l.id === 'cas'));
  assert.ok(bjs.some((l) => l.id === 'jif' && l.text === 'IF 9.6（2025）'));

  const budo = resolveLabels({ venue: 'Archives of Budo' });
  assert.ok(budo.some((l) => l.id === 'jif' && l.text === 'IF 2.0（2025）'));

  // Dataset-wide check across all 44 CAS->JIF ISSN-fallback journals.
  const jifDirect = ScholarRanks.createResolver({ jif: ScholarJif.toDataset(ScholarJifSnapshot) });
  let rescued = 0;
  for (const raw of ScholarRankCatalog.cas.rows) {
    const row = ScholarRanks.inflateRow(ScholarRankCatalog.cas, raw);
    if (jifDirect({ venue: row.name, type: 'journal' }).length) continue;
    if (!jifDirect({ venue: row.name, type: 'journal', issns: row.issns }).length) continue;
    const labels = resolveLabels({ venue: row.name });
    assert.ok(labels.some((l) => l.id === 'jif'), `Expected JIF fallback via CAS ISSN for ${row.name}`);
    rescued++;
  }
  assert.equal(rescued, 44);
});

test('CNKI placement=inside survives repeated rescans without text corruption or MutationObserver loop', () => {
  let sourceCell;
  const env = createSandbox({
    url: 'https://kns.cnki.net/kns8s/defaultresult/index',
    buildDom(doc) {
      const h1 = doc.createElement('h1');
      h1.textContent = '中国知网搜索';
      const table = doc.createElement('table');
      table.className = 'result-table-list';
      const tr = doc.createElement('tr');
      sourceCell = doc.createElement('td');
      sourceCell.className = 'source';
      sourceCell.textContent = '软件学报';
      tr.append(sourceCell);
      table.append(tr);
      doc.body.append(h1, table);
    },
  });

  // Initial scan injects inside td.source; search page h1 must NOT receive article badges.
  const badgesAfterFirst = sourceCell.querySelectorAll('[data-scholar-ranks]');
  assert.equal(badgesAfterFirst.length, 1);
  assert.deepEqual(
    badgesAfterFirst[0].querySelectorAll('a').map((a) => a.textContent),
    ['北大核心', 'CSCD 核心库'],
  );
  assert.equal(env.doc.querySelectorAll('.scholar-ranks--article').length, 0);

  // Repeated rescans must keep identical single badge group and schedule zero observer rescans.
  env.context.ScholarRankPage.scan();
  env.context.ScholarRankPage.scan();
  assert.equal(sourceCell.querySelectorAll('[data-scholar-ranks]').length, 1);
  assert.equal(env.getScheduledTimers(), 0);

  // Removing a badge node does NOT trigger a MutationObserver rescan cycle.
  badgesAfterFirst[0].remove();
  assert.equal(env.getScheduledTimers(), 0);
});

test('article() deduplicates badges by catalog ID when both journal and conference metadata exist', () => {
  const env = createSandbox({
    url: 'https://link.springer.com/chapter/10.1007/978-3-030-00000-1_1',
    buildDom(doc) {
      for (const [name, content] of [
        ['citation_title', 'Sample Paper'],
        ['citation_journal_title', 'Knowledge-Based Systems'],
        ['citation_conference_title', 'Proceedings of the IEEE/CVF Conference on Computer Vision and Pattern Recognition'],
      ]) {
        const meta = doc.createElement('meta');
        meta.setAttribute('name', name);
        meta.setAttribute('content', content);
        doc.head.append(meta);
      }
      const h1 = doc.createElement('h1');
      h1.textContent = 'Sample Paper';
      doc.body.append(h1);
    },
  });

  const articleRanks = env.doc.querySelector('.scholar-ranks--article');
  assert.ok(articleRanks);
  const catalogIds = articleRanks.querySelectorAll('a').map((a) => a.dataset.catalog);
  assert.equal(catalogIds.length, new Set(catalogIds).size, `Duplicate catalog IDs found: ${catalogIds}`);
  assert.ok(catalogIds.includes('ccf'));
  assert.ok(catalogIds.includes('cas'));
  assert.ok(catalogIds.includes('jif'));
});

test('malformed URLs never abort scan(), ScienceDirect scopes to results, and ACM /doi/epdf/ with hyphens works', () => {
  // ScienceDirect /search: malformed href + sidebar link outside results must not throw or get labeled.
  const sd = createSandbox({
    url: 'https://www.sciencedirect.com/search?qs=ml',
    buildDom(doc) {
      const sidebarLink = doc.createElement('a');
      sidebarLink.href = 'https://www.sciencedirect.com/science/journal/09507051';
      sidebarLink.textContent = 'Knowledge-Based Systems';
      doc.body.append(sidebarLink);

      const badResult = doc.createElement('div');
      badResult.setAttribute('data-testid', 'result-item');
      const badLink = doc.createElement('a');
      badLink.href = 'http://[::1/science/journal/09507051';
      badLink.textContent = 'Knowledge-Based Systems';
      badResult.append(badLink);
      doc.body.append(badResult);

      const goodResult = doc.createElement('div');
      goodResult.setAttribute('data-testid', 'result-item');
      const h2 = doc.createElement('h2');
      const titleLink = doc.createElement('a');
      titleLink.href = 'https://www.sciencedirect.com/science/article/pii/S095070512400001X';
      titleLink.textContent = 'A Great Paper';
      h2.append(titleLink);
      const journalLink = doc.createElement('a');
      journalLink.href = 'https://www.sciencedirect.com/science/journal/09507051';
      journalLink.textContent = 'Knowledge-Based Systems';
      goodResult.append(h2, journalLink);
      doc.body.append(goodResult);
    },
  });
  // Only the two inside result-item get badges, NOT the sidebar link.
  assert.equal(sd.doc.querySelectorAll('[data-scholar-ranks]').length, 2);

  // ACM DL /doi/epdf/ with hyphenated DOI + malformed proceedings link doesn't throw and resolves conference.
  const acm = createSandbox({
    url: 'https://dl.acm.org/doi/epdf/10.1145/3613904-1.3642001_2',
    title: 'My Paper | Proceedings of the 2024 CHI Conference on Human Factors in Computing Systems',
    buildDom(doc) {
      const badProc = doc.createElement('a');
      badProc.href = 'http://[::1/doi/proceedings/10.1145/3613904-1';
      badProc.textContent = 'Proceedings of CHI';
      const h1 = doc.createElement('h1');
      h1.textContent = 'My Paper';
      doc.body.append(badProc, h1);
    },
  });
  const acmBadges = acm.doc.querySelectorAll('.scholar-ranks--article a').map((a) => a.textContent);
  assert.deepEqual(acmBadges, ['人机交互与普适计算 · CCF A 类会议']);
});

test('tab load skips redundant JIF index rebuild when stored snapshot is same or older, and rebuilds on newer', async () => {
  // Initial load creates 2 resolvers: main catalog + bundled JIF snapshot.
  const stale = { ...ScholarJifSnapshot, correctionRevision: '2020-01-01T00:00:00Z' };
  const envStale = createSandbox({
    url: 'https://scholar.google.com/scholar?q=test',
    storedSnapshot: stale,
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(envStale.getResolverBuilds(), 2, 'Stale cached snapshot must not rebuild JIF resolver');

  const same = { ...ScholarJifSnapshot };
  const envSame = createSandbox({
    url: 'https://scholar.google.com/scholar?q=test',
    storedSnapshot: same,
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(envSame.getResolverBuilds(), 2, 'Identical cached snapshot must not rebuild JIF resolver');

  const newer = {
    ...ScholarJifSnapshot,
    correctionRevision: '2099-01-01T00:00:00Z',
    rows: [['Knowledge-Based Systems', ['0950-7051'], '9.9']],
  };
  const envNewer = createSandbox({
    url: 'https://scholar.google.com/scholar?q=test',
    storedSnapshot: newer,
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(envNewer.getResolverBuilds(), 3, 'Newer cached snapshot must rebuild JIF resolver once');
  const updated = envNewer.context.ScholarRankPage.resolveLabels({ venue: 'Knowledge-Based Systems' });
  assert.ok(updated.some((l) => l.id === 'jif' && l.text === 'IF 9.9（2025）'));
});
