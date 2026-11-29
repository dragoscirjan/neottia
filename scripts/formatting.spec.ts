import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import { format, getFileInfo, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const ignorePath = join(root, '.prettierignore');
const eslint = new ESLint({ cwd: root, overrideConfigFile: join(root, 'eslint.config.mjs') });
const assetLock = JSON.parse(readFileSync(join(root, '.agents/ai-assets.lock.json'), 'utf8')) as {
  skills: Record<string, unknown>;
};

/** Tests the repository config without creating or executing fixture files. */
async function formatFixture(extension: string, source: string): Promise<string> {
  const filepath = join(root, `formatting-fixture.${extension}`);
  const options = await resolveConfig(filepath);
  expect(options).not.toBeNull();
  return format(source, { ...options, filepath });
}

describe('repository formatter language selection', () => {
  it('does not force a global parser onto unrelated file types', async () => {
    expect(await resolveConfig(join(root, 'formatting-fixture.css'))).not.toHaveProperty('parser');
  });

  it.each([
    ['css', 'a{color:red}', 'a {\n  color: red;\n}\n'],
    ['html', '<div><span>ok</span></div>', '<div><span>ok</span></div>\n'],
    ['mjs', 'const value={answer:42}', 'const value = { answer: 42 };\n'],
    ['ts', 'const count:number=1', 'const count: number = 1;\n'],
    ['json', '{"enabled":true}', '{ "enabled": true }\n'],
  ])('uses the appropriate %s parser', async (extension, source, expected) => {
    expect(await formatFixture(extension, source)).toBe(expected);
  });

  it('leaves unsupported languages without an inferred parser', async () => {
    const info = await getFileInfo(join(root, 'formatting-fixture.py'), { resolveConfig: true });
    expect(info.inferredParser).toBeNull();
  });
});

describe('managed asset validation boundaries', () => {
  it.each(Object.keys(assetLock.skills))('does not reformat or lint the imported %s skill', async (name) => {
    const skillRoot = join(root, '.agents/skills', name);
    // Ownership checks must not evaluate configuration supplied by imported skills.
    const info = await getFileInfo(join(skillRoot, 'SKILL.md'), { ignorePath, resolveConfig: false });
    expect(info.ignored).toBe(true);
    expect(await eslint.isPathIgnored(join(skillRoot, 'validation-probe.ts'))).toBe(true);
  });

  it.each(['.agents/ai-assets.lock.json', '.gitnexus/parsedfile-cache/example.v8'])(
    'excludes generated metadata at %s',
    async (relative) => {
      const info = await getFileInfo(join(root, relative), { ignorePath, resolveConfig: false });
      expect(info.ignored).toBe(true);
    },
  );

  it('still checks authored code and agent instructions outside imported skill directories', async () => {
    for (const relative of [
      'packages/cli/src/catalog.ts',
      'AGENTS.md',
      '.agents/skills/project-owned/SKILL.md',
      '.agents/skills/sync-my-agents-md/templates/AGENTS.template.md',
      '.agents/skills/sync-my-agents-md/templates/CONTRIBUTING.template.md',
      '.agents/skills/sync-my-agents-md/templates/DOCUMENTATION.template.md',
      '.agents/skills/sync-my-agents-md/templates/VALIDATION.template.md',
    ]) {
      const info = await getFileInfo(join(root, relative), { ignorePath, resolveConfig: false });
      expect(info.ignored).toBe(false);
    }
    expect(await eslint.isPathIgnored(join(root, 'packages/cli/src/catalog.ts'))).toBe(false);
    expect(await eslint.isPathIgnored(join(root, '.agents/skills/project-owned/check.ts'))).toBe(false);
  });
});
