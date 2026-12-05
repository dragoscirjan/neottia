import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, it } from 'vitest';

const execute = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const temporary = [];
afterEach(async () => Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

function fixtureParent(platform, environment, temporaryDirectory) {
  // MSBuild still limits intermediate paths; use the runner's shorter Windows temp root when available.
  return platform === 'win32' && environment.RUNNER_TEMP ? environment.RUNNER_TEMP : temporaryDirectory;
}

async function fixture() {
  const path = await mkdtemp(join(fixtureParent(process.platform, process.env, tmpdir()), 'nt-'));
  temporary.push(path);
  return path;
}

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

describe('packaged native source-build tool', () => {
  it.each([
    ['win32', { RUNNER_TEMP: 'D:\\a\\_temp' }, 'C:\\Users\\runneradmin\\AppData\\Local\\Temp', 'D:\\a\\_temp'],
    ['win32', {}, 'C:\\local-temp', 'C:\\local-temp'],
    ['freebsd', { RUNNER_TEMP: '/host-only/temp' }, '/tmp', '/tmp'],
  ])(
    'selects the fixture parent without changing package layout, platform=%s, env=%j',
    (platform, env, fallback, expected) => {
      assert.equal(fixtureParent(platform, env, fallback), expected);
    },
  );
  it.each(['install-native.mjs', 'build-native.mjs'])('runs the CLI through an owned path alias, %s', async (name) => {
    const path = await fixture();
    const real = join(path, 'package');
    const scripts = join(real, 'scripts');
    await mkdir(scripts, { recursive: true });
    for (const file of ['install-native.mjs', 'build-native.mjs', 'native-prebuild.mjs'])
      await cp(join(root, 'scripts', file), join(scripts, file));
    const alias = join(path, 'alias');
    await symlink(real, alias, 'junction');
    const entry = join(alias, 'scripts', name);
    const env = { ...process.env, NEOTTIA_REPOSITORY_STORE_FORCE_SOURCE_BUILD: '1' };
    const imported = await execute(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `await import(${JSON.stringify(pathToFileURL(entry).href)}); console.log('import-only');`,
      ],
      { cwd: path, env },
    );
    assert.equal(imported.stdout.trim(), 'import-only');
    assert.equal(imported.stderr, '');
    // Missing tool is intentional: verify actual CLI dispatch without a compiler or network.
    const operation = execute(process.execPath, [entry], { cwd: path, env });
    if (name === 'build-native.mjs')
      await assert.rejects(operation, (error) => /packaged native source-build tool is missing/u.test(error.stderr));
    else assert.match((await operation).stderr, /packaged native source-build tool is missing/u);
  });
  it.each([false, true])('extracts fresh streamed headers and verifies checksums, corrupt=%s', async (corrupt) => {
    const path = await fixture();
    const tool = join(path, 'tool');
    await cp(join(root, 'dist/native-tools/node-gyp'), tool, { recursive: true });
    const versions = JSON.parse(await readFile(join(tool, 'versions.json'), 'utf8'));
    assert.equal(versions['node-gyp'], '12.4.0');
    assert.equal(versions.tar, '8.1.2');
    const version = process.versions.node;
    const name = `node-v${version}-headers.tar.gz`;
    const headerRoot = join(path, `node-v${version}`, 'include', 'node');
    await mkdir(headerRoot, { recursive: true });
    await writeFile(join(headerRoot, 'node.h'), '// controlled header fixture\n');
    const tarball = join(path, name);
    await execute('tar', ['-czf', tarball, '-C', path, `node-v${version}`]);
    const archive = await readFile(tarball);
    const library = Buffer.from('controlled import-library fixture');
    const requests = [];
    const server = createServer((request, response) => {
      requests.push(request.url);
      if (request.url.endsWith(name)) return response.end(archive);
      if (request.url.endsWith('/node.lib')) return response.end(library);
      if (request.url.endsWith('/SHASUMS256.txt'))
        return response.end(
          [
            `${corrupt ? '0'.repeat(64) : digest(archive)}  ${name}`,
            `${digest(library)}  win-x64/node.lib`,
            `${digest(library)}  win-arm64/node.lib`,
            '',
          ].join('\n'),
        );
      response.writeHead(404);
      response.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      const args = [
        join(tool, 'bin/node-gyp.js'),
        'install',
        `--target=${version}`,
        `--devdir=${join(path, 'headers')}`,
        `--dist-url=http://127.0.0.1:${address.port}`,
        '--loglevel=error',
      ];
      const operation = execute(process.execPath, args, {
        cwd: path,
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          WINDIR: process.env.WINDIR,
          HOME: path,
          USERPROFILE: path,
          TMPDIR: path,
          TEMP: path,
          TMP: path,
        },
      });
      if (corrupt) await assert.rejects(operation, (error) => /checksum|SHA256|shasum/iu.test(error.stderr));
      else {
        await operation;
        assert.match(
          await readFile(join(path, 'headers', version, 'include/node/node.h'), 'utf8'),
          /controlled header/,
        );
      }
      assert.equal(
        requests.some((url) => url.endsWith(name)),
        true,
      );
      assert.equal(
        requests.some((url) => url.endsWith('/SHASUMS256.txt')),
        true,
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it.runIf(process.env.NEOTTIA_TEST_PACKED_CONSUMERS === '1')(
    'builds the native addon from a clean packed consumer without node-gyp or tar dependencies',
    async () => {
      const path = await fixture();
      const packed = join(path, 'packed');
      await mkdir(packed);
      await execute('pnpm', ['pack', '--pack-destination', packed], { cwd: root });
      const archive = (await readdir(packed)).find((name) => name.endsWith('.tgz'));
      assert.ok(archive);
      const consumer = join(path, 'c');
      await mkdir(consumer);
      await writeFile(
        join(consumer, 'package.json'),
        JSON.stringify({
          name: 'neottia-native-tool-consumer',
          private: true,
          dependencies: { '@neottia/repository-store': `file:${join(packed, archive)}` },
        }),
      );
      await execute('pnpm', ['install', '--ignore-scripts'], { cwd: consumer });
      const graph = await execute('pnpm', ['list', '--prod', '--depth', 'Infinity', '--json'], { cwd: consumer });
      assert.doesNotMatch(graph.stdout, /"(?:node-gyp|tar)"\s*:/u);
      const audit = await execute('pnpm', ['audit', '--prod', '--audit-level=moderate', '--json'], {
        cwd: consumer,
      }).catch((error) => {
        throw new Error(`Packed consumer audit failed: ${error.stdout || error.message}`);
      });
      assert.equal(
        Object.values(JSON.parse(audit.stdout).metadata.vulnerabilities).every((count) => count === 0),
        true,
      );
      const installed = join(consumer, 'node_modules', '@neottia', 'repository-store');
      const installedBuild = await execute(process.execPath, ['scripts/install-native.mjs'], {
        cwd: installed,
        env: { ...process.env, NEOTTIA_REPOSITORY_STORE_FORCE_SOURCE_BUILD: '1' },
      });
      assert.match(installedBuild.stdout, /built the native backend from source/u);
      const receipt = JSON.parse(
        await readFile(join(installed, 'build/Release/repository_store_native.integrity.json'), 'utf8'),
      );
      assert.equal(receipt.origin, 'source-build');
      await execute(
        process.execPath,
        [
          '--input-type=module',
          '--eval',
          "const store = await import('./dist/index.js'); const root = await store.resolveManagedRoot({ authorityRoot: process.argv[1], limits: store.DEFAULT_STORE_LIMITS }); await store.withRepositoryLease(root, async () => {});",
          path,
        ],
        { cwd: installed },
      );
    },
    process.platform === 'win32' ? 120_000 : 30_000,
  );
});
