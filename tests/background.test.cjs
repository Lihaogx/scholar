const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

require('../jif.js');
require('../data/jif.js');

const backgroundCode = fs.readFileSync(path.join(__dirname, '../background.js'), 'utf8');

function createBackgroundEnv({ initialStorage = {}, seed = ScholarJifSnapshot, fetchImpl, nowFn = () => Date.now() }) {
  const store = { ...initialStorage };
  const listeners = { installed: [], startup: [], alarm: [], message: [] };
  const alarms = new Map();
  let getHook = null;

  const chrome = {
    storage: {
      local: {
        async get(keys) {
          if (getHook) await getHook();
          const list = Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const key of list) if (key in store) out[key] = store[key];
          return out;
        },
        async set(entries) {
          Object.assign(store, entries);
        },
      },
    },
    alarms: {
      async get(name) { return alarms.get(name); },
      async create(name, info) { alarms.set(name, { name, ...info }); },
      onAlarm: { addListener: (fn) => listeners.alarm.push(fn) },
    },
    runtime: {
      getURL: (p) => 'chrome-extension://test-id/' + p,
      onInstalled: { addListener: (fn) => listeners.installed.push(fn) },
      onStartup: { addListener: (fn) => listeners.startup.push(fn) },
      onMessage: { addListener: (fn) => listeners.message.push(fn) },
    },
  };

  class FakeDate extends Date {
    static now() { return nowFn(); }
  }

  const context = {
    URL,
    AbortSignal,
    Date: FakeDate,
    chrome,
    ScholarJif,
    ScholarJifSnapshot: seed,
    fetch: fetchImpl || (async () => { throw new Error('network down'); }),
  };
  context.globalThis = context;
  vm.runInNewContext(backgroundCode, context);

  return {
    bg: context.ScholarBackground,
    store,
    listeners,
    setGetHook(fn) { getHook = fn; },
    sendMessage(message, senderUrl) {
      return new Promise((resolve) => {
        for (const fn of listeners.message) {
          const handled = fn(message, { url: senderUrl }, resolve);
          if (handled) return;
        }
        resolve(undefined);
      });
    },
  };
}

test('failed check records error reason and retries after 1-hour backoff instead of 30 days', async () => {
  let clock = 1_700_000_000_000;
  let fetchCalls = 0;
  let shouldFail = true;

  const env = createBackgroundEnv({
    nowFn: () => clock,
    fetchImpl: async (url) => {
      fetchCalls++;
      if (shouldFail) throw new Error('GitHub unreachable');
      if (url === ScholarJif.githubTree) {
        return {
          ok: true,
          async json() {
            return {
              truncated: false,
              tree: [{
                path: '中科院分区表及JCR原始数据文件/JCR2025-UTF8.csv',
                sha: ScholarJifSnapshot.sha,
              }],
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            articles: [{
              title: '2026',
              updated_at: ScholarJifSnapshot.correctionRevision,
            }],
          };
        },
      };
    },
  });

  // First check fails -> records error message and ok: false.
  const first = await env.bg.check(false);
  assert.equal(first.ok, false);
  assert.match(first.error, /GitHub unreachable/);
  assert.equal(env.store.jifCheck.ok, false);
  const callsAfterFail = fetchCalls;

  // 30 minutes later (< 1h retryInterval) -> suppressed, returns cached failure without fetching.
  clock += 30 * 60 * 1000;
  const withinBackoff = await env.bg.check(false);
  assert.equal(withinBackoff.ok, false);
  assert.equal(fetchCalls, callsAfterFail);

  // 61 minutes after initial failure (< 30 days, > 1 hour) -> retries and succeeds!
  shouldFail = false;
  clock += 31 * 60 * 1000;
  const retried = await env.bg.check(false);
  assert.equal(retried.ok, true);
  assert.equal(retried.updated, false);
  assert.ok(fetchCalls > callsAfterFail);

  // 2 hours after a SUCCESSFUL check (< 30 days) -> suppressed by 30-day checkInterval.
  const callsAfterSuccess = fetchCalls;
  clock += 2 * 60 * 60 * 1000;
  const afterSuccess = await env.bg.check(false);
  assert.equal(afterSuccess.ok, true);
  assert.equal(fetchCalls, callsAfterSuccess);
});

test('bundled seed with newer correctionRevision overrides stale cached snapshot for the same year', async () => {
  const staleCached = {
    ...ScholarJifSnapshot,
    year: 2025,
    correctionRevision: '2025-07-01T00:00:00Z',
    correctedCount: 100,
    rows: [['Journal A', ['0000-0001'], '1.0']],
  };
  const newerSeed = {
    ...ScholarJifSnapshot,
    year: 2025,
    correctionRevision: '2026-10-14T00:00:00Z',
    correctedCount: 336,
    rows: [['Journal A', ['0000-0001'], '2.0']],
  };

  const env = createBackgroundEnv({
    seed: newerSeed,
    initialStorage: { [ScholarJif.storageKey]: staleCached },
  });

  const status = await env.bg.getStatus();
  assert.equal(status.revision, '2026-10-14T00:00:00Z');
  assert.equal(status.year, 2025);

  // Also test popup message handler & origin guard.
  const fromPopup = await env.sendMessage({ type: 'getStatus' }, 'chrome-extension://test-id/popup.html');
  assert.equal(fromPopup.ok, true);
  assert.equal(fromPopup.revision, '2026-10-14T00:00:00Z');
  const fromOther = await env.sendMessage({ type: 'getStatus' }, 'https://evil.example/popup.html');
  assert.equal(fromOther, undefined);
});

test('in-flight check(false) does not swallow manual check(true)', async () => {
  let clock = 1_700_000_000_000;
  let fetchCalls = 0;
  let releaseFirstGet;
  let firstGetGate = new Promise((resolve) => { releaseFirstGet = resolve; });

  const env = createBackgroundEnv({
    nowFn: () => clock,
    initialStorage: {
      // Recent successful check so check(false) will return early without fetching!
      jifCheck: { ok: true, at: clock - 1000, year: 2025, updated: false },
    },
    fetchImpl: async (url) => {
      fetchCalls++;
      if (url === ScholarJif.githubTree) {
        return {
          ok: true,
          async json() {
            return {
              truncated: false,
              tree: [{
                path: '中科院分区表及JCR原始数据文件/JCR2025-UTF8.csv',
                sha: ScholarJifSnapshot.sha,
              }],
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            articles: [{
              title: '2026',
              updated_at: ScholarJifSnapshot.correctionRevision,
            }],
          };
        },
      };
    },
  });

  let gatedOnce = false;
  env.setGetHook(async () => {
    if (!gatedOnce) {
      gatedOnce = true;
      await firstGetGate;
    }
  });

  // Start non-forced check(false) which pauses on storage.get.
  const backgroundPromise = env.bg.check(false);
  // While check(false) is still in-flight, user clicks manual update -> check(true)!
  const manualPromise = env.bg.check(true);

  // Release the first check(false) -> it returns early from cooldown (0 fetches).
  releaseFirstGet();
  const bgResult = await backgroundPromise;
  const manualResult = await manualPromise;

  assert.equal(bgResult.at, clock - 1000, 'check(false) returned cached status');
  assert.equal(manualResult.ok, true);
  assert.equal(manualResult.at, clock, 'check(true) ran a fresh forced check instead of being swallowed');
  assert.equal(fetchCalls, 2, 'check(true) performed both upstream fetches');
});
