# Contributing to Neottia

## Contribution workflow

This guide applies to humans/agents doing architecture, design, implementation, documentation, configuration, policy, or publication work. Follow `AGENTS.md` for phase prerequisites, safety, isolation, and authority.

1. Clarify the outcome/scope. Create or link a GitHub issue before architecture, design, implementation, or policy changes. Typo, broken-link, and internal instruction fixes are exempt. Keep one focused issue/task per change.
2. Satisfy the workspace/mutation gates before editing.
3. Implement using the conventions below; add tests for behavior changes.
4. Follow `DOCUMENTATION.md` during implementation. Update user docs for behavior/API/configuration changes or explain a no-change assessment.
5. Run applicable `VALIDATION.md` checks and report gaps.
6. Follow the commit/release rules below. Each phase needs its own authority.

Use `.agents/skills/instruction-maintenance/SKILL.md` for observed instruction drift. Read-only instruction-graph audits/proposals need no prior approval; edits require human approval of the exact files/rules. Changed evidence, scope, dependencies, handoffs, or protected rules require renewed approval. This covers routes, deferred policy, dependencies/handoffs, and routing metadata, not detailed skill behavior. Approval does not waive issue, workspace, validation, commit, or PR gates.

## Setup and development

Use pnpm only and mise as the task interface; prefer `mise run <task>` to raw pnpm. `mise tasks` lists configured tasks. `mise.toml` pins Node.js 22 and pnpm 10.28.2; `package.json` declares package requirements. Installation and trust changes need approval. Once authorized:

```bash
git clone https://github.com/dragoscirjan/neottia.git
cd neottia
mise trust
mise run deps:sync
mise run validate
```

These are configured setup steps, not evidence of executed validation.

### Code inspection

Use a code index before relying on code inspection or changes. The default is `codeindex_cgc` MCP:

1. Run `mise run clean` before indexing because CGC ignores `.gitignore`; exclude generated `dist/`, `.jscpd/`, and `docs/.vitepress/dist/` output.
2. Index the active repository/worktree with `add_code_to_graph`; use `watch_directory` during development.
3. Scope every query to its active `repo_path` and assess reliability, especially in this monorepo.

If CGC is unavailable/unsuitable, record the limitation and use a better available indexer. Prefer `codeindex_gitnexus` for commit-anchored impact analysis. Text search supplements indexing; it does not replace a mandatory indexing step.

## Implementation and tests

Before code design, edits, tests, or review, load `.agents/skills/coding/SKILL.md`, then `.agents/skills/coding-with-rules/SKILL.md`, then matching language/extension references in the wrapper's declared order. Project constraints/configuration override fallback guidance.

- Use TypeScript; compile only generic modules or targets whose harness cannot consume TypeScript directly.
- Follow the [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html) unless repository configuration or established safe conventions are stricter. Follow existing ESLint, Prettier, TypeScript, and test configuration.
- Use kebab-case files, camelCase functions/variables, PascalCase classes, and TSDoc for public APIs. Comment public contracts, invariants, security boundaries, and non-obvious decisions; simplify unnecessarily complex code instead of explaining it.
- Node packages require the `@neottia/` namespace, their own MIT `LICENSE` unless an approved design differs, root-license listing where required, and a README covering purpose, installation, configuration, and usage.
- Colocate tests: `.spec.ts` for units, `.test.ts` for integration. Test observable behavior, failure paths, and relevant compatibility boundaries. Integration tests use temporary directories and never mutate checkouts. Compilation alone is not behavior evidence.

Repository Store native backends use C++17 and stable C Node-API (`node_api.h`) for Node.js/Bun, with OS code behind internal capability interfaces. Rust, V8, libuv, Node.js C++ APIs, or separate runtime-specific native implementations require a separately approved architecture issue. Performance claims need benchmarks; filesystem semantics/safety take priority over micro-optimizations.

## Configuration

`docs/configuration.md` owns supported sources, keys, defaults, required groups, and precedence; `packages/config/config.schema.json` owns the complete public schema. Preserve the global/project resolver contract and module boundaries. Do not infer configuration from unrelated installed packages. Apply `AGENTS.md` secret-handling rules to examples and configuration work.

## Commits, reviews, and publication

Use [Conventional Commits](https://www.conventionalcommits.org/). PRs must contain one focused change, explain what/why, link the issue when required, list passed/failed/unrun checks, state risks/follow-up work, and make only evidence-backed claims.

Add a Changeset for user-visible published-module changes with `mise run changeset`. Manage versions only through Changesets, never by hand. Prepare global releases only with `mise run release:global -- <semver>`. Never edit generated `packages/release/release-manifest.json`.

Release procedures confer no publication authority. The owner decides when to merge/release; explicit owner instruction is required under `AGENTS.md`.
