import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';

const execute = promisify(execFile);
const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const roots: string[] = [];
const skill = '---\nname: demo\ndescription: Archive fixture.\n---\n# Demo\n';

afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

interface ArchiveEntry {
  readonly path: string;
  readonly content?: string;
  readonly type?: string;
  readonly link?: string;
}

/** Creates bounded USTAR fixtures without using the parser under test. */
function archive(entries: readonly ArchiveEntry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const content = Buffer.from(entry.content ?? '');
    const header = Buffer.alloc(512);
    if (Buffer.byteLength(entry.path) > 100) {
      const split = entry.path.lastIndexOf('/');
      const prefix = entry.path.slice(0, split);
      const name = entry.path.slice(split + 1);
      if (split < 0 || Buffer.byteLength(prefix) > 155 || Buffer.byteLength(name) > 100)
        throw new Error('Use a PAX fixture for paths beyond USTAR bounds.');
      header.write(name, 0, 100);
      header.write(prefix, 345, 155);
    } else header.write(entry.path, 0, 100);
    header.write('0000644\0', 100, 8);
    header.write('0000000\0', 108, 8);
    header.write('0000000\0', 116, 8);
    header.write(`${content.length.toString(8).padStart(11, '0')}\0`, 124, 12);
    header.write('00000000000\0', 136, 12);
    header.fill(32, 148, 156);
    header.write(entry.type ?? '0', 156, 1);
    if (entry.link) header.write(entry.link, 157, 100);
    header.write('ustar\0', 257, 6);
    header.write('00', 263, 2);
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8);
    blocks.push(header, content, Buffer.alloc((512 - (content.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

function paxPath(path: string): ArchiveEntry {
  const value = `path=${path}\n`;
  let length = Buffer.byteLength(value) + 2;
  while (Buffer.byteLength(`${length} ${value}`) !== length) length = Buffer.byteLength(`${length} ${value}`);
  return { path: 'PaxHeader', type: 'x', content: `${length} ${value}` };
}

async function temporary(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'neottia-bundled-skills-'));
  roots.push(root);
  return root;
}

/** Exercises the public staging API with real CLI/parser code and no live network or credentials. */
async function stage(root: string, entry: string, archiveBytes: Buffer, extraEnv: NodeJS.ProcessEnv = {}) {
  const archivePath = join(root, 'fixture.tgz');
  const temporaryRoot = join(root, 'tmp');
  await mkdir(temporaryRoot, { recursive: true });
  await writeFile(archivePath, archiveBytes);
  const preload = join(root, 'fetch-fixture.mjs');
  await writeFile(
    preload,
    [
      "import { readFileSync } from 'node:fs';",
      'globalThis.fetch = async (input) => {',
      '  const url = new URL(String(input));',
      "  if (url.hostname !== 'skills-fixture.example') throw new Error('Network access is forbidden in this fixture.');",
      "  if (url.pathname !== '/fixture.tgz') return new Response('', { status: 404 });",
      '  return new Response(readFileSync(process.env.NEOTTIA_TEST_ARCHIVE), { headers: { "content-type": "application/gzip" } });',
      '};',
    ].join('\n'),
  );
  const driver = [
    `const { stageExternalSkills, externalSkillIntegrity } = await import(${JSON.stringify(pathToFileURL(entry).href)});`,
    'try {',
    `  const content = Buffer.from(${JSON.stringify(skill)});`,
    '  const assets = await stageExternalSkills({',
    '    skillsBin: process.env.NEOTTIA_TEST_SKILLS_BIN,',
    "    adapter: { target: () => ({ value: { anchor: 'project', segments: ['.pi', 'skills', 'demo', 'SKILL.md'] } }) },",
    '    request: { id: "fixture", source: "https://skills-fixture.example/fixture.tgz", revision: "fixture",',
    '      integrity: externalSkillIntegrity([{ skill: "demo", relativePath: "SKILL.md", bytes: content }]), skills: ["demo"], scope: "project" },',
    '  });',
    '  console.log(JSON.stringify({ ok: true, assets }));',
    '} catch (error) { console.log(JSON.stringify({ ok: false, error: error.message })); }',
  ].join('\n');
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
    HOME: root,
    USERPROFILE: root,
    TMPDIR: temporaryRoot,
    TEMP: temporaryRoot,
    TMP: temporaryRoot,
    CI: '1',
    DISABLE_TELEMETRY: '1',
    DO_NOT_TRACK: '1',
    NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`,
    NEOTTIA_TEST_ARCHIVE: archivePath,
    NEOTTIA_TEST_SKILLS_BIN: existsSync(join(root, 'isolated-skills/bin/cli.mjs'))
      ? join(root, 'isolated-skills/bin/cli.mjs')
      : undefined,
    ...extraEnv,
  };
  const result = await execute(process.execPath, ['--input-type=module', '--eval', driver], { cwd: root, env });
  return JSON.parse(result.stdout) as { ok: boolean; assets?: Array<{ content: string }>; error?: string };
}

async function isolatedBundle(root: string): Promise<string> {
  await cp(join(packageRoot, 'dist/vendor/skills'), join(root, 'isolated-skills'), { recursive: true });
  return join(packageRoot, 'dist/index.js');
}

describe('bundled external skills', () => {
  it('ships parser provenance and redistribution licenses without a skills runtime dependency', async () => {
    const manifest = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(manifest.dependencies.skills).toBeUndefined();
    expect(manifest.dependencies.tar).toBeUndefined();
    const vendor = join(packageRoot, 'dist/vendor/skills');
    const provenance = JSON.parse(await readFile(join(vendor, 'versions.json'), 'utf8')) as Record<string, string>;
    expect(provenance).toMatchObject({ skills: '1.7.0', tar: '8.1.2' });
    for (const name of ['skills', 'tar', 'yaml']) {
      expect((await readFile(join(vendor, 'licenses', `${name}.txt`), 'utf8')).length).toBeGreaterThan(0);
    }
  });

  it('preserves the complete upstream third-party notices verbatim', async () => {
    const require = createRequire(import.meta.url);
    const upstream = join(dirname(require.resolve('skills/package.json')), 'ThirdPartyNoticeText.txt');
    const notice = await readFile(upstream, 'utf8');
    expect(await readFile(join(packageRoot, 'dist/vendor/skills/licenses/skills-third-party.txt'), 'utf8')).toBe(
      notice,
    );
    for (const name of ['@clack/prompts', 'picocolors', 'simple-git', 'xdg-basedir', 'yaml'])
      expect(notice).toContain(`Package: ${name}@`);
  });

  it('fails the bundle build when the upstream third-party notice is missing', async () => {
    const require = createRequire(import.meta.url);
    const source = dirname(require.resolve('skills/package.json'));
    const sourceRequire = createRequire(join(source, 'package.json'));
    const root = await temporary();
    const modules = join(root, 'node_modules');
    await mkdir(modules);
    await mkdir(join(root, 'scripts'));
    await cp(source, join(modules, 'skills'), { recursive: true });
    await rm(join(modules, 'skills', 'ThirdPartyNoticeText.txt'));
    for (const name of ['esbuild', 'tar', 'yaml']) {
      const resolver = name === 'esbuild' ? require : sourceRequire;
      await symlink(dirname(resolver.resolve(`${name}/package.json`)), join(modules, name), 'junction');
    }
    const script = join(root, 'scripts/build-skills.mjs');
    await cp(join(packageRoot, 'scripts/build-skills.mjs'), script);
    await expect(execute(process.execPath, [script], { cwd: root })).rejects.toThrow(/ThirdPartyNoticeText\.txt/u);
  });

  it.each([false, true])('extracts a real archive without runtime skills/tar packages, PAX=%s', async (pax) => {
    const root = await temporary();
    const entry = await isolatedBundle(root);
    const entries = pax
      ? [paxPath('demo/SKILL.md'), { path: 'placeholder', content: skill }]
      : [{ path: 'demo/SKILL.md', content: skill }];
    const result = await stage(root, entry, archive(entries));
    expect(result).toMatchObject({ ok: true, assets: [{ content: skill }] });
  });

  it.each(['traversal', 'absolute'])('rejects unsafe USTAR paths, mode=%s', async (mode) => {
    const root = await temporary();
    const sentinel = join(root, 'sentinel.txt');
    await writeFile(sentinel, 'unchanged');
    const path = mode === 'absolute' ? sentinel.replaceAll('\\', '/') : '../escape';
    const entry = await isolatedBundle(root);
    const result = await stage(root, entry, archive([{ path, content: 'unsafe' }]));
    expect(result.ok).toBe(false);
    expect(await readFile(sentinel, 'utf8')).toBe('unchanged');
  });

  it('rejects a PAX path that targets an owned sentinel outside the extraction root', async () => {
    const root = await temporary();
    const sentinel = join(root, 'sentinel.txt');
    await writeFile(sentinel, 'unchanged');
    const entry = await isolatedBundle(root);
    const result = await stage(
      root,
      entry,
      archive([paxPath(sentinel.replaceAll('\\', '/')), { path: 'placeholder', content: 'changed' }]),
    );
    expect(result.ok).toBe(false);
    expect(await readFile(sentinel, 'utf8')).toBe('unchanged');
  });

  it.each(['1', '2'])('does not project archive links, type=%s', async (type) => {
    const root = await temporary();
    const entry = await isolatedBundle(root);
    const result = await stage(
      root,
      entry,
      archive([
        { path: 'demo/SKILL.md', content: skill },
        { path: 'demo/link', type, link: 'SKILL.md' },
      ]),
    );
    expect(result).toMatchObject({ ok: true, assets: [{ content: skill }] });
    expect(result.assets).toHaveLength(1);
  });

  it.each([{ SKILLS_EXTRACT_MAX_BYTES: '8' }, { SKILLS_EXTRACT_MAX_FILES: '1' }])(
    'enforces archive resource limits %j',
    async (limits) => {
      const root = await temporary();
      const entry = await isolatedBundle(root);
      const result = await stage(
        root,
        entry,
        archive([
          { path: 'demo/SKILL.md', content: skill },
          { path: 'demo/extra.txt', content: 'extra' },
        ]),
        limits,
      );
      expect(result.ok).toBe(false);
    },
  );

  it('rejects malformed archives', async () => {
    const root = await temporary();
    const entry = await isolatedBundle(root);
    expect((await stage(root, entry, gzipSync(Buffer.from('not a tar archive')))).ok).toBe(false);
  });

  it.runIf(process.env.NEOTTIA_TEST_PACKED_CONSUMERS === '1')(
    'packs a consumer that needs neither skills nor a tar override',
    async () => {
      const root = await temporary();
      const packed = join(root, 'packed');
      await mkdir(packed);
      const harnessRoot = resolve(packageRoot, '../harness-adapter');
      for (const cwd of [harnessRoot, packageRoot])
        await execute('pnpm', ['pack', '--pack-destination', packed], { cwd });
      const archives = await readdir(packed);
      const distribution = archives.find((name) => name.startsWith('neottia-distribution-'));
      const harness = archives.find((name) => name.startsWith('neottia-harness-adapter-'));
      if (!distribution || !harness) throw new Error('Packed Neottia fixtures are missing.');
      const consumer = join(root, 'consumer');
      await mkdir(consumer);
      await writeFile(
        join(consumer, 'package.json'),
        JSON.stringify({
          name: 'neottia-bundled-skills-consumer',
          private: true,
          type: 'module',
          dependencies: { '@neottia/distribution': `file:${join(packed, distribution)}` },
          pnpm: { overrides: { '@neottia/harness-adapter': `file:${join(packed, harness)}` } },
        }),
      );
      await execute('pnpm', ['install', '--ignore-scripts'], { cwd: consumer });
      const listed = await execute('pnpm', ['list', '--prod', '--depth', 'Infinity', '--json'], { cwd: consumer });
      const graph = JSON.parse(listed.stdout) as unknown;
      expect(JSON.stringify(graph)).not.toMatch(/"(?:skills|tar)"\s*:/u);
      const audited = await execute('pnpm', ['audit', '--prod', '--audit-level=moderate', '--json'], { cwd: consumer });
      const audit = JSON.parse(audited.stdout) as { metadata: { vulnerabilities: Record<string, number> } };
      expect(Object.values(audit.metadata.vulnerabilities).every((count) => count === 0)).toBe(true);
      const installed = join(consumer, 'node_modules/@neottia/distribution');
      const require = createRequire(import.meta.url);
      expect(await readFile(join(installed, 'dist/vendor/skills/licenses/skills-third-party.txt'), 'utf8')).toBe(
        await readFile(join(dirname(require.resolve('skills/package.json')), 'ThirdPartyNoticeText.txt'), 'utf8'),
      );
      const entry = join(installed, 'dist/index.js');
      const result = await stage(root, entry, archive([{ path: 'demo/SKILL.md', content: skill }]));
      expect(result).toMatchObject({ ok: true, assets: [{ content: skill }] });
    },
    30_000,
  );
});
