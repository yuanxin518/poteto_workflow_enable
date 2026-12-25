#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createContext, sourceDigest, ROOT } from '../lib/context.mjs';
import { writeGenerated } from './render.mjs';

// Snapshot-level checks: they judge the verification artifacts themselves.
// They are reported in state.checks and decide the overall result, but the
// iteration outcome only counts the 13 object-level checks, otherwise
// iteration-contract would be comparing a snapshot with itself.
export const META_CHECKS = new Set(['evidence-fresh', 'generated-current', 'iteration-contract', 'negative-tests']);

export function buildState(ctx, results, stamp) {
  let rules = [];
  try {
    const doc = ctx.json('rules/rules.json');
    if (Array.isArray(doc.rules)) rules = doc.rules;
  } catch {
    rules = [];
  }
  const available = new Set(
    ctx
      .files('checks')
      .filter((f) => /^checks\/[a-z0-9-]+\.check\.mjs$/.test(f))
      .map((f) => path.basename(f, '.check.mjs')),
  );
  const rulesCovered = rules.filter(
    (r) => Array.isArray(r.enforcedBy) && r.enforcedBy.length > 0 && r.enforcedBy.every((id) => available.has(id)),
  ).length;
  const objectResults = results.filter((r) => !META_CHECKS.has(r.id));
  const metaResults = results.filter((r) => META_CHECKS.has(r.id));
  const passed = objectResults.filter((r) => r.ok).length;
  const failed = objectResults.length - passed;
  const metaPassed = metaResults.filter((r) => r.ok).length;
  const metaFailed = metaResults.length - metaPassed;
  const allOk = results.length > 0 && failed === 0 && metaFailed === 0;
  const articleFiles = ctx.files('articles').filter((f) => f.endsWith('.article.md'));
  const articleBytes = articleFiles.map((f) => fs.statSync(ctx.abs(f)).size);
  const iterationFiles = ctx.exists('evidence/iterations')
    ? ctx.files('evidence/iterations').filter((f) => f.endsWith('.json'))
    : [];
  let lessons = 0;
  if (ctx.exists('lessons.jsonl')) {
    lessons = ctx.read('lessons.jsonl').split(/\r?\n/).filter((l) => l.trim()).length;
  }
  return {
    schemaVersion: 1,
    generatedBy: 'scripts/verify.mjs',
    generatedAt: stamp,
    result: allOk ? 'pass' : 'fail',
    sourceDigest: sourceDigest(ctx),
    counts: {
      rules: rules.length,
      rulesCovered,
      checks: objectResults.length,
      passed,
      failed,
      metaTotal: metaResults.length,
      metaPassed,
      metaFailed,
      articles: articleFiles.length,
      iterations: iterationFiles.length,
      lessons,
    },
    bytes: {
      agents: ctx.exists('AGENTS.md') ? fs.statSync(ctx.abs('AGENTS.md')).size : 0,
      articlesTotal: articleBytes.reduce((a, b) => a + b, 0),
      articlesMax: articleBytes.length ? Math.max(...articleBytes) : 0,
    },
    checks: results,
  };
}

export async function runChecks(ctx) {
  const files = ctx.files('checks').filter((f) => /^checks\/[a-z0-9-]+\.check\.mjs$/.test(f)).sort();
  const results = [];
  for (const rel of files) {
    const baseId = path.basename(rel, '.check.mjs');
    try {
      const mod = await import(pathToFileURL(ctx.abs(rel)).href);
      if (typeof mod.run !== 'function') {
        results.push({ id: baseId, ok: false, detail: '模块未导出 run 函数' });
        continue;
      }
      const r = await mod.run(ctx);
      const ok = !!(r && r.ok === true);
      results.push({
        id: typeof mod.id === 'string' ? mod.id : baseId,
        ok,
        detail: typeof r?.detail === 'string' && r.detail ? r.detail : ok ? '通过' : '失败但未给出说明',
      });
    } catch (err) {
      results.push({ id: baseId, ok: false, detail: `运行失败: ${err.message}` });
    }
  }
  return results;
}

function readState(ctx) {
  if (!ctx.exists('evidence/state.json')) return null;
  try {
    return ctx.json('evidence/state.json');
  } catch {
    return null;
  }
}

async function main() {
  const writeEvidence = process.argv.includes('--write-evidence');
  const asJson = process.argv.includes('--json');
  const ctx = createContext(ROOT);
  const statePath = ctx.abs('evidence/state.json');
  let state;

  if (writeEvidence) {
    const stamp = new Date().toISOString();
    let converged = false;
    for (let pass = 0; pass < 6; pass++) {
      const resultsA = await runChecks(ctx);
      const stateA = buildState(ctx, resultsA, stamp);
      fs.writeFileSync(statePath, `${JSON.stringify(stateA, null, 2)}\n`, 'utf8');
      writeGenerated(ROOT, stateA);
      const resultsB = await runChecks(ctx);
      const stateB = buildState(ctx, resultsB, stamp);
      if (JSON.stringify(stateA) === JSON.stringify(stateB)) {
        state = stateB;
        converged = true;
        break;
      }
      state = stateB;
    }
    if (!converged) {
      console.error('evidence snapshot did not converge after 6 passes');
    }
  } else {
    state = readState(ctx);
    if (!state) {
      console.error('缺少 evidence/state.json。先运行: npm run verify -- --write-evidence');
      process.exitCode = 1;
      return;
    }
  }

  if (asJson) {
    console.log(JSON.stringify(state, null, 2));
  } else {
    console.log('pstack文章自我迭代 · 自检证据');
    for (const c of state.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.id} — ${c.detail}`);
    console.log(
      `\nRESULT: ${state.result.toUpperCase()} · 对象检查 ${state.counts.passed}/${state.counts.checks} · 元检查 ${state.counts.metaPassed}/${state.counts.metaTotal} · rules covered ${state.counts.rulesCovered}/${state.counts.rules} · iterations ${state.counts.iterations} · AGENTS ${state.bytes.agents} bytes`,
    );
    if (writeEvidence) console.log(`evidence: evidence/state.json (${state.generatedAt})`);
  }
  process.exitCode = state.result === 'pass' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
