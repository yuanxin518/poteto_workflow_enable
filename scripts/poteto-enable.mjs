#!/usr/bin/env node
/**
 * poteto-enable: 把一个「代码项目」接入 poteto 自我迭代（下游服务模式）。
 *
 * 首次运行（默认 enable）会在目标仓库做三件事：
 *   1. 初始化项目本地的 .poteto/ 工作流（engine、config、rules、README、evidence/tasks/approvals 目录）；
 *   2. 生成 .poteto_enable.md 桥接文件（主要引用本项目本地工作流，上游仓库只作模板/参考）；
 *   3. 在目标项目 AGENTS.md 注入带标记的引用块。
 *
 * 目标仓库保持独立：代码、依赖、验证命令、证据与审核记录都属于它自己。
 * 上游 pstack文章自我迭代 的 21 条规则 / 17 个检查只验收上游自身，不用于目标项目。
 *
 * 用法：
 *   node scripts/poteto-enable.mjs [enable|sync] [--root <目标仓库>]
 *   node scripts/poteto-enable.mjs status [--root <目标仓库>] [--json]
 *   node scripts/poteto-enable.mjs disable [--root <目标仓库>] [--purge]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKFLOW_HOME = path.resolve(HERE, '..');
const WORKFLOW_HOME_POSIX = WORKFLOW_HOME.split(path.sep).join('/');
const ENGINE_SRC = path.join(HERE, 'kit', 'poteto-engine.mjs');
const BRIDGE_NAME = '.poteto_enable.md';
const AGENTS_NAME = 'AGENTS.md';
const LOCAL_DIR = '.poteto';
const BLOCK_START = '<!-- poteto_enable:begin (managed by pstack文章自我迭代; do not edit inside) -->';
const BLOCK_END = '<!-- poteto_enable:end -->';

let WORKFLOW_VERSION = '2.0.0';
try {
  WORKFLOW_VERSION = JSON.parse(fs.readFileSync(path.join(WORKFLOW_HOME, 'package.json'), 'utf8')).version || WORKFLOW_VERSION;
} catch {
  // keep fallback version
}

function usage() {
  return [
    'poteto-enable — 把目标代码仓库接入 poteto 自我迭代（下游服务模式）',
    '',
    `上游工作流（模板/参考）：${WORKFLOW_HOME} · v${WORKFLOW_VERSION}`,
    '',
    '用法：',
    '  node scripts/poteto-enable.mjs [enable|sync] [--root <目标仓库>]',
    '  node scripts/poteto-enable.mjs status [--root <目标仓库>] [--json]',
    '  node scripts/poteto-enable.mjs disable [--root <目标仓库>] [--purge]',
    '',
    'enable 会：在目标项目生成 .poteto/ 本地工作流（引擎、config、rules、README），',
    '生成根目录 .poteto_enable.md，并在 AGENTS.md 注入引用块。目标仓库需要是 git 仓库。',
    'disable 默认只移除桥接文件与 AGENTS.md 注入块；--purge 额外删除 .poteto/（含证据）。',
  ].join('\n');
}

function parseArgs(argv) {
  const commands = new Set(['enable', 'sync', 'disable', 'status', 'help']);
  let command = null;
  let root = null;
  let json = false;
  let purge = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') command = 'help';
    else if (a === '--json') json = true;
    else if (a === '--purge') purge = true;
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
  return { command: command || 'enable', root, json, purge };
}

function resolveProjectRoot(explicit) {
  if (explicit) {
    if (!fs.existsSync(explicit) || !fs.statSync(explicit).isDirectory()) throw new Error(`--root 不是存在的目录: ${explicit}`);
    return explicit;
  }
  const start = process.cwd();
  let cur = start;
  while (true) {
    if (fs.existsSync(path.join(cur, '.git')) || fs.existsSync(path.join(cur, BRIDGE_NAME)) || fs.existsSync(path.join(cur, LOCAL_DIR))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) return start;
    cur = parent;
  }
}

function isGitRepo(root) {
  const r = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: root, encoding: 'utf8' });
  return r.status === 0 && String(r.stdout).trim() === 'true';
}

function readText(p) {
  const raw = fs.readFileSync(p, 'utf8');
  return raw.startsWith('\uFEFF') ? { text: raw.slice(1), bom: true } : { text: raw, bom: false };
}
function writeText(p, text, bom = false) { fs.writeFileSync(p, `${bom ? '\uFEFF' : ''}${text}`, 'utf8'); }
function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }
function readJsonSafe(p, fallback = null) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; } }

function fileUrl(rel) { return `file:///${WORKFLOW_HOME_POSIX}/${rel}`.replace(/ /g, '%20'); }
function fwLink(rel, label) { return `[${label}](<${fileUrl(rel)}>)`; }

function detectProjectCommands(root) {
  const commands = [];
  const pkg = readJsonSafe(path.join(root, 'package.json'));
  if (pkg && pkg.scripts && typeof pkg.scripts === 'object') {
    const pm = fs.existsSync(path.join(root, 'pnpm-lock.yaml'))
      ? 'pnpm'
      : fs.existsSync(path.join(root, 'yarn.lock'))
        ? 'yarn'
        : fs.existsSync(path.join(root, 'bun.lockb')) || fs.existsSync(path.join(root, 'bun.lock'))
          ? 'bun'
          : 'npm';
    const groups = [
      ['typecheck', ['typecheck', 'type-check', 'check-types', 'tsc']],
      ['lint', ['lint']],
      ['test', ['test']],
      ['build', ['build']],
    ];
    for (const [id, names] of groups) {
      const hit = names.find((n) => typeof pkg.scripts[n] === 'string' && pkg.scripts[n].trim() && !/no test specified/i.test(pkg.scripts[n]));
      if (hit) commands.push({ id: `${pm}:${hit}`, cmd: `${pm} run ${hit}`, required: true });
    }
  }
  if (commands.length) return { stack: 'node', commands };
  const py = process.platform === 'win32' ? 'python' : 'python3';
  if (fs.existsSync(path.join(root, 'go.mod'))) return { stack: 'go', commands: [{ id: 'go-test', cmd: 'go test ./...', required: true }] };
  if (fs.existsSync(path.join(root, 'Cargo.toml'))) return { stack: 'rust', commands: [{ id: 'cargo-test', cmd: 'cargo test', required: true }] };
  if (fs.existsSync(path.join(root, 'pyproject.toml')) || fs.existsSync(path.join(root, 'pytest.ini')) || fs.existsSync(path.join(root, 'tests'))) {
    return { stack: 'python', commands: [{ id: 'pytest', cmd: `${py} -m pytest -q`, required: true }] };
  }
  return { stack: 'generic', commands: [] };
}

function defaultReviewPolicy() {
  return {
    protectedPaths: [
      'auth/**',
      'security/**',
      'migrations/**',
      'infra/**',
      'deploy/**',
      '.github/workflows/**',
      '**/.env',
      '**/.env.*',
      '**/*.pem',
      '**/*.key',
    ],
    maxChangedFiles: 25,
    maxChangedLines: 600,
    requireOnTaskRisk: ['high'],
    requireOnFlags: ['breaking', 'security', 'migration', 'release'],
  };
}

