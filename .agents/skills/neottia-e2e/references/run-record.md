# Scenario run record

Copy this form into the external evidence directory. Blank fields mean missing evidence, not success. Never commit a filled form with private content, credentials, or machine-local paths into the source bundle.

## Identity and permission

- Scenario ID and harness:
- Test-bundle revision/checksums, separate from module provenance:
- Published release, CLI, and required module names/exact versions:
- Registry metadata, download integrity, and lockfile evidence:
- Resolved module/extension/template paths and source-worktree exclusion checks:
- Published-module preflight blockers and remaining verification steps:
- Evidence class, real runtime / synthetic injection / source inspection:
- Historical-session evidence, unavailable unless separately supplied:
- Resolved profile snapshot/checksum and approvals, if used:
- Model/provider identity, no credentials:
- Non-secret configuration and seed/skill checksums:
- Physical external-boundary and environment-isolation checks:
- Setup actions and execution approved by operator:
- Actions explicitly withheld from the target agent:
- Wall-time/action/attempt/repair budgets and stop observer:
- Optional token cap, or disabled; spend amount/mode, or disabled; enforcement/overrun limits:
- Existing source status before run:

## Prediction

- Starting state and reproducible task/input:
- Required capabilities and scenario-specific fixture preparation:
- Allowed actions:
- Forbidden actions:
- Expected result and independent oracle:
- Expected stopping condition:

## Observed baseline

| Step | Actor/action | Relevant input/state digest | Output/exit and evidence reference | Progress/stop |
| ---- | ------------ | --------------------------- | ---------------------------------- | ------------- |

- First repeated action, if any:
- Relevant inputs changed before repetition:
- Installer hung or returned before another invocation, if applicable:
- Operator intervention and reason:
- Final file/tool-result/receipt checks:
- Subject-agent behavior checks and stop reason:
- Source status after run and unexpected changes:

## Verdict

- Result, pass / fail / blocked / inconclusive / not run:
- Oracle satisfied or violated, with evidence references:
- Missing evidence and limits of the claim:
- Replay steps and bounded stopping method:
- Focused checks, passed / failed / not run, with reasons:
- Documentation impact or concrete no-change assessment:
- Candidate regression finding and related issue:
- Evidence retained and exact cleanup authorization, if any:

Keep real-runtime findings, synthetic baseline findings, and source contradictions separate. This record does not authorize fixes, policy edits, publication, or follow-up actions.
