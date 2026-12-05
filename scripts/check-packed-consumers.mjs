import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Deliberately network-enabled packaging/security validation, separate from deterministic default tests.
const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const manifestPath = require.resolve('vitest/package.json');
const { bin } = require(manifestPath);
const cli = join(dirname(manifestPath), typeof bin === 'string' ? bin : bin.vitest);
const directory = await mkdtemp(join(tmpdir(), 'neottia-packed-consumer-validation-'));
const report = join(directory, 'results.json');
const result = spawnSync(
  process.execPath,
  [
    cli,
    'run',
    '--root',
    root,
    'packages/distribution/src/bundled-skills.test.ts',
    'packages/repository-store/scripts/native-tools.spec.mjs',
    '--reporter=json',
    `--outputFile=${report}`,
  ],
  {
    cwd: root,
    env: { ...process.env, NEOTTIA_TEST_PACKED_CONSUMERS: '1' },
    stdio: 'inherit',
    shell: false,
  },
);
if (result.error) throw result.error;
if (result.status !== 0) {
  try {
    const results = JSON.parse(await readFile(report, 'utf8'));
    for (const suite of results.testResults ?? []) {
      for (const check of suite.assertionResults ?? []) {
        if (check.status === 'failed') console.error(`${check.fullName}\n${(check.failureMessages ?? []).join('\n')}`);
      }
    }
  } catch {
    // The failed process remains authoritative when it could not produce a readable report.
  }
  console.error(`Packed-consumer validation failed. Report retained at ${report}.`);
  process.exitCode = result.status ?? 1;
} else {
  const results = JSON.parse(await readFile(report, 'utf8'));
  if (!results.success || results.numFailedTests !== 0 || results.numPendingTests !== 0 || results.numPassedTests === 0)
    throw new Error(`Packed-consumer validation did not run every required check. Report retained at ${report}.`);
  console.log(
    `Packed-consumer validation: ${results.numPassedTests} passed, no skipped checks. Live installs and audits passed.`,
  );
  await rm(directory, { recursive: true, force: true });
}
