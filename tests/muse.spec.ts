import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

const root = new URL('../muse/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const names = ['crew-checker', 'crew-coder', 'crew-reviewer', 'crew-scout'];
/** One frontmatter field of an agent file. */
const field = (text: string, key: string) =>
  new RegExp(`^${key}: (.+)$`, 'm').exec(text.split('\n---\n')[0])?.[1];

test('Muse manifest names the plugin', () => {
  const manifest = JSON.parse(read('.claude-plugin/plugin.json'));
  assert.equal(manifest.name, 'haikrew');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test('each Muse agent sets a known model and tools', () => {
  assert.deepEqual(readdirSync(new URL('agents/', root)).sort(), names.map(n => `${n}.md`));
  for (const name of names) {
    const text = read(`agents/${name}.md`);
    assert.equal(field(text, 'name'), name);
    assert.match(field(text, 'model') ?? '', /^muse-[a-z]+-\d+\.\d+$/);
    assert.ok(field(text, 'tools'));
    if (name !== 'crew-coder') assert.doesNotMatch(field(text, 'tools')!, /Edit|Write/);
  }
});

test('the Muse skill names every agent', () => {
  const skill = read('skills/crew-overseer/SKILL.md');
  for (const name of names) assert.ok(skill.includes(`\`haikrew/${name}\``), name);
});
