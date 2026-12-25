import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const id = 'file-contract';
export const title = '文件名与编号契约';
export const description = 'checks/ 只允许 <id>.check.mjs 且导出 id 等于文件名；articles/ 只允许 NN-slug.article.md 且编号连续唯一；根目录只允许白名单。';

const ROOT_ALLOW = new Set([
  '.gitignore',
  '.github',
  'README.md',
  'AGENTS.md',
  'ITERATIONS.md',
  'DECISIONS.tsv',
  'lessons.jsonl',
  'exceptions.json',
  'package.json',
  'articles',
  'rules',
  'checks',
  'scripts',
  'lib',
  'tests',
  'evidence',
]);

export async function run(ctx) {
  const problems = [];

  for (const e of ctx.listEntries('')) {
    if (!ROOT_ALLOW.has(e.name)) problems.push(`根目录出现未允许条目: ${e.name}`);
  }

  const checkEntries = ctx.listEntries('checks');
  for (const e of checkEntries) {
    if (!e.isFile) {
      problems.push(`checks/ 不允许子目录: ${e.name}`);
      continue;
    }
    if (!/^[a-z0-9-]+\.check\.mjs$/.test(e.name)) {
      problems.push(`检查文件名不符合 <id>.check.mjs: checks/${e.name}`);
      continue;
    }
    const stem = e.name.replace(/\.check\.mjs$/, '');
    try {
      const mod = await import(pathToFileURL(path.join(ctx.root, e.path)).href);
      if (mod.id !== stem) problems.push(`checks/${e.name} 导出的 id=${String(mod.id)} 与文件名不一致`);
    } catch (err) {
      problems.push(`checks/${e.name} 无法加载: ${err.message}`);
    }
  }
  if (checkEntries.length === 0) problems.push('checks/ 为空');

  const articleEntries = ctx.listEntries('articles');
  const nums = [];
  for (const e of articleEntries) {
    if (!e.isFile) {
      problems.push(`articles/ 不允许子目录: ${e.name}`);
      continue;
    }
    const m = /^(\d{2})-([a-z0-9-]+)\.article\.md$/.exec(e.name);
    if (!m) {
      problems.push(`文章文件名不符合 NN-slug.article.md: articles/${e.name}`);
      continue;
    }
    nums.push(m[1]);
  }
  const uniqueSorted = [...new Set(nums)].sort();
  if (uniqueSorted.length !== nums.length) problems.push('articles/ 存在重复编号');
  const expected = Array.from({ length: uniqueSorted.length }, (_, i) => String(i + 1).padStart(2, '0'));
  if (JSON.stringify(uniqueSorted) !== JSON.stringify(expected)) {
    problems.push(`articles/ 编号必须从 01 连续无缺口，实际: ${uniqueSorted.join(', ') || '空'}`);
  }
  try {
    const rules = ctx.json('rules/rules.json').rules || [];
    for (const r of rules) {
      if (!uniqueSorted.includes(r.article)) problems.push(`规则 ${r.id} 引用了不存在的文章编号 ${r.article}`);
    }
  } catch (err) {
    problems.push(`无法读取 rules.json: ${err.message}`);
  }

  if (ctx.exists('evidence/iterations')) {
    for (const e of ctx.listEntries('evidence/iterations')) {
      if (!e.isFile || !/^\d{2}-[a-z0-9-]+\.json$/.test(e.name)) {
        problems.push(`evidence/iterations/ 只允许 NN-slug.json: ${e.name}`);
      }
    }
  }

  return {
    ok: problems.length === 0,
    detail: problems.length
      ? problems.join('；')
      : `${checkEntries.length} 个 *.check.mjs、${articleEntries.length} 篇连续编号文章、根目录白名单检查通过`,
  };
}

export function corrupt(root) {
  fs.writeFileSync(path.join(root, 'checks', 'Bad_Name.check.mjs'), "export const id = 'Bad_Name';\n");
}
