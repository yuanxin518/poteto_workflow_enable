# 01 · 验证就是一切

> 一手来源：poteto《The Complete Guide to pstack Pt. 1》<https://x.com/poteto/status/2094457600259842065>、《验证闭环是 agentic loop 的入口》<https://x.com/poteto/status/2109436202554372476>、[AI Engineer CODE 2026 演讲](https://www.youtube.com/watch?v=O_zcc6Xl12g)。

poteto 说：“The most critical skill to have in your toolbox is a high quality verification skill.” 验证不是最后一道关卡，而是让 Agent 能自己闭环、让人类不再是瓶颈的前提。她也坚持：真正可信的是可复现的产物（运行输出、截图、测试、trace），不是“我觉得修好了”。

这个仓库把同一把尺子对准自己：不接受“文档写得挺好”，只接受一条可重复执行的命令、新鲜证据和被证明能抓住错误的检查。

## 对本仓库的验收要求

- **R1.1 单一验证命令**：所有规则检查与负例测试必须由根命令 `npm run verify` 一次跑完；本地与 CI 用同一条命令。
- **R1.2 证据必须新鲜**：`evidence/state.json` 必须存在，其源摘要与当前源文件一致；状态页里的通过数、失败数、规则数只能来自这份证据。
- **R1.3 检查必须被负例证明**：除 `negative-tests` 自身外，每个检查都必须配一个坏样本，测试要证明它在坏样本上失败；当前仓库是否通过由 `npm run verify` 独立记录。没有负例的检查视同未验证。
- **R1.4 每次迭代留下意图与证据**：每轮迭代写入 `evidence/iterations/NN-*.json`，包含重述、目标、可判定验收、非目标、改动，以及带命令与结果的证明。

## 这条要求反对什么

反对“改完即完成”、反对凭印象报进度、反对把检查写成永远为真。若某条检查从不失败，它就不是检查，只是装饰。负例测试、新鲜证据与迭代记录，就是本仓库对“Prove it works”的具体落实。
