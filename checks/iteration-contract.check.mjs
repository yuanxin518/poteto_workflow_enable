import fs from 'node:fs';
import path from 'node:path';
import { validateIteration } from '../lib/schema.mjs';

export const id = 'iteration-contract';
export const title = '迭代记录与决策契约';
export const description = '迭代记录意图字段齐全、编号连续、决策覆盖每轮，且最新一轮的 outcome 与 evidence/state.json 一致。';

const DECISION_HEADER = ['id', 'date', 'iteration', 'decision', 'why', 'evidence'];

export async function run(ctx) {
  const problems = [];
  const dir = 'evidence/iterations';
  if (!ctx.exists(dir)) return { ok: false, detail: '缺少 evidence/iterations/' };
  const files = ctx.files(dir).filter((f) => f.endsWith('.json')).sort();
  if (files.length === 0) return { ok: false, detail: '没有任何迭代记录' };
  const items = [];
  for (const rel of files) {
    const name = rel.split('/').pop();
    const m = /^(\d{2})-([a-z0-9-]+)\.json$/.exec(name);
    if (!m) {
      problems.push(`非法迭代文件名: ${rel}`);
      continue;
    }
    let data;
    try {
      data = ctx.json(rel);
    } catch (err) {
      problems.push(`${rel}: 无法解析（${err.message}）`);
      continue;
    }
    const errs = validateIteration(data);
    for (const e of errs) problems.push(`${rel}: ${e}`);
    if (data.id !== m[1]) problems.push(`${rel}: 文件编号与 id=${data.id} 不一致`);
    if (data.slug !== m[2]) problems.push(`${rel}: 文件 slug 与记录 slug=${data.slug} 不一致`);
    items.push({ rel, data });
  }
  items.sort((a, b) => a.rel.localeCompare(b.rel));
  const ids = items.map((x) => x.data.id);
  const expected = Array.from({ length: ids.length }, (_, i) => String(i + 1).padStart(2, '0'));
  if (JSON.stringify(ids) !== JSON.stringify(expected)) {
    problems.push(`迭代编号必须从 01 连续：实际 ${ids.join(', ')}`);
  }

  if (!ctx.exists('DECISIONS.tsv')) {
    problems.push('缺少 DECISIONS.tsv');
  } else {
    const lines = ctx.read('DECISIONS.tsv').split(/\r?\n/).filter((l) => l.trim());
    const header = lines[0]?.split('\t');
    if (JSON.stringify(header) !== JSON.stringify(DECISION_HEADER)) {
      problems.push(`DECISIONS.tsv 表头必须是 ${DECISION_HEADER.join(' / ')}`);
    }
    const rows = lines.slice(1).map((l) => l.split('\t'));
    for (const [i, row] of rows.entries()) {
      if (row.length !== DECISION_HEADER.length) problems.push(`DECISIONS.tsv 第 ${i + 2} 行列数不是 ${DECISION_HEADER.length}`);
      if (!/^D\d{3}$/.test(row[0] || '')) problems.push(`DECISIONS.tsv 第 ${i + 2} 行 id 必须形如 D001`);
    }
    const covered = new Set(rows.map((r) => r[2]));
    for (const id of ids) if (!covered.has(`iter-${id}`)) problems.push(`DECISIONS.tsv 没有覆盖 iter-${id}`);
    for (const it of covered) {
      if (!/^iter-\d{2}$/.test(it) || !ids.includes(it.slice(5))) problems.push(`DECISIONS.tsv 引用了不存在的迭代 ${it}`);
    }
  }

  if (!ctx.exists('evidence/state.json')) {
    problems.push('缺少 evidence/state.json，无法核对最新迭代 outcome');
  } else {
    const state = ctx.json('evidence/state.json');
    const latest = items[items.length - 1]?.data;
    if (latest && latest.outcome) {
      const o = latest.outcome;
      // outcome counts object-level checks; snapshot meta checks are reported
      // separately in state.counts.meta* and do not affect the recorded counts.
      // outcome.result is the object-level verdict derived from object counts.
      // Overall state.result also includes snapshot meta checks; comparing to
      // that would create a self-referential cycle while a snapshot is written.
      const objectVerdict = state.counts?.checks > 0 && state.counts?.failed === 0 ? 'pass' : 'fail';
      const pairs = [
        ['result', o.result, objectVerdict],
        ['checksTotal', o.checksTotal, state.counts?.checks],
        ['checksPassed', o.checksPassed, state.counts?.passed],
        ['checksFailed', o.checksFailed, state.counts?.failed],
        ['rulesTotal', o.rulesTotal, state.counts?.rules],
        ['rulesCovered', o.rulesCovered, state.counts?.rulesCovered],
      ];
      for (const [key, a, b] of pairs) {
        if (a !== b) problems.push(`最新迭代 iter-${latest.id} 的 outcome.${key}=${JSON.stringify(a)} 与 evidence/state.json 的对象检查结论 ${JSON.stringify(b)} 不一致`);
      }
    }
  }

  return {
    ok: problems.length === 0,
    detail: problems.length
      ? problems.slice(0, 6).join('；') + (problems.length > 6 ? `；…共 ${problems.length} 个问题` : '')
      : `${items.length} 轮迭代连续、意图字段完整；决策覆盖每轮；最新 iter-${ids[ids.length - 1]} 与快照一致`,
  };
}

export function corrupt(root) {
  const p = path.join(root, 'DECISIONS.tsv');
  fs.writeFileSync(p, `${DECISION_HEADER.join('\t')}\n`);
}
