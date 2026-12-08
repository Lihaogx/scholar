(function () {
  'use strict';

  const githubTree = 'https://api.github.com/repos/hitfyd/ShowJCR/git/trees/master?recursive=1';
  const githubRaw = 'https://raw.githubusercontent.com/hitfyd/ShowJCR/master/';
  const correctionIndex = 'https://journalcitationreports.zendesk.com/api/v2/help_center/en-gb/sections/28349818509969/articles.json';
  const mirror = 'https://github.com/hitfyd/ShowJCR#数据来源';
  const storageKey = 'jifSnapshot';

  function csvRows(source) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < source.length; i++) {
      const char = source[i];
      if (char === '"') {
        if (quoted && source[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (!quoted && (char === ',' || char === '\n')) {
        row.push(field);
        field = '';
        if (char === '\n') {
          if (row.some(Boolean)) rows.push(row);
          row = [];
        }
      } else if (char !== '\r') {
        field += char;
      }
    }
    if (quoted) throw new Error('JCR CSV has an unclosed field');
    if (row.length || field) rows.push([...row, field]);
    return rows;
  }

  function displayFactor(raw) {
    const value = String(raw || '').trim();
    if (value === '<0.1') return value;
    return /^\d+(?:\.\d+)?$/.test(value) ? Number(value).toFixed(1) : '';
  }

  function toPlainText(cell) {
    const entities = { amp: '&', nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'" };
    return cell
      .replace(/<\/?(?:p|div|br|li|tr|h[1-6])\b[^>]*>/gi, ' ')
      .replace(/<[^>]*>/g, '')
      .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, key) => {
        if (key[0] !== '#') return entities[key.toLowerCase()] ?? entity;
        const number = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
        return number <= 0x10FFFF ? String.fromCodePoint(number) : entity;
      })
      .replace(/\s+/g, ' ')
      .trim();
  }

  function titleKey(value) {
    return value.normalize('NFKC').toUpperCase().replace(/&/g, ' AND ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  function parseCorrections(article) {
    const corrected = new Map();
    for (const table of (article?.body || '').matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
      const rows = [...table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
        .map((row) => [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)]
          .map((cell) => toPlainText(cell[1])));
      const [header = [], ...entries] = rows;
      const title = header.findIndex((value) => /^Full Title$/i.test(value));
      const factor = header.findIndex((value) => /^Reload JIF$/i.test(value));
      if (title < 0 || factor < 0) continue;
      for (const row of entries) {
        const value = displayFactor(row[factor]);
        if (row[title] && value) corrected.set(titleKey(row[title]), value);
      }
    }
    return corrected;
  }

  function latestFile(tree) {
    return (tree || []).flatMap((entry) => {
      const match = entry.path?.match(/^中科院分区表及JCR原始数据文件\/JCR(20\d{2})-UTF8\.csv$/);
      return match && /^[\da-f]{40}$/.test(entry.sha) ? [{ year: Number(match[1]), path: entry.path, sha: entry.sha }] : [];
    }).sort((a, b) => b.year - a.year)[0];
  }

  function makeSnapshot(csv, file, article) {
    const [header = [], ...sourceRows] = csvRows(csv.replace(/^\uFEFF/, ''));
    const columns = ['Journal', 'ISSN', 'EISSN', 'IF(' + file.year + ')'].map((name) => header.indexOf(name));
    if (columns.includes(-1)) throw new Error('Missing JCR CSV columns');
    const corrections = parseCorrections(article);
    const rows = [];
    let correctedCount = 0;
    for (const row of sourceRows) {
      const [name, printIssn, electronicIssn, raw] = columns.map((column) => row[column]?.trim());
      const corrected = name && corrections.get(titleKey(name));
      const value = corrected || displayFactor(raw);
      if (!name || !value) continue;
      const issns = [...new Set([printIssn, electronicIssn].filter((id) => /^\d{4}-\d{3}[\dX]$/i.test(id || '')))];
      rows.push(corrected ? [name, issns, value, true] : [name, issns, value]);
      if (corrected) correctedCount++;
    }
    return {
      year: file.year, sha: file.sha, correctionRevision: article?.updated_at || '',
      correctionSource: /^https:\/\/journalcitationreports\.zendesk\.com\/hc\//.test(article?.html_url)
        ? article.html_url : '',
      correctedCount, rows,
    };
  }

  function versionText(snapshot) {
    return 'JCR ' + (snapshot.year + 1) + ' 版 · ' + snapshot.year + ' 年指标';
  }

  function compareSnapshots(a, b) {
    const validA = Boolean(a?.rows?.length && Number.isFinite(a.year));
    const validB = Boolean(b?.rows?.length && Number.isFinite(b.year));
    if (!validA && !validB) return 0;
    if (!validA) return -1;
    if (!validB) return 1;
    if (a.year !== b.year) return a.year - b.year;
    const revA = String(a.correctionRevision || '');
    const revB = String(b.correctionRevision || '');
    if (revA !== revB) return revA > revB ? 1 : -1;
    const corrA = Number(a.correctedCount || 0);
    const corrB = Number(b.correctedCount || 0);
    if (corrA !== corrB) return corrA - corrB;
    const fetchedA = Number(a.fetchedAt || 0);
    const fetchedB = Number(b.fetchedAt || 0);
    if (fetchedA !== fetchedB) return fetchedA - fetchedB;
    return 0;
  }

  function sameSnapshot(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    return a.year === b.year &&
      (a.sha || '') === (b.sha || '') &&
      (a.correctionRevision || '') === (b.correctionRevision || '') &&
      Number(a.correctedCount || 0) === Number(b.correctedCount || 0) &&
      (a.rows?.length || 0) === (b.rows?.length || 0);
  }

  function pickSnapshot(cached, seed) {
    return compareSnapshots(cached, seed) > 0 ? cached : seed;
  }

  function toDataset(snapshot) {
    return {
      version: versionText(snapshot),
      source: mirror,
      rows: snapshot.rows.map(([name, issns, value, corrected]) => ({
        name, issns, kind: 'journal', label: 'IF ' + value + '（' + snapshot.year + '）',
        source: corrected ? snapshot.correctionSource : mirror,
        detail: corrected ? 'Clarivate 发布的修订值' : 'ShowJCR 整理的 JCR 数据',
      })),
    };
  }

  globalThis.ScholarJif = {
    compareSnapshots, correctionIndex, githubRaw, githubTree, latestFile,
    makeSnapshot, pickSnapshot, sameSnapshot, storageKey, toDataset, toPlainText, versionText,
  };
})();
