import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const LEGACY_ALLOWLIST = new Set([
  'src/components/dashboard/DashboardFolderResourceGrid.vue',
  'src/components/dashboard/DashboardSpace.vue',
  'src/composables/useDriveNavigation.ts',
  'src/composables/useResourceBackTarget.ts',
]);

const RAW_RESOURCE_URL_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: '`/canvas/${', regex: /`\/canvas\/\$\{/ },
  { label: '`/edit/html/${', regex: /`\/edit\/html\/\$\{/ },
  { label: '`/templates/${', regex: /`\/templates\/\$\{/ },
  { label: "'/canvas/' +", regex: /['"]\/canvas\/['"]\s*\+/ },
  { label: "'/edit/html/' +", regex: /['"]\/edit\/html\/['"]\s*\+/ },
  { label: "'/templates/' +", regex: /['"]\/templates\/['"]\s*\+/ },
];

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
      continue;
    }
    if (!/\.(ts|tsx|vue)$/.test(entry.name)) continue;
    if (/\.(test|spec)\.(ts|tsx)$/.test(entry.name)) continue;
    results.push(full);
  }
  return results;
}

describe('resourceUrls single source of truth lint', () => {
  it('forbids raw inline resource URLs outside src/navigation/resourceUrls.ts and the frozen legacy allowlist', () => {
    const violations: string[] = [];

    for (const fullPath of collectSourceFiles(SRC_ROOT)) {
      const relFromSrc = path.relative(SRC_ROOT, fullPath).replace(/\\/g, '/');
      const relFromRepo = `src/${relFromSrc}`;

      if (relFromSrc.startsWith('api/')) continue;
      if (relFromRepo === 'src/navigation/resourceUrls.ts') continue;
      if (LEGACY_ALLOWLIST.has(relFromRepo)) continue;

      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, index) => {
        for (const { label, regex } of RAW_RESOURCE_URL_PATTERNS) {
          if (regex.test(line)) {
            violations.push(`${relFromRepo}:${index + 1} (${label}) -> ${line.trim()}`);
          }
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
