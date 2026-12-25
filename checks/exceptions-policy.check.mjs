import fs from 'node:fs';
import path from 'node:path';
import { validateExceptions, checkDate } from '../lib/schema.mjs';

export const id = 'exceptions-policy';
export const title = '例外必须可审计';
export const description = 'exceptions.json 每条例外必须有文件、行号、原因、到期日、批准人；不得过期或指向不存在的行。';

export async function run(ctx) {
  if (!ctx.exists('exceptions.json')) return { ok: false, detail: '缺少 exceptions.json' };
  let obj;
  try {
    obj = ctx.json('exceptions.json');
  } catch (err) {
    return { ok: false, detail: `exceptions.json 无法解析: ${err.message}` };
  }
  const problems = validateExceptions(obj);
  const today = new Date().toISOString().slice(0, 10);
  const list = Array.isArray(obj.exceptions) ? obj.exceptions : [];
  for (const [i, e] of list.entries()) {
    if (!e || typeof e !== 'object') continue;
    if (checkDate(e.expires) && e.expires < today) problems.push(`exceptions[${i}] 已于 ${e.expires} 过期`);
    if (typeof e.file === 'string' && e.file.trim()) {
      if (!ctx.exists(e.file)) problems.push(`exceptions[${i}].file=${e.file} 不存在`);
      else if (Number.isInteger(e.line) && e.line >= 1) {
        const lineCount = ctx.read(e.file).split(/\r?\n/).length;
        if (e.line > lineCount) problems.push(`exceptions[${i}] 指向 ${e.file}:${e.line}，但文件只有 ${lineCount} 行`);
      }
    }
  }
  return {
    ok: problems.length === 0,
    detail: problems.length
      ? problems.slice(0, 8).join('；')
      : list.length === 0
        ? '没有例外（空表）；零例外也被结构校验'
        : `${list.length} 条例外均未过期、字段齐全且指向存在的行`,
  };
}

export function corrupt(root) {
  const p = path.join(root, 'exceptions.json');
  fs.writeFileSync(
    p,
    `${JSON.stringify(
      {
        schemaVersion: 1,
        exceptions: [
          { file: 'README.md', line: 1, reason: '测试用过期例外', expires: '2000-01-01', approvedBy: 'tester' },
        ],
      },
      null,
      2,
    )}\n`,
  );
}
