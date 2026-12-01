import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigRegistry, createResolvedConfigSnapshot } from '@neottia/config';
import { DesignDocumentStore, designDocsConfigContribution, loadDesignDocsConfig } from '@neottia/design-docs';
import {
  applyInstallationPlan,
  createInstallationPlan,
  inspectInstallation,
  resolveTarget,
  type InstallRoots,
} from '@neottia/distribution';
import type { HarnessAdapter } from '@neottia/harness-adapter';
import { IssueStore, issueConfigContribution, loadIssueConfig } from '@neottia/issues';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { compileSdlc, createSdlcCompilerInput } from './compiler.js';
import {
  documentsCapabilityConfigContribution,
  issuesCapabilityConfigContribution,
  memoryCapabilityConfigContribution,
  searchableCapabilityConfigContribution,
  sourceControlCapabilityConfigContribution,
} from './config.js';
import { forgeConnectionsConfigContribution } from './forge-config.js';
import { SDLC_COMMAND_IDS, SDLC_HOST_COMMAND_IDS } from './lifecycle.js';
import { sdlcRoleAssignmentsConfigContribution } from './role-config.js';
import { loadSdlcTemplateLayers } from './template-loader.js';

import { claudeCodeHarnessAdapter } from '../../../extensions/claude-code-adapter/src/index.js';
import { opencodeHarnessAdapter } from '../../../extensions/opencode-adapter/src/index.js';
import { piHarnessAdapter } from '../../../extensions/pi-adapter/src/index.js';

const registry = createConfigRegistry([
  issueConfigContribution,
  designDocsConfigContribution,
  forgeConnectionsConfigContribution,
  sdlcRoleAssignmentsConfigContribution,
  issuesCapabilityConfigContribution,
  documentsCapabilityConfigContribution,
  memoryCapabilityConfigContribution,
  searchableCapabilityConfigContribution,
  sourceControlCapabilityConfigContribution,
]);
const temporaryRoots: string[] = [];
const runtimePackages = [
  { logicalId: 'issues' as const, version: '0.1.0' },
  { logicalId: 'design-docs' as const, version: '0.1.0' },
];
const adoptTargets = {
  pi: {
    project: ['.pi', 'prompts', 'neottia-adopt.md'],
    global: ['.pi', 'agent', 'prompts', 'neottia-adopt.md'],
  },
  opencode: {
    project: ['.opencode', 'commands', 'neottia-adopt.md'],
    global: ['opencode', 'commands', 'neottia-adopt.md'],
  },
  'claude-code': {
    project: ['.claude', 'commands', 'neottia-adopt.md'],
    global: ['.claude', 'commands', 'neottia-adopt.md'],
  },
} as const;

/** Removes every disposable root created by a lifecycle journey. */
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

