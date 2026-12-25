import fs from 'node:fs';

export const id = 'generated-current';
export const title = '生成文档不漂移';
export const description = 'README.md、AGENTS.md、ITERATIONS.md 必须与 renderAll 从规则、证据、迭代记录重新渲染的结果逐字节一致。';

import { renderAll } from '../scripts/render.mjs';

export async function run(ctx) {
  let expected;
  try {
    expected = renderAll(ctx.root);
  } catch (err) {
    return { ok: false, detail: `无法渲染期望文档: ${err.message}` };
  }
  const problems = [];
  for (const [rel, content] of Object.entries(expected)) {
    const want = content.endsWith('\n') ? content : `${content}\n`;
    if (!ctx.exists(rel)) problems.push(`${rel} 缺失`);
    else if (ctx.read(rel) !== want) problems.push(`${rel} 与渲染结果不一致（存在手改或源已变化）`);
  }
  return {
    ok: problems.length === 0,
    detail: problems.length ? `${problems.length} 份生成文档漂移：${problems.join('；')}` : `${Object.keys(expected).length} 份生成文档与源数据逐字节一致（${Object.keys(expected).join(', ')}）`,
  };
}

export function corrupt(root) {
  fs.appendFileSync(`${root}/README.md`, '\n手改生成文档造成的漂移\n');
}
