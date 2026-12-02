# Release metadata

`@neottia/release` is a published bill-of-materials package. It has no JavaScript entry point. Install it with `pnpm add @neottia/release`, then inspect the packed `release-manifest.json` file.

The manifest shape is:

```json
{
  "version": "0.2.1",
  "modules": {
    "@neottia/config": "0.2.0",
    "@neottia/core": "0.1.0"
  }
}
```

The published file contains the complete module map for its global release. Compatibility claims apply only to module entries present in that manifest.

CI or deployment tooling can resolve and read the packed file:

```js
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const packageFile = require.resolve("@neottia/release/package.json");
const manifest = JSON.parse(await readFile(join(dirname(packageFile), "release-manifest.json"), "utf8"));
console.log(manifest); // {version: "0.2.1", modules: {"@neottia/config": "0.2.0", ...}}
```

Check `version`, then compare the required module entries. The package manifest pins every listed module as an exact dependency.

Changesets manages module versions and publication. Maintainers prepare the global package with `mise run release:global -- <semver>`. The `CI » Release` workflow publishes the prepared global package after every pinned module version is available from npm. The root repository README documents the complete maintainer flow and the npm environment secret it uses.

## Runtime package pins

The CLI ships exact runtime versions for Pi, OpenCode and the four generic MCP servers used by Claude Code. `scripts/runtime-package-catalog.mjs` generates `packages/cli/src/catalog.ts` from their local package manifests. The installed CLI reads the compiled static catalog, not workspace manifests or moving registry tags.

Include a patch Changeset for `@neottia/cli` whenever runtime package changes update these pins. This ensures the changed catalog is published in a new CLI version.

From the repository root, apply pending module versions with:

```bash
mise run version:modules
```

This applies Changesets, regenerates the runtime catalog, and refreshes the dependency reference. The release action runs the same generators in its post-version hook before committing its version pull request. Publication still requires its separate authority and credentials.

To regenerate pins after a deliberate local manifest change, run:

```bash
mise run runtime:catalog:generate
```

The generator validates all twelve package names and exact versions before replacing the output. Edit package manifests or the generator, not the generated pins. A missing or invalid manifest fails without replacing the catalog.

Check freshness and run the focused regression tests with:

```bash
mise run runtime:catalog:check
mise run test:runtime-catalog
```

Check mode reports stale output without changing it. The tests compare the catalog against independent package manifests and exercise post-version regeneration, idempotence and invalid-input failures in temporary directories. The full validation task includes both checks.
