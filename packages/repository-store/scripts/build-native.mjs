import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCertifiedTuple, unsupportedNativePlatformMessage, writeIntegrityReceipt } from './native-prebuild.mjs';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));

export function buildNativeFromSource({
  root = packageRoot,
  stdio = 'inherit',
  platform = process.platform,
  architecture = process.arch,
  spawn = spawnSync,
} = {}) {
  if (!isCertifiedTuple(platform, architecture))
    throw new Error(unsupportedNativePlatformMessage(platform, architecture));
  const nodeGyp = join(root, 'dist', 'native-tools', 'node-gyp', 'bin', 'node-gyp.js');
  if (!existsSync(nodeGyp))
    throw new Error('The packaged native source-build tool is missing. Rebuild or reinstall Repository Store.');
  const result = spawn(process.execPath, [nodeGyp, 'rebuild'], {
    cwd: root,
    stdio,
    shell: false,
  });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) throw new Error(`node-gyp rebuild exited with status ${String(result.status)}.`);
  return writeIntegrityReceipt(root, 'source-build');
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const builder = join(packageRoot, 'scripts', 'build-native-tools.mjs');
    if (isCertifiedTuple(process.platform, process.arch) && existsSync(builder)) {
      const generated = spawnSync(process.execPath, [builder], { cwd: packageRoot, stdio: 'inherit', shell: false });
      if (generated.error) throw generated.error;
      if (generated.status !== 0) throw new Error('Native source-build tool packaging failed.');
    }
    buildNativeFromSource();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
