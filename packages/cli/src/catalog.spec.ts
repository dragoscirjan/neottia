import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { catalogEntry } from './catalog.js';

const modules = ['memory', 'issues', 'design-docs', 'searchable'] as const;

/** Reads independently versioned adapters, rather than deriving expectations from the catalog. */
function adapterVersion(harness: string, module: string): string {
  const manifest = JSON.parse(
    readFileSync(new URL(`../../../extensions/${harness}-${module}/package.json`, import.meta.url), 'utf8'),
  ) as { version: string };
  return manifest.version;
}

describe('native runtime package compatibility', () => {
  for (const harness of ['pi', 'opencode']) {
    it.each(modules)('selects the packaged %s adapter version for ' + harness, (module) => {
      expect(catalogEntry(harness, module)?.version).toBe(adapterVersion(harness, module));
    });
  }

  it('does not invent a version for an unsupported harness', () => {
    expect(catalogEntry('unknown', 'issues')).toBeUndefined();
  });
});
