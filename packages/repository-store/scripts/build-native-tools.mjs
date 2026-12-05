import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { builtinModules, createRequire } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const manifestPath = require.resolve('node-gyp/package.json');
const sourceRoot = dirname(manifestPath);
const toolRequire = createRequire(manifestPath);
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const tar = JSON.parse(await readFile(toolRequire.resolve('tar/package.json'), 'utf8'));
if (manifest.version !== '12.4.0' || tar.version !== '8.1.2')
  throw new Error('Native source builds require the reviewed node-gyp 12.4.0 and tar 8.1.2 inputs.');

const destination = join(root, 'dist', 'native-tools', 'node-gyp');
await cp(sourceRoot, destination, {
  recursive: true,
  filter: (path) => !relative(sourceRoot, path).split(sep).includes('node_modules'),
});
// Keep the original module/Python layout and installVersion, but no unresolved runtime dependencies or lifecycle hooks.
const dependencies = manifest.dependencies;
const metadata = { ...manifest };
delete metadata.dependencies;
delete metadata.devDependencies;
delete metadata.scripts;
await writeFile(join(destination, 'package.json'), `${JSON.stringify({ ...metadata, type: 'commonjs' }, null, 2)}\n`);
const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
const versions = { 'node-gyp': manifest.version, tar: tar.version };
const dependencyOutputs = new Map();
const licenses = join(destination, 'licenses');
await mkdir(licenses, { recursive: true });

for (const name of Object.keys(dependencies)) {
  const entry = toolRequire.resolve(name);
  const output = join(destination, 'dependencies', `${name}.cjs`);
  dependencyOutputs.set(name, output);
  const result = await build({
    absWorkingDir: root,
    entryPoints: [entry],
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22.16',
    sourcemap: false,
    legalComments: 'inline',
    metafile: true,
    plugins: [
      {
        name: 'bundle-optional-glob-matcher',
        setup(builder) {
          builder.onLoad({ filter: /[/\\]fdir[/\\]dist[/\\]index\.cjs$/ }, async ({ path }) => {
            const source = await readFile(path, 'utf8');
            const probe = 'require.resolve("picomatch");';
            if (source.split(probe).length !== 2) throw new Error('The reviewed optional matcher probe changed.');
            // esbuild resolves and includes the following require("picomatch") at build time.
            // A separate runtime resolution probe would incorrectly disable that bundled matcher.
            return { contents: source.replace(probe, ''), loader: 'js' };
          });
        },
      },
    ],
  });
  for (const artifact of Object.values(result.metafile.outputs)) {
    if (artifact.imports.some((item) => !item.external || !builtins.has(item.path)))
      throw new Error(`Native build dependency ${name} is not self-contained.`);
  }
  // Retain full licenses for every package whose source is included in a dependency bundle.
  for (const input of Object.keys(result.metafile.inputs)) {
    let directory = dirname(join(root, input));
    while (true) {
      let source;
      try {
        source = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        // Continue only through source subdirectories that have no package manifest.
      }
      if (source?.name && source.version) {
        const key = `${source.name.replaceAll('/', '+')}@${source.version}`;
        versions[source.name] = source.version;
        const entries = await readdir(directory);
        const names = entries.filter((file) => /^(?:licen[cs]e|copying|notice)(?:\.|$)/iu.test(file));
        if (!names.length) throw new Error(`Missing redistribution license for ${source.name}.`);
        for (const file of names)
          await cp(join(directory, file), join(licenses, `${key}-${file}`), { recursive: true });
        break;
      }
      const parent = dirname(directory);
      if (parent === directory) throw new Error(`Cannot identify the license owner of ${input}.`);
      directory = parent;
    }
  }
}

const oldExtraction = `              tar.extract({
                strip: 1,
                cwd: tarExtractDir,
                filter: isValid,
                onwarn
              })`;
const newExtraction = `              async source => tar.extract({
                input: source,
                strip: 1,
                cwd: tarExtractDir,
                filter: isValid,
                onwarn
              })`;
const entries = [];
for (const folder of ['bin', 'lib']) {
  for (const file of await readdir(join(sourceRoot, folder))) {
    if (file.endsWith('.js')) entries.push(join(sourceRoot, folder, file));
  }
}
// Preserve dynamic relative commands and __dirname-based Python/C# asset paths.
// Rewrite parsed literal third-party requires, not text, comments or runtime command names.
for (const entry of entries) {
  let source = await readFile(entry, 'utf8');
  if (relative(sourceRoot, entry).replaceAll('\\', '/') === 'lib/install.js') {
    if (source.split(oldExtraction).length !== 2) throw new Error('The reviewed streamed header extraction changed.');
    source = source.replace(oldExtraction, newExtraction);
  }
  const output = join(destination, relative(sourceRoot, entry));
  const parsed = ts.createSourceFile(entry, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const transformed = ts.transform(parsed, [
    (context) => {
      const visit = (node) => {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === 'require' &&
          node.arguments.length === 1 &&
          ts.isStringLiteral(node.arguments[0])
        ) {
          const name = node.arguments[0].text;
          if (!name.startsWith('.') && !builtins.has(name)) {
            const dependency = dependencyOutputs.get(name);
            if (!dependency) throw new Error(`Unreviewed native build tool import: ${name}.`);
            let target = relative(dirname(output), dependency).replaceAll('\\', '/');
            if (!target.startsWith('.')) target = `./${target}`;
            return ts.factory.updateCallExpression(node, node.expression, node.typeArguments, [
              ts.factory.createStringLiteral(target),
            ]);
          }
        }
        return ts.visitEachChild(node, visit, context);
      };
      return (node) => ts.visitNode(node, visit);
    },
  ]);
  try {
    await writeFile(output, ts.createPrinter().printFile(transformed.transformed[0]));
  } finally {
    transformed.dispose();
  }
}
await writeFile(join(destination, 'versions.json'), `${JSON.stringify(versions, null, 2)}\n`);
