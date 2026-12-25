import fs from 'node:fs';
import path from 'node:path';

export const id = 'always-on-budget';
export const title = '常驻文本字节预算';
export const description = 'AGENTS.md 是唯一常驻 Agent 指令文件，UTF-8 字节数必须 ≤ 4096。';

export const LIMIT = 4096;

export async function run(ctx) {
  if (!ctx.exists('AGENTS.md')) return { ok: false, detail: '缺少 AGENTS.md（应先运行 render 或 verify -- --write-evidence）' };
  const bytes = fs.statSync(ctx.abs('AGENTS.md')).size;
  return {
    ok: bytes <= LIMIT,
    detail: `AGENTS.md ${bytes} / ${LIMIT} 字节${bytes <= LIMIT ? '（预算内）' : `（超预算 ${bytes - LIMIT} 字节；详细要求留在 rules.json）`}`,
  };
}

export function corrupt(root) {
  fs.appendFileSync(path.join(root, 'AGENTS.md'), `\n${'x'.repeat(5000)}\n`);
}