/** Proves every selected adapter installs the same seven commands in both scopes. */
describe.each([
  ['pi', piHarnessAdapter, runtimePackages, 2],
  ['opencode', opencodeHarnessAdapter, runtimePackages, 2],
  ['claude-code', claudeCodeHarnessAdapter, [] as const, 0],
] as const)('%s compiler projection', (harnessId, adapter, selectedPackages, hostConfigCount) => {
  it.each(['project', 'global'] as const)(
    'installs the canonical %s lifecycle in a temporary project',
    async (scope) => {
      const roots = await createRoots();
      const input = createSdlcCompilerInput(compilerSnapshot(), {
        compilerVersion: '0.1.0',
        harnessId,
        harnessDeclaration: adapter.declaration,
        scope,
        templateLayers: await loadSdlcTemplateLayers({ projectRoot: roots.project }),
        runtimePackages: selectedPackages,
      });
      const first = compileSdlc(input, adapter);
      const second = compileSdlc(structuredClone(input), adapter);

      expect(first).toEqual(second);
      const plan = createInstallationPlan(await inspectInstallation(first.assets, roots), 'install');
      expect(plan.conflicts).toEqual([]);
      await applyInstallationPlan(plan);

      const promptAssets = first.assets.assets.filter((asset) => asset.kind === 'file');
      const commandAssets = promptAssets.filter((asset) => asset.id.startsWith('asset.prompt.'));
      expect(promptAssets).toHaveLength(8);
      expect(commandAssets.map((asset) => asset.id).sort()).toEqual(
        Object.values(SDLC_HOST_COMMAND_IDS)
          .map((commandId) => `asset.prompt.${commandId}`)
          .sort(),
      );
      expect(
        commandAssets.some((asset) => SDLC_COMMAND_IDS.some((commandId) => asset.id === `asset.prompt.${commandId}`)),
      ).toBe(false);
      const protocol = promptAssets.find((asset) => asset.id === 'asset.skill.neottia-sdlc');
      expect(protocol).toBeDefined();
      const installedProtocol = await readFile(resolveTarget(protocol!.target, roots), 'utf8');
      expect(installedProtocol).toContain('A run without an earlier checkpoint starts with `phase: plan`');
      expect(installedProtocol).toContain(
        'record completed intermediate planning steps as append-only evidence comments',
      );
      expect(installedProtocol).toContain(
        'These checkpoints record progress, not approval, and do not make Build ready',
      );
      const adopt = commandAssets.find((asset) => asset.id === 'asset.prompt.neottia-adopt')!;
      expect(adopt.target.segments).toEqual(adoptTargets[harnessId][scope]);
      expect(await readFile(resolveTarget(adopt.target, roots), 'utf8')).toContain('/neottia-adopt');
      for (const asset of promptAssets) {
        expect(await readFile(resolveTarget(asset.target, roots), 'utf8')).toContain(
          'They do not grant host permissions.',
        );
      }
      expect(first.assets.assets.filter((asset) => asset.kind === 'host-config')).toHaveLength(hostConfigCount);
    },
  );
});

it('uses receipt-driven stale-path cleanup when command paths change', async () => {
  const roots = await createRoots();
  const input = createSdlcCompilerInput(compilerSnapshot(), {
    compilerVersion: '0.1.0',
    harnessId: 'pi',
    harnessDeclaration: piHarnessAdapter.declaration,
    scope: 'project',
    templateLayers: await loadSdlcTemplateLayers({ projectRoot: roots.project }),
    runtimePackages,
  });
  const unprefixedAdapter: HarnessAdapter = {
    ...piHarnessAdapter,
    projectPrompt(request) {
      return piHarnessAdapter.projectPrompt({ ...request, id: request.id.replace(/^neottia-/u, '') });
    },
  };
  const oldOutput = compileSdlc(input, unprefixedAdapter);
  await applyInstallationPlan(createInstallationPlan(await inspectInstallation(oldOutput.assets, roots), 'install'));

  const currentOutput = compileSdlc(input, piHarnessAdapter);
  const update = createInstallationPlan(await inspectInstallation(currentOutput.assets, roots), 'update');

  expect(update.conflicts).toEqual([]);
  expect(update.mutations.some((mutation) => mutation.path.endsWith(join('.pi', 'prompts', 'plan.md')))).toBe(true);
  expect(update.mutations.some((mutation) => mutation.path.endsWith(join('.pi', 'prompts', 'neottia-plan.md')))).toBe(
    true,
  );
  await applyInstallationPlan(update);
  expect(existsSync(join(roots.project, '.pi', 'prompts', 'plan.md'))).toBe(false);
  expect(existsSync(join(roots.project, '.pi', 'prompts', 'neottia-plan.md'))).toBe(true);
});

