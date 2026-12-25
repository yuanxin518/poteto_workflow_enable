import fs from 'node:fs';
import path from 'node:path';

export const id = 'provenance';
export const title = '规则可追溯到文章';
export const description = '每条规则归属的文章存在且正文出现其编号；每篇文章至少承载一条规则并含 https 来源链接。';

export async function run(ctx) {
  const problems = [];
  const rules = ctx.json('rules/rules.json').rules || [];
  const articleFiles = ctx.files('articles').filter((f) => f.endsWith('.article.md')).sort();
  const texts = new Map(articleFiles.map((f) => [f, ctx.read(f)]));
  const articleNums = new Map(articleFiles.map((f) => [f.split('/').pop().slice(0, 2), f]));

  for (const r of rules) {
    const file = articleNums.get(r.article);
    if (!file) {
      problems.push(`${r.id}: 归属文章 ${r.article} 不存在`);
      continue;
    }
    if (!texts.get(file).includes(r.id)) problems.push(`${r.id}: 文章 ${file} 正文没有出现该编号`);
  }
  for (const [file, text] of texts) {
    const num = file.split('/').pop().slice(0, 2);
    if (!rules.some((r) => r.article === num)) problems.push(`文章 ${file} 没有承载任何规则（孤儿文章）`);
    if (!text.includes('https://')) problems.push(`文章 ${file} 没有 https 一手来源链接`);
  }
  return {
    ok: problems.length === 0,
    detail: problems.length ? problems.join('；') : `${rules.length} 条规则均可追溯到 ${articleFiles.length} 篇文章；每篇都有 https 一手来源`,
  };
}

export function corrupt(root) {
  const dir = path.join(root, 'articles');
  const file = fs.readdirSync(dir).find((f) => f.startsWith('01-'));
  const p = path.join(dir, file);
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replaceAll('R1.1', 'R-01.1'));
}
