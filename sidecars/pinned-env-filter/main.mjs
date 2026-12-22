import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_VERSION = '1.0.0';
const ONCE_MODE = process.argv.includes('--once');
const DISPOSE_MODE = process.argv.includes('--dispose');
const POLL_MS = 3000;

export function getDevToolsPortFile() {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
    return join(appData, 'Antigravity', 'DevToolsActivePort');
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort');
  }
  const configHome = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(configHome, 'Antigravity', 'DevToolsActivePort');
}

export function readDebugPort() {
  const file = getDevToolsPortFile();
  if (!existsSync(file)) return null;
  try {
    const firstLine = readFileSync(file, 'utf8').trim().split(/\r?\n/)[0];
    const port = Number(firstLine);
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : null;
  } catch {
    return null;
  }
}

const DISPOSE_CLIENT_SOURCE = `(() => {
  let disposed = false;
  for (const key of ['__agyPinnedEnvFilter', '__ptmodPinnedEnvFilter']) {
    if (window[key] && typeof window[key].dispose === 'function') {
      try { window[key].dispose(); disposed = true; } catch {}
    }
  }
  return { disposed };
})()`;

const INJECTED_CLIENT_SOURCE = `(() => {
  const VERSION = ${JSON.stringify(PLUGIN_VERSION)};
  const STYLE_ID = 'agy-pinned-env-filter-style';
  const HIDDEN_ATTR = 'data-agy-pinned-env-hidden';

  // Clean up any legacy instance if present.
  if (window.__ptmodPinnedEnvFilter && typeof window.__ptmodPinnedEnvFilter.dispose === 'function') {
    try { window.__ptmodPinnedEnvFilter.dispose(); } catch {}
  }

  if (window.__agyPinnedEnvFilter && window.__agyPinnedEnvFilter.version === VERSION) {
    return window.__agyPinnedEnvFilter.apply();
  }
  if (window.__agyPinnedEnvFilter && typeof window.__agyPinnedEnvFilter.dispose === 'function') {
    try { window.__agyPinnedEnvFilter.dispose(); } catch {}
  }

  let styleEl = document.getElementById(STYLE_ID);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = STYLE_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = [
    '[data-testid="conversation-row-sidebar"][data-pinned="true"][' + HIDDEN_ATTR + '="true"] { display: none !important; }',
    'div:has(> div > div > [data-testid="conversation-row-sidebar"][data-pinned="true"][' + HIDDEN_ATTR + '="true"]) { display: none !important; }'
  ].join('\\n');

  let cachedStorageService = null;
  let unsubscribeStorage = null;
  let rafId = 0;

  function findStorageService() {
    if (cachedStorageService && !cachedStorageService.disposed) return cachedStorageService;
    const rootEl = document.getElementById('root') || document.body?.firstElementChild;
    if (!rootEl) return null;
    const fk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'));
    if (!fk) return null;
    let root = rootEl[fk];
    if (root && root.current) root = root.current;
    if (!root) return null;

    const queue = [root];
    let visited = 0;
    while (queue.length && visited < 600) {
      const f = queue.shift();
      visited++;
      const val = f?.memoizedProps?.value;
      if (val?.core?.storageService && typeof val.core.storageService.get === 'function') {
        cachedStorageService = val.core.storageService;
        if (typeof cachedStorageService.onDidChange === 'function' && !unsubscribeStorage) {
          try {
            const sub = cachedStorageService.onDidChange((ev) => {
              const key = typeof ev === 'string' ? ev : ev?.key;
              if (!key || key === 'projectsFilterBy') scheduleApply();
            });
            unsubscribeStorage = typeof sub === 'function'
              ? sub
              : (sub && typeof sub.dispose === 'function' ? () => sub.dispose() : null);
          } catch {}
        }
        return cachedStorageService;
      }
      if (f.child) queue.push(f.child);
      if (f.sibling) queue.push(f.sibling);
    }
    return null;
  }

  function getActiveEnvFilters() {
    const ss = findStorageService();
    if (!ss) return null;
    let raw;
    try { raw = ss.get('projectsFilterBy'); } catch { return null; }
    if (!raw) return [];
    let parsed = raw;
    if (typeof raw === 'string') {
      try { parsed = JSON.parse(raw); } catch { return []; }
    }
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(item => typeof item === 'string' && item.startsWith('env:'))
      .map(item => item.slice(4));
  }

  function classifyPinnedRow(row) {
    const cascadeId = String(row.getAttribute('data-cascade-id') || '');
    const subtext = String(row.getAttribute('data-subtext') || '').trim();
    const rcMatch = /^rc~([^~]+)~/.exec(cascadeId);
    if (rcMatch) {
      return { kind: 'remote-machine', instanceId: rcMatch[1], subtext };
    }
    if (cascadeId.startsWith('cloud~') || /^remote$/i.test(subtext)) {
      return { kind: 'cloud', instanceId: 'cloud', subtext };
    }
    return { kind: 'local', instanceId: 'local', subtext };
  }

  function matchesEnvFilters(info, envFilters) {
    if (!envFilters || envFilters.length === 0) return true;
    for (const rawTarget of envFilters) {
      const target = String(rawTarget || '').trim();
      if (!target || target === 'all') return true;
      if (target === 'local') {
        if (info.kind === 'local') return true;
        continue;
      }
      if (target === 'cloud' || target === 'remote') {
        if (info.kind === 'cloud') return true;
        continue;
      }
      if (info.kind === 'remote-machine') {
        const normalizedTarget = target.replace(/^rc~/, '');
        if (info.instanceId === target || info.instanceId === normalizedTarget) return true;
        if (info.subtext && info.subtext.toLowerCase() === normalizedTarget.toLowerCase()) return true;
      }
    }
    return false;
  }

  function apply() {
    const envFilters = getActiveEnvFilters();
    const rows = document.querySelectorAll('[data-testid="conversation-row-sidebar"][data-pinned="true"]');
    let total = 0;
    let hidden = 0;
    for (const row of rows) {
      total++;
      const shouldShow = envFilters === null ? true : matchesEnvFilters(classifyPinnedRow(row), envFilters);
      if (shouldShow) {
        if (row.hasAttribute(HIDDEN_ATTR)) row.removeAttribute(HIDDEN_ATTR);
      } else {
        hidden++;
        if (row.getAttribute(HIDDEN_ATTR) !== 'true') row.setAttribute(HIDDEN_ATTR, 'true');
      }
    }
    return { version: VERSION, envFilters, total, hidden, visible: total - hidden };
  }

  function scheduleApply() {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      apply();
    });
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'attributes' && m.attributeName === HIDDEN_ATTR) continue;
      scheduleApply();
      return;
    }
  });
  if (document.body) {
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-pinned', 'data-cascade-id', 'data-subtext']
    });
  }

  const timer = setInterval(() => {
    findStorageService();
    apply();
  }, 1500);

  function dispose() {
    clearInterval(timer);
    if (rafId) cancelAnimationFrame(rafId);
    observer.disconnect();
    if (unsubscribeStorage) {
      try { unsubscribeStorage(); } catch {}
      unsubscribeStorage = null;
    }
    for (const row of document.querySelectorAll('[' + HIDDEN_ATTR + ']')) {
      row.removeAttribute(HIDDEN_ATTR);
    }
    const st = document.getElementById(STYLE_ID);
    if (st) st.remove();
    delete window.__agyPinnedEnvFilter;
  }

  window.__agyPinnedEnvFilter = { version: VERSION, apply, dispose };
  return apply();
})()`;