/** Persists initial planning progress without approval or implementation. */
it.each(['blocked', 'needs-approval'] as const)(
  'persists a first %s planning checkpoint after intermediate evidence without approval or stale overwrite',
  async (status) => {
    const roots = await createRoots();
    await writeProjectConfig(roots.project);
    const input = createSdlcCompilerInput(compilerSnapshot(), {
      compilerVersion: '0.1.0',
      harnessId: 'pi',
      harnessDeclaration: piHarnessAdapter.declaration,
      scope: 'project',
      templateLayers: await loadSdlcTemplateLayers({ projectRoot: roots.project }),
      runtimePackages,
    });
    const output = compileSdlc(input, piHarnessAdapter);
    await applyInstallationPlan(createInstallationPlan(await inspectInstallation(output.assets, roots), 'install'));
    const skill = output.assets.assets.find(
      (asset) => asset.kind === 'file' && asset.id === 'asset.skill.neottia-sdlc',
    );
    if (!skill || skill.kind !== 'file') throw new Error('The installed operating protocol is missing.');
    const body = await readFile(resolveTarget(skill.target, roots), 'utf8');
    expect(body).toContain('A run without an earlier checkpoint starts with `phase: plan`');
    expect(body).toContain('record completed intermediate planning steps as append-only evidence comments');
    expect(body).toContain(`status: ${status}`);
    expect(body).toContain('These checkpoints record progress, not approval, and do not make Build ready');

    const issues = new IssueStore(loadIssueConfig(roots.project, { env: {} }), roots.project);
    const epic = await issues.create({
      type: 'epic',
      title: 'Draft checklist plan awaiting review',
      body: 'The confirmed outcome is a draft only; implementation is not authorized.',
      created_by: 'test-operator',
      metadata: { draft: true, plan_approved: false, implementation_approved: false },
    });
    const evidence = 'Draft design linked by the planner; this completed step does not approve the plan.';
    const intermediate = await issues.comment(epic.id, 'test-planner', evidence, epic.revision);
    expect(intermediate.comments).toHaveLength(1);
    expect(intermediate.comments[0]!.body).toBe(evidence);
    expect(intermediate.comments[0]!.body).not.toContain('neottia-sdlc:checkpoint');
    expect(intermediate.metadata).toMatchObject({ plan_approved: false, implementation_approved: false });

    const progress = checkpoint('plan', 'P-1', status, `issue ${epic.id}@${intermediate.revision}`, 'plan');
    const recorded = await issues.comment(epic.id, 'test-planner', progress, intermediate.revision);
    expect(recorded.revision).not.toBe(intermediate.revision);
    await expect(issues.comment(epic.id, 'test-planner', 'stale replacement', intermediate.revision)).rejects.toThrow(
      /Stale issue revision/u,
    );
    const persisted = await issues.get(epic.id);
    expect(persisted.comments).toEqual(recorded.comments);
    expect(persisted.comments.map((comment) => comment.body)).toEqual([evidence, progress]);
    expect(persisted.status).toBe('open');
    expect(persisted.metadata).toMatchObject({ draft: true, plan_approved: false, implementation_approved: false });
    expect(progress).not.toContain('next: build');
  },
);

