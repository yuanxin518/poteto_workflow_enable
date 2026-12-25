#!/usr/bin/env node
/**
 * poteto downstream engine (project-local service).
 * Installed at <project>/.poteto/engine/poteto.mjs by scripts/poteto-enable.mjs.
 *
 * It serves THIS project only: records intent, runs this project's verification
 * commands, binds evidence to the current working tree, evaluates risk and
 * requires interactive human approval for high-risk changes before `finish`.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ENGINE_DIR = path.dirname(fileURLToPath(import.meta.url));
const POTETO_DIR = path.resolve(ENGINE_DIR, '..');
const ROOT = path.resolve(POTETO_DIR, '..');
const CONFIG_PATH = path.join(POTETO_DIR, 'config.json');
const RULES_PATH = path.join(POTETO_DIR, 'rules.json');
const TASKS_DIR = path.join(POTETO_DIR, 'tasks');
const EVIDENCE_DIR = path.join(POTETO_DIR, 'evidence');
const APPROVALS_DIR = path.join(POTETO_DIR, 'approvals');
const STATE_PATH = path.join(POTETO_DIR, 'state.json');
const LATEST_PATH = path.join(EVIDENCE_DIR, 'latest.json');
const ENGINE_VERSION = '2.0.0';

function out(message = '') { console.log(message); }
function fail(message, code = 1) { console.error(`[poteto] ${message}`); process.exitCode = code; }
function stamp() { return new Date().toISOString().replace(/[:.]/g, '-'); }
function ensureDir(dir) { fs.mkdirSync(dir, { recursive: true }); }
function readJson(file, fallback = null) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function writeJson(file, value) { ensureDir(path.dirname(file)); fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8'); }
function sha256(data) { return crypto.createHash('sha256').update(data).digest('hex'); }

function git(args, { allowFail = false, encoding = 'utf8' } = {}) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: encoding === 'buffer' ? undefined : encoding, maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`git ${args.join(' ')} 失败: ${r.error.message}`);
  if (r.status !== 0 && !allowFail) {
    const msg = Buffer.isBuffer(r.stderr) ? r.stderr.toString('utf8') : r.stderr;
    throw new Error(`git ${args.join(' ')} 退出码 ${r.status}: ${String(msg).trim()}`);
  }
  return r.stdout;
}

function isGitRepo() {
  const r = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 && String(r.stdout).trim() === 'true';
}

function loadConfig() {
  const cfg = readJson(CONFIG_PATH);
  if (!cfg || cfg.schemaVersion !== 1) throw new Error(`缺少或非法 ${path.relative(ROOT, CONFIG_PATH)}；请重新运行 poteto-enable 或修复 config.json`);
  return cfg;
}

function globToRegExp(glob) {
  const norm = String(glob).replace(/\\/g, '/');
  let re = '';
  for (let i = 0; i < norm.length; i++) {
    const c = norm[i];
    if (c === '*') {
      if (norm[i + 1] === '*') {
        if (norm[i + 2] === '/') { re += '(?:.*/)?'; i += 2; }
        else { re += '.*'; i += 1; }
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function headCommit() {
  const r = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

function untrackedFiles() {
  const raw = git(['ls-files', '--others', '--exclude-standard', '-z'], { encoding: 'buffer' }).toString('utf8');
  return raw.split('\0').filter(Boolean).sort();
}

function workingTreeState() {
  const head = headCommit();
  const parts = [];
  const files = new Map();
  let added = 0;
  let deleted = 0;
  const isRuntimeState = (f) =>
    f === '.poteto/state.json' ||
    f.startsWith('.poteto/evidence/') ||
    f.startsWith('.poteto/tasks/') ||
    f.startsWith('.poteto/approvals/');
  const diffPathspec = [
    '--',
    '.',
    ':(exclude).poteto/evidence',
    ':(exclude).poteto/tasks',
    ':(exclude).poteto/approvals',
    ':(exclude).poteto/state.json',
  ];
  if (head) {
    parts.push(Buffer.from('HEAD\0' + head + '\0'));
    const diff = git(['diff', '--binary', 'HEAD', ...diffPathspec], { encoding: 'buffer' });
    parts.push(diff);
    const names = git(['diff', '--name-only', '-z', 'HEAD', ...diffPathspec], { encoding: 'buffer' }).toString('utf8').split('\0').filter(Boolean);
    for (const f of names) files.set(f, 'M');
    const numstat = git(['diff', '--numstat', 'HEAD', ...diffPathspec], { encoding: 'buffer' }).toString('utf8');
    for (const line of numstat.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [a, d, f] = line.split('\t');
      if (a === '-' || d === '-') continue;
      added += Number(a) || 0;
      deleted += Number(d) || 0;
      if (f) files.set(f, files.get(f) || 'M');
    }
  }
  const untracked = untrackedFiles().filter((f) => !isRuntimeState(f));
  for (const f of untracked) {
    files.set(f, 'A');
    const abs = path.join(ROOT, f);
    let data;
    try { data = fs.readFileSync(abs); } catch { data = Buffer.from(''); }
    parts.push(Buffer.from('UNTRACKED\0' + f + '\0'));
    parts.push(data);
    if (!data.includes(0)) {
      const text = data.toString('utf8');
      added += text.length === 0 ? 0 : text.split(/\r?\n/).length - (text.endsWith('\n') ? 1 : 0);
    }
  }
  const changedFiles = [...files.keys()].sort().map((p) => ({ path: p, status: files.get(p) }));
  return { head, digest: sha256(Buffer.concat(parts)), changedFiles, added, deleted, changedLines: added + deleted };
}

function assessRisk(config, state, task) {
  const review = config.review || {};
  const patterns = (review.protectedPaths || []).map((p) => ({ pattern: p, re: globToRegExp(p) }));
  const reasons = [];
  const protectedHits = [];
  for (const f of state.changedFiles) {
    for (const p of patterns) if (p.re.test(f.path)) protectedHits.push(`${f.path}（命中受保护路径 ${p.pattern}）`);
  }
  if (protectedHits.length) reasons.push(`受保护路径改动：${protectedHits.join('；')}`);
  const changedCount = state.changedFiles.length;
  if (Number.isFinite(review.maxChangedFiles) && changedCount > review.maxChangedFiles) {
    reasons.push(`改动文件数 ${changedCount} 超过阈值 ${review.maxChangedFiles}`);
  }
  if (Number.isFinite(review.maxChangedLines) && state.changedLines > review.maxChangedLines) {
    reasons.push(`改动行数 ${state.changedLines} 超过阈值 ${review.maxChangedLines}`);
  }
  if (task && (review.requireOnTaskRisk || []).includes(task.risk)) reasons.push(`任务风险级别为 ${task.risk}`);
  for (const flag of task?.flags || []) {
    if ((review.requireOnFlags || []).includes(flag)) reasons.push(`任务声明了高风险标记 ${flag}`);
  }
  return { required: reasons.length > 0, reasons, protectedHits, changedFiles: changedCount, changedLines: state.changedLines };
}

function taskPath(id) { return path.join(TASKS_DIR, `${id}.json`); }
function activeTask() {
  const state = readJson(STATE_PATH, {});
  if (!state.activeTaskId) return null;
  return readJson(taskPath(state.activeTaskId));
}
function setActiveTask(id) { writeJson(STATE_PATH, { ...(readJson(STATE_PATH, {}) || {}), activeTaskId: id }); }

function approvalPath(digest) { return path.join(APPROVALS_DIR, `${digest}.json`); }
function findApproval(digest) { return readJson(approvalPath(digest)); }

function argParser(args) {
  const opts = { _: [] };
  const multi = new Set(['accept', 'non-goal', 'flag']);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) { opts._.push(a); continue; }
    const key = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const next = args[i + 1];
    if (next === undefined || next.startsWith('--')) { opts[key] = true; continue; }
    i++;
    if (multi.has(a.slice(2))) { (opts[key] ||= []).push(next); }
    else opts[key] = next;
  }
  return opts;
}

