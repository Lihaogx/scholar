(function () {
  'use strict';
  if (globalThis.ScholarRankPage) return;

  const resolve = ScholarRanks.createResolver(ScholarRankCatalog);
  let activeJif = ScholarJifSnapshot;
  let resolveJif = ScholarRanks.createResolver({ jif: ScholarJif.toDataset(activeJif) });
  const host = location.hostname;
  const meta = (name) => document.querySelector('meta[name="' + name + '" i]')?.content.trim() || '';
  const venues = new Map();

  function text(element) {
    if (!element) return '';
    if (!element.querySelector?.('[data-scholar-ranks]')) return element.textContent.trim();
    let output = '';
    const collect = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) output += child.nodeValue || '';
        else if (child.nodeType === 1 && !child.hasAttribute('data-scholar-ranks')) collect(child);
      }
    };
    collect(element);
    return output.trim();
  }

  function pathnameOf(href) {
    try { return new URL(href, location.href).pathname; } catch { return ''; }
  }

  function buildBadge(label) {
    const badge = document.createElement('a');
    badge.className = 'scholar-ranks__label';
    badge.dataset.catalog = label.id;
    badge.textContent = ScholarRanks.displayText(label);
    const eligibility = label.kind === 'conference' ? '会议目录等级，论文类型需以原文核对' : '';
    const publication = label.doi && '出版记录 DOI ' + label.doi;
    badge.title = [label.name, label.version, label.detail, publication, eligibility].filter(Boolean).join(' · ');
    badge.setAttribute('aria-label', badge.textContent + ' · ' + badge.title);
    badge.href = label.source;
    badge.target = '_blank';
    badge.rel = 'noopener noreferrer';
    return badge;
  }

  function render(anchor, labels, placement = 'after') {
    if (!anchor) return;
    if (placement === 'after') anchor = anchor.closest('a') || anchor;
    const previous = venues.get(anchor);
    const signature = JSON.stringify(labels);
    if (previous?.signature === signature) return;
    previous?.node.remove();
    venues.delete(anchor);
    if (!labels.length) return;
    const list = document.createElement('span');
    list.className = 'scholar-ranks' + (placement === 'article' ? ' scholar-ranks--article' : '');
    list.setAttribute('data-scholar-ranks', '');
    list.append(...labels.map(buildBadge));
    if (placement === 'inside') anchor.append(list);
    else anchor.after(list);
    venues.set(anchor, { node: list, signature });
  }

  function resolveLabels(record) {
    const labels = resolve(record);
    if (record.type === 'conference' || labels.some((label) => label.kind === 'conference')) return labels;
    const journalLabels = labels.filter((label) => ['cas', 'ccf', 'cscd'].includes(label.id));
    const journal = journalLabels.find((label) => label.id === 'cas') || journalLabels[0];
    const impact = resolveJif(record);
    if (!impact.length && journal) {
      const issns = record.issns?.length
        ? record.issns
        : [...new Set(journalLabels.flatMap((entry) => entry.issns || []))];
      impact.push(...resolveJif({ ...record, venue: journal.name, type: 'journal', issns }));
    }
    return [...labels, ...impact];
  }

  function label(anchor, record, placement) {
    render(anchor, resolveLabels(record), placement);
  }

  function scholarResults() {
    for (const card of document.querySelectorAll('.gs_r.gs_or, .gs_r.gs_scl')) {
      const byline = card.querySelector('.gs_a');
      const parts = text(byline).split(/\s+[-–—]\s+/);
      let venue = parts[1]?.replace(/,\s*(?:19|20)\d{2}\s*$/, '').trim();
      const title = card.querySelector('.gs_rt');
      const primaryLink = [...(title?.querySelectorAll('a') || [])]
        .find((candidate) => !candidate.closest('[data-scholar-ranks]'));
      const href = primaryLink?.href || '';
      const cvf = href.match(/^https?:\/\/(?:openaccess\.thecvf\.com|(?:www\.)?cv-foundation\.org)\/(?:openaccess\/)?content[_/](CVPR|ICCV|ECCV)(W?)[_-]?(?:19|20)\d{2}(W|[_-]workshops?)?\//i);
      const workshop = cvf && (cvf[2] || cvf[3]);
      if (cvf && (!venue || /\u2026|\.{3}/.test(venue))) venue = cvf[1];
      label(title || byline, { venue, track: [parts[1], workshop ? 'Workshop' : ''].filter(Boolean).join(' ') }, 'inside');
    }
  }

  function scholarProfiles() {
    for (const row of document.querySelectorAll('.gsc_a_tr')) {
      const title = row.querySelector('.gsc_a_at');
      const [authors, source] = row.querySelectorAll('.gsc_a_t .gs_gray');
      if (!title || !source) continue;
      // Scholar includes a separate publication year for narrow layouts.
      const visibleSource = [...source.childNodes]
        .filter((node) => !node.classList?.contains('gs_oph'))
        .map((node) => node.textContent).join('').trim();
      const fullSource = source.getAttribute('title')?.trim();
      const truncated = visibleSource.match(/^(.*?)(?:…|\.{3})$/);
      const track = truncated && fullSource?.startsWith(truncated[1].trimEnd()) ? fullSource : visibleSource;
      label(title, ScholarRanks.scholarProfileRecord({
        source: track, title: text(title), authors: text(authors), year: text(row.querySelector('.gsc_a_y')),
      }));
    }

    const detailTitle = document.querySelector('#gsc_oci_title a') ||
      document.querySelector('#gsc_oci_title');
    if (!detailTitle) return;
    for (const field of document.querySelectorAll('#gsc_oci_table .gsc_oci_field')) {
      const key = text(field).replace(/[:：]$/, '');
      const conference = /^(?:conference|研讨会论文|会议(?:名称)?)$/i.test(key);
      const book = /^(?:book|图书|书籍)$/i.test(key);
      if (!conference && !book && !/^(?:journal|publication|source|期刊(?:名称)?|刊物|刊名|出版物|出版来源|来源)$/i.test(key)) continue;
      const track = text(field.nextElementSibling);
      if (!track || (book && !/^proceedings\b/i.test(track))) continue;
      label(detailTitle, { venue: ScholarRanks.scholarProfileVenue(track),
        type: conference || book ? 'conference' : undefined, track });
      break;
    }
  }

  function dblpResults() {
    for (const item of document.querySelectorAll('li.entry.article, li.entry.inproceedings')) {
      const holder = item.querySelector('[itemprop="isPartOf"]') ||
        item.querySelector('.data a[href*="/db/conf/"], .data a[href*="/db/journals/"]');
      const name = holder?.querySelector('[itemprop="name"]') || holder;
      const venue = text(name);
      const type = item.classList.contains('inproceedings') ? 'conference' : 'journal';
      const sourceLink = holder?.closest('a') || holder?.querySelector('a');
      const sourcePath = sourceLink?.getAttribute('href') || '';
      const slug = sourcePath.match(/\/db\/(?:conf|journals)\/([^/]+)\//)?.[1];
      if (!venue) continue;
      // Volume suffixes such as CVPR Workshops and ACL Findings must stay visible to the matcher.
      const track = [venue, sourcePath].join(' ');
      const title = item.querySelector('.data .title');
      label(title || sourceLink || holder, { venue: venue.replace(/\s*\(\d+\)$/, ''), type, track, slug });
    }

    if (!location.pathname.startsWith('/db/')) return;
    const heading = document.querySelector('#headline h1, main h1, h1');
    const series = location.pathname.match(/^\/db\/(conf|journals)\/([^/]+)\//);
    if (!series || !heading) return;
    const venue = text(heading);
    label(heading, { venue, slug: series[2],
      type: series[1] === 'conf' ? 'conference' : 'journal', track: location.pathname });
  }

  function cnkiResults() {
    for (const source of document.querySelectorAll('table.result-table-list td.source, table.result-table td.source, .result-table-list .source')) {
      const links = [...source.querySelectorAll('a')].filter((candidate) => !candidate.closest('[data-scholar-ranks]'));
      const link = links.find((candidate) => text(candidate));
      const venue = (text(link) || text(source)).replace(/^《(.+)》$/, '$1');
      const title = source.closest('tr')?.querySelector('td.name a.fz14, td.name a[href]');
      if (venue) label(title || link || source, { venue }, title || link ? 'after' : 'inside');
    }
  }

  function publisherResults() {
    if (host === 'www.sciencedirect.com' && location.pathname === '/search') {
      for (const result of document.querySelectorAll('[data-testid="result-item"], .ResultItem, ol.search-result-wrapper > li')) {
        const source = result.querySelector('a[href*="/science/journal/"]');
        if (!source) continue;
        const issn = pathnameOf(source.href).match(/^\/science\/journal\/(\d{7}[\dX])(?:\/|$)/i)?.[1];
        const title = result.querySelector('h2 a, h3 a') ||
          result.querySelector('a[href*="/science/article/"]');
        label(title || source, { venue: text(source), type: 'journal', issns: issn ? [issn] : [] });
      }
    }
    if (host === 'ieeexplore.ieee.org') {
      for (const result of document.querySelectorAll('xpl-results-item, .List-results-items')) {
        const source = result.querySelector('a[href*="/xpl/RecentIssue.jsp"], a[href*="/xpl/conhome/"], .publisher-info-container a, .description a[href*="/xpl/"]');
        if (!source) continue;
        const venue = text(source);
        const type = source.href.includes('/xpl/conhome/') ? 'conference' :
          source.href.includes('RecentIssue.jsp') ? 'journal' : undefined;
        const title = result.querySelector('h3 a[href*="/document/"]') ||
          result.querySelector('a[href*="/document/"]');
        label(title || source, { venue, type, track: venue });
      }
    }
  }

  function structuredArticle() {
    const results = [];
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        node.forEach(visit);
        return;
      }
      const types = [node['@type']].flat().map((type) => String(type).split('/').pop());
      if (types.some((type) => ['ScholarlyArticle', 'MedicalScholarlyArticle'].includes(type))) results.push(node);
      visit(node['@graph']);
      visit(node.mainEntity);
    };
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try { visit(JSON.parse(script.textContent)); } catch { /* Some publisher JSON-LD is malformed. */ }
    }
    if (results.length !== 1) return {};
    const article = results[0];
    let source = article.isPartOf;
    for (let depth = 0; source && depth < 4; depth++) {
      const type = String(source['@type'] || '');
      if (/Periodical|Journal/.test(type)) {
        return { title: article.headline || article.name, journal: source.name, issn: source.issn };
      }
      source = source.isPartOf;
    }
    return { title: article.headline || article.name };
  }

  function articleMetadata() {
    const structured = structuredArticle();
    const title = meta('citation_title') || meta('bepress_citation_title') || structured.title;
    let conference = meta('citation_conference_title');
    let journal = meta('citation_journal_title') || meta('bepress_citation_journal_title') ||
      meta('prism.publicationName') || structured.journal;
    const issns = [
      ...[...document.querySelectorAll('meta[name="citation_issn" i], meta[name="citation_eissn" i], meta[name="prism.issn" i], meta[name="prism.eissn" i]')].map((entry) => entry.content),
      ...[structured.issn].flat(),
    ].flatMap((entry) => typeof entry === 'string' ? entry.match(/\b\d{4}-?\d{3}[\dX]\b/gi) || [] : []);

    if (host === 'ieeexplore.ieee.org' && /\/document\/\d+/.test(location.pathname)) {
      const ieeeConference = /\bConference Publication\b/i.test(document.title);
      const ieeeJournal = /\bJournal(?:s| & Magazines)? Article\b/i.test(document.title);
      const sources = [...document.querySelectorAll('a[href*="/xpl/conhome/"]')].map(text);
      const proceedings = sources.filter((name) => name && !/\.{3}|\u2026/.test(name))
        .sort((a, b) => b.length - a.length)[0];
      if (!conference && ieeeConference) {
        conference = proceedings || journal;
        journal = '';
      }
      if (!journal && ieeeJournal) {
        journal = text(document.querySelector('a[href*="/xpl/RecentIssue.jsp"], a[href*="/xpl/mostRecentIssue.jsp"]'));
      }
    }
    const acmArticle = host === 'dl.acm.org' && /^\/doi\/(?:abs\/|full\/|epdf\/|pdf\/)?10\./.test(location.pathname);
    if (acmArticle) {
      const parentDoi = location.pathname.match(/(10\.\d+\/[a-z\d_-]+)\.[a-z\d_-]+\/?$/i)?.[1];
      const proceedingsLink = parentDoi && [...document.querySelectorAll('a[href*="/doi/proceedings/"]')]
        .find((link) => pathnameOf(link.href) === '/doi/proceedings/' + parentDoi);
      const proceedings = (proceedingsLink && text(proceedingsLink).match(/\bProceedings\s+of\b.+/i)?.[0]) ||
        document.title.split(/\s*\|\s*/).slice(1).find((entry) => /^proceedings\s+of\b/i.test(entry));
      if (proceedings) {
        conference = proceedings.trim();
        journal = '';
      }
    }
    const tandfArticle = /(?:^|\.)tandfonline\.com$/.test(host) && /^\/doi\/(?:abs\/|full\/)?10\./.test(location.pathname);
    if (tandfArticle) {
      const journalLink = [...document.querySelectorAll('a[href*="/journals/"]')]
        .find((link) => /^\/journals\/[^/]+\/?$/.test(pathnameOf(link.href)) && /[\p{L}]{3}/u.test(text(link)));
      if (journalLink) journal = text(journalLink).replace(/[\uE000-\uF8FF]+/g, '').trim();
    }
    const cnkiHost = /(?:^|\.)cnki\.net$/.test(host);
    const cnkiArticle = cnkiHost && (
      /\/kcms2?\/article\/abstract/i.test(location.pathname) ||
      /\/portal\/journal\/portal\/client\/paper\//i.test(location.pathname) ||
      Boolean(document.querySelector('.paperDetail .paperDetail_tt, .wx-tit h1'))
    );
    if (!journal && !conference && cnkiArticle) {
      journal = text(document.querySelector('.top-tip a[href*="Navi"], .top-tip a[href*="journal"], .wx-tit .source a'));
      if (!journal && /\/portal\/journal\/portal\/client\/paper\//.test(location.pathname)) {
        journal = text(document.querySelector('h1.journaltitle'));
      }
    }
    const siteDetail = acmArticle || tandfArticle ||
      (host === 'ieeexplore.ieee.org' && /\/document\/\d+/.test(location.pathname)) || cnkiArticle;
    if (!title && !siteDetail) return { records: [] };

    const track = [conference, meta('citation_conference'), meta('citation_conference_proceedings'),
      meta('citation_section'), meta('citation_article_type'), meta('citation_book_title'),
      text(document.querySelector('.article-type, .article-header__type, [data-testid="article-type"]'))].join(' ');
    const records = [];
    if (journal || (!conference && issns.length)) records.push({ venue: journal, type: 'journal', issns });
    if (conference) records.push({ venue: conference, type: 'conference', track });
    return { records, title };
  }

  function article() {
    const { records, title } = articleMetadata();
    const mainTitle = document.querySelector('.paperDetail .paperDetail_tt, .wx-tit h1, h1.document-title');
    const headings = [...document.querySelectorAll('h1:not(.journaltitle)')];
    const matchingTitle = title && headings.find((candidate) =>
      ScholarRanks.normalize(text(candidate)) === ScholarRanks.normalize(title));
    const heading = mainTitle || matchingTitle || document.querySelector('main h1:not(.journaltitle), article h1') || headings[0];
    if (!heading || !records.length) return 0;
    const seen = new Set();
    const labels = records.flatMap(resolveLabels).filter((entry) => {
      if (seen.has(entry.id)) return false;
      seen.add(entry.id);
      return true;
    });
    render(heading, labels, 'article');
    return labels.length;
  }

  function scan() {
    for (const [anchor, { node }] of venues) {
      if (!anchor.isConnected || !node.isConnected) {
        node.remove();
        venues.delete(anchor);
      }
    }
    if (host.startsWith('scholar.google.')) {
      scholarResults();
      scholarProfiles();
    } else if (host.startsWith('dblp.')) dblpResults();
    else if (/(?:^|\.)cnki\.net$/.test(host)) cnkiResults();
    else publisherResults();
    return { count: article(), inline: document.querySelectorAll('[data-scholar-ranks]').length };
  }

  function applyJif(snapshot = ScholarJifSnapshot) {
    const next = ScholarJif.pickSnapshot(snapshot, ScholarJifSnapshot);
    if (ScholarJif.sameSnapshot(next, activeJif)) return false;
    activeJif = next;
    resolveJif = ScholarRanks.createResolver({ jif: ScholarJif.toDataset(activeJif) });
    scan();
    return true;
  }

  function isIgnoredNode(node) {
    if (node?.nodeType === 1) {
      if (node.hasAttribute?.('data-scholar-ranks') || node.closest?.('[data-scholar-ranks]')) return true;
      if (['SCRIPT', 'STYLE', 'LINK', 'NOSCRIPT', 'META'].includes(node.tagName)) return true;
    }
    return false;
  }

  function isRelevantMutation(change) {
    if (change.target?.nodeType === 1 && change.target.closest?.('[data-scholar-ranks]')) return false;
    if (change.type === 'characterData') {
      return !change.target?.parentElement?.closest?.('[data-scholar-ranks]');
    }
    return [...(change.addedNodes || []), ...(change.removedNodes || [])].some((node) => !isIgnoredNode(node));
  }

  globalThis.ScholarRankPage = { scan, resolveLabels, applyJif };
  chrome.storage.local.get(ScholarJif.storageKey).then((saved) => {
    if (saved?.[ScholarJif.storageKey]) applyJif(saved[ScholarJif.storageKey]);
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[ScholarJif.storageKey]) applyJif(changes[ScholarJif.storageKey].newValue);
  });
  scan();

  let pending;
  const startObserver = () => {
    if (!document.body || typeof MutationObserver !== 'function') return;
    new MutationObserver((changes) => {
      if (!changes.some(isRelevantMutation)) return;
      clearTimeout(pending);
      pending = setTimeout(scan, 180);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  };
  if (document.body) startObserver();
  else document.addEventListener?.('DOMContentLoaded', startObserver, { once: true });
})();
