import fs from 'node:fs';
import path from 'node:path';

export const id = 'garden-scope';
export const title = '花园不留垃圾与死标记';
export const description = '不得有临时/备份/系统垃圾文件或空文件；手写代码与日志不得含待办类死标记（TO-DO / FIX-ME / X-X-X）。';

const JUNK_FILE = /(^|\/)(\.DS_Store|Thumbs\.db)$|\.(tmp|bak|orig|swp)$/i;
const TEXT_FILE = /\.(mjs|js|json|md|tsv|jsonl|yml|yaml)$/i;
// These define the rule and are allowed to name the banned markers.
const RULE_DEFINERS = new Set([
  'checks/garden-scope.check.mjs',
  'articles/06-garden-and-sampling.article.md',
  'rules/rules.json',
]);
const MARKERS = new RegExp(['TO' + 'DO', 'FI' + 'XME', 'XX' + 'X'].join('|'), 'g');

export async function run(ctx) {
  const problems = [];
  for (const rel of ctx.files('')) {
    if (JUNK_FILE.test(rel)) problems.push(`垃圾文件: ${rel}`);
    if (fs.statSync(ctx.abs(rel)).size === 0) problems.push(`空文件: ${rel}`);
    if (TEXT_FILE.test(rel) && !RULE_DEFINERS.has(rel) && !rel.startsWith('evidence/')) {
      const text = ctx.read(rel);
      const hits = [...new Set(text.match(MARKERS) || [])];
      if (hits.length) problems.push(`死标记 ${hits.join('/')} 出现在 ${rel}`);
    }
  }
  return {
    ok: problems.length === 0,
    detail: problems.length ? problems.slice(0, 8).join('；') : '无临时/备份/空文件；手写代码与日志无死标记（规则定义者自身除外）',
  };
}

export function corrupt(root) {
  fs.writeFileSync(path.join(root, 'planted-junk.tmp'), 'junk\n');
}
