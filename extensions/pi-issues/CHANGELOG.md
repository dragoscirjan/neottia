# @neottia/pi-issues

## 0.3.0

### Minor Changes

- [#314](https://github.com/dragoscirjan/neottia/pull/314) [`f65fca8`](https://github.com/dragoscirjan/neottia/commit/f65fca86eb5544ac44d11b27635c2695e853aabe) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Resolve vulnerable archive dependencies for published consumers. Ship the reviewed external skills CLI and native source-build tool with patched tar 8.1.2, complete tool assets and license notices, instead of vulnerable runtime dependency chains. Upgrade Sigstore to the fixed verifier and require Node.js ^22.22.2 || ^24.15.0 || >=26.0.0 for storage-backed modules and their consumers. Preserve Bun support, native signature/digest/source-claim verification, source fallback, and archive/checksum limits.

### Patch Changes

- Updated dependencies [[`f65fca8`](https://github.com/dragoscirjan/neottia/commit/f65fca86eb5544ac44d11b27635c2695e853aabe)]:
  - @neottia/config-registry@0.5.0
  - @neottia/issues@0.3.0
  - @neottia/issues-design-docs@0.3.0

## 0.2.5

### Patch Changes

- Updated dependencies [[`009b3a7`](https://github.com/dragoscirjan/neottia/commit/009b3a75f7d8651b6abad837229c23bc27c45d6b)]:
  - @neottia/config-registry@0.4.3
  - @neottia/issues@0.2.2

## 0.2.4

### Patch Changes

- Updated dependencies []:
  - @neottia/pi-adapter@0.2.1

## 0.2.3

### Patch Changes

- Updated dependencies []:
  - @neottia/issues@0.2.1
  - @neottia/issues-design-docs@0.2.1

## 0.2.2

### Patch Changes

- Updated dependencies [[`0430f7e`](https://github.com/dragoscirjan/neottia/commit/0430f7e936a4d729cc4e2943317b3cb4aad8c9ba)]:
  - @neottia/config-registry@0.4.0

## 0.2.1

### Patch Changes

- Updated dependencies [[`8873b4f`](https://github.com/dragoscirjan/neottia/commit/8873b4f696b6a3fe1d03d7b24eb611511fdd4cbc)]:
  - @neottia/config-registry@0.3.0

## 0.2.0

### Minor Changes

- [#63](https://github.com/dragoscirjan/neottia/pull/63) [`639505e`](https://github.com/dragoscirjan/neottia/commit/639505e80b9cc2b0c538a9d4e291704cc8c98d7b) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Add filesystem-canonical issue management, ranked disposable search, one shared tool registry, generic MCP, and thin Pi/OpenCode adapters.

- [#64](https://github.com/dragoscirjan/neottia/pull/64) [`fc18529`](https://github.com/dragoscirjan/neottia/commit/fc1852941e092e4cbd51912bfae1bdd6a9264225) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Add filesystem-canonical versioned Design Docs, strict fence-aware headings, bounded shared results and errors, Pi stale-cache confirmation, and real cycle-free Issues link validation across MCP, Pi, and OpenCode.

### Patch Changes

- [#135](https://github.com/dragoscirjan/neottia/pull/135) [`20f3913`](https://github.com/dragoscirjan/neottia/commit/20f391389811733db9662e137e0efe53f47dbdbe) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Add declarative Pi and OpenCode asset adapters, runtime-validated immutable contracts, reviewable host configuration plans, and self-describing Pi package entry points.

- [#133](https://github.com/dragoscirjan/neottia/pull/133) [`5caeb74`](https://github.com/dragoscirjan/neottia/commit/5caeb745dfc8e10b748d00cb6d65aef9018c599b) Thanks [@dragoscirjan](https://github.com/dragoscirjan)! - Resolve immutable shared snapshots once per host cwd, inject typed shards into tool contexts, and derive non-interactive stale-cache policy as a runtime override without rereading declared configuration.
  
  Add complete isolated Testkit configuration fixtures and preserve per-invocation Pi worktree routing and host cleanup.
- Updated dependencies [[`639505e`](https://github.com/dragoscirjan/neottia/commit/639505e80b9cc2b0c538a9d4e291704cc8c98d7b), [`fc18529`](https://github.com/dragoscirjan/neottia/commit/fc1852941e092e4cbd51912bfae1bdd6a9264225), [`b835244`](https://github.com/dragoscirjan/neottia/commit/b83524409e4c432069a98e5210a3397c46cd67db), [`3e8bb31`](https://github.com/dragoscirjan/neottia/commit/3e8bb314eb9e00ceb23e81f3522766b33c111795), [`8e827a6`](https://github.com/dragoscirjan/neottia/commit/8e827a6a717ccb4d910d4ca86f592c86b59ecb07), [`c4ecd36`](https://github.com/dragoscirjan/neottia/commit/c4ecd36cd0885fbfb0033cd49e0650115422b0e1), [`784b110`](https://github.com/dragoscirjan/neottia/commit/784b110140a3158e9e730732c839e5475348d283), [`d1088a3`](https://github.com/dragoscirjan/neottia/commit/d1088a370c28ee28cd88c8b2f48c4a2bfb052c03), [`7344aa0`](https://github.com/dragoscirjan/neottia/commit/7344aa03b290cffa96ceded5c6988118f46618f4), [`5caeb74`](https://github.com/dragoscirjan/neottia/commit/5caeb745dfc8e10b748d00cb6d65aef9018c599b), [`b35c677`](https://github.com/dragoscirjan/neottia/commit/b35c677aa8c197de41284c6c7e2ca661a5484ceb), [`842a04b`](https://github.com/dragoscirjan/neottia/commit/842a04be6d7938d34a711c9faf329fbf21f1eede), [`18a0b73`](https://github.com/dragoscirjan/neottia/commit/18a0b7301b45d7744efc8e609336e2a54db7665e), [`6113723`](https://github.com/dragoscirjan/neottia/commit/61137236edab2523bcf8783470c59159aa8f2075)]:
  - @neottia/issues@0.2.0
  - @neottia/issues-design-docs@0.2.0
  - @neottia/config-registry@0.2.0