function printHelp() {
  out(`poteto — 本项目本地自我迭代引擎 v${ENGINE_VERSION}（项目：${ROOT}）

用法：node .poteto/engine/poteto.mjs <命令> [参数]

命令：
  start --goal "<目标>" --accept "<验收证据>" [--accept ...] [--non-goal ...] [--risk normal|high] [--flag <标记>] [--note <备注>]
      记录任务意图（必须先执行；之后才允许 verify/finish）
  verify [--note "<说明>"]
      运行 config.json 中的工程验证命令 + git diff --check；证据绑定当前工作树摘要
  review
      查看当前证据与风险；高风险改动会返回待人工审核（exit 2）
  approve --by "<审核人>" [--note "<意见>"]
      仅限人类在交互终端逐字输入 APPROVE 确认；非交互环境拒绝执行
  finish
      完成前门禁：要求当前工作树的证据新鲜、全部命令通过；高风险改动必须有对应批准
  status
      查看当前任务、证据、风险与审核状态
  help
      显示本帮助`);
}

function cmdStart(args) {
  const o = argParser(args);
  const goal = typeof o.goal === 'string' ? o.goal.trim() : '';
  const acceptance = (o.accept || []).map((x) => String(x).trim()).filter(Boolean);
  if (!goal) return fail('缺少 --goal。先写清任务目标，再开始改动。', 2);
  if (!acceptance.length) return fail('缺少 --accept。至少给出一条可验证的验收证据。', 2);
  const existing = activeTask();
  if (existing && existing.status === 'active' && !o.replace) {
    return fail(`已有进行中的任务 ${existing.id}（${existing.goal}）。请先完成它，或加 --replace 标记旧任务为 superseded 后再 start。`, 2);
  }
  if (existing && existing.status === 'active' && o.replace) {
    writeJson(taskPath(existing.id), { ...existing, status: 'superseded', supersededAt: new Date().toISOString() });
  }
  const state = workingTreeState();
  const id = `${stamp()}-${Math.random().toString(16).slice(2, 8)}`;
  const task = {
    schemaVersion: 1,
    id,
    project: path.basename(ROOT),
    createdAt: new Date().toISOString(),
    goal,
    acceptance,
    nonGoals: (o.nonGoal || []).map((x) => String(x).trim()).filter(Boolean),
    risk: typeof o.risk === 'string' ? o.risk : 'normal',
    flags: (o.flag || []).map(String),
    note: typeof o.note === 'string' ? o.note : '',
    baseHead: state.head,
    baseDigest: state.digest,
    status: 'active',
  };
  if (task.risk !== 'normal' && task.risk !== 'high') return fail('--risk 只能是 normal 或 high。', 2);
  writeJson(taskPath(id), task);
  setActiveTask(id);
  out(`[poteto] 已记录任务 ${id}`);
  out(`  目标：${goal}`);
  out(`  验收证据：${acceptance.join('；')}`);
  if (task.nonGoals.length) out(`  非目标：${task.nonGoals.join('；')}`);
  out(`  风险：${task.risk}${task.flags.length ? `（标记：${task.flags.join(', ')}）` : ''}`);
  out('下一步：按 AGENTS.md 与项目规则实现；完成后运行 verify。');
}

