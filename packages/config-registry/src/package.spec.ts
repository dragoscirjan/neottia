import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  dependencies: Record<string, string>;
};

describe('published configuration contribution dependencies', () => {
  it.each(['issues', 'design-docs', 'memory-core', 'searchable-core', 'sdlc'])(
    'pins the %s contribution owner to its exact workspace version',
    (module) => {
      expect(manifest.dependencies[`@neottia/${module}`]).toBe('workspace:*');
    },
  );
});
