---
"@neottia/cli": minor
"@neottia/config-registry": minor
"@neottia/design-docs": minor
"@neottia/design-docs-mcp": minor
"@neottia/issues": minor
"@neottia/issues-design-docs": minor
"@neottia/issues-mcp": minor
"@neottia/memory-core": minor
"@neottia/memory-mcp": minor
"@neottia/opencode-design-docs": minor
"@neottia/opencode-issues": minor
"@neottia/opencode-memory": minor
"@neottia/opencode-searchable": minor
"@neottia/pi-design-docs": minor
"@neottia/pi-issues": minor
"@neottia/pi-memory": minor
"@neottia/pi-searchable": minor
"@neottia/repository-store": minor
"@neottia/sdlc": minor
"@neottia/searchable-core": minor
"@neottia/searchable-mcp": minor
"@neottia/distribution": patch
---

Resolve vulnerable archive dependencies for published consumers. Ship the reviewed external skills CLI and native source-build tool with patched tar 8.1.2, complete tool assets and license notices, instead of vulnerable runtime dependency chains. Upgrade Sigstore to the fixed verifier and require Node.js ^22.22.2 || ^24.15.0 || >=26.0.0 for storage-backed modules and their consumers. Preserve Bun support, native signature/digest/source-claim verification, source fallback, and archive/checksum limits.
