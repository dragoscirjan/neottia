# Documenting Neottia

## Audience and tasks

Write for developers/operators using Pi, OpenCode, or Claude Code. Assume terminal and selected-harness familiarity, not Neottia internals. Cover supported installation, provider/harness configuration, Issues, Design Docs, Memory, Searchable, and failure diagnosis. Keep contributor procedures in `CONTRIBUTING.md` and checks in `VALIDATION.md`, not the user site.

## Sources and ownership

The change author updates affected documentation, examples, references, and navigation in the same change.

- `docs/` owns user documentation; `docs/.vitepress/config.ts` owns VitePress configuration/navigation.
- `docs/diagrams/sources/` owns editable diagram inputs; `docs/public/` holds shipped assets. Regenerate diagram HTML from inputs rather than editing it.
- `docs/reference/dependencies.md` is generated from root/workspace manifests. `docs/.vitepress/dist/` and `docs/.vitepress/cache/` are local generated output.
- The root `README.md` summarizes user documentation and may include development structure/mise commands. Package READMEs explain purpose, installation, configuration, and usage.

## Writing and maintenance

During implementation, assess documentation impact. Update affected guides, examples, reference pages, and navigation, or explain concretely why no update is needed.

Read `.agents/skills/document-project/SKILL.md` for implementation/documentation work. Before drafting/revising documentation, also read `.agents/skills/asd-ste100-technical/SKILL.md` and `.agents/skills/unslop/SKILL.md`; apply `unslop` in the final pass. Missing required guidance blocks the affected phase under `AGENTS.md`.

Document supported behavior, prerequisites, actions, results, and limits so users need not inspect source. Label planned/deferred work. Use sentence-case headings, direct language, tested commands, and canonical links. Refactor unclear affected material instead of appending repetition; unrelated cleanup/site rewrites need separate approval.

Preserve VitePress and its configuration. Skill synchronization authorizes no site migration. Keep an approved existing engine, theme, plugins, and commands, including MkDocs or another system. If sources compete, ask the owner. Without an approved site, maintain Markdown and propose VitePress only when a site is needed; the owner may choose MkDocs. Received built documentation must be regenerated in its owning repository, not edited or replaced with a new source site here. Engine selection follows approved configuration/owner decisions, not programming language. Setup, dependencies, theme changes, migrations, and deployment need their applicable approvals.

## Toolchain and commands

Run from the active isolated repository root using the Node.js 22/pnpm 10.28.2 toolchain in `mise.toml` and dependencies in `package.json`/`pnpm-lock.yaml`. Keep approved tools, package manager, Python environment, theme, and plugins. Trust changes/installations need approval; missing prerequisites block their tasks.

- `mise run docs:serve`: serve locally.
- `mise run docs`: build VitePress.
- `mise run docs:preview`: preview the build.
- `mise run docs:check`: check catalogs, links, examples, schemas, tool references, and dependency-reference freshness.
- After root/workspace manifest changes, run `mise run docs:dependencies:generate`, then `mise run docs:check`; commit `docs/reference/dependencies.md` with the manifest change.

### Diagram regeneration

Use clean external Archify/Neottia evidence checkouts with these exact pins. Installing/updating the Archify skill does not authorize changing this recipe.

```bash
git clone https://github.com/tt-a1i/archify.git ../archify
git -C ../archify checkout 208acba8d412335185b2056fedf54b3405df43fb
git worktree add ../neottia-diagram-evidence \
  d30ecaab86cf2d02a254736221221252c445fdfc
```

From the current Neottia repository root:

```bash
export ARCHIFY_UPDATE_CHECK_DISABLED=1
node ../archify/archify/bin/archify.mjs finalize architecture \
  docs/diagrams/sources/neottia-system.architecture.json \
  docs/public/diagrams/neottia-system.html \
  --repo-root ../neottia-diagram-evidence --quality showcase
node ../archify/archify/bin/archify.mjs finalize lifecycle \
  docs/diagrams/sources/neottia-lifecycle.lifecycle.json \
  docs/public/diagrams/neottia-lifecycle.html \
  --repo-root ../neottia-diagram-evidence --quality showcase
node ../archify/archify/bin/archify.mjs finalize dataflow \
  docs/diagrams/sources/neottia-runtime.dataflow.json \
  docs/public/diagrams/neottia-runtime.html \
  --repo-root ../neottia-diagram-evidence --quality showcase
```

Run all Archify gates and visually review generated routes, especially system/runtime detours. Remove local delivery/finalize/summary/browser-check JSON receipts after validation; their machine-local paths must not be committed.

## Verification

Follow `VALIDATION.md`. Report builds, executed examples, agent walkthroughs, and user testing separately; rendering does not prove usability and local validation is not deployment. Required documentation/checks must be complete or receive an explicit owner decision before claiming completion.
