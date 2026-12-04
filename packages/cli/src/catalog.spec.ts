import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { catalogEntry } from './catalog.js';

const modules = ['memory', 'issues', 'design-docs', 'searchable'] as const;

/** Reads package manifests independently of the generated catalog. */
function runtimeVersion(harness: string, module: string): string {
  const manifestUrl =
    harness === 'claude-code'
      ? new URL(`../../${module}-mcp/package.json`, import.meta.url)
      : new URL(`../../../extensions/${harness}-${module}/package.json`, import.meta.url);
  const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8')) as { version: string };
  return manifest.version;
}

describe('packaged runtime package compatibility', () => {
  for (const harness of ['pi', 'opencode', 'claude-code']) {
    it.each(modules)('selects the packaged %s adapter version for ' + harness, (module) => {
      expect(catalogEntry(harness, module)?.version).toBe(runtimeVersion(harness, module));
    });
  }

  it('does not invent a version for an unsupported harness', () => {
    expect(catalogEntry('unknown', 'issues')).toBeUndefined();
  });
});
