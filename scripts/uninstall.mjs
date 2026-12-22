import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { syncOnce } from '../sidecars/pinned-env-filter/main.mjs';

const PLUGIN_ID = 'antigravity-pinned-env-filter';
const geminiConfigDir = join(homedir(), '.gemini', 'config');
const targetDir = join(geminiConfigDir, 'plugins', PLUGIN_ID);
const configPath = join(geminiConfigDir, 'config.json');

try {
  await syncOnce(`(() => {
    if (window.__agyPinnedEnvFilter && typeof window.__agyPinnedEnvFilter.dispose === 'function') {
      window.__agyPinnedEnvFilter.dispose();
    }
    return { disposed: true };
  })()`);
} catch {
  // Ignore if Antigravity is not running or debug port is unavailable.
}

if (existsSync(targetDir)) {
  rmSync(targetDir, { recursive: true, force: true });
  console.log(`Removed ${targetDir}`);
} else {
  console.log(`Plugin directory not found: ${targetDir}`);
}

if (existsSync(configPath)) {
  try {
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    if (config?.plugins && Object.prototype.hasOwnProperty.call(config.plugins, PLUGIN_ID)) {
      delete config.plugins[PLUGIN_ID];
      writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
      console.log(`Removed ${PLUGIN_ID} from ${configPath}`);
    }
  } catch (err) {
    console.error(`Failed to update ${configPath}: ${err.message}`);
    process.exit(1);
  }
}

console.log(`Uninstalled ${PLUGIN_ID}.`);
