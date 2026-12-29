import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { installTdweb } from './telegram-install-tdweb.mjs';

async function fixture(t, version, nested) {
  const root = await mkdtemp(join(tmpdir(), 'tdweb-install-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dist = join(root, 'dist');
  const output = join(root, 'output');
  await mkdir(dist);
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'tdweb', version }));
  await writeFile(join(dist, 'tdweb.js'), 'new Worker(webpack.p + "0123456789abcdef.worker.js")');
  const worker = join(dist, '0123456789abcdef.worker.js');
  await writeFile(worker, `
    const options = {readOnly: true}, dbfs = {}, query = {parameters: {}};
    const readOnly = options.readOnly; dbfs.readOnly = readOnly;
    FS.mount(FS.filesystems.IDBFS, {}, root);
    if (!this.readOnly) { /* sync */ }
    query.${nested ? 'parameters.' : ''}database_directory = '/dbfs';
    const wasm = '0123456789abcdef.wasm';
    const chunk = '1.0123456789abcdef.worker.js';
    let file = {}, pid = 1;
    this.saveFile = () => { throw new Error('unexpected write') };
    file = this.saveFile(pid, file);
    console.log('suppressed');
    self.onmessage = () => postMessage(wasm);
  `);
  await writeFile(join(dist, '1.0123456789abcdef.worker.js'), '/* chunk */');
  await writeFile(join(dist, '0123456789abcdef.wasm'), Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
  await writeFile(join(dist, 'private.txt'), 'do not copy');
  return { dist, worker, output };
}

for (const [version, nested] of [['1.8.0', true], ['1.8.73', false]]) {
  test('prepares an isolated worker and its relative assets for ' + version, async t => {
    const { dist, output } = await fixture(t, version, nested);
    await installTdweb(dist, output);
    assert.deepEqual((await readdir(output)).sort(), [
      '0123456789abcdef.wasm', '1.0123456789abcdef.worker.js', 'runtime.worker.js',
    ]);
    const messages = [];
    const context = {
      postMessage: value => messages.push(value),
      console: { log: () => assert.fail('unexpected console output') }, self: {},
    };
    runInNewContext(await readFile(join(output, 'runtime.worker.js'), 'utf8'), context);
    assert.equal(messages[0]['@type'], 'qspaceTdweb');
    assert.equal(messages[0].version, version);
    context.self.onmessage();
    assert.equal(messages[1], '0123456789abcdef.wasm');
  });
}

test('refuses unrecognized versions and changed persistence code before installing', async t => {
  const unknown = await fixture(t, '1.8.99', false);
  await assert.rejects(installTdweb(unknown.dist, unknown.output), /version/i);
  const changed = await fixture(t, '1.8.0', true);
  await writeFile(changed.worker, 'const wasm="0123456789abcdef.wasm";');
  await assert.rejects(installTdweb(changed.dist, changed.output), /worker/i);
  await assert.rejects(readdir(changed.output), { code: 'ENOENT' });
});

test('rejects an incomplete build without replacing a working installation', async t => {
  const { dist, output } = await fixture(t, '1.8.0', true);
  await installTdweb(dist, output);
  await rm(join(dist, '0123456789abcdef.wasm'));
  await assert.rejects(installTdweb(dist, output), /wasm/i);
  assert.equal((await readdir(output)).length, 3);
});
