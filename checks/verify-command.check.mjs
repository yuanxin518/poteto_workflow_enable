import fs from 'node:fs';
import path from 'node:path';

export const id = 'verify-command';
export const title = '单一验证入口';
export const description = 'package.json 的 verify 脚本、scripts/verify.mjs 与 CI 必须使用同一条命令。';

export async function run(ctx) {
  const problems = [];
  let pkg = null;
  if (!ctx.exists('package.json')) problems.push('缺少 package.json');
  else {
    try {
      pkg = ctx.json('package.json');
    } catch {
      problems.push('package.json 不是合法 JSON');
    }
  }
  if (pkg && pkg.scripts?.verify !== 'node scripts/verify.mjs') {
    problems.push('package.json scripts.verify 必须是 node scripts/verify.mjs');
  }
  if (!ctx.exists('scripts/verify.mjs')) problems.push('缺少 scripts/verify.mjs');
  const wf = '.github/workflows/verify.yml';
  if (!ctx.exists(wf)) problems.push(`缺少 CI 工作流 ${wf}`);
  else if (!/\brun:\s*npm run verify\b/.test(ctx.read(wf))) problems.push('CI 工作流没有运行 npm run verify');
  return {
    ok: problems.length === 0,
    detail: problems.length ? problems.join('；') : '本地与 CI 共用 npm run verify → node scripts/verify.mjs',
  };
}

export function corrupt(root) {
  const p = path.join(root, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
  pkg.scripts.verify = 'echo ok';
  fs.writeFileSync(p, `${JSON.stringify(pkg, null, 2)}\n`);
}