function buildConfig(root) {
  const pkg = readJsonSafe(path.join(root, 'package.json'));
  const detected = detectProjectCommands(root);
  return {
    schemaVersion: 1,
    engineVersion: WORKFLOW_VERSION,
    workflow: 'poteto-self-iteration',
    mode: 'downstream',
    project: pkg && typeof pkg.name === 'string' && pkg.name ? pkg.name : path.basename(root),
    stack: detected.stack,
    commands: detected.commands,
    review: defaultReviewPolicy(),
    timeouts: { commandMs: 600000 },
    createdAt: new Date().toISOString(),
  };
}

function buildRules() {
  return {
    schemaVersion: 1,
    generatedBy: `poteto-enable v${WORKFLOW_VERSION}`,
    note: '这些是本项目本地流程的规则，由 .poteto/engine/poteto.mjs 执行；与上游 pstack文章自我迭代 的自检规则无关。',
    rules: [
      {
        id: 'P1',
        title: '先声明意图、验收与非目标',
        layer: 'architecture',
        enforcedBy: ['cmd:start'],
        requirement: '改动开始前运行 start，记录 goal、至少一条可验证验收证据与明确的非目标；缺失则 start 拒绝。',
      },
      {
        id: 'P2',
        title: '工程验证命令全部通过',
        layer: 'tests',
        enforcedBy: ['cmd:verify', 'config:commands'],
        requirement: 'verify 顺序运行 .poteto/config.json 中的本项目 test/lint/typecheck/build 等命令，以及 git diff --check；任一失败则 verify 非零退出并记录证据。',
      },
      {
        id: 'P3',
        title: '证据必须绑定当前工作树且新鲜',
        layer: 'architecture',
        enforcedBy: ['cmd:finish', 'cmd:review'],
        requirement: 'finish 只在最新证据的 git 工作树摘要等于当前摘要、且全部命令通过时放行；改动后必须重新 verify。',
      },
      {
        id: 'P4',
        title: '高风险改动必须人工审核',
        layer: 'architecture',
        enforcedBy: ['cmd:review', 'cmd:approve', 'cmd:finish'],
        requirement: '命中受保护路径、超过改动阈值、high risk 任务或高风险标记时必须由人类在交互终端 approve（绑定当前工作树摘要）；未批准时 finish 以 exit 2 拒绝；AI 不得自行批准。',
      },
      {
        id: 'P5',
        title: '失败与纠正要回流到项目本地',
        layer: 'docs',
        enforcedBy: ['cmd:verify', 'manual:lessons'],
        requirement: '验证失败先修根因再重跑；同一类错误出现两次时写入 .poteto/lessons.jsonl 并尽量改成项目里可执行的类型/lint/测试/检查。',
      },
    ],
  };
}

