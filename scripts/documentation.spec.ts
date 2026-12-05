import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { resolveHostConfigSnapshot } from '@neottia/config-registry';
import {
  closeDesignDocsToolContext,
  designDocsConfigSchema,
  DESIGN_DOCS_TOOLS,
  findDesignDocsTool,
} from '@neottia/design-docs';
import { createDesignDocsServer } from '@neottia/design-docs-mcp';
import { closeIssueToolContext, findIssueTool, ISSUE_TOOLS, issueConfigSchema } from '@neottia/issues';
import { createIssuesDesignDocsComposition } from '@neottia/issues-design-docs';
import { createIssueServer } from '@neottia/issues-mcp';
import { closeMemoryToolContext, findMemoryTool, memoryConfigFileSchema, MEMORY_TOOLS } from '@neottia/memory-core';
import { createMemoryServer } from '@neottia/memory-mcp';
import {
  createSearchableRuntime,
  findSearchableTool,
  SEARCHABLE_TOOLS,
  searchableConfigContribution,
  searchableConfigFileSchema,
  type SearchableRuntime,
} from '@neottia/searchable-core';
import { afterEach, describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { runSearchableMock } from '../docs/examples/searchable-mock.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const catalogPath = join(docs, 'module-catalog.json');
const catalog = JSON.parse(readFileSync(catalogPath, 'utf8')) as CatalogEntry[];
const connected: Array<{ client: Client; server: { close(): Promise<void> } }> = [];

interface CatalogEntry {
  readonly name: string;
  readonly manifest: string;
  readonly classification: string;
  readonly route: string | null;
  readonly disposition?: string;
}

// Close protocol peers after every test so no tool context survives the contract run.
afterEach(async () => {
  await Promise.all(
    connected.splice(0).map(async ({ client, server }) => {
      await client.close();
      await server.close();
    }),
  );
});

/** Recursively returns files matching one extension without entering generated trees. */
function filesBelow(directory: string, extension: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (['dist', 'node_modules', '.vitepress'].includes(entry.name)) return [];
      return filesBelow(path, extension);
    }
    return entry.name.endsWith(extension) ? [path] : [];
  });
}

/** Converts a clean VitePress route into the Markdown file that owns it. */
function routeFile(route: string): { file: string; fragment: string } {
  const [pathPart = '', fragment = ''] = route.split('#', 2);
  const decoded = decodeURIComponent(pathPart.split('?')[0] ?? '');
  if (decoded === '/' || decoded === '') return { file: join(docs, 'index.md'), fragment };
  const local = decoded.startsWith('/') ? decoded.slice(1) : decoded;
  const base = join(docs, local);
  if (extname(base)) return { file: base, fragment };
  if (decoded.endsWith('/')) return { file: join(base, 'index.md'), fragment };
  if (existsSync(`${base}.md`)) return { file: `${base}.md`, fragment };
  return { file: join(base, 'index.md'), fragment };
}

