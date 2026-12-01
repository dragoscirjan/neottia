# Operating protocol

Every compiled lifecycle command loads one shared skill named `neottia-sdlc`. The skill carries the operating protocol: how a run resolves its authority, records durable evidence, checkpoints phase progress where applicable, records approvals, and hands back after every stopping outcome. The running command always wins when the skill and the command text disagree.

Adapters project the skill identically for Pi, OpenCode, and Claude Code at `.pi/skills/neottia-sdlc/SKILL.md`, `.opencode/skills/neottia-sdlc/SKILL.md`, and `.claude/skills/neottia-sdlc/SKILL.md`.

## What the protocol covers

The compiled commands own lifecycle policy: transitions, approval points, stop conditions, role invocation, and provider instructions. The shared skill owns procedure:

- Plan, Build, Verify, Release, Continue, and Refresh each own exactly one Epic, resolved first or the command stops; Adopt is a standalone document-reorganization procedure;
- durable state lives only in the configured issue and document authorities, and every mutation carries the latest known revision, so a stale revision fails instead of overwriting;
- material progress is recorded as append-only comments and status transitions with acting role, intent, and evidence references;
- approval is explicit, current, and scoped to one action; silence, prior consent, and role assignment are not approval;
- command text does not grant host permissions.

## The checkpoint format

The protocol defines one durable checkpoint format for phase progress. A checkpoint is an append-only comment on the owning Epic:

```text
<!-- neottia-sdlc:checkpoint
phase: build
step: B-3
status: completed
evidence: issue EPIC-1@rev2; commit abc1234; check npm test=pass
next: verify
-->
```

`phase` is one of the four delivery phases. A run without an earlier checkpoint starts with `phase: plan`. Otherwise a checkpoint never writes a phase an earlier checkpoint does not support. `step` is a short stable identifier for the work item or action. `status` is `completed`, `blocked`, or `needs-approval`. `evidence` lists exact record references with revisions, commit hashes, and check results. `next` stores a delivery or recovery semantic command ID or the next same-phase step as a recommendation, never an invocation. Adopt is standalone and is never a checkpoint transition.

Before plan approval, a resolved Epic can record a planning blocker with `status: blocked`, or an approval wait with `status: needs-approval`. Both use `phase: plan` and `next: plan`.

Record completed intermediate planning steps before approval, such as creating a draft design, as append-only evidence comments on the owning Epic instead of completed checkpoints. These comments preserve evidence without defining a recovery phase or step. Blocking or waiting for approval still requires a checkpoint. For example:

```text
<!-- neottia-sdlc:checkpoint
phase: plan
step: P-1
status: needs-approval
evidence: issue EPIC-1@rev1; document HLD-1@rev1
next: plan
-->
```

This checkpoint records progress, not approval, and does not make Build ready. A `completed` plan checkpoint requires current recorded plan approval and recommends `next: build`. A progress-only comment never supplies that approval. Before an owning Epic is resolved, return candidates without writing a checkpoint.

Translate checkpoint semantic IDs before presenting commands to the user: `plan` means `/neottia-plan`; `build` means `/neottia-build`; `verify` means `/neottia-verify`; `release` means `/neottia-release`; `continue` means `/neottia-continue`; and `refresh` means `/neottia-refresh`. Adopt remains available as `/neottia-adopt`, but it is not a checkpoint transition.

Rules: checkpoints are append-only, the newest valid checkpoint defines the authoritative phase and step, and malformed, incomplete, or out-of-order checkpoints are ignored. Never reconstruct a missing phase from prose or memory.

## Per-command procedure

The skill gives each of the seven public commands its own section with authoritative inputs, a numbered procedure, and stopping outcomes. These commands are `/neottia-plan`, `/neottia-build`, `/neottia-verify`, `/neottia-release`, `/neottia-continue`, `/neottia-refresh`, and `/neottia-adopt`.

- Plan resolves exactly one owning Epic. Ambiguous requests surface at most five candidates and stop for selection. Without plan approval, Plan records a `needs-approval` checkpoint, presents the draft, and stops. A planning blocker uses a `blocked` checkpoint. Both recommend `next: plan`. After explicit approval, Plan records the approval as an Epic comment and emits a completed checkpoint recommending Build, without starting Build.
- Build requires current plan approval, selects ready child work owned by the Epic, and implements bounded slices. Scope or ownership drift produces a `blocked` checkpoint and a stop.
- Verify maps implementation and evidence to every requirement, routes each confirmed distinct defect to exactly one canonical Bug parented to the Epic and back to Build, and routes scope changes to Plan. Release requires a current pass verdict.
- Release requires the current verify verdict and requests fresh, action-specific approval before every push, pull-request action, tag, publication, remote closure, or deployment. Merge and deployment stay human-authorized by default.
- Continue reads the newest valid checkpoint and resumes exactly one same-phase step without advancing the phase. Without a valid checkpoint, Continue presents phase candidates for explicit selection instead of inferring phase state.
- Refresh reloads configuration and records, reports drift with current evidence, and performs no lifecycle transition.
- Adopt performs read-only discovery and classification, stops for approval of an exact document-operation plan, verifies the remote review path before mutation, and applies only approved document changes. It never changes the default branch, bypasses repository hooks for commit and push, and never runs target-project validation. It preserves provider-import originals until verification, requires separate approval for each deletion, push, and draft pull-request creation, and never merges or closes the pull request.

## Customize or replace the skill body

The protocol ships as a packaged template with ID `neottia.sdlc.protocol` under `packages/sdlc/templates/protocol.md`. It is plain markdown, not a Twig template, and takes part in template-layer precedence:

1. packaged file;
2. explicit installed-package layer;
3. a global override at `<global root>/.neottia/templates/sdlc/protocol.md`;
4. a project override at `.neottia/templates/sdlc/protocol.md`.

A replacement must keep the checkpoint marker `neottia-sdlc:checkpoint`, the three checkpoint statuses, the seven command sections, the exact sentence "They do not grant host permissions.", and provider-neutral wording. The compiler checks the protocol checksum, and the protocol tests enforce these invariants on the packaged body.

The compiler adds the projected skill asset under source id `sdlc.protocol` and records `asset.skill` in `changedFeatures` when the installation changes files.
