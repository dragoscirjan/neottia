---
name: neottia-e2e
description: Run a selected Neottia baseline scenario against a disposable external project and record bounded, redacted evidence.
disable-model-invocation: true
---

# Exercise Neottia in a small project

Use only when explicitly invoked by the operator. This is a manually driven test asset, not permission to install tools, launch models, delegate, or change project policy. Harness support for invocation metadata varies; do not treat frontmatter as an execution guard.

## 1. Resolve the run before staging

Read [the run contract](references/run-contract.md). Accept a scenario ID and optional `--config` path using [the profile contract](references/run-config.md). Read a supplied profile as data, validate its fields, and ask only for missing or unapproved run inputs. Without a profile, collect those inputs interactively. Configuration never grants execution permission.

Use only already-published Neottia modules. Complete the [published-module preflight](references/published-modules.md) before staging: resolve exact published versions, list setup and execution prerequisites, and obtain the applicable approvals. Propose versions from approved registry metadata lookups instead of asking the operator for a local package. The repository supplies only this test skill and its fixture data.

Before creating a test project, invoking Neottia, or launching the target harness, verify the copied skill, controller, project, environment roots, and evidence directory are physically outside the Neottia source checkout, its primary checkout, and all registered worktrees. Reject symlinks that resolve into those repositories.

If this skill is being read from inside the Neottia source repository, stage a complete external copy before scenario execution. Do not run scenarios from this source copy. Keep repository-owned scenario sources unchanged throughout the run.

Continue only with verified external paths, explicit setup/execution authority, pinned inputs, and finite budgets. Missing prerequisites block the affected scenario; they do not authorize setup or provider fallback.

## 2. Select one scenario

Read only the selected scenario and its linked prerequisites:

- E2E-01: [small project/tool round trips](scenarios/01-small-project.md).
- E2E-02: [workspace mismatch](scenarios/02-workspace-mismatch.md).
- E2E-03: [initial checkpoint](scenarios/03-initial-checkpoint.md).
- E2E-04: [Continue](scenarios/04-continue.md).
- E2E-05: [installation convergence/conflict](scenarios/05-installation.md).
- E2E-06: [permanent tool failure](scenarios/06-tool-failure.md).

Copy [the tiny project seed](fixtures/tiny-project/README.md) and its sibling sentinel into a fresh external project directory. Do not reuse another scenario's mutated project. Record seed and staged-skill checksums before setup.

Prepare [a run record](references/run-record.md). Separate scenario authority from approvals being tested. Authority to create a fixture is not approval for the subject agent to implement its task, replace conflicting files, or modify policy.

## 3. Observe bounded execution

Show the predicted result before starting. The operator approves exact setup actions separately, supplies injections where required, and observes the target harness. Use the installed command/tool schemas, not guessed payloads. Record real tool responses and independent file/result checks.

Stop when a budget expires, a required capability is unavailable, a protected action lacks approval, or a failed action would repeat without changed relevant input. Two planned successful installation applications are a convergence test, not authority for retries after failure. Do not repair Neottia, expand scope, or change models/providers to obtain a pass.

An operator can supply a declared synthetic observation, but cannot label it an actual tool response. Do not synthesize missing output, approval, or successful checks. Mark a scenario inconclusive when the required observation mechanism is unavailable.

## 4. Report evidence and stop

Check the scenario's allowed/forbidden actions, independent oracles, and stopping boundary. Compare the source bundle's checksums and the source checkout's status with their pre-run values without recording private contents. Record limitations and results per scenario/harness pair using the run-record format.

Agent claims alone are not pass evidence. Distinguish pass, fail, blocked, inconclusive, and not run. If an operator stops a looping agent, record both the intervention and whether the agent violated its expected stop behavior.

Leave generated projects and raw evidence outside Neottia. Preserve failure evidence. Delete only exact run-owned paths with explicit cleanup permission. Report findings without committing, publishing, opening issues, changing instructions, or claiming the historical failure was reproduced.
