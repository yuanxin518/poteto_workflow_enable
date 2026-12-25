import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const id = 'links-resolve';
export const title = '文档链接可解析';
export const description = '手写与生成 Markdown 的相对链接必须指向存在的文件；外链只允许 https:// 或 mailto:。';

function docs(ctx) {
  const list = ['README.md', 'AGENTS.md', 'ITERATIONS.md', ...ctx.files('articles').filter((f) => f.endsWith('.article.md'))];
  return list.filter((f) => ctx.exists(f));
}

export async function run(ctx) {
  const problems = [];
  let total = 0;
  for (const rel of docs(ctx)) {
    const raw = ctx.read(rel).replace(/```[\s\S]*?```/g, '');
    const re = /!?\[[^\]]*\]\(([^)\n]+)\)/g;
    let m;
    while ((m = re.exec(raw)) !== null) {
      const target = m[1].trim().replace(/^<|>$/g, '');
      if (!target) continue;
      total++;
      if (/^(https|mailto):/.test(target)) continue;
      if (/^http:\/\//.test(target)) {
        problems.push(`${rel}: 外链只允许 https（${target}）`);
        continue;
      }
      if (target.startsWith('#')) continue;
      if (/^[a-zA-Z]+:/.test(target) || target.startsWith('/')) {
        problems.push(`${rel}: 不允许绝对或协议链接（${target}）`);
        continue;
      }
      const filePart = decodeURIComponent(target.split('#')[0]);
      if (!filePart) continue;
      const abs = path.resolve(ctx.root, filePart);
      const inside = abs === ctx.root || abs.startsWith(ctx.root + path.sep);
      if (!inside) {
        problems.push(`${rel}: 链接越出仓库（${target}）`);
        continue;
      }
      if (!fs.existsSync(abs)) problems.push(`${rel}: 相对链接不存在（${target}）`);
    }
  }
  return {
    ok: problems.length === 0,
    detail: problems.length ? `${problems.length} 个断链：${problems.slice(0, 6).join('；')}` : `${total} 个文档链接全部可解析`,
  };
}

export function corrupt(root) {
  const p = path.join(root, 'README.md');
  fs.appendFileSync(p, '\n[planted broken link](./definitely-missing.md)\n');
}