function runOneCommand(command, config) {
  const started = Date.now();
  const timeout = Number(config.timeouts?.commandMs) || 600000;
  const r = spawnSync(command.cmd, {
    cwd: ROOT,
    shell: true,
    encoding: 'utf8',
    timeout,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, POTETO_WORKFLOW: '1' },
  });
  const durationMs = Date.now() - started;
  const stdout = typeof r.stdout === 'string' ? r.stdout : String(r.stdout || '');
  const stderr = typeof r.stderr === 'string' ? r.stderr : String(r.stderr || '');
  let error = '';
  if (r.error) error = r.error.code === 'ETIMEDOUT' ? `超时（${timeout}ms）` : r.error.message;
  const exitCode = typeof r.status === 'number' ? r.status : null;
  const ok = exitCode === 0 && !error;
  return { id: command.id, cmd: command.cmd, ok, exitCode, durationMs, error, stdout, stderr, logFile: null };
}

function cmdVerify(args) {
  const config = loadConfig();
  const task = activeTask();
  if (!task || task.status !== 'active') return fail('没有 active 任务。先运行 start 记录目标与验收证据。', 2);
  const o = argParser(args);
  ensureDir(EVIDENCE_DIR);
  const state = workingTreeState();
  const results = [];
  const extra = [];

  if (state.head) {
    const check = spawnSync('git', ['diff', '--check', 'HEAD'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const stdout = check.stdout || '';
    const stderr = check.stderr || '';
    extra.push({ id: 'builtin:diff-check', cmd: 'git diff --check HEAD', ok: check.status === 0, exitCode: check.status, durationMs: 0, error: '', stdout, stderr, logFile: null });
  }

  const commands = Array.isArray(config.commands) ? config.commands : [];
  if (!commands.length) {
    out('[poteto] config.json 没有配置任何工程验证命令（commands 为空）。');
    out('  请在 .poteto/config.json 的 commands 中加入本项目可执行的 test / lint / typecheck / build 等命令后重试。');
    return fail('没有可执行的工程验证命令；不能宣告完成。', 2);
  }
  out(`[poteto] verify · 任务 ${task.id} · 运行 ${commands.length} 个工程命令${state.head ? ' + diff-check' : ''}`);
  for (const c of [...extra, ...commands.map((c) => runOneCommand(c, config))]) {
    results.push(c);
    const stateWord = c.ok ? 'PASS' : 'FAIL';
    out(`  ${stateWord}  ${c.id} — ${c.cmd}${c.error ? `（${c.error}）` : c.exitCode !== null && c.exitCode !== 0 ? `（exit ${c.exitCode}）` : ''} · ${c.durationMs}ms`);
    if (!c.ok) {
      const tail = `${c.stdout}\n${c.stderr}`.trim().split(/\r?\n/).slice(-12).join('\n');
      if (tail) out(tail.split('\n').map((l) => `        ${l}`).join('\n'));
    }
  }
  const allPassed = results.every((r) => r.ok);
  const risk = assessRisk(config, state, task);
  const evidence = {
    schemaVersion: 1,
    engineVersion: ENGINE_VERSION,
    kind: 'verify',
    taskId: task.id,
    at: new Date().toISOString(),
    note: typeof o.note === 'string' ? o.note : '',
    head: state.head,
    digest: state.digest,
    changedFiles: state.changedFiles,
    changedLines: state.changedLines,
    added: state.added,
    deleted: state.deleted,
    commands: results.map((r) => ({ ...r, stdout: r.stdout.slice(-20000), stderr: r.stderr.slice(-20000) })),
    allPassed,
    risk,
    approval: risk.required ? (findApproval(state.digest) ? 'approved' : 'pending') : 'not-required',
  };
  const file = path.join(EVIDENCE_DIR, `verify-${stamp()}.json`);
  evidence.evidenceFile = path.relative(ROOT, file).split(path.sep).join('/');
  writeJson(file, evidence);
  writeJson(LATEST_PATH, evidence);
  out(`[poteto] 证据已写入 ${evidence.evidenceFile}（工作树 ${state.digest.slice(0, 12)}…）`);
  if (!allPassed) {
    out('[poteto] RESULT: FAIL — 工程验证未全部通过；修复后重新运行 verify。');
    process.exitCode = 1;
    return;
  }
  out('[poteto] RESULT: PASS — 全部工程验证通过。');
  if (risk.required) out(`[poteto] 该改动触发人工审核：${risk.reasons.join('；')}`);
  else out('[poteto] 未触发人工审核；完成后运行 finish。');
}

function loadFreshEvidence(task) {
  const state = workingTreeState();
  const latest = readJson(LATEST_PATH);
  if (!latest) return { state, latest: null, reason: '没有 verify 证据；先运行 verify。' };
  if (latest.taskId !== task.id) return { state, latest, reason: `最新证据属于任务 ${latest.taskId}，不是当前任务 ${task.id}；请重新 verify。` };
  if (latest.digest !== state.digest || latest.head !== state.head) return { state, latest, reason: '证据已过期：工作树在 verify 之后发生了变化；请重新 verify。' };
  if (latest.allPassed !== true) return { state, latest, reason: 'verify 的证据显示存在未通过的命令；先修复再 verify。' };
  return { state, latest, reason: null };
}

function cmdStatus() {
  const config = loadConfig();
  ensureDir(EVIDENCE_DIR);
  const task = activeTask();
  const state = workingTreeState();
  const latest = readJson(LATEST_PATH);
  const risk = assessRisk(config, state, task);
  const approval = findApproval(state.digest);
  out(`[poteto] 项目：${ROOT}`);
  out(`  引擎：v${ENGINE_VERSION} · 配置命令：${(config.commands || []).length} 个`);
  out(`  当前任务：${task && task.status === 'active' ? `${task.id} · ${task.goal}` : '无 active 任务'}`);
  out(`  工作树：${state.digest.slice(0, 12)}… (${state.changedFiles.length} 个文件变化，${state.changedLines} 行)`);
  out(`  最新证据：${latest ? `${latest.kind} @ ${latest.at} · ${latest.allPassed ? '全部通过' : '存在失败'} · ${latest.digest === state.digest ? '新鲜' : '已过期'}` : '无'}`);
  out(`  风险：${task ? (risk.required ? `需要人工审核（${risk.reasons.join('；')}）` : '未触发人工审核') : '先 start 记录任务'}`);
  out(`  当前工作树的人工批准：${approval ? `已批准（${approval.approvedBy} @ ${approval.approvedAt}）` : '无'}`);
}

function cmdReview() {
  const config = loadConfig();
  const task = activeTask();
  if (!task || task.status !== 'active') return fail('没有 active 任务。先运行 start。', 2);
  const { state, latest, reason } = loadFreshEvidence(task);
  if (reason) return fail(`无法审核：${reason}`, 1);
  const risk = assessRisk(config, state, task);
  const approval = findApproval(state.digest);
  out(`[poteto] 审核报告 · 任务 ${task.id}`);
  out(`  工作树：${state.digest.slice(0, 12)}… · ${state.changedFiles.length} 个文件 · +${state.added}/-${state.deleted}（共 ${state.changedLines} 行）`);
  out('  变更文件：');
  for (const f of state.changedFiles) out(`    ${f.status}  ${f.path}`);
  if (!risk.required) {
    out('[poteto] 未触发人工审核；可以运行 finish。');
    return;
  }
  out(`[poteto] 需要人工审核：${risk.reasons.join('；')}`);
  if (approval) {
    out(`[poteto] 已审核：${approval.approvedBy} @ ${approval.approvedAt}（${approval.note || '无备注'}）`);
    return;
  }
  out(`[poteto] 未批准。请由人类在交互终端执行：`);
  out(`    node .poteto/engine/poteto.mjs approve --by "<审核人>" --note "<审核意见>"`);
  out('  AI 不得自行运行 approve 或伪造批准文件。');
  process.exitCode = 2;
}

async function cmdApprove(args) {
  const config = loadConfig();
  const task = activeTask();
  if (!task || task.status !== 'active') return fail('没有 active 任务。先运行 start。', 2);
  const { state, latest, reason } = loadFreshEvidence(task);
  if (reason) return fail(`无法审核：${reason}`, 1);
  const risk = assessRisk(config, state, task);
  const o = argParser(args);
  const by = typeof o.by === 'string' ? o.by.trim() : '';
  if (!risk.required) return fail('当前改动未触发人工审核，不需要 approve。', 2);
  if (!by) return fail('approve 需要 --by "<审核人>"。', 2);
  if (!process.stdin.isTTY) {
    return fail('approve 必须在交互终端由人类执行（stdin 不是 TTY）。AI/脚本不得自行批准。', 2);
  }
  const approval = findApproval(state.digest);
  if (approval) {
    out(`[poteto] 当前工作树已由 ${approval.approvedBy} 于 ${approval.approvedAt} 批准。`);
    return;
  }
  out(`[poteto] 待批准任务：${task.id} — ${task.goal}`);
  out(`  工作树：${state.head || 'no-head'} + ${state.digest.slice(0, 16)}…`);
  out(`  文件 ${state.changedFiles.length} 个，+${state.added}/-${state.deleted} 行`);
  out(`  风险：${risk.reasons.join('；')}`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((resolve) => rl.question('输入 APPROVE 逐字确认你已审核这次改动（其他输入取消）: ', resolve));
  rl.close();
  if (String(answer).trim() !== 'APPROVE') return fail('未确认，审核取消。', 1);
  ensureDir(APPROVALS_DIR);
  const record = {
    schemaVersion: 1,
    digest: state.digest,
    head: state.head,
    taskId: task.id,
    approvedAt: new Date().toISOString(),
    approvedBy: by,
    note: typeof o.note === 'string' ? o.note : '',
    changedFiles: state.changedFiles.map((f) => f.path),
    reasons: risk.reasons,
  };
  writeJson(approvalPath(state.digest), record);
  out(`[poteto] 已记录人工批准：${by} · ${record.approvedAt}`);
}

function cmdFinish(args) {
  const config = loadConfig();
  const task = activeTask();
  if (!task || task.status !== 'active') return fail('没有 active 任务。先运行 start。', 2);
  const { state, latest, reason } = loadFreshEvidence(task);
  if (reason) return fail(`不能 finish：${reason}`, 1);
  const risk = assessRisk(config, state, task);
  const approval = findApproval(state.digest);
  if (risk.required && !approval) {
    out(`[poteto] 不能 finish：高风险改动尚未人工审核。`);
    out(`  原因：${risk.reasons.join('；')}`);
    out(`  请由人类在交互终端运行：node .poteto/engine/poteto.mjs approve --by "<审核人>" --note "<审核意见>"`);
    out('  AI 不得自行 approve。审核后再运行 finish。');
    process.exitCode = 2;
    return;
  }
  ensureDir(EVIDENCE_DIR);
  const done = {
    schemaVersion: 1,
    engineVersion: ENGINE_VERSION,
    kind: 'done',
    taskId: task.id,
    at: new Date().toISOString(),
    goal: task.goal,
    head: state.head,
    digest: state.digest,
    changedFiles: state.changedFiles.map((f) => f.path),
    verificationEvidence: latest.evidenceFile,
    commandsPassed: latest.commands.length,
    risk,
    approval: approval ? { approvedBy: approval.approvedBy, approvedAt: approval.approvedAt, note: approval.note } : null,
  };
  const doneFile = path.join(EVIDENCE_DIR, `done-${task.id}-${stamp()}.json`);
  done.doneFile = path.relative(ROOT, doneFile).split(path.sep).join('/');
  writeJson(doneFile, done);
  const updated = { ...task, status: 'done', finishedAt: done.at, doneFile: done.doneFile };
  writeJson(taskPath(task.id), updated);
  writeJson(STATE_PATH, { ...(readJson(STATE_PATH, {}) || {}), activeTaskId: null, lastTaskId: task.id });
  out(`[poteto] DONE ✅ 任务 ${task.id} 已完成并留档`);
  out(`  工程验证：${latest.commands.length} 项全部通过`);
  out(`  工作树：${state.digest.slice(0, 12)}… · ${state.changedFiles.length} 个文件变化，+${state.added}/-${state.deleted} 行`);
  out(`  人工审核：${approval ? `已批准（${approval.approvedBy} @ ${approval.approvedAt}）` : '未触发 / 不需要'}`);
  out(`  完成记录：${done.doneFile}`);
}

async function main() {
  if (!isGitRepo()) return fail(`不是 git 仓库：${ROOT}。本工作流的证据与风险评估都绑定 git 工作树；请先初始化 git 并至少提交一次基线。`, 2);
  const args = process.argv.slice(2);
  const command = args[0] || 'help';
  try {
    if (command === 'start') return cmdStart(args.slice(1));
    if (command === 'verify') return cmdVerify(args.slice(1));
    if (command === 'review') return cmdReview();
    if (command === 'approve') return await cmdApprove(args.slice(1));
    if (command === 'finish') return cmdFinish(args.slice(1));
    if (command === 'status') return cmdStatus();
    if (command === 'help' || command === '--help' || command === '-h') return printHelp();
    fail(`未知命令 ${command}。运行 node .poteto/engine/poteto.mjs help 查看用法。`, 2);
  } catch (err) {
    fail(err && err.message ? err.message : String(err), 1);
  }
}

await main();
