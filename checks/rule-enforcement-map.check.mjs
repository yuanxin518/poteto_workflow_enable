import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const id = 'rule-enforcement-map';
export const title = '规则与强制者双向映射';
export const description = '每条规则至少有一个真实存在、可加载的检查；每个检查至少服务一条规则；不允许规则或检查成为孤儿。';

export async function run(ctx) {
  const problems = [];
  let rules = [];
  try {
    const doc = ctx.json('rules/rules.json');
    if (!Array.isArray(doc.rules)) problems.push('rules.json 缺少 rules 数组');
    else rules = doc.rules;
  } catch (err) {
    return { ok: false, detail: `读取 rules.json 失败: ${err.message}` };
  }

  const checkFiles = ctx
    .files('checks')
    .filter((f) => /^checks\/[a-z0-9-]+\.check\.mjs$/.test(f))
    .sort();
  const loaded = new Map();
  const failedToLoad = [];
  for (const rel of checkFiles) {
    const stem = path.basename(rel, '.check.mjs');
    try {
      const mod = await import(pathToFileURL(ctx.abs(rel)).href);
      if (typeof mod.run !== 'function') {
        failedToLoad.push(`${stem}(缺 run)`);
        continue;
      }
      if (mod.id !== stem) {
        failedToLoad.push(`${stem}(导出 id=${String(mod.id)})`);
        continue;
      }
      loaded.set(stem, mod);
    } catch (err) {
      failedToLoad.push(`${stem}(加载失败: ${err.message})`);
    }
  }

  const used = new Map();
  const seenRuleIds = new Set();
  for (const r of rules) {
    if (seenRuleIds.has(r.id)) problems.push(`规则 id 重复: ${r.id}`);
    seenRuleIds.add(r.id);
    if (!Array.isArray(r.enforcedBy) || r.enforcedBy.length === 0) {
      problems.push(`${r.id} 没有 enforcedBy`);
      continue;
    }
    for (const cid of r.enforcedBy) {
      if (!loaded.has(cid)) problems.push(`${r.id} → ${cid}: 检查不存在或不可加载`);
      else used.set(cid, (used.get(cid) || 0) + 1);
    }
  }
  for (const cid of loaded.keys()) {
    if (!used.has(cid)) problems.push(`孤儿检查: ${cid} 没有被任何规则引用`);
  }
  if (failedToLoad.length) problems.push(`存在不可用的检查: ${failedToLoad.join(', ')}`);
  const covered = rules.filter((r) => Array.isArray(r.enforcedBy) && r.enforcedBy.length && r.enforcedBy.every((c) => loaded.has(c))).length;
  return {
    ok: problems.length === 0,
    detail: problems.length
      ? `${rules.length} 条规则 / ${loaded.size} 个可加载检查；缺口：${problems.join('；')}`
      : `${rules.length} 条规则 ↔ ${loaded.size} 个检查，双向映射完整`,
  };
}

export function corrupt(root) {
  const p = path.join(root, 'rules', 'rules.json');
  const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
  doc.rules[0].enforcedBy.push('ghost-check');
  fs.writeFileSync(p, `${JSON.stringify(doc, null, 2)}\n`);
}
