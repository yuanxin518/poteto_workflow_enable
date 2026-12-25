import fs from 'node:fs';
import path from 'node:path';
import { sourceDigest } from '../lib/context.mjs';

export const id = 'evidence-fresh';
export const title = '证据必须新鲜';
export const description = 'evidence/state.json 的源摘要与当前源文件一致；检查数量与规则数量不被旧快照蒙骗。';

export async function run(ctx) {
  if (!ctx.exists('evidence/state.json')) {
    return { ok: false, detail: '缺少 evidence/state.json；运行 npm run verify -- --write-evidence' };
  }
  let saved;
  try {
    saved = ctx.json('evidence/state.json');
  } catch {
    return { ok: false, detail: 'evidence/state.json 不是合法 JSON' };
  }
  const current = sourceDigest(ctx);
  if (saved.sourceDigest !== current) {
    return {
      ok: false,
      detail: `证据已过期：快照摘要 ${String(saved.sourceDigest).slice(0, 12)}…，当前源摘要 ${current.slice(0, 12)}…`,
    };
  }
  const checkFiles = ctx.files('checks').filter((f) => /^checks\/[a-z0-9-]+\.check\.mjs$/.test(f));
  const recordedTotal = (saved.counts?.checks ?? NaN) + (saved.counts?.metaTotal ?? 0);
  if (recordedTotal !== checkFiles.length) {
    return {
      ok: false,
      detail: `快照记录 ${Number.isFinite(recordedTotal) ? recordedTotal : '?'} 个检查（对象+元），当前有 ${checkFiles.length} 个`,
    };
  }
  if (saved.result !== 'pass' && saved.result !== 'fail') {
    return { ok: false, detail: 'evidence/state.json 的 result 必须是 pass|fail' };
  }
  return {
    ok: true,
    detail: `证据与源一致（${String(current).slice(0, 12)}…，${checkFiles.length} 个检查=对象 ${saved.counts.checks}+元 ${saved.counts.metaTotal}，结果 ${saved.result}）`,
  };
}

export function corrupt(root) {
  const p = path.join(root, 'rules', 'rules.json');
  const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
  doc.rules[0].requirement += '（本地修订但未刷新证据）';
  fs.writeFileSync(p, `${JSON.stringify(doc, null, 2)}\n`);
}
