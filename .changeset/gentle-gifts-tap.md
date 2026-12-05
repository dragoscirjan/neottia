---
"@neottia/repository-store": minor
---

Retire macOS x64 support. macOS now requires Apple Silicon with native arm64 Node.js or Bun. Intel Macs and Rosetta x64 runtimes are unsupported. Native installation and direct source builds do not fall back on retired targets, and Doctor reports the architecture requirement before filesystem probes. Stop building new Intel macOS release artifacts; existing published artifacts remain unchanged. Other certified platforms remain supported.