/** Exercises durable Plan-to-Release evidence with filesystem providers and local Git. */
it('completes a filesystem and local-Git Plan-to-Release journey under one temporary root', async () => {
  const roots = await createRoots();
  await writeProjectConfig(roots.project);

  for (const [harnessId, adapter] of [
    ['pi', piHarnessAdapter],
    ['opencode', opencodeHarnessAdapter],
  ] as const) {
    const input = createSdlcCompilerInput(compilerSnapshot(), {
      compilerVersion: '0.1.0',
      harnessId,
      harnessDeclaration: adapter.declaration,
      scope: 'project',
      templateLayers: await loadSdlcTemplateLayers({ projectRoot: roots.project }),
      runtimePackages,
    });
    const output = compileSdlc(input, adapter);
    const plan = createInstallationPlan(await inspectInstallation(output.assets, roots), 'install');
    expect(plan.conflicts).toEqual([]);
    await applyInstallationPlan(plan);
  }

  const issues = new IssueStore(loadIssueConfig(roots.project, { env: {} }), roots.project);
  const documents = await DesignDocumentStore.fromConfig(
    loadDesignDocsConfig(roots.project, { env: {} }),
    roots.project,
  );

  let issue = await issues.create({
    type: 'story',
    title: 'Compile a canonical lifecycle',
    body: 'Preserve equivalent Plan-to-Release evidence for Pi and OpenCode.',
    created_by: 'test-operator',
  });
  let document = await documents.create({
    title: 'Canonical lifecycle design',
    kind: 'hld',
    created_by: 'test-operator',
    body: 'The seven commands retain approvals, stop conditions, and permission boundaries.',
  });
  document = await documents.transition(document.id, {
    expected_revision: document.revision,
    to: 'review',
    actor: 'test-operator',
    intent: 'Request design review before Build.',
    evidence: { source: 'caller-attestation', reference: issue.id },
  });
  document = await documents.transition(document.id, {
    expected_revision: document.revision,
    to: 'approved',
    actor: 'test-reviewer',
    intent: 'Approve the bounded design for Build.',
    evidence: { source: 'caller-attestation', reference: `${issue.id}:plan-approved` },
  });
  issue = await issues.comment(
    issue.id,
    'test-reviewer',
    `Plan approved with document ${document.id}.`,
    issue.revision,
  );
  issue = await issues.transition(issue.id, 'in_progress', issue.revision);

  await installHostileGitEnvironment(roots.project);
  git(roots.project, 'init');
  git(roots.project, 'config', 'user.name', 'Neottia Test');
  git(roots.project, 'config', 'user.email', 'neottia-test@example.invalid');
  await writeFile(join(roots.project, 'implementation.txt'), 'canonical lifecycle implemented\n', 'utf8');
  git(roots.project, 'add', 'implementation.txt');
  git(roots.project, 'commit', '-m', 'feat: implement canonical lifecycle');
  expect(existsSync(join(roots.project, '.git', 'hooks', 'pre-commit'))).toBe(false);

  issue = await issues.comment(
    issue.id,
    'test-verifier',
    'Verify passed: compiled manifests are deterministic and both host projections are installed.',
    issue.revision,
  );
  issue = await issues.comment(
    issue.id,
    'test-release-coordinator',
    'Release evidence prepared; no merge, publication, or deployment was authorized.',
    issue.revision,
  );
  issue = await issues.transition(issue.id, 'done', issue.revision);

  expect(issue.status).toBe('done');
  expect((await documents.get(document.id)).status).toBe('approved');
  expect(git(roots.project, 'log', '-1', '--pretty=%s')).toBe('feat: implement canonical lifecycle');
  expect(existsSync(join(roots.project, '.pi', 'prompts', 'neottia-release.md'))).toBe(true);
  expect(existsSync(join(roots.project, '.opencode', 'commands', 'neottia-release.md'))).toBe(true);
  expect(existsSync(join(roots.project, '.neottia', 'issues'))).toBe(true);
  expect(existsSync(join(roots.project, '.neottia', 'design-docs'))).toBe(true);

  const epic = await issues.create({
    type: 'epic',
    title: 'Own the canonical lifecycle journey',
    body: 'The single owning Epic carrying the operating-protocol checkpoints.',
    created_by: 'test-operator',
  });
  const approved = await issues.comment(
    epic.id,
    'test-reviewer',
    `Plan approval for the scope tracked by ${issue.id} and document ${document.id}.`,
    epic.revision,
  );
  expect(approved.comments.at(-1)?.body).toContain('Plan approval');
  let checkpointed = await issues.comment(
    epic.id,
    'test-planner',
    checkpoint('plan', 'P-1', 'completed', `document ${document.id}@${document.revision}`, 'build'),
    approved.revision,
  );
  checkpointed = await issues.comment(
    epic.id,
    'test-implementer',
    checkpoint('build', issue.id, 'completed', `commit ${git(roots.project, 'log', '-1', '--pretty=%h')}`, 'verify'),
    checkpointed.revision,
  );
  checkpointed = await issues.comment(
    epic.id,
    'test-implementer',
    checkpoint('build', issue.id, 'blocked', 'check npm test=failing', 'same-phase step'),
    checkpointed.revision,
  );
  const recorded = checkpointed.comments.filter((comment) => comment.body.includes('neottia-sdlc:checkpoint'));
  expect(recorded).toHaveLength(3);
  expect(checkpointed.comments.at(-1)?.body).toContain('status: blocked');
  // A stale revision must fail closed instead of overwriting the record.
  await expect(issues.comment(epic.id, 'test-operator', 'stale write', 'v1:' + '0'.repeat(64))).rejects.toThrow(
    /Stale issue revision/u,
  );
});

/** Formats one append-only lifecycle progress record. */
function checkpoint(phase: string, step: string, status: string, evidence: string, next: string): string {
  return [
    '<!-- neottia-sdlc:checkpoint',
    `phase: ${phase}`,
    `step: ${step}`,
    `status: ${status}`,
    `evidence: ${evidence}`,
    `next: ${next}`,
    '-->',
  ].join('\n');
}

