import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

const root = new URL('../antigravity/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const names = ['crew-checker', 'crew-coder', 'crew-reviewer', 'crew-scout'];
/** One frontmatter field of an agent file. */
const field = (text: string, key: string) =>
  new RegExp(`^${key}: (.+)$`, 'm').exec(text.split('\n---\n')[0])?.[1];

test('Antigravity manifest names the plugin', () => {
  const manifest = JSON.parse(read('plugin.json'));
  assert.equal(manifest.name, 'haikrew');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test('each Antigravity agent sets a known model and tools', () => {
  assert.deepEqual(readdirSync(new URL('agents/', root)).sort(), names.map(n => `${n}.md`));
  for (const name of names) {
    const text = read(`agents/${name}.md`);
    assert.equal(field(text, 'name'), name);
    assert.match(field(text, 'model') ?? '', /^(flash_lite|flash|pro)$/);
    assert.ok(field(text, 'tools'));
    if (name !== 'crew-coder') assert.doesNotMatch(field(text, 'tools')!, /edit_file|write_file/);
  }
});

test('the Antigravity skill names every agent', () => {
  const skill = read('skills/crew-overseer/SKILL.md');
  for (const name of names) assert.ok(skill.includes(`\`${name}\``), name);
});
