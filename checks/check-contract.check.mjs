import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const id = 'check-contract';
export const title = '检查模块契约';
export const description = '每个检查导出 id/title/description/run；非元检查还必须导出 corrupt 供负例测试。';

export const META_CHECKS = new Set(['negative-tests']);

export async function run(ctx) {
  const files = ctx.files('checks').filter((f) => /^checks\/[a-z0-9-]+\.check\.mjs$/.test(f)).sort();
  const problems = [];
  if (files.length === 0) problems.push('checks/ 下没有检查模块');
  for (const rel of files) {
    const stem = path.basename(rel, '.check.mjs');
    let mod;
    try {
      mod = await import(pathToFileURL(ctx.abs(rel)).href);
    } catch (err) {
      problems.push(`${stem}: 无法加载（${err.message}）`);
      continue;
    }
    for (const key of ['id', 'title', 'description']) {
      if (typeof mod[key] !== 'string' || !mod[key].trim()) problems.push(`${stem}: 缺少字符串导出 ${key}`);
    }
    if (typeof mod.id === 'string' && mod.id !== stem) problems.push(`${stem}: 导出 id 必须等于文件名`);
    if (typeof mod.run !== 'function') problems.push(`${stem}: 缺少 run(ctx) 函数`);
    if (!META_CHECKS.has(stem) && typeof mod.corrupt !== 'function') {
      problems.push(`${stem}: 非元检查必须导出 corrupt(root) 供负例测试`);
    }
  }
  return {
    ok: problems.length === 0,
    detail: problems.length ? problems.join('；') : `${files.length} 个检查模块均符合契约`,
  };
}

export function corrupt(root) {
  fs.writeFileSync(path.join(root, 'checks', 'zz-incomplete.check.mjs'), "export const id = 'zz-incomplete';\n");
}
