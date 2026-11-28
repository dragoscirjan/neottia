# Validating Neottia

## Required checks

Run configured checks from the active isolated repository root. Do not invent commands or thresholds.

- Every change: review status and the complete diff, confirm approved scope, preserve unrelated work, check documentation/examples/paths/links against behavior, and run `git diff --check`. Remove validation output only when it is a known artifact without user work.
- Before pushing: run `mise run validate` unless changed files cannot affect that task. Record narrower checks and the reason for excluding full validation.
- Code: follow the coding-skill load order in `CONTRIBUTING.md`, build affected packages through mise, run focused tests during development and applicable workspace validation before pushing. Check relevant API, configuration, persisted-data, adapter, and package compatibility. Verify integration tests use temporary directories and leave checkouts unchanged. Require Changesets for user-visible published-package changes. Report the indexer, repository scope, and reliability limits.
- Skills: check valid `name`/`description` frontmatter, directory/name agreement, relative references, supporting files, and command examples. Verify Pi/OpenCode discovery under `.agents/skills/`; distinguish harness-specific behavior from portable Agent Skills behavior. Check copied assets for credentials, personal paths, and conflicting repository assumptions.
- Coding skills: verify sibling placement under `.agents/skills/`, the wrapper's required `coding` dependency, existing language/extension targets, and base-language-before-extension order. Test generic-to-wrapper-to-language-to-extension loading, missing-target stops, and cycle rejection where applicable. Resolve dependencies through advertised names/paths, not a harness-specific loader. Keep shared workflow in `coding`, language rules in language references, and only extension differences in extension references. Check project-configuration precedence, owner approval for tool changes, configured-only numeric thresholds, external source links, and maintenance notes.
- Workspace skills: exercise changed Git behavior and safety stops in a disposable repository; exercise Jujutsu too when claimed. Check complete `AGENTS.md` configuration and keep workspace commands in skills. Verify identity lookup uses memory/context first, Git only on a miss, and stores only safe derived identity.
- Markdown/documentation: follow `DOCUMENTATION.md`, assess documentation impact, and explain any no-change decision. Run `mise run docs:check` for changed documentation sources, examples, schemas, catalogs, or relevant instruction links. Review headings, local/relevant external links, fences, commands, paths, and examples. Build VitePress when user documentation or site configuration changes; check the root README summary when its scope changes. Report rendering, executed examples, agent walkthroughs, and actual user tests separately.
- Releases: verify Changesets-managed versions, release-task-generated `packages/release/release-manifest.json`, package contents, and affected public entry points. Publishing, tagging, releasing, merging, and release-environment changes require explicit owner instruction.

## Instruction changes

Check scope, routes, references, actual prerequisite order, selected skill metadata, and complete supporting files. Detect missing/stale targets, conflicts, ambiguity, duplication, and cycles. Record approval for consequential changes and preserve security, gates, validation, and owner authority unless separately approved.

For root policy or instruction-routing changes, verify that:

- `AGENTS.md` holds startup routes, project configuration, always-on security, and owner authority, not detailed procedures. Every deferred document and mandatory skill has a clear trigger.
- Planning/code inspection loads `CONTRIBUTING.md`; mutation requires `isolated-workspace`; helper/path mismatches stop for owner resolution.
- Implementation/documentation changes load `DOCUMENTATION.md`; implementation loads `document-project`; drafting loads `asd-ste100-technical` and `unslop`, with `unslop` used for the final pass.
- Validation, commits, pushes, and publication load `VALIDATION.md`; cleanup loads `cleanup-workspaces`; instruction drift loads `instruction-maintenance` before a proposal, and instruction edits require approval of that exact proposal.

## Limitations

Installation, tool reconfiguration, failure suppression, lowered thresholds, or replacing a missing gate with a no-op require approval. Keep blocked checks blocked until an explicit owner decision; do not label substitutes as the original gate.

A passing build proves neither example correctness, reader comprehension, live service behavior, nor production compatibility. Static reference checks do not prove live harness loading.

## Completion

Report changed files, applicable checks as passed/failed/not run/unsupported, reasons for unrun checks, indexing limits, risks, follow-up work, and remaining owner actions. Unexecuted checks have not passed. Include this report before pushing or opening a PR.

Required documentation is part of completion. Obtain an explicit owner decision for blocked documentation or required checks before claiming completion. Validation grants no publication authority.
