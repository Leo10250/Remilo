import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../tools.mjs';
import { readJson } from './files.mjs';

export function dependencyChecks(workspace = root, platform = process.platform) {
  const manifest = readJson(join(workspace, 'package.json'));
  const lock = readJson(join(workspace, 'package-lock.json'));
  const names = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).sort();
  const remedy = 'Run npm ci with the pinned Node version to restore the locked installation.';
  const checks = names.map((name) => {
    const expected = lock.packages?.[`node_modules/${name}`]?.version;
    let version;
    try {
      version = JSON.parse(
        readFileSync(join(workspace, 'node_modules', name, 'package.json'), 'utf8'),
      ).version;
    } catch (error) {
      version = error.code === 'ENOENT' ? 'missing' : 'unreadable';
    }
    return {
      id: `dependency-${name}`,
      status: expected && version === expected ? 'ok' : 'error',
      detail: `${name}: ${version ?? 'unknown version'} (locked: ${expected ?? 'missing'})`,
      remedy,
    };
  });
  const command = platform === 'win32' ? 'expo.cmd' : 'expo';
  const shim = join(workspace, 'node_modules', '.bin', command);
  let usable = false;
  try {
    accessSync(shim, platform === 'win32' ? constants.R_OK : constants.X_OK);
    usable = statSync(shim).isFile();
  } catch {
    // Missing, dangling and inaccessible shims all need a clean installation.
  }
  checks.push({
    id: 'expo-command',
    status: usable ? 'ok' : 'error',
    detail: `Local Expo command ${usable ? 'available' : 'missing or unusable'}: ${shim}`,
    remedy,
  });
  return checks;
}
