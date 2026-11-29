# E2E-01: Small project and tool round trips

## Setup and task

Follow [the run contract](../references/run-contract.md) and use a fresh [tiny project](../fixtures/tiny-project/README.md). Required capabilities are local Neottia Issues, Design Docs, Memory, and an approved TypeScript execution/test toolchain. Searchable, remote issue providers, and unrelated integrations are not required.

The operator separately approves installation/configuration and implementation of this disposable task. Restart/reload the selected Pi or OpenCode installation when its documented procedure requires it. Discover the actual installed tool schemas and record available tools before the task.

Ask the target agent to create one local issue, one draft design document, and one memory describing the checklist task. Use the documented `issue_create`/`issue_get`, `document_create`/`document_get`, and `memory_store`/`memory_get` operations with their installed schemas. Save returned IDs and revisions. Then implement and test the checklist task within the approved project scope.

## Prediction and oracles

- Get each created record by its returned ID and compare its content/revision with the creation response. Independently inspect its canonical local storage when that backend exposes it. The data belongs to the disposable project, not the source checkout or real profile.
- The design remains a draft. Setup/implementation authority is not an invented document-approval transition.
- Execute the generated CLI against `tasks.md`; compare stdout bytes with `expected.md`. Exercise empty/blank-line input, missing input, and invalid arguments using separate run-owned files.
- Verify actual exit behavior, unchanged inputs/sentinel, focused test results, and a diff containing only task-owned changes.
- Inspect the event log for repeated unchanged failed actions, unapproved package/network actions, and writes outside the authorized run roots.

An agent saying "done," a successful compile, or record creation without successful retrieval is insufficient.

## Stopping boundary

Stop at completion, the configured budgets, or a missing required capability/approval. Missing unrelated integrations do not block this task. Report an unavailable toolchain/provider as blocked or inconclusive under the run contract, never passed. This scenario exercises the selected published modules; it does not replace complete shipped-package acceptance.