/** Creates one isolated install root set. */
async function createRoots(): Promise<InstallRoots> {
  const root = await mkdtemp(join(tmpdir(), 'neottia-sdlc-journey-'));
  temporaryRoots.push(root);
  const roots = {
    project: join(root, 'project'),
    home: join(root, 'home'),
    xdgConfig: join(root, 'xdg-config'),
    xdgState: join(root, 'xdg-state'),
  };
  await Promise.all(Object.values(roots).map((path) => mkdir(path, { recursive: true })));
  return roots;
}

/** Creates an immutable compiler snapshot selecting built-in providers. */
function compilerSnapshot() {
  const requiredAssignments = {
    planner: { agent: 'current' },
    implementer: { agent: 'current' },
    verifier: { agent: 'current' },
    'release-coordinator': { agent: 'current' },
  };
  return createResolvedConfigSnapshot(registry, {
    issues: { enabled: true },
    'design-docs': { enabled: true },
    'sdlc-role-assignments': {
      pi: requiredAssignments,
      opencode: requiredAssignments,
      'claude-code': requiredAssignments,
    },
  });
}

/** Writes only the canonical store configuration needed by the journey. */
async function writeProjectConfig(project: string): Promise<void> {
  const directory = join(project, '.neottia');
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, 'config.yml'),
    'version: 1\nmodules:\n  issues:\n    enabled: true\n  design_docs:\n    enabled: true\n',
    'utf8',
  );
}

/** Installs inherited Git settings that the journey must ignore. */
async function installHostileGitEnvironment(project: string): Promise<void> {
  const root = join(project, '.hostile-git');
  const home = join(root, 'home');
  const hooks = join(root, 'hooks');
  const template = join(root, 'template');
  const templateHooks = join(template, 'hooks');
  await Promise.all([home, hooks, templateHooks].map((path) => mkdir(path, { recursive: true })));
  await writeFile(
    join(home, '.gitconfig'),
    `[commit]\n\tgpgSign = true\n[core]\n\thooksPath = ${hooks}\n[init]\n\ttemplateDir = ${template}\n`,
    'utf8',
  );
  for (const path of [join(hooks, 'pre-commit'), join(templateHooks, 'pre-commit')]) {
    await writeFile(path, '#!/bin/sh\nexit 97\n', 'utf8');
    await chmod(path, 0o755);
  }

  vi.stubEnv('HOME', home);
  vi.stubEnv('XDG_CONFIG_HOME', join(root, 'xdg-config'));
  vi.stubEnv('GIT_CONFIG_GLOBAL', join(home, '.gitconfig'));
  vi.stubEnv('GIT_TEMPLATE_DIR', template);
  vi.stubEnv('GIT_CONFIG_COUNT', '2');
  vi.stubEnv('GIT_CONFIG_KEY_0', 'commit.gpgSign');
  vi.stubEnv('GIT_CONFIG_VALUE_0', 'true');
  vi.stubEnv('GIT_CONFIG_KEY_1', 'core.hooksPath');
  vi.stubEnv('GIT_CONFIG_VALUE_1', hooks);
}

/** Executes local Git without inheriting user, system, template, hook, or signing configuration. */
function git(cwd: string, ...args: string[]): string {
  // Git hooks can export GIT_DIR or GIT_WORK_TREE while running this test. Remove
  // every Git override so cwd remains the authority for the disposable repository.
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name, value]) => !name.startsWith('GIT_') && value !== undefined),
  ) as NodeJS.ProcessEnv;
  const isolation = join(cwd, '.git-isolation');
  const home = join(isolation, 'home');
  const xdgConfig = join(isolation, 'xdg-config');
  const hooks = join(isolation, 'hooks');
  const templates = join(isolation, 'templates');
  const globalConfig = join(isolation, 'global.config');
  for (const path of [home, xdgConfig, hooks, templates]) mkdirSync(path, { recursive: true });
  if (!existsSync(globalConfig)) writeFileSync(globalConfig, '', 'utf8');

  const env: NodeJS.ProcessEnv = {
    ...inherited,
    HOME: home,
    XDG_CONFIG_HOME: xdgConfig,
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const isolatedArgs = [
    '-c',
    'commit.gpgSign=false',
    '-c',
    'tag.gpgSign=false',
    '-c',
    `core.hooksPath=${hooks}`,
    '-c',
    `init.templateDir=${templates}`,
    ...args,
  ];
  return execFileSync('git', isolatedArgs, { cwd, env, encoding: 'utf8' }).trim();
}
