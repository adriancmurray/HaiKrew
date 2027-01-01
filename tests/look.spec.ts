import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {selectImage} from '../plugin/skills/look/runtime/src/look.ts';

for (const root of ['.codex/skills/look', 'plugin/skills/look']) {
  test('portable launcher under ' + root, t => {
    const dir = mkdtempSync(join(tmpdir(), 'look test '));
    t.after(() => rmSync(dir, {recursive:true, force:true}));
    const skill = join(dir,root);
    cpSync(resolve('plugin/skills/look'),skill,{recursive:true});
    const image = join(dir, 'one image.png');
    writeFileSync(image, 'selection fixture');
    const run = (...args:string[]) => JSON.parse(execFileSync(process.execPath,
      [join(skill,'runtime/scripts/look.mjs'), ...args],
      {cwd:dir, env:{...process.env, XDG_CONFIG_HOME:dir}, encoding:'utf8'}));
    run('config','--location',dir,'--apple-intelligence','off');
    const result = run('--file',image,'--','Why?', '$(echo untrusted)');
    assert.equal(result.file.path,image);
    assert.equal(result.question,'Why? $(echo untrusted)');
    assert.equal(result.options.apple_intelligence,'off');
    assert.equal(run('--','Which?').file.path,image);
    assert.throws(()=>selectImage(dir,1,Date.now()+120000), /no images/);
    if (process.platform !== 'win32') {
      const link = join(dir,'link.png');
      symlinkSync(image,link);
      assert.throws(()=>selectImage(dir,1,Date.now(),link), /non-symlink/);
    }
  });
}
