import { build } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
import { copyFile } from 'node:fs/promises';
import { builtinModules } from 'node:module';

const root = fileURLToPath(new URL('.', import.meta.url));
const here = (path) => root + path;
const base = { root, configFile: false, envDir: false, publicDir: false, logLevel: 'warn' };
const isolated = here('editor/offline.ts');
async function frame(input) {
  const editor = await build({
    ...base,
    plugins: [vue()],
    resolve: {
      alias: [
        { find: /^(?:\.\.\/)+api\/client$/, replacement: isolated },
        { find: /^(?:\.\.\/)+composables\/(?:useTheme|useBackHandler)$/, replacement: isolated },
        { find: '../canvas/imageUrls', replacement: isolated },
        { find: /^\.\.?\/board\/BoardPreview\.vue$/, replacement: isolated },
      ],
    },
    build: {
      target: 'chrome120',
      write: false,
      assetsInlineLimit: Infinity,
      cssCodeSplit: false,
      rollupOptions: { input: here(input), output: { format: 'iife', inlineDynamicImports: true } },
    },
  });
  const app = editor.output.find((item) => item.type === 'chunk');
  const styles = editor.output.find((item) => item.fileName.endsWith('.css'));
  if (!app || !styles || editor.output.length !== 2) throw Error(input + ' must be self-contained');
  for (const source of Object.keys(app.modules)) {
    if (/\/(?:src\/api|@capacitor|socket\.io-client|vue-router|src\/views)\//.test(source))
      throw Error('Unexpected web dependency in offline editor: ' + source);
  }
  return 'export const js=' + JSON.stringify(app.code) + ', css=' + JSON.stringify(styles.source);
}
const frames = new Map([
  ['virtual:qspace-editor', await frame('editor/index.ts')],
  ['virtual:qspace-document', await frame('document/editor.ts')],
]);
await build({
  ...base,
  plugins: [
    {
      name: 'inline-file-editor',
      resolveId(id) {
        if (frames.has(id)) return '\0' + id;
        if (id === '../api/public-origin') return '\0no-public-origin';
      },
      load(id) {
        // Only buildResourcePath is used. The hub origin must come from the local service.
        if (id === '\0no-public-origin') return 'export function getPublicOrigin(){ throw Error() }';
        if (id.startsWith('\0')) return frames.get(id.slice(1));
      },
    },
  ],
  build: {
    target: 'node18',
    emptyOutDir: true,
    minify: false,
    lib: { entry: here('main.ts'), formats: ['cjs'], fileName: () => 'main.js' },
    rollupOptions: {
      external: (id) => id === 'obsidian' || id.startsWith('node:') || builtinModules.includes(id),
      output: { exports: 'default', inlineDynamicImports: true },
    },
  },
});
for (const name of ['manifest.json', 'styles.css']) await copyFile(here(name), here('dist/' + name));
