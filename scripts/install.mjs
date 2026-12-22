import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncOnce } from '../sidecars/pinned-env-filter/main.mjs';

const PLUGIN_ID = 'antigravity-pinned-env-filter';
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const geminiConfigDir = join(homedir(), '.gemini', 'config');
const pluginsDir = join(geminiConfigDir, 'plugins');
const targetDir = join(pluginsDir, PLUGIN_ID);
const configPath = join(geminiConfigDir, 'config.json');

const [major] = process.versions.node.split('.').map(Number);
if (major < 22) {
  console.error(`Node.js >= 22 is required (current: ${process.version}).`);
  process.exit(1);
}

mkdirSync(pluginsDir, { recursive: true });
if (existsSync(targetDir)) {
  rmSync(targetDir, { recursive: true, force: true });
}
mkdirSync(join(targetDir, 'sidecars', 'pinned-env-filter'), { recursive: true });

cpSync(join(repoRoot, 'plugin.json'), join(targetDir, 'plugin.json'));
cpSync(join(repoRoot, 'README.md'), join(targetDir, 'README.md'));
cpSync(
  join(repoRoot, 'sidecars', 'pinned-env-filter', 'sidecar.json'),
  join(targetDir, 'sidecars', 'pinned-env-filter', 'sidecar.json')
);
cpSync(
  join(repoRoot, 'sidecars', 'pinned-env-filter', 'main.mjs'),
  join(targetDir, 'sidecars', 'pinned-env-filter', 'main.mjs')
);

let config = {};
if (existsSync(configPath)) {
  try {
    config = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (err) {
    console.error(`Failed to parse ${configPath}: ${err.message}`);
    process.exit(1);
  }
}
if (!config.plugins || typeof config.plugins !== 'object') {
  config.plugins = {};
}
config.plugins[PLUGIN_ID] = {
  ...(config.plugins[PLUGIN_ID] || {}),
  enabled: true
};
writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');

console.log(`Installed ${PLUGIN_ID} to ${targetDir}`);

try {
  const result = await syncOnce();
  if (result.ok) {
    console.log('Applied immediately to running Antigravity window:', JSON.stringify(result.pages));
  } else {
    console.log('Antigravity debug port not detected right now.');
    console.log('Make sure Antigravity is launched with `--remote-debugging-port=0` (or restart Antigravity if already configured).');
  }
} catch {
  console.log('Restart Antigravity to activate the sidecar.');
}