function buildLocalReadme(config) {
  const cmdLines = config.commands.length
    ? config.commands.map((c) => `- \`${c.id}\`：\`${c.cmd}\``).join('\n')
    : '- （未自动检测到验证命令）请编辑 `.poteto/config.json` 的 `commands`，加入本项目可执行的 test/lint/typecheck/build 命令；为空时 verify/finish 会拒绝通过。';
  const review = config.review || {};
  return `# .poteto — 本项目的本地自我迭代工作流

> 此目录由 \`poteto-enable\`（上游模板 v${WORKFLOW_VERSION}）在**本项目**中生成。
> 它服务的是本仓库自己的代码、测试与审核；上游 \`pstack文章自我迭代\` 的 21 条规则 / 17 个检查 / evidence 只验收上游自身，**不是**本项目的验收。

## 工作流文件

- \`.poteto/config.json\`：本项目自己的验证命令、受保护路径、改动阈值、超时。
- \`.poteto/rules.json\`：本地规则 P1–P5 及其执行者。
- \`.poteto/engine/poteto.mjs\`：本地引擎（无第三方依赖，Node.js ≥ 18）。
- \`.poteto/tasks/\`、\`.poteto/evidence/\`、\`.poteto/approvals/\`：任务意图、验证证据、人工批准记录。
- \`.poteto/lessons.jsonl\`：项目本地教训台账（可选，人工追加 JSON 行）。

## 本项目当前配置

- 项目：\`${config.project}\` · stack：\`${config.stack}\` · engine v${config.engineVersion}
- 本项目的工程验证命令：
${cmdLines}
- 人工审核触发：受保护路径 \`${(review.protectedPaths || []).join('`, `')}\`；改动超过 ${review.maxChangedFiles} 个文件或 ${review.maxChangedLines} 行；任务 risk=high 或带标记 \`${(review.requireOnFlags || []).join('`, `')}\`。

## 完成一个任务必须走的关卡（在项目根目录执行）

\`\`\`text
# 1) 开始前：声明目标、可验证验收证据、非目标（bug 修复要说明复现/回归证据）
node .poteto/engine/poteto.mjs start --goal "<目标>" --accept "<验收证据>" --accept "<更多证据>" --non-goal "<不做什么>"

# 2) 按照本项目 AGENTS.md / 代码规范实现
#    bug: 先复现并补失败测试；feature/refactor: 小步、可验证；不要绕过本项目的 lint/类型/测试

# 3) 工程验证：运行上面列出的本项目命令 + git diff --check，证据绑定当前 git 工作树
node .poteto/engine/poteto.mjs verify

# 4) 查看风险与是否需要人工审核
node .poteto/engine/poteto.mjs review

# 5) 完成前门禁（verify 全过 + 证据新鲜 + 高风险已人工批准 才返回 0）
node .poteto/engine/poteto.mjs finish
\`\`\`

## 人工审核

- 当 \`review\` 或 \`finish\` 提示需要人工审核时，Agent 必须停下来请求人类处理，不能自己批准。
- 人类在**交互终端**中审核当前 diff 后运行：

\`\`\`text
node .poteto/engine/poteto.mjs approve --by "<审核人>" --note "<审核意见>"
\`\`\`

并按提示逐字输入 \`APPROVE\`。批准只对当时的工作树摘要有效；之后再改任何代码，证据和批准都会失效，需要重新 verify / review。

## 退出与重新接入

- 运行上游 \`poteto-enable.mjs disable --root <本仓库>\` 会移除 \`.poteto_enable.md\` 与 \`AGENTS.md\` 注入块；默认保留本目录（证据/审核历史），加 \`--purge\` 才删除 \`.poteto/\`。
- 重新运行 \`enable\`/\`sync\` 会更新引擎与桥接引用，但**不会覆盖**本项目已编辑的 \`config.json\` / \`rules.json\`。

## 边界说明

- 自动检测到的命令只是起始配置；你可以直接编辑 \`.poteto/config.json\` 增加或修改命令（每条 \`{ "id", "cmd", "required": true }\`）。
- \`approve\` 只能阻止非交互的自动批准，并不能从技术上证明操作者一定是人类；真正的强制力来自把 \`finish\` 放进 CI / 合并门禁，并保持“AI 不得自行批准”的规则。
- 本项目规则和证据归本项目所有，可随仓库提交与评审；上游仓库只提供引擎与模板。
`;
}

