#!/usr/bin/env node
/**
 * remote-enable.mjs — 从 GitHub Raw 直接执行的一行接入脚本（Node.js >= 18）。
 *
 * 它做两件事：
 *   1. 从 GitHub 下载指定版本的 poteto_workflow_enable 到稳定目录（默认 ~/.poteto/workflow-enable），原子替换；
 *   2. 用安装好的 poteto-enable.mjs 把「当前代码项目」接入为下游服务模式：
 *      生成项目本地 .poteto/ 工作流、.poteto_enable.md 桥接文件，并在 AGENTS.md 注入引用块。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const REPO = 'yuanxin518/poteto_workflow_enable';
const DEFAULT_REF = 'v2.0.0';
const REF = process.env.POTETO_WORKFLOW_REF || DEFAULT_REF;
const HOME = process.env.POTETO_WORKFLOW_HOME
  ? path.resolve(process.env.POTETO_WORKFLOW_HOME)
  : path.join(os.homedir(), '.poteto', 'workflow-enable');
const ARCHIVE_URL = `https://codeload.github.com/${REPO}/tar.gz/${encodeURIComponent(REF)}`;

function log(message) { console.log(`[poteto-enable] ${message}`); }
function fail(message) { console.error(`[poteto-enable] ${message}`); process.exit(1); }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchBuffer(url, { attempts = 4, timeoutMs = 45000 } = {}) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      const status = res.status;
      lastErr = new Error(`HTTP ${status}`);
      if (status !== 429 && status < 500) throw lastErr;
    } catch (err) {
      lastErr = err;
    }
    if (i < attempts - 1) await sleep(1200 * (i + 1));
  }
  throw new Error(`下载 ${url} 失败（重试 ${attempts} 次）: ${lastErr?.message || lastErr}`);
}

function extractTarGz(archive, destDir) {
  const r = spawnSync('tar', ['-xzf', archive, '-C', destDir], { encoding: 'utf8' });
  if (r.error) throw new Error(`需要可用的 tar 命令（Windows 10+/macOS/Linux 自带）: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`解压失败: ${(r.stderr || r.stdout || '').trim()}`);
}

function singleTopDir(dir) {
  const dirs = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
  if (dirs.length !== 1) throw new Error(`压缩包目录结构不符合预期（顶层应恰有 1 个目录，实际 ${dirs.length} 个）`);
  return path.join(dir, dirs[0].name);
}

async function installWorkflow() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'poteto-workflow-'));
  try {
    const extractDir = path.join(tmp, 'extract');
    fs.mkdirSync(extractDir);
    const archive = path.join(tmp, 'workflow.tgz');
    log(`从 GitHub 获取工作流 ${REPO}@${REF} ...`);
    const buf = await fetchBuffer(ARCHIVE_URL);
    fs.writeFileSync(archive, buf);
    extractTarGz(archive, extractDir);
    const src = singleTopDir(extractDir);
    if (!fs.existsSync(path.join(src, 'scripts', 'poteto-enable.mjs'))) {
      throw new Error('下载的工作流中缺少 scripts/poteto-enable.mjs');
    }
    const parent = path.dirname(HOME);
    fs.mkdirSync(parent, { recursive: true });
    const nonce = `${process.pid}-${Date.now()}`;
    const staged = `${HOME}.new-${nonce}`;
    const backup = `${HOME}.old-${nonce}`;
    fs.rmSync(staged, { recursive: true, force: true });
    fs.cpSync(src, staged, { recursive: true });
    let hadOld = false;
    if (fs.existsSync(HOME)) {
      fs.rmSync(backup, { recursive: true, force: true });
      fs.renameSync(HOME, backup);
      hadOld = true;
    }
    try {
      fs.renameSync(staged, HOME);
    } catch (err) {
      if (hadOld) fs.renameSync(backup, HOME);
      throw err;
    }
    if (hadOld) fs.rmSync(backup, { recursive: true, force: true });
    const version = (() => { try { return JSON.parse(fs.readFileSync(path.join(HOME, 'package.json'), 'utf8')).version; } catch { return '?'; } })();
    log(`工作流 v${version} 已安装到 ${HOME}（${buf.length} 字节，原子替换）`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  if (typeof fetch !== 'function') fail('需要 Node.js 18+（建议 22+）：当前 Node 没有全局 fetch。');
  const rawArgs = import.meta.url.startsWith('data:') ? process.argv.slice(1) : process.argv.slice(2);
  const args = rawArgs.slice();
  const commands = new Set(['enable', 'sync', 'disable', 'status']);
  let command = 'enable';
  if (args.length && commands.has(args[0])) command = args.shift();
  await installWorkflow();
  const installedScript = path.join(HOME, 'scripts', 'poteto-enable.mjs');
  const r = spawnSync(process.execPath, [installedScript, command, ...args], { stdio: 'inherit', cwd: process.cwd() });
  if (r.error) fail(`无法运行已安装的工作流脚本: ${r.error.message}`);
  process.exit(r.status ?? 1);
}

main().catch((err) => {
  console.error(`[poteto-enable] ${err && err.message ? err.message : err}`);
  process.exit(1);
});
