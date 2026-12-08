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
  const wordOrdinal = '(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\\s-]+)?(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth|fortieth|fiftieth|sixtieth|seventieth|eightieth|ninetieth';
  const leadingOrdinal = new RegExp(`^(?:\\d+(?:st|nd|rd|th)|${wordOrdinal})\\s+`, 'i');
  const trailingParen = /(?:\s*\(\s*[A-Za-z0-9][A-Za-z0-9\s&'’:/.-]{0,48}\s*\))+\s*$/;
  const publisherPrefix = /^(?:ieee\s*\/\s*cvf|ieee\s*\/\s*acm|acm\s*\/\s*ieee|acm\s+sigsac)\s+/i;

  function scholarProfileVenue(source) {
    const cleaned = String(source || '').normalize('NFKC')
      .replace(/[\p{Bidi_Control}\u200B\uFEFF]/gu, '').trim();
    // Scholar may truncate the numerical citation after the complete publication name.
    const stripped = cleaned
      .replace(/\s+\d+\s*\([^()]*\)\s*[,，]\s*[a-z]{0,6}\d+[a-z]?(?:\s*[-–—:]\s*[a-z]{0,6}\d*[a-z]?)?\s*(?:…|\.{3})$/i, '')
      .replace(/\s+\d+\s*\(\s*\d+(?:\s*[-–]\s*\d+)?\s*(?:…|\.{3})$/, '')
      .replace(/\s+(?!(?:19|20)\d{2}\b)\d+(?:\s*,\s*|\s+)(?:…|\.{3})$/, '')
      .replace(/(?:\s+\d+(?:\s*\([^()]*\))?)?\s*[,，]\s*(?:[a-z]{0,6}\d+[a-z]?)(?:\s*[-–—:]\s*[a-z]{0,6}\d+[a-z]?)?$/i, '')
      .replace(/\s+\d+\s*\(\s*\d+(?:\s*[-–]\s*\d+)?\s*\)$/, '')
      .trim();
    if (stripped !== cleaned) return stripped;
    // Handle volume-only citations such as "Advances in Neural Information Processing Systems 36".
    return stripped.replace(/\s+(?!(?:19|20)\d{2}\b)\d+$/, '').trim();
  }

  function scholarProfileRecord({ source, title, authors, year }) {
    const venue = scholarProfileVenue(source);
    const record = { venue, track: source };
    if (!/(?:…|\.{3})$/.test(venue) || nonMainTrack.test(source)) return record;

    const prefix = normalize(venue);
    if (!prefix) return record;
    const titleKey = normalize(title);
    const firstSegment = normalize(String(authors || '').split(/[;,]/)[0]);
    const firstTokens = firstSegment ? firstSegment.split(' ') : [];
    const publication = (globalThis.ScholarRankPublications || []).find((item) => {
      const expectedAuthor = normalize(item.firstAuthor);
      return item.year === year &&
        Boolean(expectedAuthor) &&
        (firstSegment === expectedAuthor || firstTokens.at(-1) === expectedAuthor) &&
        normalize(item.title) === titleKey &&
        normalize(item.venue).startsWith(prefix);
    });
    return publication ? {
      ...record, venue: publication.venue, type: 'conference', doi: publication.doi,
    } : record;
  }

  function stripConferenceLead(input) {
    let value = input.trim();
    let prev;
    do {
      prev = value;
      value = value
        .replace(/^\s*(?:in\s+)?proceedings\s+(?:of\s+)?(?:the\s+)?/i, '')
        .replace(/^(?:19|20)\d{2}\s+(?:on\s+)?/i, '')
        .replace(/^the\s+/i, '')
        .replace(leadingOrdinal, '')
        .replace(/^(?:annual|biennial)\s+/i, '')
        .trim();
    } while (value !== prev);
    return value;
  }

  function sourceKeys(value, type) {
    if (!value || /\u2026|\.{3}/.test(value)) return [];
    const bare = value.replace(/\s*\(?(?:19|20)\d{2}\)?\s*$/, '').trim();
    const keys = [value, bare];
    if (type !== 'journal') {
      const noParen = bare
        .replace(trailingParen, '')
        .replace(/\s*\(?(?:19|20)\d{2}\)?\s*$/, '')
        .trim();
      const conference = stripConferenceLead(noParen);
      keys.push(noParen, conference);

      const midYear = conference.replace(/\s+(?:19|20)\d{2}(?=\s+(?:conference|symposium|workshop|meeting)\b)/i, '');
      if (midYear !== conference) keys.push(midYear);

      const pubMatch = conference.match(publisherPrefix);
      if (pubMatch) {
        const prefix = pubMatch[0].trim();
        const rest = stripConferenceLead(conference.slice(pubMatch[0].length));
        if (rest) {
          keys.push(prefix + ' ' + rest, rest);
          if (/^acm\s+sigsac$/i.test(prefix)) keys.push('ACM ' + rest);
        }
      }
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

  function formatCasDetail(dataset, field, top, subData) {
    let subText = '';
    if (typeof subData === 'string') {
      subText = subData;
    } else if (Array.isArray(subData) && subData.length) {
      const parts = [];
      for (let i = 0; i < subData.length; i += 3) {
        const [subName, total] = dataset.subs[subData[i]];
        parts.push(subName + ' ' + subData[i + 1] + ' [' + subData[i + 2] + '/' + total + ']');
      }
      subText = parts.join('；');
    }
    return '大类：' + field + (top ? ' · Top 期刊' : '') + (subText ? ' · 小类：' + subText : '');
  }

  function inflateRow(dataset, raw, lazyDetail = false) {
    if (!Array.isArray(raw)) return raw;
    const fmt = dataset.format;
    if (fmt === 'ccf') {
      const kind = raw[0] === 1 ? 'conference' : 'journal';
      const row = {
        kind,
        name: raw[1],
        label: 'CCF ' + raw[2],
        field: dataset.fields[raw[3]],
        aliases: raw[5] || [],
      };
      if (raw[4]) row.slug = raw[4];
      if (raw[6]) row.issns = raw[6];
      else if (kind === 'journal') row.issns = [];
      return row;
    }
    if (fmt === 'cas') {
      const field = dataset.fields[raw[2]];
      const top = Boolean(raw[3]);
      const row = {
        kind: 'journal',
        name: raw[0],
        label: '中科院 ' + raw[1] + ' 区',
        field,
        top,
        issns: raw[4],
        aliases: raw[6] || [],
      };
      if (lazyDetail) row._sub = raw[5];
      else row.detail = formatCasDetail(dataset, field, top, raw[5]);
      return row;
    }
    if (fmt === 'detail') {
      return { kind: 'journal', name: raw[0], detail: dataset.details[raw[1]] };
    }
    if (fmt === 'cscd') {
      return {
        kind: 'journal',
        name: raw[0],
        issns: Array.isArray(raw[1]) ? raw[1] : (raw[1] ? [raw[1]] : []),
        label: dataset.labels[raw[2]],
      };
    }
    return raw;
  }

  function rowDetail(dataset, row) {
    if (row.detail !== undefined) return row.detail;
    if (dataset.format === 'cas' && row._sub !== undefined) {
      return formatCasDetail(dataset, row.field, row.top, row._sub);
    }
    return dataset.detail;
  }

  function workshopPatternsFor(row) {
    if (row.kind !== 'conference') return null;
    const titles = [row.name, ...(row.aliases || [])];
    if (!titles.some((title) => nonMainTrack.test(title))) return null;
    const patterns = new Set();
    for (const title of titles) {
      if (!nonMainTrack.test(title)) continue;
      for (const candidate of [title, ...sourceKeys(title, 'conference')]) {
        const norm = normalize(candidate);
        if (norm && nonMainTrack.test(norm)) {
          patterns.add(norm);
          const withoutThe = norm.replace(/\bthe\b/g, ' ').replace(/\s+/g, ' ').trim();
          if (withoutThe && nonMainTrack.test(withoutThe)) patterns.add(withoutThe);
        }
      }
    }
    return [...patterns].sort((a, b) => b.length - a.length);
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
      for (const raw of dataset.rows) {
        const row = inflateRow(dataset, raw, true);
        const workshopPatterns = workshopPatternsFor(row);
        if (workshopPatterns) row._workshopPatterns = workshopPatterns;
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
          if (row._workshopPatterns) {
            let trackContext = track;
            for (const pattern of row._workshopPatterns) {
              if (trackContext.includes(pattern)) {
                trackContext = trackContext.split(pattern).join(' ');
              }
            }
            return !nonMainTrack.test(trackContext);
          }
          return !nonMainTrack.test(track);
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
          detail: rowDetail(dataset, row), field: row.field, top: row.top,
          issns: row.issns, doi: record.doi,
        });
      }
      return labels;
    };
  }

  globalThis.ScholarRanks = {
    createResolver, displayText, inflateRow, normalize, nonMainTrack, scholarProfileVenue, scholarProfileRecord,
  };
})();