function scaffold(root) {
  if (!isGitRepo(root)) {
    throw new Error(`目标目录不是 git 仓库: ${root}。下游工作流依赖 git 工作树摘要做证据绑定与风险审核，请先 git init 并提交基线。`);
  }
  if (!fs.existsSync(ENGINE_SRC)) throw new Error(`上游模板缺少引擎文件: ${ENGINE_SRC}`);
  const dir = path.join(root, LOCAL_DIR);
  ensureDir(path.join(dir, 'engine'));
  ensureDir(path.join(dir, 'evidence'));
  ensureDir(path.join(dir, 'tasks'));
  ensureDir(path.join(dir, 'approvals'));
  fs.copyFileSync(ENGINE_SRC, path.join(dir, 'engine', 'poteto.mjs'));
  const configPath = path.join(dir, 'config.json');
  const rulesPath = path.join(dir, 'rules.json');
  const lessonsPath = path.join(dir, 'lessons.jsonl');
  let config = readJsonSafe(configPath);
  let createdConfig = false;
  if (!config || config.schemaVersion !== 1) {
    config = buildConfig(root);
    fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    createdConfig = true;
  }
  let createdRules = false;
  if (!fs.existsSync(rulesPath)) {
    fs.writeFileSync(rulesPath, `${JSON.stringify(buildRules(), null, 2)}\n`, 'utf8');
    createdRules = true;
  }
  if (!fs.existsSync(lessonsPath)) fs.writeFileSync(lessonsPath, '', 'utf8');
  fs.writeFileSync(path.join(dir, 'README.md'), buildLocalReadme(config), 'utf8');
  return { config, createdConfig, createdRules };
}

