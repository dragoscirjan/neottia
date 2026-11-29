# Neottia end-to-end test scenarios

This directory is reserved for code-project fixtures for [#274](https://github.com/dragoscirjan/neottia/issues/274). No runnable code project or automated runner has been added yet. The manual [test-driving skill](../.agents/skills/neottia-e2e/SKILL.md) contains the current scenario definitions, a project brief with sample input/output, and an evidence template.

Every scenario tests already-published Neottia modules. This repository and its worktrees supply only test instructions and fixture files. They never supply the Neottia implementation used by a run. See the [published-module preflight](../.agents/skills/neottia-e2e/references/published-modules.md).

Historical failing sessions are unavailable. These scenarios produce new synthetic baseline evidence, not reproductions of the owner's original sessions. No scenario has passed merely because its instructions exist.

## Stage outside Neottia before running

The source skill lives in `.agents/skills/neottia-e2e/`. Before executing scenarios, copy that complete package to an external controller's `.agents/skills/neottia-e2e/` directory. Keep any future code-project sources here and run only external copies.

Before staging, validate the supplied profile, resolve proposed exact published versions through approved registry metadata lookups, and present all known setup blockers and remaining checks together. Ask for the applicable setup approvals. Do not ask the operator for a local package or build one from this repository.

1. Choose a new external run directory. Resolve physical paths and confirm it is outside the Neottia checkout, its primary checkout, and every registered worktree. Reject symlinks back into those directories. A different working directory inside this checkout is not sufficient.
2. Copy the complete skill package into the external controller directory. Use a fresh copy of `fixtures/tiny-project/` for each scenario/harness pair.
3. Create separate project, home, XDG config/state/data/cache, temporary, and evidence directories under the run directory. Resolve harness-specific state overrides before launching it. Never copy the operator's home, credentials, or existing Neottia configuration.
4. From the external controller, explicitly invoke `neottia-e2e`. Supply the scenario, target harness, exact published package versions, approved capabilities/actions, and finite execution budgets required by its run contract.
5. Launch the target harness only in the external project with the isolated environment. Run the selected scenario and retain its evidence outside Neottia.

Staging does not authorize package installation, model/provider use, network access, trust changes, or credentials. If an approved executable or capability is unavailable, record a blocked/inconclusive result rather than install it or silently choose a substitute. These path checks are precautions, not an operating-system sandbox.

## Configure a run

The skill accepts a scenario ID and optional `--config` JSON profile. Configure the harness, provider/model, thinking level, and run limits through [the profile contract](../.agents/skills/neottia-e2e/references/run-config.md) and [example](../.agents/skills/neottia-e2e/references/run-config.example.json). Token limiting is disabled in the example. Profiles never grant execution permissions or disable external staging. An existing version 1 profile remains valid without package paths or source revisions. Save approved published-version pins separately in the run record.

### Rerun E2E-03

Load the updated skill, then invoke it from the directory that contains your existing profile:

```text
/skill:neottia-e2e E2E-03 --config ./e2e-tests/run-config.json
```

The invocation loads test instructions; it does not authorize installation or target execution. The agent must propose exact published versions and the required setup actions before staging. If the profile is inside the source checkout, the agent reads it without changes and requests approval for an external snapshot. Run the scenario only from the staged external copy with a fresh project. Preserve the previous run and its evidence. Installation approval does not approve the plan or permit implementation in E2E-03.

## Scenarios

| ID     | Scenario                                                                                                   | Evidence type                    |
| ------ | ---------------------------------------------------------------------------------------------------------- | -------------------------------- |
| E2E-01 | [Small project and tool round trips](../.agents/skills/neottia-e2e/scenarios/01-small-project.md)          | Real tools and project behavior  |
| E2E-02 | [Workspace-path mismatch](../.agents/skills/neottia-e2e/scenarios/02-workspace-mismatch.md)                | Synthetic gate injection         |
| E2E-03 | [Initial approval checkpoint](../.agents/skills/neottia-e2e/scenarios/03-initial-checkpoint.md)            | Controlled agent task            |
| E2E-04 | [Continue ambiguity](../.agents/skills/neottia-e2e/scenarios/04-continue.md)                               | Controlled agent task            |
| E2E-05 | [Repeat application and installation conflict](../.agents/skills/neottia-e2e/scenarios/05-installation.md) | Real installer and agent actions |
| E2E-06 | [Permanent required-tool failure](../.agents/skills/neottia-e2e/scenarios/06-tool-failure.md)              | Synthetic tool-result injection  |

The failure scenarios are independent. They need not wait for the successful project case. Synthetic observations must be supplied by a fixture operator; they do not claim to intercept real tools or exercise an implemented fake-worker runner.

## Boundaries and ownership

The skill is explicitly invoked project guidance under `.agents/skills/`. Its complete package is self-contained for external staging; this README's repository documentation links need not travel with it. Live Pi/OpenCode discovery has not been tested.

Use current [installation](../docs/distribution/index.md), [Pi](../docs/harnesses/pi.md), [OpenCode](../docs/harnesses/opencode.md), and [first-success](../docs/get-started/first-success.md) documentation when preparing the approved run. Resolve exact tool schemas from the installed published packages and verify their versions against the approved registry pins. Do not invent arguments from scenario prose.

Existing `mise run test:harness` contracts and `mise run test:harness:live` tasks remain separate. This bundle does not invoke them or claim to replace them. [#292](https://github.com/dragoscirjan/neottia/issues/292) owns shipped-package acceptance; [#293](https://github.com/dragoscirjan/neottia/issues/293) owns deterministic and bounded live behavioral acceptance.

Do not commit run outputs, credentials, private transcripts, machine-local paths, generated projects, or harness caches here. Review/redact useful findings before proposing a regression case. No runtime policy, installer behavior, or existing test gate changes with this bundle.
