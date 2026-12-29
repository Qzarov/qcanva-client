// node scripts/telegram-install-tdweb.mjs <trusted local tdweb/dist> [output directory]
// Deploy this dedicated worker and its sibling chunks together, from the app origin.
import { copyFile, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const outputPath = fileURLToPath(new URL('../public/vendor/tdweb/', import.meta.url));
const entryPattern = /^[a-f0-9]{8,64}\.worker\.js$/;
const chunkPattern = /^\d+\.[a-f0-9]{8,64}\.worker\.js$/;
const wasmPattern = /^[a-f0-9]{8,64}\.wasm$/;

// tdweb writes downloaded media independently of useDatabase and readOnly.
// Keep files in MEMFS for readFilePart, and never mount a persistent session DB.
// Match the known unminified worker only. A changed layout requires a new review.
function prepareWorker(source, version) {
  const mount = /FS\.mount\((?:FS\.filesystems|module)\.IDBFS,\s*\{\},\s*root\);/g;
  const save = /file\s*=\s*this\.saveFile\(pid,\s*file\);/g;
  const params = version === '1.8.0' ? 'query.parameters.database_directory' : 'query.database_directory';
  if (source.match(mount)?.length !== 1 || source.match(save)?.length !== 1
    || !source.includes(params) || !source.includes('dbfs.readOnly = readOnly')
    || !source.includes('this.readOnly')) {
    throw new Error('Unsupported tdweb worker layout');
  }
  // Old releases and Emscripten also write directly to console independently
  // of TDLib verbosity. Restrict these changes to this worker's own global.
  return `
const quiet = () => {};
for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'assert']) {
  console[method] = quiet;
}
self.onunhandledrejection = event => {
  event.preventDefault();
  postMessage({ '@type': 'updateFatalError' });
};
${source.replace(mount, '').replace(save, '')}
postMessage({ '@type': 'qspaceTdweb', version: '${version}' });
`;
}

export async function installTdweb(dist, output = outputPath) {
  const { name, version } = JSON.parse(await readFile(join(dist, '..', 'package.json'), 'utf8'));
  if (name !== 'tdweb' || !['1.8.0', '1.8.73'].includes(version)) {
    throw new Error('Unsupported tdweb package or version');
  }
  const files = (await readdir(dist, { withFileTypes: true })).filter(f => f.isFile()).map(f => f.name);
  const entries = files.filter(f => entryPattern.test(f));
  const chunks = files.filter(f => chunkPattern.test(f));
  const wasm = files.filter(f => wasmPattern.test(f));
  if (entries.length !== 1 || !chunks.length || !files.includes('tdweb.js')) {
    throw new Error('Missing or ambiguous tdweb worker');
  }
  const entry = entries[0];
  const wrapper = await readFile(join(dist, 'tdweb.js'), 'utf8');
  const source = await readFile(join(dist, entry), 'utf8');
  if (!wrapper.includes(entry)) throw new Error('Mismatched tdweb worker');
  const prepared = prepareWorker(source, version);
  if (wasm.length !== 1 || !source.includes(wasm[0])) throw new Error('Missing or mismatched tdweb WASM');
  const binary = await readFile(join(dist, wasm[0]));
  if (!WebAssembly.validate(binary)) throw new Error('Invalid tdweb WASM');
  await mkdir(output, { recursive: true });
  for (const file of [...chunks, ...wasm]) {
    await copyFile(join(dist, file), join(output, file));
  }
  // Publish the entry point only once all its relative dependencies are present.
  const pending = join(output, 'runtime.worker.js.' + process.pid + '.tmp');
  await writeFile(pending, prepared, { flag: 'wx' });
  await rename(pending, join(output, 'runtime.worker.js'));
  return version;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) {
    throw new Error('Usage: node ' + basename(process.argv[1]) + ' <tdweb/dist> [output]');
  }
  const version = await installTdweb(process.argv[2], process.argv[3]);
  console.log('Installed tdweb ' + version + ' (WebAssembly runtime)');
}
