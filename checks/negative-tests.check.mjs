import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const id = 'negative-tests';
export const title = '检查必须被负例证明';
export const description = '运行 node:test：每个非元检查在坏样本上失败、在当前仓库上通过；元检查本身不参与循环。';

export async function run(ctx) {
  const testFile = 'tests/checks.test.mjs';
  if (!ctx.exists(testFile)) return { ok: false, detail: `缺少 ${testFile}，尚无任何负例证明` };
  const res = spawnSync(process.execPath, ['--test', '--test-reporter=tap', testFile], {
    cwd: ctx.root,
    encoding: 'utf8',
    timeout: 240000,
    env: { ...process.env, NO_COLOR: '1' },
  });
  const out = `${res.stdout || ''}\n${res.stderr || ''}`;
  const num = (re) => {
    const m = out.match(re);
    return m ? Number(m[1]) : NaN;
  };
  const total = num(/^# tests (\d+)/m);
  const pass = num(/^# pass (\d+)/m);
  const fail = num(/^# fail (\d+)/m);
  if (res.error) return { ok: false, detail: `无法运行负例测试: ${res.error.message}` };
  if (!Number.isFinite(total)) {
    return { ok: false, detail: `负例测试未产出 TAP 汇总（exit ${res.status}）: ${out.trim().slice(-280)}` };
  }
  const ok = res.status === 0 && total > 0 && fail === 0;
  let detail = `负例测试 TAP：tests=${total}，pass=${pass}，fail=${fail}（exit ${res.status}）`;
  if (!ok) {
    const notOk = [...out.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]).slice(0, 4);
    if (notOk.length) detail += `；未通过：${notOk.join(' | ')}`;
  }
  return { ok, detail };
}
