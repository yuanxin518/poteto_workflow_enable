# 05 · 名字即约束：把 `.hot.ts` 的思路搬进文档仓库

> 一手来源：poteto《tibo.dog：把约束编码进文件路径和 lint》<https://x.com/poteto/status/2117043478140276847>、《禁掉注释，用 /no-comments 除草》<https://x.com/poteto/status/2110149626133438732>、官方 `/correct` 技能 <https://github.com/cursor/plugins/blob/main/pstack/skills/correct/SKILL.md>。

poteto 在 tibo.dog 里把上下文放进文件路径：每帧运行的代码用 `.hot.ts` 后缀，lint 在同一命名边界上禁止分配；需要解释就改名字或写测试，而不是加注释。关键不是后缀本身，而是**文件名让类别可被工具识别，工具体系在同一个边界上执行约束**。

本仓库没有每帧运行的代码，所以不照抄 `.hot.ts`。这里的“热路径”是每次迭代都要跑的验证链：`checks/` 下的文件必须以 `.check.mjs` 结尾，这个名字就是“它会被验证引擎自动加载并执行”的契约；文章必须以 `.article.md` 结尾，名字就是“它是手写规范来源”的契约。

## 对本仓库的验收要求

- **R5.1 文件名编码角色**：`checks/` 只允许 `<id>.check.mjs`，模块导出的 `id` 必须等于文件名去掉后缀；不允许子目录或其他文件。`articles/` 只允许 `NN-slug.article.md`，slug 仅小写字母数字连字符；`evidence/iterations/` 只允许 `NN-slug.json`；根目录只允许白名单条目。
- **R5.2 检查模块契约**：每个 `*.check.mjs` 必须导出 `id`、`title`、`description`、`run`；除元检查 `negative-tests` 外还必须导出 `corrupt` 供负例测试使用。`run` 必须返回 `{ ok, detail }`；不符合契约的文件不得留在 `checks/`。
- **R5.3 文章编号唯一且连续**：`articles/` 的两位编号从 `01` 开始连续、唯一；编号就是文章身份，`rules.json` 的 `article` 字段只能引用存在的编号。

## 为什么是命名而不是多写规则

如果把“这个文件是可执行检查”写在文档里，读者仍要靠自觉；叫它 `*.check.mjs`，引擎就能扫描、导入、注册、测试。名字承担了分类，工具承担了执行。这和 `.hot.ts` 是同一个思路：**让类别在路径上可见，让约束在类别上生效**。没有后续强制，后缀只是装饰；所以在 `checks/` 上另有 `check-contract` 与 `negative-tests` 两道检查守住这个边界。
