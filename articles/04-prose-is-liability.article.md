# 04 · 文字是负债

> 一手来源：poteto《非结构化文本是负债》<https://x.com/poteto/status/2128593148456898836>、《审计所有非结构化 agent 文本（四步提示词）》<https://x.com/poteto/status/2128595523787431957>、官方 `/no-prose` 技能 <https://github.com/cursor/plugins/blob/main/pstack/skills/no-prose/SKILL.md>。

poteto 说：“increasingly feel like most if not all of the unstructured text you have in your codebase is a liability.” 面向 Agent 的文字会过期、会被误读、会吃掉上下文，而且无法强制执行。她的替代方案是：能搬进代码、类型、lint、测试的就搬走；留下的文字必须证明自己值得占用窗口。

本仓库的取舍：`rules/rules.json` 是机器可读的规则唯一来源；`checks/` 是可执行强制；`articles/` 只保留判断类规范作为人类/审计来源；真正的“常驻 Agent 指令”只有一份小预算的 `AGENTS.md`，其余（README、ITERATIONS）由源数据生成，不是第二份规范。

## 对本仓库的验收要求

- **R4.1 常驻文本有字节预算**：`AGENTS.md` 是唯一常驻 Agent 指令文件，UTF-8 字节数必须 ≤ 4096。它只放执行入口与“规则 → 检查”索引，不重复 `rules.json` 的要求正文。
- **R4.2 手写散文只限规范文章**：仓库里的手写 Markdown 只能是 `articles/*.article.md`；每篇 ≤ 4096 字节、全部合计 ≤ 20480 字节。其余 `.md` 都必须是渲染器生成的文件并带生成头，不得有野生笔记。
- **R4.3 文档链接必须可解析**：手写与生成的 Markdown 中，每个相对链接都必须指向存在的文件；外链只允许 `https://` 或 `mailto:`。断链就是错误信息，不是装饰。

## 这不是“不要写文档”

判断类的东西仍需保留：为什么分层、什么算达标、哪些取舍不可自动化。本仓库允许六篇短文章就是这个原因。禁止的是把可机械验证的要求又抄成一段说明，或让生成文档与源数据各说各话。文档越多不等于越可靠；只有通过检查的文字才配留下。
