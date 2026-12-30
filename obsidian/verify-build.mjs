import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('./dist/', import.meta.url));
test('portable desktop plugin with offline editor, no loose code or external assets', () => {
  assert.deepEqual(fs.readdirSync(dir).sort(), ['main.js', 'manifest.json', 'styles.css']);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.isDesktopOnly, true);
  const js = fs.readFileSync(path.join(dir, 'main.js'), 'utf8');
  assert.match(js, /require\(["']obsidian["']\)/);
  assert.match(js, /canvas-viewport/);
  assert.match(js, /default-src 'none'/);
  assert.doesNotMatch(js, /canvas-ws|https:\/\/canvas\.qzarov|VITE_API_URL|@capacitor\/|socket\.io-client/);
});