function buildBridgeContent(createdAgents, root, config) {
  const commands = (config.commands || []).map((c) => `\`${c.cmd}\``).join('、') || '（未自动检测到；请配置 .poteto/config.json 的 commands）';
  const review = config.review || {};
  return [
    '---',
    'poteto_enable: true',
    'workflow: poteto-self-iteration',
    'mode: downstream',
    `engine_version: "${WORKFLOW_VERSION}"`,
    `upstream_template_home: ${JSON.stringify(WORKFLOW_HOME_POSIX)}`,
    'local_workflow: ".poteto"',
    'agents_file: "AGENTS.md"',
    `created_agents: ${createdAgents ? 'true' : 'false'}`,
    '---',
    '',
    '<!-- 由 poteto-enable 生成的桥接文件。真正服务本仓库的是本地 .poteto/ 工作流；上游仓库只提供引擎与模板。 -->',
    '',
    '# .poteto_enable — 本项目已接入 poteto 自我迭代（下游服务模式）',
    '',
    '本文件是接入开关与总入口。**本仓库自己的流程在 `.poteto/`**：配置 `.poteto/config.json`、规则 `.poteto/rules.json`、说明 `.poteto/README.md`、引擎 `.poteto/engine/poteto.mjs`。',
    `上游模板位置：\`${WORKFLOW_HOME}\`（v${WORKFLOW_VERSION}）。上游的 21 条规则、17 个检查与 evidence 只验收上游自身，不用于本项目的验收；本项目要跑自己的测试与审核。`,
    '',
    '## 本项目如何运行迭代流程（在项目根目录执行）',
    '',
    '1. 开始前先声明意图：`node .poteto/engine/poteto.mjs start --goal "<目标>" --accept "<可验证验收证据>" [--accept ...] [--non-goal ...] [--risk normal|high]`',
    '2. 按本项目自己的 `AGENTS.md` 与规则实现；bug 先补复现/失败测试，改动保持可验证的小步。',
    '3. 工程验证：`node .poteto/engine/poteto.mjs verify`，运行本项目的命令（当前检测到：' + commands + '）并绑定当前 git 工作树证据；失败就修根因重跑。',
    '4. 审核：`node .poteto/engine/poteto.mjs review`。命中人工审核时，必须停下来请人类在交互终端运行 `approve --by "<审核人>"`；**AI 不得自行批准**。',
    '5. 完成门禁：`node .poteto/engine/poteto.mjs finish`。只有 verify 全通过、证据对应现在的工作树、且需审核的改动已由人类批准，才返回成功；否则不算完成。',
    '',
    '## 本项目审核策略（详见 .poteto/config.json）',
    '',
    `- 受保护路径：${(review.protectedPaths || []).join('、')}`,
    `- 改动阈值：超过 ${review.maxChangedFiles} 个文件或 ${review.maxChangedLines} 行需要人工审核`,
    `- 任务标记：risk=high 或 ${(review.requireOnFlags || []).join(' / ')} 需要人工审核`,
    '',
    '## 与上游的关系',
    '',
    `- 上游仓库（${fwLink('README.md', 'pstack文章自我迭代 README')}）只提供模板/引擎来源；它自己的自我迭代（${fwLink('rules/rules.json', 'rules/rules.json')}、${fwLink('evidence/state.json', 'evidence/state.json')}）不代表本项目的验证结果。`,
    '- 本项目保持独立：代码、配置、验证命令、证据与批准记录都在本仓库里，可提交、可评审。',
    '- 关闭：运行 `node "' + path.join(WORKFLOW_HOME, 'scripts', 'poteto-enable.mjs') + '" disable --root "' + root + '"`；默认保留 `.poteto/` 记录，加 `--purge` 才删除本地工作流目录。',
    '',
  ].join('\n');
}

function buildAgentsBlock() {
  return [
    BLOCK_START,
    '## poteto 自我迭代（本项目本地工作流）',
    '',
    '本项目已接入 **poteto 自我迭代（下游服务模式）**。真正服务本仓库的是本地 `.poteto/` 工作流，不是上游仓库的自检。开始/完成任务的强制步骤：',
    '- 开始前：`node .poteto/engine/poteto.mjs start --goal "<目标>" --accept "<验收证据>"`（可多次 `--accept`；可加 `--non-goal`、`--risk`）。',
    '- 改动后与宣称完成前：先 `node .poteto/engine/poteto.mjs verify`，再 `node .poteto/engine/poteto.mjs finish`；`finish` 非 0 就不能说完成。',
    '- 若 `review`/`finish` 要求人工审核：停下来请人类在交互终端执行 `approve`；**AI 不得自行批准**，不得绕过或伪造证据/批准文件。',
    '- 详细说明见 [`.poteto_enable.md`](./.poteto_enable.md) 与 `.poteto/README.md`；本项目自己的 AGENTS.md、配置与验证命令优先。',
    BLOCK_END,
  ].join('\n');
}