async function cdpEvaluate(wsUrl, expression) {
  return await new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timeout = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error('CDP evaluate timeout'));
    }, 8000);

    ws.onopen = () => {
      ws.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression, returnByValue: true }
      }));
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.id !== 1) return;
        clearTimeout(timeout);
        ws.close();
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else if (msg.result?.exceptionDetails) reject(new Error(JSON.stringify(msg.result.exceptionDetails)));
        else resolve(msg.result?.result?.value);
      } catch (err) {
        clearTimeout(timeout);
        ws.close();
        reject(err);
      }
    };
    ws.onerror = (err) => {
      clearTimeout(timeout);
      reject(err instanceof Error ? err : new Error('WebSocket error'));
    };
  });
}

export async function syncOnce(expression = INJECTED_CLIENT_SOURCE) {
  const port = readDebugPort();
  if (!port) return { ok: false, reason: 'no-debug-port' };

  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) return { ok: false, reason: `http-${res.status}` };
  const targets = await res.json();
  const pages = targets.filter(t =>
    t && t.type === 'page' && t.webSocketDebuggerUrl &&
    /^https?:\/\/(127\.0\.0\.1|localhost):/i.test(String(t.url || ''))
  );

  const results = [];
  for (const p of pages) {
    try {
      const value = await cdpEvaluate(p.webSocketDebuggerUrl, expression);
      results.push({ title: p.title, ...value });
    } catch (err) {
      results.push({ title: p.title, error: err.message });
    }
  }
  return { ok: true, port, pages: results };
}

const isEntrypoint = Boolean(process.argv[1]) && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  if (DISPOSE_MODE) {
    const out = await syncOnce(DISPOSE_CLIENT_SOURCE);
    console.log(JSON.stringify(out, null, 2));
    process.exit(0);
  }

  if (ONCE_MODE) {
    const out = await syncOnce();
    console.log(JSON.stringify(out, null, 2));
    process.exit(out.ok ? 0 : 1);
  }

  let stopped = false;
  const stop = () => { stopped = true; process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  async function loop() {
    while (!stopped) {
      try {
        await syncOnce();
      } catch {
        // Antigravity may be restarting; retry on next tick.
      }
      await new Promise(r => setTimeout(r, POLL_MS));
    }
  }

  void loop();
}
