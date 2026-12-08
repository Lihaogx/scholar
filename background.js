if (typeof importScripts === 'function') importScripts('jif.js', 'data/jif.js');

const alarmName = 'check-jif';
const checkKey = 'jifCheck';
const checkInterval = 30 * 24 * 60 * 60 * 1000;
const retryInterval = 60 * 60 * 1000;
let pendingCheck;
let pendingForce = false;
let queuedForce;

async function request(url, format) {
  const response = await fetch(url, {
    credentials: 'omit',
    cache: 'no-cache',
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(new URL(url).hostname + ' HTTP ' + response.status);
  return response[format]();
}

async function getStatus() {
  const storageKey = ScholarJif.storageKey;
  const saved = await chrome.storage.local.get([storageKey, checkKey]);
  const current = ScholarJif.pickSnapshot(saved[storageKey], ScholarJifSnapshot);
  return {
    ok: true,
    year: current.year,
    version: ScholarJif.versionText(current),
    revision: current.correctionRevision || '',
    lastCheck: saved[checkKey] || null,
  };
}

async function syncJif(force) {
  const storageKey = ScholarJif.storageKey;
  const saved = await chrome.storage.local.get([storageKey, checkKey]);
  const seed = ScholarJifSnapshot;
  const cached = saved[storageKey];
  const current = ScholarJif.pickSnapshot(cached, seed);
  const lastCheck = saved[checkKey];
  const cooldown = lastCheck?.ok ? checkInterval : retryInterval;
  if (!force && lastCheck && Date.now() - lastCheck.at < cooldown) return lastCheck;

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
    if (newest.sha === current.sha && revision === (current.correctionRevision || '')) {
      status = {
        ok: true,
        at: Date.now(),
        year: current.year,
        version: ScholarJif.versionText(current),
        updated: false,
      };
    } else {
      const url = ScholarJif.githubRaw + newest.path.split('/').map(encodeURIComponent).join('/');
      const csv = await request(url, 'text');
      const snapshot = { ...ScholarJif.makeSnapshot(csv, newest, correction), fetchedAt: Date.now() };
      if (snapshot.rows.length < 15000 ||
          (snapshot.year === current.year && snapshot.correctedCount < current.correctedCount)) {
        throw new Error('Updated JCR data is incomplete');
      }
      status = {
        ok: true,
        at: Date.now(),
        year: snapshot.year,
        version: ScholarJif.versionText(snapshot),
        updated: true,
      };
      await chrome.storage.local.set({ [storageKey]: snapshot, [checkKey]: status });
      return status;
    }
  } catch (error) {
    status = {
      ok: false,
      at: Date.now(),
      year: current.year,
      version: ScholarJif.versionText(current),
      error: String(error?.message || '检查更新失败').slice(0, 120),
    };
  }
  await chrome.storage.local.set({ [checkKey]: status });
  return status;
}

function check(force = false) {
  if (pendingCheck) {
    if (!force || pendingForce) return pendingCheck;
    if (!queuedForce) {
      queuedForce = pendingCheck.catch(() => {}).then(() => {
        queuedForce = undefined;
        return check(true);
      });
    }
    return queuedForce;
  }
  pendingForce = Boolean(force);
  const run = syncJif(pendingForce).finally(() => {
    if (pendingCheck === run) {
      pendingCheck = undefined;
      pendingForce = false;
    }
  });
  pendingCheck = run;
  return run;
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
  if (sender.url !== chrome.runtime.getURL('popup.html')) return false;
  if (message?.type === 'getStatus') {
    getStatus().then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === 'updateCatalog') {
    check(true).then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  return false;
});

globalThis.ScholarBackground = { check, getStatus, syncJif, checkInterval, retryInterval };
