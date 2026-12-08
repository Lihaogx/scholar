(function () {
  'use strict';

  function normalize(value = '') {
    return value.normalize('NFKC').toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[’'.]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  const nonMainTrack = /\b(?:workshops?|findings|short[\s-]+papers?|demos?|demonstrations?|technical[\s-]+briefs?|summar(?:y|ies)|companion|doctoral[\s-]+consortium|extended[\s-]+abstracts?|adjunct|late[\s-]+breaking|posters?|cvprw|iccvw|eccvw)(?:\b|(?=20\d{2}))/i;

  function scholarProfileVenue(source) {
    return source.normalize('NFKC').replace(/[\p{Bidi_Control}\u200B\uFEFF]/gu, '').trim()
      // Scholar may truncate the numerical citation after the complete publication name.
      .replace(/\s+\d+\s*\([^()]*\)\s*[,，]\s*[a-z]?\d+(?:\s*[-–—:]\s*[a-z]?\d*)?\s*(?:…|\.{3})$/i, '')
      .replace(/\s+\d+\s*\(\s*\d+(?:\s*[-–]\s*\d+)?\s*(?:…|\.{3})$/, '')
      .replace(/\s+(?!(?:19|20)\d{2}\b)\d+(?:\s*,\s*|\s+)(?:…|\.{3})$/, '')
      .replace(/(?:\s+\d+(?:\s*\([^()]*\))?)?\s*[,，]\s*(?:[a-z]?\d+[a-z]?)(?:\s*[-–—:]\s*[a-z]?\d+[a-z]?)?$/i, '')
      .replace(/\s+\d+\s*\(\s*\d+(?:\s*[-–]\s*\d+)?\s*\)$/, '')
      .trim();
  }

  function scholarProfileRecord({ source, title, authors, year }) {
    const venue = scholarProfileVenue(source);
    const record = { venue, track: source };
    if (!/(?:…|\.{3})$/.test(venue) || nonMainTrack.test(source)) return record;

    const prefix = normalize(venue);
    if (!prefix) return record;
    const titleKey = normalize(title);
    const firstAuthor = normalize(authors.split(',')[0]).split(' ').at(-1);
    const publication = globalThis.ScholarRankPublications.find((item) =>
      item.year === year && normalize(item.firstAuthor) === firstAuthor &&
      normalize(item.title) === titleKey && normalize(item.venue).startsWith(prefix));
    return publication ? {
      ...record, venue: publication.venue, type: 'conference', doi: publication.doi,
    } : record;
  }

  function sourceKeys(value, type) {
    if (!value || /\u2026|\.{3}/.test(value)) return [];
    const bare = value.replace(/\s*\(?(?:19|20)\d{2}\)?\s*$/, '').trim();
    const keys = [value, bare];
    if (type !== 'journal') {
      const conference = bare
        .replace(/^\s*(?:in\s+)?(?:proceedings\s+(?:of\s+)?(?:the\s+)?)?/i, '')
        .replace(/^(?:(?:19|20)\d{2}\s+)?(?:\d+(?:st|nd|rd|th)\s+)?/i, '')
        .replace(/^the\s+/i, '')
        .replace(/^(?:annual|biennial)\s+/i, '')
        .replace(/\s*\(\s*[A-Za-z][A-Za-z&-]{1,15}\s*\)\s*$/, '');
      keys.push(conference);
    }
    return [...new Set(keys.map(normalize).filter(Boolean))];
  }

  function add(index, key, row) {
    if (!key) return;
    const matches = index.get(key) || new Set();
    matches.add(row);
    index.set(key, matches);
  }

  function normalizeIssn(value) {
    return value.replace(/[\s-]/g, '').toUpperCase();
  }

  function displayText(label) {
    const field = label.field ? label.field + ' · ' : '';
    if (label.id === 'cas') return field + label.text + (label.top ? ' TOP' : '');
    if (label.id === 'ccf') return field + label.text +
      (label.kind === 'conference' ? ' 类会议' : ' 类期刊');
    return label.text;
  }

  function createResolver(catalog) {
    const indices = Object.entries(catalog).map(([id, dataset]) => {
      const titles = new Map();
      const issns = new Map();
      for (const row of dataset.rows) {
        for (const title of [row.name, ...(row.aliases || [])]) {
          for (const key of sourceKeys(title, row.kind)) add(titles, key, row);
        }
        for (const issn of row.issns || []) add(issns, normalizeIssn(issn), row);
      }
      return { id, dataset, titles, issns };
    });

    return function resolve(record) {
      const labels = [];
      for (const { id, dataset, titles, issns } of indices) {
        const track = normalize([record.venue, record.track].filter(Boolean).join(' '));
        const eligible = (row) => {
          if (record.type && row.kind !== record.type) return false;
          if (record.slug && row.slug && record.slug !== row.slug) return false;
          if (row.kind !== 'conference') return true;
          // Some standalone venues in the official list have Workshop in their name.
          const independent = nonMainTrack.test(row.name);
          const trackContext = independent ? track.split(normalize(row.name)).join(' ') : track;
          return !nonMainTrack.test(trackContext);
        };
        const identifiers = (record.issns || []).map(normalizeIssn);
        const byIssn = new Set(identifiers.flatMap((issn) => [...(issns.get(issn) || [])]).filter(eligible));
        const byTitle = sourceKeys(record.venue, record.type)
          .map((key) => [...(titles.get(key) || [])].filter(eligible))
          .find((matches) => matches.length > 0) || [];
        if (byIssn.size > 1 || (byIssn.size === 0 && byTitle.length !== 1)) continue;
        const row = byIssn.size ? [...byIssn][0] : byTitle[0];
        if (byIssn.size && byTitle.length && !byTitle.includes(row)) continue;

        // A source with an explicit, conflicting ISSN is a different journal.
        if (!byIssn.size && identifiers.length && row.issns?.length) continue;
        labels.push({
          id, text: row.label || dataset.label, name: row.name, kind: row.kind,
          version: dataset.version, source: row.source || dataset.source,
          detail: row.detail || dataset.detail, field: row.field, top: row.top, doi: record.doi,
        });
      }
      return labels;
    };
  }

  globalThis.ScholarRanks = { createResolver, displayText, normalize, nonMainTrack, scholarProfileVenue, scholarProfileRecord };
})();
