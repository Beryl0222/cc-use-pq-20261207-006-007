# 历史短剧台词与史料核对台

短剧编辑从本地字幕中整理任职、到访和器物使用的线索。戏剧情景保留原字幕并标为演绎。历史说明引用可定位的史料，争议和未核对片段保留在编辑台账。

## 安装与验收

项目使用 Node.js 22 和锁定的 TypeScript 开发依赖。编译后的工具可离线运行。已准备依赖时执行：

```sh
npm test
npm run acceptance
npm start -- --help
```

`npm run acceptance` 用完全虚构的年号、人物和史料运行实际命令，检查文献引文、两个核对岗位和暂扣判定。输入样例由 `tests/fixture.ts` 定义，完整文件往返见 `tests/acceptance.ts`。

## 编辑流程

```sh
npm start -- import work.json --out desk.json
npm start -- dispatch desk.json research-plan.json --out research-sheet.json
npm start -- receive desk.json research-sheet.json research-answer.json --out first-reviewed.json
npm start -- dispatch first-reviewed.json advisor-plan.json --out advisor-sheet.json
npm start -- receive first-reviewed.json advisor-sheet.json advisor-answer.json --out fully-reviewed.json
npm start -- publish fully-reviewed.json publication-plan.json --out history-notes.json
```

作品含场景、字幕、人物实体、纪年、文献和文献引证。场景内字幕以毫秒定位，时间不能重叠。正文坐标为 JavaScript UTF-16 半开区间，引文必须逐字匹配。`tests/fixture.ts` 中的格式可作为输入范本。

核对计划以 `kind` 指定 `researcher` 或 `advisor`，另填唯一 `ticket`。回单填相同的 `ticket` 和核对单的 `fingerprint`，填写 `reviewer` 和 `answers`。每条回答含 `assertion`、`disposition` 和 `note`。两级审阅由不同人员作出，复核单仅列初核已通过的关系。

发布计划示例为 `{"release":"first","mode":"companion","scene":"annotation"}`。单独发布戏剧字幕可使用 `mode: "drama"`。输出路径若已有不同内容，命令会退出并保留原文件。可去掉 `--out` 在终端查看 JSON。退出码 2 表示输入或状态校验未通过。

## 双标核对与裁定

两位编辑在互不可见的情况下各自锁定一份标注簿（在普通标注格式上增加 `annotator`、`locked:true`、`batch`）。双标流程只接受两位不同标注人、同批次且都已锁定的文档：

```sh
npm start -- dual-checklist desk.json left-book.json right-book.json '{"batch":"batch-dual-1"}' --out checklist.json
npm start -- dual-adjudicate desk.json checklist.json adjudication.json --out ledger.json
npm start -- dual-supplement old-desk.json new-desk.json left-book2.json right-book2.json '{"batch":"batch-dual-1"}' checklist.json ledger.json --out supplement.json
npm start -- dual-measure desk.json checklist.json ledger.json
```

核对清单按同字幕且选区相交做一对一贪心配对，每条都保留双方的原文坐标，并分为四类：

- `agreed`：关系五要素（类型、主体、对象、年份、事实性质）相同；仅跨度不同时 `reason` 为 `span-only`，完全同坐标时为 `null`。
- `disputed`：双方都检查到同一关系但事实判断不同（如一方 `asserted`、一方 `question`），`reason` 指出分歧字段。
- `single`：只被一方标注；再区分对方完全检查过却未标（`other-fully-checked`）与对方未检查该范围（`other-not-checked`）。
- `ambiguous`：选区相交但关系身份不同（如不同人物）。重叠再宽也不会并成同一条事实。

共同检查范围按字幕做原子区间切分，`gaps` 中每段标注 `left`、`right` 或双方共同覆盖。审核员在 `dual-adjudicate` 里逐条 `adopt`（关系与跨度必须原样取自双方标注之一，不可新造）或判 `insufficient`（现有文本不足以确认，不得附带关系或跨度）。

补标时，只有某条目的原标注或字幕引用真的变化才会重开（`reopened` 给出变化的侧与类型）；否则旧裁定进入 `retained`。字幕原文变化即使坐标不变也按引用变化重开。

`dual-measure` 只从“已裁定 adopt 且双方实际共同检查过”的部分计算精确率、召回率和 F1，并单列仍不能计入的范围与数量（待裁定、文本不足、单方标注、身份不可确认、未共同检查）。单方没检查的预测不计为抽错；预测与共同区有交集才进入精确率分母，但必须关系五要素完全一致才算命中，因此宽范围重叠无法把错误人物当成正确。

## 编辑回查

| 命令 | 用途 |
| --- | --- |
| queue、scene、brief | 查当前核对事项、原句和同年出处 |
| library、docket、timeline、concordance | 定位文献片段并查明被哪些字幕引用 |
| compare、align、source-delta、impact | 对读字幕和史料版本，定位可能受影响的关系 |
| reader、subtitles、broadcast、cast-diff | 生成观众说明、字幕及比对播出版时间 |
| register、release-history | 登记历史说明发布摘要并按版本对照 |
| measure、gate、regression | 按已检查的人工标注范围核对提取效果 |
| dual-checklist、dual-adjudicate、dual-supplement、dual-measure | 双标核对清单、逐条裁定、补标保留与双标指标 |
| reconcile | 合并两份已核对的同一台账并报告回单冲突 |

词语识别适用于本项目已登记的关系、纪年和别名。面对缺少证据或暂时无法解析的关系，编辑可查看疑点和原文，再决定如何补充材料。
