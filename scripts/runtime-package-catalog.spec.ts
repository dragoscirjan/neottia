import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const repositoryRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const temporaryRoots: string[] = [];
const modules = ['memory', 'issues', 'design-docs', 'searchable'];
const harnesses = ['claude-code', 'pi', 'opencode'];

/** Creates only owned fixture data and runs the generator through its actual ESM entry point. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'neottia-runtime-catalog-'));
  temporaryRoots.push(root);
  mkdirSync(join(root, 'scripts'), { recursive: true });
  mkdirSync(join(root, 'packages/cli/src'), { recursive: true });
  symlinkSync(join(repositoryRoot, 'node_modules'), join(root, 'node_modules'), 'junction');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  writeFileSync(join(root, '.prettierrc.json'), JSON.stringify({ singleQuote: true }));
  const script = join(root, 'scripts/runtime-package-catalog.mjs');
  copyFileSync(join(repositoryRoot, 'scripts/runtime-package-catalog.mjs'), script);
  const output = join(root, 'packages/cli/src/catalog.ts');
  const manifests = harnesses.flatMap((harness) =>
    modules.map((module) => {
      const name = harness === 'claude-code' ? `${module}-mcp` : `${harness}-${module}`;
      const directory = harness === 'claude-code' ? 'packages' : 'extensions';
      const path = join(root, directory, name, 'package.json');
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, JSON.stringify({ name: `@neottia/${name}`, version: '1.0.0' }));
      return path;
    }),
  );
  return {
    root,
    output,
    manifests,
    run: (...args: string[]) =>
      spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8', timeout: 10_000 }),
  };
}

/** Removes only temporary roots owned by this suite. */
afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('runtime package catalog generation', () => {
  it('updates all twelve pins after versioning and produces an idempotent static catalog', () => {
    const test = fixture();
    expect(test.run('--write').status).toBe(0);
    expect(test.run().status).toBe(0);
    const original = readFileSync(test.output, 'utf8');
    expect(original.match(/version: '1\.0\.0'/gu)).toHaveLength(12);
    for (const manifest of test.manifests) {
      const value = JSON.parse(readFileSync(manifest, 'utf8')) as { name: string; version: string };
      value.version = '1.0.1';
      writeFileSync(manifest, JSON.stringify(value));
    }
    const stale = test.run('--check');
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('packages/cli/src/catalog.ts is stale');
    expect(readFileSync(test.output, 'utf8')).toBe(original);
    expect(test.run('--write').status).toBe(0);
    const updated = readFileSync(test.output, 'utf8');
    expect(updated.match(/version: '1\.0\.1'/gu)).toHaveLength(12);
    expect(updated).not.toContain('1.0.0');
    expect(updated).not.toContain('readFile');
    expect(updated).not.toContain('fetch(');
    expect(test.run('--write').status).toBe(0);
    expect(readFileSync(test.output, 'utf8')).toBe(updated);
    expect(test.run('--check').status).toBe(0);
  });

  it('detects a missing output without creating it in check mode', () => {
    const test = fixture();
    const result = test.run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('catalog.ts is stale');
    expect(existsSync(test.output)).toBe(false);
  });

  it.each(['1.2.3-rc.1+build.7', '0.0.0', '1.2.3-0+001', '1.2.3-01a'])('preserves exact SemVer %s', (version) => {
    const test = fixture();
    const target = test.manifests[0]!;
    const manifest = JSON.parse(readFileSync(target, 'utf8')) as { name: string; version: string };
    manifest.version = version;
    writeFileSync(target, JSON.stringify(manifest));
    expect(test.run('--write').status).toBe(0);
    expect(readFileSync(test.output, 'utf8')).toContain(`version: '${version}'`);
    expect(test.run('--check').status).toBe(0);
  });

  it.each([
    'missing',
    'json',
    'name',
    '^1.2.3',
    '1.2.3-.',
    '1.2.3-rc..1',
    '01.2.3',
    '1.02.3',
    '1.2.03',
    '1.2.3-01',
    '1.2.3+build..7',
    '1.2.3-alpha_1',
    'v1.2.3',
    '1.2.3 ',
    '1.2.3\n',
    '1.2.3\r\n',
  ] as const)('rejects a %s manifest before replacing output', (problem) => {
    const test = fixture();
    writeFileSync(test.output, 'preserved source\n');
    const target = test.manifests.at(-1)!;
    if (problem === 'missing') {
      rmSync(target);
    } else if (problem === 'json') {
      writeFileSync(target, '{');
    } else {
      writeFileSync(
        target,
        JSON.stringify({
          name: problem === 'name' ? '@neottia/unexpected' : '@neottia/opencode-searchable',
          version: problem === 'name' ? '1.2.3' : problem,
        }),
      );
    }
    const result = test.run('--write');
    expect(result.status).toBe(1);
    expect(readFileSync(test.output, 'utf8')).toBe('preserved source\n');
  });

  it('rejects unknown arguments without changing output', () => {
    const test = fixture();
    writeFileSync(test.output, 'preserved source\n');
    const result = test.run('--write', '--unexpected');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Usage:');
    expect(readFileSync(test.output, 'utf8')).toBe('preserved source\n');
  });
});