/** Implements the heading IDs used by this documentation's simple Markdown headings. */
function headingIds(markdown: string): Set<string> {
  const ids = new Set<string>();
  const counts = new Map<string, number>();
  for (const line of markdown.split('\n')) {
    const match = /^#{1,6}\s+(.+?)\s*$/u.exec(line);
    if (!match?.[1]) continue;
    const explicit = /\s+\{#([^}]+)\}$/u.exec(match[1]);
    const base =
      explicit?.[1] ??
      match[1]
        .replace(/`/gu, '')
        .toLocaleLowerCase('en-US')
        .replace(/<[^>]*>/gu, '')
        .replace(/[^\p{Letter}\p{Number}\s-]/gu, '')
        .trim()
        .replace(/\s+/gu, '-');
    const count = counts.get(base) ?? 0;
    ids.add(count === 0 ? base : `${base}-${count}`);
    counts.set(base, count + 1);
  }
  return ids;
}

/** Resolves a local Markdown link from a source file using repository and VitePress rules. */
function markdownTarget(source: string, href: string): { file: string; fragment: string } | undefined {
  const repositoryPrefix = 'https://github.com/dragoscirjan/neottia/blob/main/';
  const localHref = href.startsWith(repositoryPrefix) ? href.slice(repositoryPrefix.length) : href;
  if (/^(?:[a-z]+:|\/\/)/iu.test(localHref)) return undefined;
  const [pathPart = '', fragment = ''] = localHref.split('#', 2);
  if (!pathPart) return { file: source, fragment };
  if (pathPart.startsWith('/')) return routeFile(localHref);
  const clean = decodeURIComponent(pathPart.split('?')[0] ?? '');
  const base = href.startsWith(repositoryPrefix) ? resolve(root, clean) : resolve(dirname(source), clean);
  if (!base.startsWith(root)) throw new Error(`${relative(root, source)}: link escapes repository: ${href}`);
  if (existsSync(base) && extname(base)) return { file: base, fragment };
  if (existsSync(base) && !extname(base)) {
    const statIndex = join(base, basename(source) === 'README.md' ? 'README.md' : 'index.md');
    if (existsSync(statIndex)) return { file: statIndex, fragment };
  }
  if (!extname(base) && existsSync(`${base}.md`)) return { file: `${base}.md`, fragment };
  if (!extname(base) && existsSync(join(base, 'index.md'))) return { file: join(base, 'index.md'), fragment };
  return { file: base, fragment };
}

/** Extracts fenced JSON and YAML blocks with their starting line. */
function fencedBlocks(markdown: string): Array<{ language: string; content: string; line: number }> {
  const blocks: Array<{ language: string; content: string; line: number }> = [];
  const pattern = /^```(json|ya?ml)\s*\n([\s\S]*?)^```\s*$/gmu;
  for (const match of markdown.matchAll(pattern)) {
    blocks.push({
      language: match[1] as string,
      content: match[2] as string,
      line: markdown.slice(0, match.index).split('\n').length,
    });
  }
  return blocks;
}

/** Expands the repository's current one-level pnpm workspace patterns. */
function workspaceManifests(): string[] {
  const workspace = parseDocument(readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8'), {
    strict: true,
    uniqueKeys: true,
  }).toJS() as { packages?: string[] };
  return (workspace.packages ?? []).flatMap((pattern) => {
    const match = /^(.*)\/\*$/u.exec(pattern);
    if (!match?.[1]) throw new Error(`Unsupported workspace pattern in documentation check: ${pattern}`);
    return readdirSync(join(root, match[1]), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(root, match[1] as string, entry.name, 'package.json')))
      .map((entry) => `${match[1]}/${entry.name}/package.json`);
  });
}

/** Parses the first-column tool names from the canonical table. */
function documentedTools(path: string): string[] {
  return readFileSync(join(root, path), 'utf8')
    .split('\n')
    .map((line) => /^\|\s*`([^`]+)`\s*\|/u.exec(line)?.[1])
    .filter((name): name is string => Boolean(name));
}

describe('documentation contracts', () => {
  it('keeps certified CI and native release targets aligned with macOS arm64-only support', () => {
    interface Job {
      strategy?: {
        matrix: {
          include: Array<{
            os: string;
            platform?: string;
            architecture: string;
            tier?: string;
            experimental?: boolean;
          }>;
        };
      };
      steps?: Array<{ run?: string }>;
    }
    const source = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
    const workflow = parseDocument(source).toJS() as { jobs: Record<string, Job> };
    expect(workflow.jobs.test?.strategy?.matrix.include).toEqual([
      { os: 'ubuntu-latest', architecture: 'x64', tier: 'required', experimental: false },
      { os: 'ubuntu-24.04-arm', architecture: 'arm64', tier: 'required', experimental: false },
      { os: 'macos-26', architecture: 'arm64', tier: 'required', experimental: false },
      { os: 'macos-15', architecture: 'arm64', tier: 'required', experimental: false },
      { os: 'windows-2025', architecture: 'x64', tier: 'required', experimental: false },
      { os: 'windows-2022', architecture: 'x64', tier: 'required', experimental: false },
    ]);
    const expected = ['darwin-arm64', 'freebsd-x64', 'linux-arm64', 'linux-x64', 'win32-x64'];
    expect(workflow.jobs['native-prebuild-freebsd']).toBeDefined();
    const nativeTargets = workflow.jobs['native-prebuilds']?.strategy?.matrix.include.map(
      ({ platform, architecture }) => `${platform}-${architecture}`,
    );
    expect([...(nativeTargets ?? []), 'freebsd-x64'].sort()).toEqual(expected);
    const detectionScript = workflow.jobs['release-state']?.steps?.map((step) => step.run ?? '').join('\n') ?? '';
    expect(/for tuple in ([^;]+); do/u.exec(detectionScript)?.[1]?.split(' ').sort()).toEqual(expected);
    expect(source).not.toContain('darwin-x64');
    expect(source).not.toContain('-intel');
    for (const path of ['docs/get-started/requirements.md', 'docs/repository-store.md']) {
      const macOS = readFileSync(join(root, path), 'utf8')
        .split('\n')
        .find((line) => line.startsWith('| macOS'));
      expect(macOS).toContain('arm64');
      expect(macOS).not.toContain('x64');
    }
  });

  it('requires explicit live packed-consumer validation in complete pipelines and every platform CI', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(manifest.scripts.validate).toContain('pnpm run test:packed:security');
    expect(manifest.scripts['test:packed:security']).toContain('scripts/check-packed-consumers.mjs');
    expect(readFileSync(join(root, 'mise.toml'), 'utf8')).toContain('"mise run test:packed:security"');
    const workflow = parseDocument(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')).toJS() as {
      jobs: { test: { steps: Array<{ run?: string }> } };
    };
    expect(workflow.jobs.test.steps.some((step) => step.run === 'mise run test:packed:security')).toBe(true);
    expect(readFileSync(join(root, '.github/workflows/repository-store.yml'), 'utf8')).toContain(
      'pnpm run test:packed:security',
    );
  });

  it('links installation prerequisites to the complete supported Node range', () => {
    expect(readFileSync(join(root, 'docs/get-started/index.md'), 'utf8')).toContain(
      '[supported Node.js version](./requirements.md)',
    );
    expect(readFileSync(join(root, 'docs/harnesses/claude-code.md'), 'utf8')).toContain(
      '[supported Node.js version](../get-started/requirements.md)',
    );
  });

  it('aligns the supported Node release lines for every storage-backed runtime consumer', () => {
    const expected = '^22.22.2 || ^24.15.0 || >=26.0.0';
    const manifests = workspaceManifests().map(
      (path) =>
        JSON.parse(readFileSync(join(root, path), 'utf8')) as {
          name: string;
          engines?: { node?: string };
          dependencies?: Record<string, string>;
          optionalDependencies?: Record<string, string>;
        },
    );
    const affected = new Set(['@neottia/repository-store']);
    let changed = true;
    while (changed) {
      changed = false;
      for (const manifest of manifests) {
        const dependencies = { ...manifest.dependencies, ...manifest.optionalDependencies };
        if (!affected.has(manifest.name) && Object.keys(dependencies).some((name) => affected.has(name))) {
          affected.add(manifest.name);
          changed = true;
        }
      }
    }
    // The global bill of materials has no JavaScript entry and is prepared separately.
    for (const manifest of manifests.filter((item) => affected.has(item.name) && item.name !== '@neottia/release')) {
      expect({ name: manifest.name, engine: manifest.engines?.node }).toEqual({
        name: manifest.name,
        engine: expected,
      });
    }
  });

  it('regenerates dependency references before the release action commits version changes', () => {
    const config = parseDocument(readFileSync(join(root, '.github/tempel-release.yml'), 'utf8')).toJS() as {
      versioning: { update_lockfile: boolean; after: string[] };
    };
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(config.versioning.update_lockfile).toBe(true);
    expect(config.versioning.after).toEqual(['runtime:catalog:generate', 'docs:dependencies:generate']);
    expect(manifest.scripts['runtime:catalog:generate']).toBe('node scripts/runtime-package-catalog.mjs --write');
    expect(manifest.scripts['version:modules']).toBe(
      'changeset version && pnpm run runtime:catalog:generate && pnpm run docs:dependencies:generate',
    );
    expect(manifest.scripts['docs:dependencies:generate']).toBe('node scripts/dependency-reference.mjs --write');
  });

  it('rejects version-induced reference drift until the post-version generator runs', () => {
    const fixtureRoot = mkdtempSync(join(tmpdir(), 'neottia-version-reference-'));
    try {
      for (const directory of ['scripts', 'docs/reference', 'packages/example', 'packages/release']) {
        mkdirSync(join(fixtureRoot, directory), { recursive: true });
      }
      symlinkSync(join(root, 'node_modules'), join(fixtureRoot, 'node_modules'), 'junction');
      const script = join(fixtureRoot, 'scripts/dependency-reference.mjs');
      copyFileSync(join(root, 'scripts/dependency-reference.mjs'), script);
      writeFileSync(
        join(fixtureRoot, 'package.json'),
        JSON.stringify({ name: 'version-reference-fixture', private: true }),
      );
      writeFileSync(join(fixtureRoot, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
      const writeVersion = (version: string): void => {
        writeFileSync(
          join(fixtureRoot, 'packages/example/package.json'),
          JSON.stringify({ name: '@neottia/example', version }),
        );
        writeFileSync(
          join(fixtureRoot, 'packages/release/package.json'),
          JSON.stringify({
            name: '@neottia/release',
            version: '1.0.0',
            dependencies: { '@neottia/example': `workspace:${version}` },
          }),
        );
      };
      const generate = (...args: string[]) =>
        spawnSync(process.execPath, [script, ...args], { cwd: fixtureRoot, encoding: 'utf8', timeout: 10_000 });

      writeVersion('1.0.0');
      expect(generate('--write').status).toBe(0);
      expect(generate().status).toBe(0);
      writeVersion('1.1.0');
      const stale = generate();
      expect(stale.status).toBe(1);
      expect(stale.stderr).toContain('docs/reference/dependencies.md is stale');
      expect(generate('--write').status).toBe(0);
      expect(generate().status).toBe(0);
      const reference = readFileSync(join(fixtureRoot, 'docs/reference/dependencies.md'), 'utf8');
      expect(reference).toContain('<code>1.1.0</code>');
      expect(reference).toContain('<code>workspace:1.1.0</code>');
      expect(reference).not.toContain('<code>workspace:1.0.0</code>');
    } finally {
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  });

  it('catalogues every workspace manifest exactly once', () => {
    const manifests = workspaceManifests();
    expect(catalog.map((entry) => entry.manifest).sort()).toEqual(manifests.sort());
    expect(new Set(catalog.map((entry) => entry.name)).size).toBe(catalog.length);
    for (const entry of catalog) {
      const manifest = JSON.parse(readFileSync(join(root, entry.manifest), 'utf8')) as {
        name: string;
        private?: boolean;
      };
      expect(entry.name).toBe(manifest.name);
      expect(['library/embedding', 'native extension', 'generic MCP', 'foundation-only', 'internal/private']).toContain(
        entry.classification,
      );
      expect(entry.route ?? entry.disposition).toBeTruthy();
      expect(manifest.private === true || Boolean(entry.route)).toBe(true);
    }
  });

  it('keeps every visible module field aligned with the catalog', () => {
    const page = readFileSync(join(docs, 'reference/modules.md'), 'utf8');
    const rows = page.split('\n').filter((line) => /^\|\s*`@neottia\//u.test(line));
    expect(rows).toHaveLength(catalog.length);
    for (const [index, entry] of catalog.entries()) {
      const row = rows[index] as string;
      expect(row).toContain(`\`${entry.name}\``);
      expect(row).toContain(entry.classification);
      const destination = entry.route ? `(${entry.route})` : (entry.disposition as string);
      expect(row).toContain(destination);
    }
  });

  it('resolves VitePress navigation and all local Markdown links', () => {
    const diagnostics: string[] = [];
    const config = readFileSync(join(docs, '.vitepress/config.ts'), 'utf8');
    const navigation = [...config.matchAll(/link:\s*'([^']+)'/gu)].map((match) => match[1] as string);
    const markdownFiles = [
      join(root, 'README.md'),
      join(root, 'CONTRIBUTING.md'),
      join(root, '.changeset/README.md'),
      ...filesBelow(docs, '.md'),
      ...filesBelow(join(root, 'packages'), 'README.md'),
      ...filesBelow(join(root, 'extensions'), 'README.md'),
    ].filter(existsSync);
    for (const route of navigation) {
      if (/^(?:[a-z]+:|\/\/)/iu.test(route)) continue;
      const target = routeFile(route);
      if (!existsSync(target.file)) diagnostics.push(`docs/.vitepress/config.ts: missing ${route}`);
      else if (target.fragment && !headingIds(readFileSync(target.file, 'utf8')).has(target.fragment))
        diagnostics.push(`docs/.vitepress/config.ts: missing anchor ${route}`);
    }
    for (const source of markdownFiles) {
      const markdown = readFileSync(source, 'utf8').replace(/^```[\s\S]*?^```\s*$/gmu, '');
      for (const match of markdown.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+['"][^'"]*['"])?\)/gu)) {
        const href = match[1] as string;
        try {
          const target = markdownTarget(source, href);
          if (!target) continue;
          if (!existsSync(target.file)) diagnostics.push(`${relative(root, source)}: missing ${href}`);
          else if (target.fragment && !headingIds(readFileSync(target.file, 'utf8')).has(target.fragment))
            diagnostics.push(`${relative(root, source)}: missing anchor ${href}`);
        } catch (error: unknown) {
          diagnostics.push(error instanceof Error ? error.message : String(error));
        }
      }
    }
    expect(diagnostics).toEqual([]);
  });

  it('keeps generated learning diagrams pinned, self-contained, and base-aware', () => {
    const revision = 'd30ecaab86cf2d02a254736221221252c445fdfc';
    const lock = JSON.parse(readFileSync(join(docs, 'diagrams/archify.lock.json'), 'utf8')) as {
      version?: unknown;
      revision?: unknown;
      evidence_revision?: unknown;
    };
    expect(lock).toMatchObject({
      version: '3.2.0',
      revision: '208acba8d412335185b2056fedf54b3405df43fb',
      evidence_revision: revision,
    });
    const diagrams = [
      ['architecture', 'neottia-system.architecture.json', 'neottia-system.html', 'learn/index.md'],
      ['lifecycle', 'neottia-lifecycle.lifecycle.json', 'neottia-lifecycle.html', 'learn/lifecycle.md'],
      ['dataflow', 'neottia-runtime.dataflow.json', 'neottia-runtime.html', 'learn/runtime-data.md'],
    ] as const;
    for (const [type, sourceName, artifactName, pageName] of diagrams) {
      const source = JSON.parse(readFileSync(join(docs, 'diagrams/sources', sourceName), 'utf8')) as {
        diagram_type?: unknown;
        meta?: { output?: unknown; repository?: { revision?: unknown } };
      };
      expect(source.diagram_type).toBe(type);
      expect(source.meta?.repository?.revision).toBe(revision);
      expect(source.meta?.output).toBe(`docs/public/diagrams/${artifactName}`);

      const artifact = readFileSync(join(docs, 'public/diagrams', artifactName), 'utf8');
      expect(artifact).toContain('Archify');
      expect(artifact).not.toMatch(/<script\b[^>]*\bsrc=/iu);
      expect(artifact).not.toMatch(/<link\b[^>]*\bhref=/iu);
      expect(artifact).not.toMatch(/\/home\/[^/\s"']+/u);

      const page = readFileSync(join(docs, pageName), 'utf8');
      expect(page).toContain(`withBase('/diagrams/${artifactName}')`);
    }
    expect(
      readdirSync(join(docs, 'public/diagrams')).filter((name) =>
        /\.(?:browser-check|delivery|finalize|finalize-summary)\.json$/u.test(name),
      ),
    ).toEqual([]);
    expect(existsSync(join(docs, 'public/diagrams/ARCHIFY-LICENSE.txt'))).toBe(true);
    expect(existsSync(join(docs, 'public/diagrams/ARCHIFY-THIRD-PARTY-NOTICES.md'))).toBe(true);
  });

  it('parses JSON and YAML examples and validates configuration shards', () => {
    const diagnostics: string[] = [];
    for (const file of [
      join(root, 'README.md'),
      ...filesBelow(docs, '.md'),
      ...filesBelow(join(root, 'packages'), 'README.md'),
      ...filesBelow(join(root, 'extensions'), 'README.md'),
    ]) {
      const markdown = readFileSync(file, 'utf8');
      for (const block of fencedBlocks(markdown)) {
        try {
          if (block.language === 'json') JSON.parse(block.content);
          else {
            const document = parseDocument(block.content, { strict: true, uniqueKeys: true });
            if (document.errors.length) throw new Error(document.errors.map((error) => error.message).join('; '));
            const value = document.toJS() as
              | {
                  version?: unknown;
                  modules?: Record<string, unknown>;
                  skills?: Record<string, unknown>;
                }
              | undefined;
            if (value?.modules || value?.skills || value?.version !== undefined) {
              if (value.version !== 1) throw new Error('configuration root must use version: 1');
              const shards = value.modules ?? value.skills ?? {};
              const checks = [
                ['memory', memoryConfigFileSchema.partial()],
                ['issues', issueConfigSchema.partial()],
                ['design_docs', designDocsConfigSchema.partial()],
                ['searchable', searchableConfigFileSchema.partial()],
              ] as const;
              for (const [name, schema] of checks) {
                if (shards[name] === undefined) continue;
                const result = schema.safeParse(shards[name]);
                if (!result.success) throw new Error(`${name}: ${result.error.message}`);
              }
            }
          }
        } catch (error: unknown) {
          diagnostics.push(
            `${relative(root, file)}:${block.line}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
    expect(diagnostics).toEqual([]);
  });

  it('keeps generated configuration schemas aligned with source', () => {
    const schemas = [
      ['packages/memory-core/config.schema.json', memoryConfigFileSchema.toJSONSchema({ io: 'input' })],
      ['packages/issues/config.schema.json', issueConfigSchema.toJSONSchema()],
      ['packages/design-docs/config.schema.json', designDocsConfigSchema.toJSONSchema({ io: 'input' })],
      ['packages/searchable-core/config.schema.json', searchableConfigFileSchema.toJSONSchema({ io: 'input' })],
    ] as const;
    for (const [path, generated] of schemas) {
      expect(JSON.parse(readFileSync(join(root, path), 'utf8'))).toEqual(generated);
    }
  });

  it('matches every canonical tool table to its source registry', () => {
    expect(documentedTools('docs/memory/tools.md')).toEqual(MEMORY_TOOLS.map((tool) => tool.name));
    expect(documentedTools('docs/issues/tools.md')).toEqual(ISSUE_TOOLS.map((tool) => tool.name));
    expect(documentedTools('docs/design-docs/tools.md')).toEqual(DESIGN_DOCS_TOOLS.map((tool) => tool.name));
    expect(documentedTools('docs/searchable/tools.md')).toEqual(SEARCHABLE_TOOLS.map((tool) => tool.name));
  });

  it('keeps documented MCP package commands installable', () => {
    const documented = new Set<string>();
    for (const file of filesBelow(docs, '.md')) {
      const markdown = readFileSync(file, 'utf8');
      for (const match of markdown.matchAll(/@neottia\/[a-z-]+-mcp/gu)) documented.add(match[0]);
    }
    expect([...documented].sort()).toEqual([
      '@neottia/design-docs-mcp',
      '@neottia/issues-mcp',
      '@neottia/memory-mcp',
      '@neottia/searchable-mcp',
    ]);
    for (const name of documented) {
      const entry = catalog.find((candidate) => candidate.name === name);
      expect(entry?.classification).toBe('generic MCP');
      const manifest = JSON.parse(readFileSync(join(root, entry?.manifest as string), 'utf8')) as { bin?: unknown };
      expect(manifest.bin).toBeTruthy();
    }
  });

  it('matches all MCP tools/list results to the shared registries', async () => {
    const cases = [
      [createMemoryServer(), MEMORY_TOOLS],
      [createIssueServer(), ISSUE_TOOLS],
      [createDesignDocsServer(), DESIGN_DOCS_TOOLS],
    ] as const;
    for (const [server, registry] of cases) {
      const client = new Client({ name: 'documentation-contract', version: '1' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
      connected.push({ client, server });
      expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(registry.map((tool) => tool.name));
    }
  });

  it('runs documented first success and the complete composition workflow in a temporary project', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'neottia-documentation-'));
    mkdirSync(join(cwd, '.neottia'), { recursive: true });
    writeFileSync(
      join(cwd, '.neottia/config.yml'),
      'version: 1\nmodules:\n  memory:\n    enabled: true\n  issues:\n    enabled: true\n  design_docs:\n    enabled: true\n  searchable:\n    enabled: true\n',
    );
    const snapshot = resolveHostConfigSnapshot({ cwd, interactive: false, env: {} });
    const memoryContext = { cwd, interactive: false, storeKey: {} };
    const composition = createIssuesDesignDocsComposition({ cwd, snapshot });
    const issueContext = { cwd, interactive: false, storeKey: {}, resolver: composition.resolver };
    const documentContext = { cwd, interactive: false, storeKey: {}, linkValidator: composition.linkValidator };
    const searchableConfig = snapshot.get(searchableConfigContribution);
    let searchableRuntime: SearchableRuntime | undefined;
    const runMemory = async (name: string, input: unknown) => {
      const tool = findMemoryTool(name);
      if (!tool) throw new Error(`Missing Memory tool: ${name}`);
      return tool.run(memoryContext, input);
    };
    const runIssue = async (name: string, input: unknown) => {
      const tool = findIssueTool(name);
      if (!tool) throw new Error(`Missing Issues tool: ${name}`);
      return tool.run(issueContext, input);
    };
    const runDocument = async (name: string, input: unknown) => {
      const tool = findDesignDocsTool(name);
      if (!tool) throw new Error(`Missing Design Docs tool: ${name}`);
      return tool.run(documentContext, input);
    };
    try {
      const inputs = fencedBlocks(readFileSync(join(docs, 'get-started/first-success.md'), 'utf8'))
        .filter((block) => block.language === 'json')
        .map((block) => JSON.parse(block.content) as Record<string, unknown>);
      expect(inputs).toHaveLength(4);
      const memory = (await runMemory('memory_store', inputs[0])) as { id: string; summary: string };
      const issue = (await runIssue('issue_create', inputs[1])) as { id: string; revision: string; title: string };
      const draft = (await runDocument('document_create', inputs[2])) as {
        id: string;
        path: string;
        revision: string;
        title: string;
      };
      expect(existsSync(join(cwd, `.neottia/memory/facts/${memory.id}.yaml`))).toBe(true);
      expect(
        readdirSync(join(cwd, '.neottia/issues')).some(
          (name) => name.startsWith(`${issue.id}-`) && name.endsWith('.yml'),
        ),
      ).toBe(true);
      expect(existsSync(join(cwd, draft.path))).toBe(true);
      searchableRuntime = createSearchableRuntime({ cwd, config: searchableConfig });
      const stashTool = findSearchableTool('web_stash');
      const grepTool = findSearchableTool('web_grep');
      if (!stashTool || !grepTool) throw new Error('Missing Searchable first-success tools.');
      await stashTool.run({ cwd, services: searchableRuntime, config: searchableConfig }, inputs[3]);
      expect(
        await grepTool.run(
          { cwd, services: searchableRuntime, config: searchableConfig },
          { query: 'status endpoint' },
        ),
      ).toMatchObject({
        results: [{ url: 'https://example.com/deployment-guide' }],
      });

      const linked = (await runIssue('issue_link_document', {
        id: issue.id,
        document_id: draft.id,
        expected_revision: issue.revision,
      })) as { id: string; revision: string };
      const review = (await runDocument('document_transition', {
        id: draft.id,
        expected_revision: draft.revision,
        to: 'review',
        intent: 'Request review of the deployment design.',
        actor: 'user:owner',
        evidence: { source: 'caller-attestation', note: 'The owner requested review in this session.' },
      })) as { id: string; revision: string };
      expect(await runDocument('document_validate', { cross_domain: true })).toMatchObject({ valid: true });
      const approved = (await runDocument('document_transition', {
        id: review.id,
        expected_revision: review.revision,
        to: 'approved',
        intent: 'Approve the reviewed deployment design.',
        actor: 'user:owner',
        evidence: { source: 'caller-attestation', note: 'The owner approved this revision.' },
      })) as { id: string; revision: string; version: number };
      const unlinked = (await runIssue('issue_unlink_document', {
        id: linked.id,
        document_id: approved.id,
        expected_revision: linked.revision,
      })) as { id: string; revision: string };
      const pinned = (await runIssue('issue_link_document', {
        id: unlinked.id,
        document_id: approved.id,
        document_version: approved.version,
        expected_revision: unlinked.revision,
      })) as { id: string; revision: string; links: Array<{ version?: number }> };
      const successor = (await runDocument('document_version', {
        id: approved.id,
        expected_revision: approved.revision,
        body: 'Describe the data sources, update interval, and incident state.',
      })) as { version: number; status: string };
      const done = (await runIssue('issue_transition', {
        id: pinned.id,
        status: 'done',
        expected_revision: pinned.revision,
      })) as { status: string };
      const decision = await runMemory('memory_store', {
        memory_type: 'episodic',
        record_type: 'decision',
        summary: 'Use the approved deployment status design.',
        source: { kind: 'artifact', ref: approved.id, revision: approved.revision },
        created_by: 'user:owner',
        confidence: 'verified',
        tags: ['deployment'],
      });
      expect(done.status).toBe('done');
      expect(successor).toMatchObject({ version: 2, status: 'draft' });
      expect(pinned.links).toContainEqual(expect.objectContaining({ version: 1 }));
      expect(decision).toMatchObject({ record_type: 'decision', source: { ref: approved.id } });
      expect(await runMemory('memory_validate', {})).toMatchObject({ valid: true });
      expect(await runIssue('issue_validate', {})).toMatchObject({ valid: true });
      expect(existsSync(join(cwd, '.neottia/memory/index.db'))).toBe(true);
      expect(existsSync(join(cwd, '.neottia/cache/issues.sqlite'))).toBe(true);
      expect(existsSync(join(cwd, '.neottia/cache/design-docs.sqlite'))).toBe(true);
      expect(await runSearchableMock(cwd)).toMatchObject({
        search: { results: [{ url: 'https://example.com/guide' }] },
        stash: { stashed: true },
      });
    } finally {
      await Promise.all([
        searchableRuntime?.close(),
        closeMemoryToolContext(memoryContext),
        closeIssueToolContext(issueContext),
        closeDesignDocsToolContext(documentContext),
      ]);
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('keeps the root README capability and delivery summary present', () => {
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    for (const capability of ['Memory', 'Issues', 'Design Docs', 'Searchable']) {
      expect(readme).toContain(`## ${capability}`);
    }
    expect(readme).toContain('Pi and OpenCode each have native');
    expect(readme).toContain('generic stdio servers');
    expect(readme).toContain('docs/reference/modules.md');
  });

  it('keeps published README destinations aligned with the catalog', () => {
    for (const entry of catalog.filter((candidate) => candidate.route)) {
      const readme = join(root, dirname(entry.manifest), 'README.md');
      expect(existsSync(readme), `${entry.name} has a README`).toBe(true);
      const expectedPath = (entry.route as string).split('#')[0]?.replace(/^\//u, '');
      const candidates = expectedPath?.endsWith('/')
        ? [`docs/${expectedPath}index.md`, `docs/${expectedPath}`]
        : [`docs/${expectedPath}.md`, `docs/${expectedPath}`];
      const text = readFileSync(readme, 'utf8');
      expect(
        candidates.some((candidate) => text.includes(candidate)),
        `${entry.name} links to ${entry.route}`,
      ).toBe(true);
    }
  });
});
