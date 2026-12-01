# @neottia/config

## 0.2.1

### Patch Changes

- [#305](https://github.com/dragoscirjan/neottia/pull/305) [`009b3a7`](https://github.com/dragoscirjan/neottia/commit/009b3a75f7d8651b6abad837229c23bc27c45d6b) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Require patched MCP SDK and Zod releases in packages that use them. Refresh the workspace lockfile and apply scoped transitive security overrides without disabling the dependency audit.
  
  The Effect, TOML, glob, and minimatch overrides protect this workspace. Downstream installations do not inherit the root overrides; their transitive dependency graphs must be checked separately.

## 0.2.0

### Minor Changes

- [#133](https://github.com/dragoscirjan/neottia/pull/133) [`1db6375`](https://github.com/dragoscirjan/neottia/commit/1db6375b82a6c46b6be5e0899c97b82888b2437c) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Add the shared configuration contribution registry, strict path ownership validation, and immutable typed snapshot access.

- [#133](https://github.com/dragoscirjan/neottia/pull/133) [`b4abca1`](https://github.com/dragoscirjan/neottia/commit/b4abca120a43d18bfa34dab4069922e77f3a8362) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Publish the complete strict root JSON Schema and expose registry-based schema generation for embedding applications.
  
  Document unified source files, profiles, precedence, secret references, provenance, diagnostics, host policy, and migration from `skills.*` to `modules.*`.

- [#144](https://github.com/dragoscirjan/neottia/pull/144) [`b835244`](https://github.com/dragoscirjan/neottia/commit/b83524409e4c432069a98e5210a3397c46cd67db) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Add portable compile-time SDLC role assignments, bounded handoff and result contracts, current-agent fallback, and host-aware Pi and OpenCode projection.

- [#133](https://github.com/dragoscirjan/neottia/pull/133) [`04e5667`](https://github.com/dragoscirjan/neottia/commit/04e56679fdc4ea05b87af2f7d3e188bad76464e7) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Add layered global and project YAML resolution, profiles, deterministic precedence, leaf provenance, environment bindings, exact secret references, redacted serialization, and bounded structured diagnostics.

- [#142](https://github.com/dragoscirjan/neottia/pull/142) [`3e8bb31`](https://github.com/dragoscirjan/neottia/commit/3e8bb314eb9e00ceb23e81f3522766b33c111795) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Add strict forge connections and compile-time GitHub, GitLab, Gitea, and Forgejo instruction bundles with support declarations, tool prerequisites, MCP checks, and equivalent Pi and OpenCode semantics.

- [#143](https://github.com/dragoscirjan/neottia/pull/143) [`c4ecd36`](https://github.com/dragoscirjan/neottia/commit/c4ecd36cd0885fbfb0033cd49e0650115422b0e1) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Add independent Bitbucket, Jira, and Confluence instruction packs with strict connections, required MCP routes, mixed-provider compilation, and equivalent Pi and OpenCode semantics.

- [#139](https://github.com/dragoscirjan/neottia/pull/139) [`d1088a3`](https://github.com/dragoscirjan/neottia/commit/d1088a370c28ee28cd88c8b2f48c4a2bfb052c03) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Add declarative asset manifests, entry-level ownership receipts, transactional apply and recovery, deterministic template resolution, isolated static-skill staging, installation configuration, doctor checks, and the `neottia` CLI.

- [#133](https://github.com/dragoscirjan/neottia/pull/133) [`8cd0c3a`](https://github.com/dragoscirjan/neottia/commit/8cd0c3a89b9e418077d30db6fa82d9d70b4f2f15) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Add trusted environment-binding parsers for schema-validated legacy value transforms without exposing raw values or parser failures.
  
  Migrate Searchable configuration to the shared resolver, export its typed contribution and default-free patch schemas, and preserve provider, fetch, grep, ask, Ollama, cache, security, credential, environment-alias, standalone loader, service, and tool behavior.

- [#133](https://github.com/dragoscirjan/neottia/pull/133) [`5caeb74`](https://github.com/dragoscirjan/neottia/commit/5caeb745dfc8e10b748d00cb6d65aef9018c599b) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Resolve immutable shared snapshots once per host cwd, inject typed shards into tool contexts, and derive non-interactive stale-cache policy as a runtime override without rereading declared configuration.
  
  Add complete isolated Testkit configuration fixtures and preserve per-invocation Pi worktree routing and host cleanup.

- [#134](https://github.com/dragoscirjan/neottia/pull/134) [`842a04b`](https://github.com/dragoscirjan/neottia/commit/842a04be6d7938d34a711c9faf329fbf21f1eede) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Add typed compile-time provider selections for Issues, Documents, and source control to the official unified configuration.

### Patch Changes

- [#133](https://github.com/dragoscirjan/neottia/pull/133) [`3312760`](https://github.com/dragoscirjan/neottia/commit/33127604e15a387d40b6206e82ab3c6e16d62052) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Migrate Memory configuration loading to the shared resolver, export its typed contribution and patch schemas, preserve standalone compatibility aliases and environment bindings, and redact PostgreSQL credentials in shared snapshots.

- [#133](https://github.com/dragoscirjan/neottia/pull/133) [`b35c677`](https://github.com/dragoscirjan/neottia/commit/b35c677aa8c197de41284c6c7e2ca661a5484ceb) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Bound root configuration file size and YAML structure before conversion, reject blocking special files before reading, validate every environment binding against its contribution schema, accept empty reserved root sections, reject credentials in Searchable service endpoints, and enforce portable Windows-safe managed paths in runtime and generated schemas. Design Docs root rules remain schema-visible while preserving portable Unicode directory names.
