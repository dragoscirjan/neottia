---
"@neottia/cli": patch
"@neottia/config-registry": patch
---

Select the current Pi and OpenCode runtime packages and pin configuration contribution owners to exact versions. This prevents native tools from requesting a contribution instance that differs from the one registered in their configuration snapshot.

Add installed-package checks for exact runtime versions and native Issues and Design Docs tool execution. Fixes #298.
