import fs from 'node:fs';
import path from 'node:path';
import { validateLessons } from '../lib/schema.mjs';

export const id = 'lessons-policy';
export const title = '重复两次的教训必须编码';
export const description = 'lessons.jsonl 中的失败类在 occurrences ≥ 2 时必须指向一个真实存在且被加载的检查。';

export async function run(ctx) {
  if (!ctx.exists('lessons.jsonl')) return { ok: false, detail: '缺少 lessons.jsonl' };
  const { items, errors } = validateLessons(ctx.read('lessons.jsonl'));
  const problems = [...errors];
  const available = new Set(
    ctx
      .files('checks')
      .filter((f) => /^checks\/[a-z0-9-]+\.check\.mjs$/.test(f))
      .map((f) => path.basename(f, '.check.mjs')),
  );
  let recurring = 0;
  let encoded = 0;
  for (const item of items) {
    if (item.enforcedBy && !available.has(item.enforcedBy)) {
      problems.push(`“${item.class}” 的 enforcedBy=${item.enforcedBy} 不是存在的检查`);
      continue;
    }
    if (item.occurrences >= 2) {
      recurring++;
      if (!item.enforcedBy) problems.push(`“${item.class}” 已出现 ${item.occurrences} 次，却没有 enforcedBy 检查`);
      else encoded++;
    }
  }
  return {
    ok: problems.length === 0,
    detail: problems.length
      ? problems.join('；')
      : `${items.length} 条失败类；${recurring} 条重复类全部编码为检查（${encoded}/${recurring}）`,
  };
}

export function corrupt(root) {
  const p = path.join(root, 'lessons.jsonl');
  fs.appendFileSync(
    p,
    `${JSON.stringify({ class: '测试用的重复失败类', occurrences: 2, enforcedBy: 'no-such-check', firstSeen: 'iter-02' })}\n`,
  );
}
