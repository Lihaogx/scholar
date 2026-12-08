importScripts('jif.js', 'data/jif.js');

const alarmName = 'check-jif';
const checkKey = 'jifCheck';
const checkInterval = 30 * 24 * 60 * 60 * 1000;
let pendingCheck;

async function request(url, format) {
  const response = await fetch(url, {
    credentials: 'omit',
    cache: 'no-cache',
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(new URL(url).hostname + ' HTTP ' + response.status);
  return response[format]();
}

async function syncJif(force) {
  const storageKey = ScholarJif.storageKey;
  const saved = await chrome.storage.local.get([storageKey, checkKey]);
  const seed = ScholarJifSnapshot;
  const cached = saved[storageKey];
  const current = cached?.year >= seed.year ? cached : seed;
  const lastCheck = saved[checkKey];
  if (!force && lastCheck && Date.now() - lastCheck.at < checkInterval) return lastCheck;

  let status;
  try {
    const [{ tree, truncated }, { articles }] = await Promise.all([
      request(ScholarJif.githubTree, 'json'),
      request(ScholarJif.correctionIndex, 'json'),
    ]);
    const newest = ScholarJif.latestFile(tree);
    if (truncated || !newest || newest.year < current.year || newest.year > new Date().getFullYear()) {
      throw new Error('No valid current JCR file in the source index');
    }
    if (!Array.isArray(articles)) throw new Error('Clarivate correction index has an unexpected format');
    const correction = articles.find((article) => article.title === String(newest.year + 1));
    if (newest.year === current.year && current.correctionRevision &&
        (!correction?.updated_at || correction.updated_at < current.correctionRevision)) {
      throw new Error('Clarivate correction index is older than the local data');
    }
    const revision = correction?.updated_at || '';
    if (newest.sha === current.sha && revision === current.correctionRevision) {
      status = { ok: true, at: Date.now(), year: current.year, updated: false };
    } else {
      const url = ScholarJif.githubRaw + newest.path.split('/').map(encodeURIComponent).join('/');
      const csv = await request(url, 'text');
      const snapshot = ScholarJif.makeSnapshot(csv, newest, correction);
      if (snapshot.rows.length < 15000 ||
          (snapshot.year === current.year && snapshot.correctedCount < current.correctedCount)) {
        throw new Error('Updated JCR data is incomplete');
      }
      status = { ok: true, at: Date.now(), year: snapshot.year, updated: true };
      await chrome.storage.local.set({ [storageKey]: snapshot, [checkKey]: status });
      return status;
    }
  } catch {
    status = { ok: false, at: Date.now(), year: current.year };
  }
  await chrome.storage.local.set({ [checkKey]: status });
  return status;
}

function check(force = false) {
  if (!pendingCheck) pendingCheck = syncJif(force).finally(() => { pendingCheck = undefined; });
  return pendingCheck;
}

async function startChecks() {
  if (!await chrome.alarms.get(alarmName)) {
    await chrome.alarms.create(alarmName, { periodInMinutes: checkInterval / 60000 });
  }
  await check();
}

chrome.runtime.onInstalled.addListener(() => { void startChecks(); });
chrome.runtime.onStartup.addListener(() => { void startChecks(); });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === alarmName) void check(true);
});
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'updateCatalog' || sender.url !== chrome.runtime.getURL('popup.html')) return false;
  check(true).then(sendResponse, () => sendResponse({ ok: false }));
  return true;
});
