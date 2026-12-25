#!/usr/bin/env node
/**
 * remote-enable.mjs — 从 GitHub Raw 直接执行的一行接入脚本（Node.js >= 18）。
 *
 * 它做两件事：
 *   1. 从 GitHub 下载本工作流仓库并安装到稳定目录（默认 ~/.poteto/workflow-enable）；
 *   2. 用安装好的工作流脚本把「当前项目」接入：生成 .poteto_enable.md，并往 AGENTS.md 注入引用块。
 *
 * 说明：这个文件本身不随 npm 安装，而是由 README 里的 node -e 一行命令从 GitHub Raw 拉取后执行。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const REPO = 'yuanxin518/poteto_workflow_enable';
const REF = process.env.POTETO_WORKFLOW_REF || 'main';
const HOME = process.env.POTETO_WORKFLOW_HOME
  ? path.resolve(process.env.POTETO_WORKFLOW_HOME)
  : path.join(os.homedir(), '.poteto', 'workflow-enable');
const ARCHIVE_URL = `https://codeload.github.com/${REPO}/tar.gz/${encodeURIComponent(REF)}`;

function log(message) {
  console.log(`[poteto-enable] ${message}`);
}

function fail(message) {
  console.error(`[poteto-enable] ${message}`);
  process.exit(1);
}

async function download(url, dest) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}: ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return buf.length;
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
    const bytes = await download(ARCHIVE_URL, archive);
    extractTarGz(archive, extractDir);
    const src = singleTopDir(extractDir);
    if (!fs.existsSync(path.join(src, 'scripts', 'poteto-enable.mjs'))) {
      throw new Error('下载的工作流中缺少 scripts/poteto-enable.mjs');
    }
    fs.mkdirSync(path.dirname(HOME), { recursive: true });
    fs.rmSync(HOME, { recursive: true, force: true });
    fs.cpSync(src, HOME, { recursive: true });
    log(`工作流已安装到 ${HOME}（压缩包 ${bytes} 字节）`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  if (typeof fetch !== 'function') fail('需要 Node.js 18+（建议 22）：当前 Node 没有全局 fetch。');
  // 直接 `node scripts/remote-enable.mjs` 运行时 argv[1] 是脚本路径；由 node -e 动态 import 时没有脚本路径。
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