function readBridgeMeta(bridgePath) {
  if (!fs.existsSync(bridgePath)) return null;
  const { text } = readText(bridgePath);
  return {
    enabled: /^poteto_enable:\s*true\s*$/m.test(text),
    createdAgents: /^created_agents:\s*true\s*$/m.test(text),
    workflowHome: /^upstream_template_home:\s*"?(.*?)"?\s*$/m.exec(text)?.[1] ?? /^workflow_home:\s*"?(.*?)"?\s*$/m.exec(text)?.[1] ?? null,
    mode: /^mode:\s*(\w+)\s*$/m.exec(text)?.[1] ?? null,
  };
}

function upsertAgentsBlock(text, block) {
  const s = text.indexOf(BLOCK_START);
  const e = text.indexOf(BLOCK_END);
  if (s === -1 && e === -1) {
    const base = text.replace(/[ \t]+$/gm, '').replace(/\n+$/, '');
    return base.length ? `${base}\n\n${block}\n` : `${block}\n`;
  }
  if (s === -1 || e === -1 || e < s) throw new Error('AGENTS.md 中发现不完整或损坏的 poteto_enable 注入标记；请先手动修复后再运行。');
  return `${text.slice(0, s)}${block}${text.slice(e + BLOCK_END.length)}`;
}

function removeAgentsBlock(text) {
  const s = text.indexOf(BLOCK_START);
  const e = text.indexOf(BLOCK_END);
  if (s === -1 && e === -1) return { text, changed: false };
  if (s === -1 || e === -1 || e < s) throw new Error('AGENTS.md 中发现不完整或损坏的 poteto_enable 注入标记；请先手动修复后再运行。');
  const before = text.slice(0, s).replace(/\n+$/, '');
  const after = text.slice(e + BLOCK_END.length).replace(/^\n+/, '');
  let out = before;
  if (after) out = before ? `${before}\n\n${after}` : after;
  return { text: `${out.trimEnd()}${out ? '\n' : ''}`, changed: true };
}

function enable(root, { silent = false } = {}) {
  const agentsPath = path.join(root, AGENTS_NAME);
  const bridgePath = path.join(root, BRIDGE_NAME);
  const meta = readBridgeMeta(bridgePath);
  const scaffolded = scaffold(root);
  const agentsExisted = fs.existsSync(agentsPath);
  let createdAgents = meta ? meta.createdAgents : !agentsExisted;
  if (!agentsExisted) createdAgents = true;
  let agents = '# AGENTS.md\n';
  let bom = false;
  if (agentsExisted) {
    const r = readText(agentsPath);
    agents = r.text;
    bom = r.bom;
  }
  writeText(agentsPath, upsertAgentsBlock(agents, buildAgentsBlock()), bom);
  writeText(bridgePath, buildBridgeContent(createdAgents, root, scaffolded.config));
  if (!silent) {
    console.log(`[poteto-enable] 已接入（下游服务模式）: ${root}`);
    console.log(`  + 本地工作流: .poteto/（engine v${WORKFLOW_VERSION}${scaffolded.createdConfig ? '，已生成 config.json' : '，保留已有 config.json'}${scaffolded.createdRules ? '，已生成 rules.json' : ''}）`);
    console.log(`  + 桥接文件: ${BRIDGE_NAME}`);
    console.log(`  + ${AGENTS_NAME}: 注入/刷新本地工作流引用块`);
    console.log(`  → 上游模板（只读）: ${WORKFLOW_HOME}`);
    console.log('下一步：在项目根目录先运行：node .poteto/engine/poteto.mjs status');
  }
  return { enabled: true, root, bridge: bridgePath, agents: agentsPath, workflowHome: WORKFLOW_HOME, localWorkflow: path.join(root, LOCAL_DIR) };
}

