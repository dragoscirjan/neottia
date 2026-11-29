---
"@neottia/config": patch
"@neottia/config-registry": patch
"@neottia/design-docs": patch
"@neottia/design-docs-mcp": patch
"@neottia/issues": patch
"@neottia/issues-mcp": patch
"@neottia/memory-core": patch
"@neottia/memory-mcp": patch
"@neottia/opencode-design-docs": patch
"@neottia/opencode-memory": patch
"@neottia/sdlc": patch
"@neottia/searchable-core": patch
"@neottia/searchable-mcp": patch
---

Require patched MCP SDK and Zod releases in packages that use them. Refresh the workspace lockfile and apply scoped transitive security overrides without disabling the dependency audit.

The Effect, TOML, glob, and minimatch overrides protect this workspace. Downstream installations do not inherit the root overrides; their transitive dependency graphs must be checked separately.
