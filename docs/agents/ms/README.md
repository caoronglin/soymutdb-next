# Agent 模块档案（ms = module survey）

> 更新：2026-12-05 · 面向后续编码/审查 Agent 的**当前工作树**模块速查。
> 这里记录“模块怎么实现、用什么技术栈、哪些功能尚未实现或刻意不实现”，不替代正式契约与验收证据。

## 1. 为什么有这份档案

仓库此前有多份“状态/计划/验收”文档，但没有一份把 `apps/*` 与 `packages/*` 逐个模块串起来。
本档案把源码入口、依赖清单、未完成项和证据路径放在同一处，减少 Agent 在 `docs/dev/`、`docs/aegis/`、
`AGENTS.md` 之间反复推断现状的成本。

## 2. 范围与基线

- 覆盖范围：`apps/` 8 个应用、`packages/` 14 个共享包；另附 `scripts/`、`e2e/`、`infra/`、`deploy/`、`tests/`、`tools/` 支撑层。
- 基线 commit：`0760a5814111830b18ceaa3ede779b9804f25c91`。
- 盘点时工作树：`git status --short` 272 个条目，`git diff --stat` 显示 223 个已跟踪文件有改动
  （8926 insertions / 7153 deletions）。**以下结论描述当前工作树，不是干净的 HEAD。**
- 本轮只读源码/清单并写文档，**没有重跑 pnpm / pytest / go test / E2E**。凡引用门禁数字，均标注为历史证据。

## 3. 证据等级

| 等级 | 含义 |
| --- | --- |
| A | 本轮实读源码、manifest、路由表或明确失败分支；路径写在表格“证据”列。 |
| B | 仓库现行验收/状态文档中的既有实测数字；本轮未复跑。 |
| C | 计划、设计稿或历史快照；不得当作当前功能已上线。 |

权威顺序：**当前代码 > `AGENTS.md` + `docs/dev/database-core-contract.md` > 现行状态/验收文档 > 历史计划**。
发现冲突时按 `docs/README.md` §6 判定谁错，不能只改文档掩盖。

## 4. 三分钟结论

- 权威数据面仍是 **FastAPI + PostgreSQL**；ClickHouse 只是显式 `legacy-migration` profile 的历史迁移源。
- 前端是 **React 19 + Umi Max 4 + TanStack Router/Query + Ant Design 6 + ProComponents**；`genome-view` 已重建为 React/SVG，不是旧 Vue 包。
- 科学计算核心分成两条 Rust 线：`bio-core` 已作为 wheel 接入 API/worker；`enrichment-core` 是实验候选，**没有生产接线**。
- Go 网关是 opt-in staged serving layer：已实现 homepage 聚合、静态制品、反向代理和一批公开只读端点；**公开搜索未实现，镜像也未进入 release 契约**。
- 真正的功能缺口集中在：部分导入写入器、远端静态发布回滚、WeCom 真实投递、导出查询过滤词表、bio-core 其他遗传密码表，以及若干 admin 退役路由。
- 外部/内部双站、assembly 作用域、release 作用域和 `public_id`/`internal_id` 是硬边界，不能因“模块盘点”而放宽。

## 5. 档案索引

- [`module-inventory.md`](module-inventory.md)：逐模块技术栈、入口、实现方式、状态、证据。
- [`gap-register.md`](gap-register.md)：未完成/未接入/刻意退役的功能清单与证据。
- [`docs/README.md`](../../README.md)：仓库文档总入口。
- [`docs/dev/database-core-contract.md`](../../dev/database-core-contract.md)：修改身份、assembly、release、双站、缓存前必读。
- [`docs/dev/project-status.md`](../../dev/project-status.md)：门禁数字与历史状态入口。
- [`下一代优化设计 v8.0`](../../superpowers/specs/2026-12-05-next-gen-optimization-design.md) 与 [`执行计划`](../../aegis/plans/2026-12-05-next-gen-optimization-execution.md)：基于本档案的优化方向、决策项与任务顺序。