function disable(root, { silent = false, purge = false } = {}) {
  const agentsPath = path.join(root, AGENTS_NAME);
  const bridgePath = path.join(root, BRIDGE_NAME);
  const meta = readBridgeMeta(bridgePath);
  let removedAgents = false;
  let removedBridge = false;
  let removedFile = false;
  let purged = false;
  if (fs.existsSync(agentsPath)) {
    const { text, bom } = readText(agentsPath);
    const res = removeAgentsBlock(text);
    if (res.changed) {
      removedAgents = true;
      if (meta?.createdAgents && res.text.trim() === '# AGENTS.md') {
        fs.rmSync(agentsPath);
        removedFile = true;
      } else writeText(agentsPath, res.text, bom);
    }
  }
  if (fs.existsSync(bridgePath)) { fs.rmSync(bridgePath); removedBridge = true; }
  if (purge && fs.existsSync(path.join(root, LOCAL_DIR))) {
    fs.rmSync(path.join(root, LOCAL_DIR), { recursive: true, force: true });
    purged = true;
  }
  if (!silent) {
    console.log(`[poteto-enable] 已关闭: ${root}`);
    console.log(`  ${removedBridge ? '- 移除桥接文件: ' + BRIDGE_NAME : '· 桥接文件本就不存在'}`);
    console.log(`  ${removedAgents ? '- 已移除 AGENTS.md 中的引用块' : '· AGENTS.md 中本就没有注入块'}${removedFile ? '；AGENTS.md 由本脚本首次创建，已一并移除' : ''}`);
    console.log(`  ${purged ? '- 已删除 .poteto/（含证据与记录）' : '· 保留 .poteto/ 本地工作流与证据；如需一起删除请加 --purge'}`);
  }
  return { enabled: false, root, removedBridge, removedAgents, removedFile, purged };
}

function status(root, asJson) {
  const agentsPath = path.join(root, AGENTS_NAME);
  const bridgePath = path.join(root, BRIDGE_NAME);
  const meta = readBridgeMeta(bridgePath);
  const agentsText = fs.existsSync(agentsPath) ? readText(agentsPath).text : '';
  const bridgeExists = fs.existsSync(bridgePath);
  const injected = agentsText.includes(BLOCK_START) && agentsText.includes(BLOCK_END) && agentsText.includes('./.poteto_enable.md');
  const localDir = path.join(root, LOCAL_DIR);
  const hasEngine = fs.existsSync(path.join(localDir, 'engine', 'poteto.mjs'));
  const hasConfig = fs.existsSync(path.join(localDir, 'config.json'));
  const enabled = Boolean(bridgeExists && meta?.enabled && injected);
  const config = readJsonSafe(path.join(localDir, 'config.json'));
  const result = {
    enabled,
    mode: meta?.mode || 'unknown',
    root,
    bridge: bridgePath,
    bridgeExists,
    bridgeEnabled: Boolean(meta?.enabled),
    workflowHome: meta?.workflowHome ?? WORKFLOW_HOME,
    localWorkflow: localDir,
    localWorkflowReady: Boolean(hasEngine && hasConfig),
    engine: hasEngine ? path.join(localDir, 'engine', 'poteto.mjs') : null,
    commands: Array.isArray(config?.commands) ? config.commands.length : 0,
    agents: agentsPath,
    agentsExists: fs.existsSync(agentsPath),
    injected,
  };
  if (asJson) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`[poteto-enable] ${enabled ? 'ON ' : 'OFF'} ${root}`);
    console.log(`  模式: ${result.mode} · 本地工作流 .poteto/: ${result.localWorkflowReady ? '已就绪' : '缺失（运行 enable 生成）'}`);
    console.log(`  桥接文件: ${bridgeExists ? BRIDGE_NAME + (meta?.enabled ? ' (poteto_enable: true)' : ' (未启用)') : '不存在'}`);
    console.log(`  AGENTS.md 注入引用: ${injected ? '是' : '否'}`);
    console.log(`  上游模板: ${result.workflowHome}`);
    if (hasConfig) console.log(`  本项目验证命令: ${result.commands} 条（node .poteto/engine/poteto.mjs status 查看详情）`);
  }
  return result;
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) {
    console.error(`[poteto-enable] ${err.message}`);
    console.error(usage());
    process.exitCode = 2;
    return;
  }
  if (args.command === 'help') { console.log(usage()); return; }
  let root;
  try { root = resolveProjectRoot(args.root); } catch (err) { console.error(`[poteto-enable] ${err.message}`); process.exitCode = 2; return; }
  try {
    if (args.command === 'enable' || args.command === 'sync') enable(root);
    else if (args.command === 'disable') disable(root, { purge: args.purge });
    else if (args.command === 'status') {
      const st = status(root, args.json);
      if (!args.json) process.exitCode = st.enabled ? 0 : 1;
    }
  } catch (err) {
    console.error(`[poteto-enable] ${err.message}`);
    process.exitCode = 1;
  }
}

main();
