import fs from 'node:fs';
import path from 'node:path';

export const id = 'agents-table-current';
export const title = '规则表由机器生成';
export const description = 'AGENTS.md 的规则→强制者表必须与 rules.json 一一对应，并与 renderAgents 的生成结果一致。';

import { renderAgents } from '../scripts/render.mjs';

export async function run(ctx) {
  if (!ctx.exists('AGENTS.md')) return { ok: false, detail: '缺少 AGENTS.md' };
  const rules = ctx.json('rules/rules.json').rules || [];
  const actual = ctx.read('AGENTS.md');
  const expected = renderAgents(rules);
  const problems = [];
  if (!actual.startsWith('<!-- GENERATED')) problems.push('AGENTS.md 缺少生成头');
  for (const r of rules) {
    const row = actual.split(/\r?\n/).find((l) => l.startsWith(`| ${r.id} |`));
    if (!row) {
      problems.push(`AGENTS.md 缺少规则行 ${r.id}`);
      continue;
    }
    const cells = row.split('|').slice(1, -1).map((x) => x.trim());
    const enforcers = cells[cells.length - 1];
    const want = r.enforcedBy.join(', ');
    if (enforcers !== want) problems.push(`${r.id} 的执行者列为 [${enforcers}]，应为 [${want}]`);
  }
  if (actual !== `${expected}\n` && actual !== expected) {
    problems.push('AGENTS.md 与 renderAgents(rules) 的完整输出不一致（存在额外文字或格式漂移）');
  }
  return {
    ok: problems.length === 0,
    detail: problems.length ? problems.join('；') : `${rules.length} 条规则的标题与执行者均与 rules.json 一致，且等于生成结果`,
  };
}

export function corrupt(root) {
  const p = path.join(root, 'AGENTS.md');
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('| verify-command |', '| prose-only |'));
}
