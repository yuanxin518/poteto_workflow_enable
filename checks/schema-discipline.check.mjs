import fs from 'node:fs';
import path from 'node:path';

export const id = 'schema-discipline';
export const title = '边界结构校验';
export const description = 'rules.json、迭代记录、经验台账与例外表在读取边界做结构校验，错误定位到字段。';

import { validateRules, validateIteration, validateLessons, validateExceptions } from '../lib/schema.mjs';

export async function run(ctx) {
  const errors = [];
  try {
    errors.push(...validateRules(ctx.json('rules/rules.json')));
  } catch (err) {
    errors.push(`rules.json 无法解析: ${err.message}`);
  }
  const iterFiles = ctx.exists('evidence/iterations')
    ? ctx.files('evidence/iterations').filter((f) => f.endsWith('.json')).sort()
    : [];
  for (const rel of iterFiles) {
    try {
      errors.push(...validateIteration(ctx.json(rel)).map((e) => `${rel}: ${e}`));
    } catch (err) {
      errors.push(`${rel}: 无法解析（${err.message}）`);
    }
  }
  if (!ctx.exists('lessons.jsonl')) errors.push('缺少 lessons.jsonl');
  else errors.push(...validateLessons(ctx.read('lessons.jsonl')).errors);
  if (!ctx.exists('exceptions.json')) errors.push('缺少 exceptions.json');
  else {
    try {
      errors.push(...validateExceptions(ctx.json('exceptions.json')));
    } catch (err) {
      errors.push(`exceptions.json 无法解析: ${err.message}`);
    }
  }
  return {
    ok: errors.length === 0,
    detail: errors.length ? `${errors.length} 个结构错误：${errors.slice(0, 8).join('；')}` : 'rules / iterations / lessons / exceptions 均在边界通过校验',
  };
}

export function corrupt(root) {
  const p = path.join(root, 'rules', 'rules.json');
  const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
  doc.rules[0].layer = 'vibes';
  fs.writeFileSync(p, `${JSON.stringify(doc, null, 2)}\n`);
}
