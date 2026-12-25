#!/usr/bin/env node
/**
 * poteto-enable: 把一个目标仓库接入 pstack 文章自我迭代（poteto 自我迭代）流程。
 *
 * 首次运行（默认 enable）：
 *   1. 在目标项目根目录生成 .poteto_enable.md，它是桥接文件，引用本工作流的内部迭代规则；
 *   2. 在目标项目的 AGENTS.md 中注入一个带标记的引用块，指向 .poteto_enable.md。
 * 目标仓库保持独立：不复制规则、不改其代码与依赖，退出时只移除注入块与桥接文件。
 *
 * 用法（在目标项目根目录，或 --root 指定目标）：
 *   node scripts/poteto-enable.mjs [enable|sync] [--root <dir>]
 *   node scripts/poteto-enable.mjs disable --root <dir>
 *   node scripts/poteto-enable.mjs status [--root <dir>] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKFLOW_HOME = path.resolve(HERE, '..');
const WORKFLOW_HOME_POSIX = WORKFLOW_HOME.split(path.sep).join('/');
const BRIDGE_NAME = '.poteto_enable.md';
const AGENTS_NAME = 'AGENTS.md';
const BLOCK_START = '<!-- poteto_enable:begin (managed by pstack文章自我迭代; do not edit inside) -->';
const BLOCK_END = '<!-- poteto_enable:end -->';

function usage() {
  return [
    'poteto-enable — 把目标仓库接入 poteto 自我迭代（pstack 文章自我迭代）',
    '',
    `工作流位置（已安装的 poteto）：${WORKFLOW_HOME}`,
    '',
    '用法：',
    '  node scripts/poteto-enable.mjs [enable|sync] [--root <目标仓库>]',
    '  node scripts/poteto-enable.mjs disable --root <目标仓库>',
    '  node scripts/poteto-enable.mjs status [--root <目标仓库>] [--json]',
    '',
    '默认（enable）在目标仓库生成 .poteto_enable.md，并在 AGENTS.md 注入引用块；重复运行幂等。',
    '目标仓库保持独立：不复制规则，不改代码/依赖；disable 会移除注入块与桥接文件。',
  ].join('\n');
}

function parseArgs(argv) {
  const commands = new Set(['enable', 'sync', 'disable', 'status', 'help']);
  let command = null;
  let root = null;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') command = 'help';
    else if (a === '--json') json = true;
    else if (a === '--root') {
      const v = argv[++i];
      if (!v) throw new Error('--root 需要一个目录参数');
      root = path.resolve(v);
    } else if (a.startsWith('--root=')) root = path.resolve(a.slice('--root='.length));
    else if (!a.startsWith('-') && !command) {
      if (!commands.has(a)) throw new Error(`未知命令: ${a}`);
      command = a;
    } else throw new Error(`未知参数: ${a}`);
  }
  return { command: command || 'enable', root, json };
}

function resolveProjectRoot(explicit) {
  if (explicit) {
    if (!fs.existsSync(explicit) || !fs.statSync(explicit).isDirectory()) {
      throw new Error(`--root 不是存在的目录: ${explicit}`);
    }
    return explicit;
  }
  const start = process.cwd();
  let cur = start;
  while (true) {
    if (fs.existsSync(path.join(cur, '.git')) || fs.existsSync(path.join(cur, BRIDGE_NAME))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) return start;
    cur = parent;
  }
}

function readText(p) {
  const raw = fs.readFileSync(p, 'utf8');
  return raw.startsWith('\uFEFF') ? { text: raw.slice(1), bom: true } : { text: raw, bom: false };
}

function writeText(p, text, bom = false) {
  fs.writeFileSync(p, `${bom ? '\uFEFF' : ''}${text}`, 'utf8');
}

function fileUrl(rel) {
  return `file:///${WORKFLOW_HOME_POSIX}/${rel}`.replace(/ /g, '%20');
}

function fwLink(rel, label) {
  return `[${label}](<${fileUrl(rel)}>)`;
}

function buildBridgeContent(createdAgents, root) {
  return [
    '---',
    'poteto_enable: true',
    'workflow: pstack-article-self-iteration',
    `workflow_home: ${JSON.stringify(WORKFLOW_HOME_POSIX)}`,
    'agents_file: "AGENTS.md"',
    `created_agents: ${createdAgents ? 'true' : 'false'}`,
    '---',
    '',
    '<!-- 由 pstack文章自我迭代/scripts/poteto-enable.mjs 生成的桥接文件。它只做引用，不复制规则。 -->',
    '',
    '# .poteto_enable — 本项目已接入 poteto 自我迭代',
    '',
    '本文件是目标仓库与 **poteto 自我迭代（pstack 文章自我迭代）** 之间的桥接引用：',
    '本项目保持独立（代码、依赖、配置、验证与记录都属于本项目），只是按 poteto 的内部迭代流程工作。',
    '',
    '## poteto 内部迭代规则入口（按需读取）',
    '',
    `- 工作流总纲与 README：${fwLink('README.md', 'README.md')}`,
    `- 常驻协议：${fwLink('AGENTS.md', 'AGENTS.md')}`,
    `- 机器可读规则（21 条规则 / 强制手段映射）：${fwLink('rules/rules.json', 'rules/rules.json')}`,
    `- 六篇规范文章（什么算达标）：${fwLink('articles/', 'articles/')}`,
    `- 验证引擎与最新证据：${fwLink('scripts/verify.mjs', 'scripts/verify.mjs')} · ${fwLink('evidence/state.json', 'evidence/state.json')}`,
    '',
    `> 规则原文位于已安装的工作流目录 \`${WORKFLOW_HOME}\`。引用是只读的：不要从目标项目里修改它，除非用户明确要求。`,
    '',
    '## 在本项目中如何执行这套流程',
    '',
    '1. 先读本项目自己的 `AGENTS.md` 与本地规则；如果有冲突，更具体的项目规则优先。',
    '2. 动手前先重述：目标是什么、什么可验证证据算完成、以及明确的非目标。',
    '3. 宣告完成前必须运行本项目自己的真实验证（test / lint / typecheck / build / verify 或最小可运行脚本），并给出命令与结果；失败就修根因后再重跑，不接受“应该可以”。',
    '4. 同一类纠正出现两次：按 **架构 → 类型 → lint/CI → 测试 → 文档（最后）** 的顺序编码成确定性约束；新检查要能在真实历史错误上失败。',
    '5. 面向 Agent 的文字保持精简：能由检查/类型/测试表达的不写成大段规则；生成物由单一来源重建，不手改；细节用引用，不整篇灌进上下文。',
    '6. 决策、迭代记录与例外留在本项目自己的记录里；若项目还没有这类文件，先在回复中给出证据与未决项，不要为了接入而凭空造文档。例外必须带原因、到期日、批准人。',
    '',
    '## 开关',
    '',
    '- 当前为开启状态（`poteto_enable: true`）；根目录的 `AGENTS.md` 带有指向本文件的注入引用块。',
    `- 关闭：运行 \`node "${path.join(WORKFLOW_HOME, 'scripts', 'poteto-enable.mjs')}" disable --root "${root}"\`，脚本会移除本文件与 \`AGENTS.md\` 里的引用块，项目恢复原样。`,
    '- 重复 `enable` 幂等；工作流升级后运行 `sync`（或再次 `enable`）即可刷新本文件。',
    '',
  ].join('\n');
}

function buildAgentsBlock() {
  return [
    BLOCK_START,
    '## poteto 自我迭代',
    '',
    '本项目已接入 **poteto 自我迭代** 流程（`poteto_enable: true`）。',
    '开始任务前请先读桥接文件 [`.poteto_enable.md`](./.poteto_enable.md)：它链接到 poteto 内部迭代规则，并说明在本项目中如何执行。',
    '本仓库保持独立：自己的 AGENTS.md 规则与验证命令优先；接入只引用流程，不复制或修改 poteto 的规则。',
    BLOCK_END,
  ].join('\n');
}

function readBridgeMeta(bridgePath) {
  if (!fs.existsSync(bridgePath)) return null;
  const { text } = readText(bridgePath);
  const enabled = /^poteto_enable:\s*true\s*$/m.test(text);
  const created = /^created_agents:\s*true\s*$/m.test(text);
  const home = /^workflow_home:\s*"?(.*?)"?\s*$/m.exec(text)?.[1] ?? null;
  return { enabled, createdAgents: created, workflowHome: home };
}

function upsertAgentsBlock(text, block) {
  const s = text.indexOf(BLOCK_START);
  const e = text.indexOf(BLOCK_END);
  if (s === -1 && e === -1) {
    const base = text.replace(/[ \t]+$/gm, '').replace(/\n+$/, '');
    return base.length ? `${base}\n\n${block}\n` : `${block}\n`;
  }
  if (s === -1 || e === -1 || e < s) {
    throw new Error('AGENTS.md 中发现不完整或损坏的 poteto_enable 注入标记；请先手动修复后再运行。');
  }
  const before = text.slice(0, s);
  const after = text.slice(e + BLOCK_END.length);
  return `${before}${block}${after}`;
}

function removeAgentsBlock(text) {
  const s = text.indexOf(BLOCK_START);
  const e = text.indexOf(BLOCK_END);
  if (s === -1 && e === -1) return { text, changed: false };
  if (s === -1 || e === -1 || e < s) {
    throw new Error('AGENTS.md 中发现不完整或损坏的 poteto_enable 注入标记；请先手动修复后再运行。');
  }
  const before = text.slice(0, s).replace(/\n+$/, '');
  const after = text.slice(e + BLOCK_END.length).replace(/^\n+/, '');
  let out = before;
  if (after) out = before ? `${before}\n\n${after}` : after;
  return { text: out.trimEnd() + (out ? '\n' : ''), changed: true };
}

function enable(root, { silent = false } = {}) {
  const agentsPath = path.join(root, AGENTS_NAME);
  const bridgePath = path.join(root, BRIDGE_NAME);
  const meta = readBridgeMeta(bridgePath);
  const agentsExisted = fs.existsSync(agentsPath);
  let createdAgents = meta ? meta.createdAgents : !agentsExisted;
  if (!agentsExisted) createdAgents = true;
  let agents;
  let bom = false;
  if (agentsExisted) {
    const r = readText(agentsPath);
    agents = r.text;
    bom = r.bom;
  } else {
    agents = '# AGENTS.md\n';
  }
  const nextAgents = upsertAgentsBlock(agents, buildAgentsBlock());
  writeText(agentsPath, nextAgents, bom);
  writeText(bridgePath, buildBridgeContent(createdAgents, root));
  if (!silent) {
    console.log(`[poteto-enable] 已接入: ${root}`);
    console.log(`  + 生成桥接文件: ${BRIDGE_NAME}`);
    console.log(`  + 在 ${AGENTS_NAME} 注入/刷新引用块（标记 ${BLOCK_START}）`);
    console.log(`  → 内部迭代规则引用: ${WORKFLOW_HOME}`);
  }
  return { enabled: true, root, bridge: bridgePath, agents: agentsPath, workflowHome: WORKFLOW_HOME };
}

function disable(root, { silent = false } = {}) {
  const agentsPath = path.join(root, AGENTS_NAME);
  const bridgePath = path.join(root, BRIDGE_NAME);
  const meta = readBridgeMeta(bridgePath);
  let removedAgents = false;
  let removedBridge = false;
  let removedFile = false;
  if (fs.existsSync(agentsPath)) {
    const { text, bom } = readText(agentsPath);
    const res = removeAgentsBlock(text);
    if (res.changed) {
      removedAgents = true;
      const onlyHeader = meta?.createdAgents && res.text.trim() === '# AGENTS.md';
      if (onlyHeader) {
        fs.rmSync(agentsPath);
        removedFile = true;
      } else {
        writeText(agentsPath, res.text, bom);
      }
    }
  }
  if (fs.existsSync(bridgePath)) {
    fs.rmSync(bridgePath);
    removedBridge = true;
  }
  if (!silent) {
    console.log(`[poteto-enable] 已关闭: ${root}`);
    console.log(`  ${removedBridge ? '- 移除桥接文件: ' + BRIDGE_NAME : '· 桥接文件本就不存在'}`);
    console.log(`  ${removedAgents ? '- 已移除 AGENTS.md 中的引用块' : '· AGENTS.md 中本就没有注入块'}${removedFile ? '；AGENTS.md 由本脚本首次创建，已一并移除' : ''}`);
  }
  return { enabled: false, root, removedBridge, removedAgents, removedFile };
}

function status(root, asJson) {
  const agentsPath = path.join(root, AGENTS_NAME);
  const bridgePath = path.join(root, BRIDGE_NAME);
  const meta = readBridgeMeta(bridgePath);
  let agentsText = '';
  if (fs.existsSync(agentsPath)) agentsText = readText(agentsPath).text;
  const bridgeExists = fs.existsSync(bridgePath);
  const injected = agentsText.includes(BLOCK_START) && agentsText.includes(BLOCK_END) && agentsText.includes('./.poteto_enable.md');
  const enabled = Boolean(bridgeExists && meta?.enabled && injected);
  const result = {
    enabled,
    root,
    bridge: bridgePath,
    bridgeExists,
    bridgeEnabled: Boolean(meta?.enabled),
    workflowHome: meta?.workflowHome ?? WORKFLOW_HOME,
    agents: agentsPath,
    agentsExists: fs.existsSync(agentsPath),
    injected,
  };
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`[poteto-enable] ${enabled ? 'ON ' : 'OFF'} ${root}`);
    console.log(`  桥接文件: ${bridgeExists ? BRIDGE_NAME + (meta?.enabled ? ' (poteto_enable: true)' : ' (未启用)') : '不存在'}`);
    console.log(`  AGENTS.md 注入引用: ${injected ? '是' : '否'}`);
    console.log(`  内部迭代规则位置: ${result.workflowHome}`);
  }
  return result;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[poteto-enable] ${err.message}`);
    console.error(usage());
    process.exitCode = 2;
    return;
  }
  if (args.command === 'help') {
    console.log(usage());
    return;
  }
  let root;
  try {
    root = resolveProjectRoot(args.root);
  } catch (err) {
    console.error(`[poteto-enable] ${err.message}`);
    process.exitCode = 2;
    return;
  }
  if (args.command === 'enable' || args.command === 'sync') {
    enable(root);
  } else if (args.command === 'disable') {
    disable(root);
  } else if (args.command === 'status') {
    const st = status(root, args.json);
    if (!args.json) process.exitCode = st.enabled ? 0 : 1;
  }
}

main();
