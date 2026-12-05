import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { builtinModules, createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const skillsManifestPath = require.resolve('skills/package.json');
const skillsRoot = dirname(skillsManifestPath);
const skillsRequire = createRequire(skillsManifestPath);
const tarManifestPath = skillsRequire.resolve('tar/package.json');
const yamlManifestPath = skillsRequire.resolve('yaml/package.json');
const skills = JSON.parse(await readFile(skillsManifestPath, 'utf8'));
const tar = JSON.parse(await readFile(tarManifestPath, 'utf8'));
const yaml = JSON.parse(await readFile(yamlManifestPath, 'utf8'));

// Change these reviewed inputs together with the archive and packed-consumer tests.
if (skills.version !== '1.7.0' || tar.version !== '8.1.2')
  throw new Error('The bundled skills CLI requires skills 1.7.0 and patched tar 8.1.2.');

const vendor = join(packageRoot, 'dist', 'vendor', 'skills');
const output = join(vendor, 'dist', 'cli.mjs');
const result = await build({
  absWorkingDir: packageRoot,
  entryPoints: [join(skillsRoot, 'dist', 'cli.mjs')],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22.20',
  sourcemap: false,
  legalComments: 'inline',
  metafile: true,
  write: false,
  banner: {
    js: "import { createRequire as __neottiaCreateRequire } from 'node:module'; const require = __neottiaCreateRequire(import.meta.url);",
  },
});

// Published consumers must not need skills, tar, YAML, or workspace overrides.
const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
for (const artifact of Object.values(result.metafile.outputs)) {
  for (const dependency of artifact.imports) {
    if (!dependency.external || !builtins.has(dependency.path))
      throw new Error(`The bundled skills CLI has an unexpected runtime import: ${dependency.path}.`);
  }
}
const tarRoot = dirname(tarManifestPath);
const includesPatchedTar = Object.keys(result.metafile.inputs).some((file) => {
  const path = relative(tarRoot, resolve(packageRoot, file));
  return path !== '' && !path.startsWith('..') && !isAbsolute(path);
});
if (!includesPatchedTar) throw new Error('The bundled skills CLI does not contain its patched tar dependency.');
if (result.outputFiles.length !== 1) throw new Error('Expected one self-contained skills CLI output.');

await Promise.all([
  mkdir(dirname(output), { recursive: true }),
  mkdir(join(vendor, 'bin'), { recursive: true }),
  mkdir(join(vendor, 'licenses'), { recursive: true }),
]);
await writeFile(output, result.outputFiles[0].contents);
await copyFile(join(skillsRoot, 'bin', 'cli.mjs'), join(vendor, 'bin', 'cli.mjs'));
// Preserve relative CLI re-entry paths and version reporting without publishing upstream dependencies or hooks.
await writeFile(
  join(vendor, 'package.json'),
  `${JSON.stringify({ name: skills.name, version: skills.version, type: 'module', license: skills.license }, null, 2)}\n`,
);
await writeFile(
  join(vendor, 'versions.json'),
  `${JSON.stringify({ skills: skills.version, tar: tar.version, yaml: yaml.version }, null, 2)}\n`,
);
for (const [name, source] of [
  ['skills', join(skillsRoot, 'LICENSE')],
  ['skills-third-party', join(skillsRoot, 'ThirdPartyNoticeText.txt')],
  ['tar', join(tarRoot, 'LICENSE.md')],
  ['yaml', join(dirname(yamlManifestPath), 'LICENSE')],
]) {
  await copyFile(source, join(vendor, 'licenses', `${name}.txt`));
}
