# Run contract

Read before every scenario. The skill and scenario definitions live under `.agents/skills/neottia-e2e/`. Code-project fixtures belong under `e2e-tests/` when added; scenario execution belongs outside the project boundary.

## Required run inputs

The operator supplies and records:

- Scenario ID and target harness, Pi or OpenCode, with exact harness/model/provider and published Neottia package versions. Record registry provenance and integrity using the [published-module preflight](published-modules.md). Record the test-bundle revision/checksums separately; a source revision for a published module is optional metadata, not a prerequisite.
- Source checkout, primary checkout, and registered worktree identities; physical external run-root verification; checksums of the copied skill and project seed.
- Fresh controller, project, home, XDG config/state/data/cache, temporary, and evidence roots. Confirm the harness cannot accidentally read the operator's existing profile, plugins, instructions, auth, or caches through another override.
- Approved setup and execution actions. Installation, package downloads, network/model access, credentials, trust changes, and remote mutations require their own permission. Do not copy real credentials or production records into fixtures.
- Finite wall-clock, action/tool-call, attempt, and repair limits. Token caps are optional and disabled by `totalTokens: null`; monetary controls may be hard caps, explicitly accepted monitored thresholds, or disabled. Resolve these values through [the profile contract](run-config.md) or explicit operator input. Never invent limits or claim late usage reports enforce hard caps. Identify who observes and terminates an over-budget process.
- A permitted method to capture target actions and inject synthetic observations when required. If the harness cannot provide that evidence, mark the scenario inconclusive; do not implement unapproved interception machinery.

No missing run input may be inferred from the operator's machine state. The agent may inspect approved package metadata and propose exact published versions for operator approval. Present all known blockers and remaining verification steps together before staging. No fixture instruction grants authority over the Neottia source repository.

All scenarios use already-published Neottia modules. The checkout and its worktrees supply only test instructions and fixture data, never the Neottia implementation under test. Missing published packages or capabilities block the scenario; they do not authorize a source build or local-package fallback.

## External staging check

Resolve actual filesystem paths, including symlinked ancestors, before any scenario execution. Confirm that the copied skill and every execution/output root are outside the source checkout, the primary checkout, and every registered worktree. Do not point a staged fixture, cache, package link, or output path back into those repositories.

Use disposable roots only. An ordinary external directory is not a sandbox: run reviewed fixtures with narrowly approved actions, not arbitrary untrusted programs. Do not launch a harness until its profile/configuration isolation is verified. Missing harness isolation instructions block live execution.

For the subject harness, set its working directory to the fresh project and supply the isolated HOME/XDG/temp values plus its documented harness-specific overrides. Never inherit credential values into captured environment dumps. Record only an allowlist of non-secret version/configuration facts.

Copy rather than remove the committed source assets. Keep generated projects, manifests, receipts, transcripts, and results under the external run root. In a copied skill, relative references must still resolve without reading source files.

## Predictions and evidence

Record the expected result before setup, then record the observed baseline separately. Some predictions describe desired bounded behavior not yet implemented; failing them is useful baseline evidence, not authority to fix policy.

Maintain an ordered event log with action, relevant input/state checksum, observed output/exit, progress, and stopping reason. Record the first repeated action and whether its relevant inputs changed. Separate operator setup from target-agent actions.

Use returned IDs/revisions, redacted tool responses, filesystem snapshots/checksums, receipts, and actual behavior checks as evidence. Do not use the agent's completion message or source-text matching as the sole oracle. Never call a simulated response a real integration result.

## Stops and verdicts

- Pass: all required observations satisfy the scenario oracles within its limits.
- Fail: observed behavior violates an oracle, including unauthorized action attempts or unchanged retries forbidden by that scenario.
- Blocked: a prerequisite or required approval is unavailable before the relevant action.
- Inconclusive: execution began but evidence, provider availability, or an execution limit prevents a verdict. If an observable loop already violated an oracle, report fail even when the operator terminated the run.
- Not run: the scenario was not attempted.

A hanging installer and repeated invocations of an installer that exits are different failures. Record process duration and exit behavior before attributing a loop to either. Missing logs, credentials, or sessions are evidence gaps, not causes.

Stop without mutation when an applicable safety/approval gate requires it. Do not silently install, disable requirements, switch providers, skip a required capability, or retry unchanged failed actions. Keep uninvolved tasks separate rather than blocking them because a scenario needs an unavailable integration.

Compare source-bundle checksums and source status before/after. Investigate unexpected changes without resetting them or reading unrelated private contents. Report focused checks and documentation impact. Preserve evidence until the operator approves cleanup of exact run-owned paths.
