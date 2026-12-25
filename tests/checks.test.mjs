import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createContext, ROOT } from '../lib/context.mjs';

const CHECK_DIR = path.join(ROOT, 'checks');
const checkFiles = fs.readdirSync(CHECK_DIR).filter((f) => f.endsWith('.check.mjs')).sort();

async function loadCheck(file) {
  return import(pathToFileURL(path.join(CHECK_DIR, file)).href);
}

function withTempCopy() {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'pstack-self-iter-'));
  const dest = path.join(parent, 'repo');
  fs.cpSync(ROOT, dest, {
    recursive: true,
    filter: (src) => {
      const base = path.basename(src);
      return base !== '.git' && base !== 'node_modules';
    },
  });
  return { parent, dest };
}

test('负例覆盖：除 negative-tests 自身外，每个检查都有坏样本', async (t) => {
  let covered = 0;
  for (const file of checkFiles) {
    const mod = await loadCheck(file);
    if (mod.id === 'negative-tests') continue;
    covered++;
    await t.test(`${mod.id} 必须在坏样本上失败`, async () => {
      assert.equal(typeof mod.corrupt, 'function', `${mod.id} 没有导出 corrupt(root)`);
      const { parent, dest } = withTempCopy();
      try {
        await mod.corrupt(dest);
        const result = await mod.run(createContext(dest));
        assert.equal(result.ok, false, `${mod.id} 在坏样本上仍然通过：${result.detail}`);
        assert.equal(typeof result.detail, 'string');
        assert.ok(result.detail.length > 0, `${mod.id} 失败时必须给出可读说明`);
      } finally {
        fs.rmSync(parent, { recursive: true, force: true });
      }
    });
  }
  assert.ok(covered >= 16, `负例覆盖数不足：只覆盖了 ${covered} 个检查`);
});
