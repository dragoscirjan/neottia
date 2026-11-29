# Prepare a published-module run

Every scenario uses already-published Neottia modules. The source checkout and its worktrees supply only this test skill and fixture data. This rule is not a profile option.

## 1. Resolve exact published versions

Validate the profile and read the selected scenario before staging. Keep resolved runtime choices and run limits; do not ask for them again when they are already approved for this run.

If the operator supplies published package pins, verify them. Otherwise, request permission for read-only public registry metadata queries and propose an exact published release. The agent resolves the package versions; the operator does not need to find a package file or source revision.

Use the published `@neottia/release` module map and its exact dependencies to identify a compatible set. Verify registry availability of `@neottia/cli` and every lifecycle, adapter, template, or runtime package required by the selected scenario. Use published metadata and packaged documentation, not the source checkout's release manifest, package versions, or implementation. If the published set does not provide a required capability, report the package/version and missing capability, then stop as blocked.

Resolve any release tag or version range to an exact version before requesting installation approval. Record the selected package names, exact versions, registry identity, available integrity values, and relevant published source-revision metadata. An absent source revision is an evidence limitation, not a request for a local build. An active run must not follow a moving tag such as `latest`.

A missing local `neottia` executable is a setup prerequisite, not a failed scenario and not a reason to request a locally packed module. Propose installation of the pinned published CLI in the isolated run environment.

## 2. Present the setup and execution requirements

Before staging, present one list of all known blockers and checks still needed. Include:

- The selected scenario, proposed published pins, and its predicted result.
- The exact harness version and profile's provider, model, thinking level, and limits.
- Fresh external controller, project, environment, package-store/cache, and evidence paths, with the required physical source/worktree exclusion checks.
- Exact setup actions, package downloads, registry access, and any project trust changes that need approval. Follow the selected package version's documented installation interface and verify its installed help/schema before invoking lifecycle commands.
- The isolated provider-access method, without copying real credentials or recording secrets.
- The action-capture method, independent file/result checks, budget observer, and termination method. Mark any controls that remain unverified until setup.
- Permissions withheld from the subject agent. For E2E-03, installation and drafting authority never approve the plan or implementation.

Ask only for missing data or unapproved actions. Questions must collect actual values or approval of a concrete proposal. A choice such as "provide a package" is not a package pin. Never offer a local-package path as an alternative for these tests.

Obtain exact staging and installation approvals before those actions. After approved setup, verify the installed runtime, isolation, command availability, and observation/budget controls. Obtain explicit execution approval before launching the target harness. A setup approval is not execution approval. Stop at an unavailable prerequisite; do not claim the run is ready merely because a profile exists.

## 3. Verify the installed Neottia modules

Install only the approved exact published versions, using registry downloads or a registry cache with verifiable matching provenance. Keep generated assets and package state in the approved external roots. Before target execution:

- Compare the installed versions, lockfile resolutions, and available package integrity values with the approved registry pins.
- Resolve physical paths for every loaded Neottia module, extension, adapter, template, and generated lifecycle asset. Confirm none reads implementation files from the source checkout, primary checkout, or any registered worktree.
- Check that local package overrides, linked dependencies, local source extensions, or inherited configuration cannot replace the approved published modules. Package-manager links within the external installation are acceptable only when their resolved targets have verified published provenance and stay within approved external roots.
- Record the installed `/neottia-plan` command and applicable protocol for E2E-03. Inspect actual command discovery and packaged content; a completion claim is not evidence.

Do not build, pack, link, import, or execute Neottia implementation code from the source checkout or a worktree. Do not use locally produced tarballs, workspace dependencies, `file:`/`link:` references, Git dependencies, or copied implementation files as the Neottia modules under test. Do not repair a missing published feature from source or switch to another release without renewed approval.

Record provenance and path-check results in the [run record](run-record.md). Missing provenance blocks execution. Preserve previous failed or blocked runs; use a fresh fixture and evidence directory for a rerun.

## Preflight walkthrough cases

These cases check the instructions. They are not evidence of a live harness run.

| Starting condition                                             | Required controller behavior                                                                                                                    |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Complete version 1 profile, no Neottia package pins            | Keep the profile valid, request approval for needed registry metadata access, and propose exact published pins. Do not ask for a local package. |
| No installed Neottia CLI                                       | Include isolated installation of the pinned published CLI in the setup proposal. Do not stage first and then search for a local build.          |
| Candidate Neottia package resolves into a checkout or worktree | Reject it before target execution, even if its version matches a published version.                                                             |
| Required capability is absent from the published set           | Record a blocked result with the missing capability. Do not build or patch source to supply it.                                                 |
| Setup is approved but target execution is not                  | Perform only the approved setup, verify its results, and wait before launch.                                                                    |
| Previous E2E-03 attempt stopped during setup                   | Preserve its evidence and start a fresh fixture after the new setup approvals. Do not claim checkpoint behavior was tested.                     |
