import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.join(__dirname, '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { name: string; productName: string; desktopName?: string };
const builder = readFileSync(path.join(root, 'electron-builder.yml'), 'utf8');

// On Wayland the dock finds a window's launcher by the app id Electron takes from desktopName, or
// from the lowercased productName without it. The .deb installs its launcher as <name>.desktop.
test('the Wayland app id names the launcher the Linux packages install', () => {
  assert.equal(pkg.desktopName, `${pkg.name}.desktop`);
});

// On X11 the dock matches the window class, which is the storage name main.ts sets.
test('the launcher names the window class the app sets', () => {
  const storageName = /storageName = '([^']+)'/.exec(readFileSync(path.join(root, 'electron/storage-identity.ts'), 'utf8'))?.[1];
  assert.equal(/StartupWMClass: (\S+)/.exec(builder)?.[1], storageName);
});
