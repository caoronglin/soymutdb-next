# SoyMutDB 下一代优化设计（v8.0 · 收敛与可信）

> 日期：2026-12-05 · 类型：**设计提案**，不是实施授权，也不取代任何现行契约。
> 基线：`0760a5814111830b18ceaa3ede779b9804f25c91`；盘点对象是**当前脏工作树**（`git status --short` 272 项，
> 已跟踪 diff 223 文件 / +8926 −7153）。本轮**未重跑任何门禁**。
> 上游约束（继续生效，不被本文档放宽）：`AGENTS.md`、`docs/dev/database-core-contract.md`、
> `docs/aegis/plans/2026-10-02-audited-optimization-execution.md` 的 H-01–H-18、
> `docs/dev/pi-agent-hard-constraints.md` 的 H01–H12、`docs/dev/design-audit-2026-10-02.md` 的 D-01/D-08/D-10。
> 模块现状来源：[`docs/agents/ms/module-inventory.md`](../../agents/ms/module-inventory.md)、
> [`docs/agents/ms/gap-register.md`](../../agents/ms/gap-register.md)。
> 执行视图：[`docs/aegis/plans/2026-12-05-next-gen-optimization-execution.md`](../../aegis/plans/2026-12-05-next-gen-optimization-execution.md)。

## 0. 为什么是"下一代"，以及它不是什么

v1.0–v7.0（工程化、性能与动效、桌面客户端、架构收口、内容模板、总纲、Rust 重写评估）已全部归档或结项。
模块盘点后的判断是：**当前的主要风险不是功能面积不足，而是"能力可信度"与"单一所有者"没有闭合**——

1. 存在能返回"成功"但没有任何持久化效果的写入路径（count-only 任务）；
2. 开关、注释、docstring、客户端类型与真实实现互相矛盾（同一事实有三种说法）；
3. 已实现第二套服务层（Go 网关），但它不在发布契约里，也没有公开搜索；
4. 历史上最有吸引力的"大优化"（Rust 重写、enrichment-core 接入）都已被测量否决。

因此 v8.0 的主题是**收敛与可信**：把已存在的能力变成可验证、可发布、可回滚的闭环；把说不清的能力要么补齐、要么诚实退役。
它不是新架构、不是重写、不是又一份"待办愿望清单"。

## 1. 目标（可判定）

| 编号 | 目标 | 判定方式 |
| --- | --- | --- |
| G-1 | 任何导入路径都不能在没有持久化行的情况下报告成功 | 守卫测试：每个 adapter kind 的"成功"结果必须能被重新读回；count-only 任务名不再存在于注册表 |
| G-2 | 开关、注释、docstring、客户端类型与实现一致 | 契约测试 + 逐条 DRIFT 清单关闭记录（`gap-register.md`） |
| G-3 | 发布与回滚语义在本地与远端目标上都可判定 | 远端目标要么实现回滚，要么在 API 契约 + UI + 运维手册中明确"不支持"，且不存在伪装成功 |
| G-4 | 第二服务层（网关）要么进入发布契约并有 parity 证据，要么明确停留在 staged | `scripts/list-images.sh`、扫描/SBOM/签名/attest、parity 脚本进入发布证据；否则文档与配置一致声明 staged |
| G-5 | 检索与数据库性能结论全部来自合规测量 | 每次结论附 A/B 协议记录（同 SQL、对称 ANALYZE、≥5 轮交替、根节点读数、EXPLAIN JSON） |
| G-6 | 公开边界不变量在下一代改动中不回归 | `database-core-contract.md` 的 P0 矩阵（ID-01…05、ASM-01…05、CTX-01…03、UI-01/02、E2E-01/02）全绿且无 skip/xfail |

## 2. 非目标（明确不做）

- 不重开"全量 Rust 重写"或"引入第二套 HTTP/队列/存储"（v7.0 已结构性否决）。
- 不把 `packages/enrichment-core` 接入生产（真实注释回放未达 ≥20% p95 改善）。
- 不恢复 Vue、Tauri/`core-rs`、联邦搜索、Page Builder/Widget 编辑 UI、`/resource-catalog`。
- 不把 ClickHouse 重新变成运行时依赖；它只在 `legacy-migration` profile。
- 不做未测量的索引/缓存/并发"优化"，不把单次计时写成倍数结论（D-08）。
- 不在 `public_id` 语义冻结前执行生产回填或兼容性迁移（契约 §10）。
- 不把网关放到请求路径（除非决策 D7 通过）。
- 不清理脏工作树中归属他人的改动（H-01）。

## 3. 设计原则

1. **单一所有者**：一个业务动作用一个实现；重复实现要么合并、要么退役，不允许两套都"可用"。
2. **诚实优先于可用**：宁可 fail-closed 或明确"不支持"，也不返回占位/演示/推导数据。
3. **先测量再改**：性能与架构改动必须先有合规实验；实验不成立就不改。
4. **加法式演进**：新 API/字段加法式，OpenAPI → 客户端 → 调用方顺序迁移；迁移有升级与回退。
5. **公开边界不可协商**：双 ID、assembly/release 作用域、双站隔离、缓存键上下文、负向泄漏测试。
6. **证据分级**：`[A]` 本轮实读源码/清单；`[B]` 现行验收/状态文档的既有实测；`[C]` 计划/设计/历史快照。未运行即未验证。

## 4. 事实基线（本轮实读，`[A]`）

| 主题 | 现状 | 证据 |
| --- | --- | --- |
| 导入写入器 | FASTA 写 `chromosomes`（`.fai` 权威）、GFF3 写 genes/transcripts/parts/exons；VCF 有 PostgreSQL staging→finalize 原生写入器，但被 `SOYMUTDB_ENABLE_VCF_IMPORT` 默认关闭；`blast_db`/`seed_data` fail-closed | `apps/worker/src/soymutdb_worker/tasks/data_adapters.py`、`tasks/annotation_writers.py`、`tasks/ingest.py:505-660` |
| 导入开关 | `imports.fasta/gff3/vcf/blast_db/seed_data` 默认 OFF；`features.py` 顶部注释仍称这些写入器未实现（与代码矛盾） | `apps/api/app/core/features.py:40-70` |
| 遗留 count-only 任务 | `ingest.import_gff3`、`ingest.import_mutant_lines` 仍只统计行数、不写库，且被注册表守卫钉住；API 只投递 `IMPORT_ADAPTER_TASK` | `tasks/ingest.py:931-1023`、`scripts/check-worker-task-registry.py`、`apps/api/app/api/v1/admin_imports.py:457` |
| 检索 | 全局搜索仍以多列 `ILIKE '%q%'` + `OR`（`escape="\\"`）执行；已有绑定 release/site/assembly 的签名游标并兼容 legacy offset | `apps/api/app/services/search_service.py:335-337,1028-1110,1244-1373`；`docs/dev/a04-search-keyset-continuation.md` |
| 变异分页 | 原生 PG 已有 `(release_id, position, variant_id)`、`(release_id, assembly_key, position, variant_id)` 索引与基准脚本 | `docs/dev/native-postgres-cutover.md` §分页索引实测 |
| 身份 | `mutant_lines.public_id` 唯一索引、发布前可空；内部检索走 `internal_search` 并要求服务端授权 | `apps/api/migrations/versions/0032_mutant_line_public_id.py`、`search_service.py:680-700` |
| ClickHouse | `clickhouse_service.py` 已退役且有 import 边界守卫；`core/database.py` 仍保留惰性 client；CI 有 `clickhouse-migration` job；发布镜像集仍含 `migrate-clickhouse` | `scripts/check_retired_lane_boundaries.py`、`apps/api/app/core/database.py:119-162`、`scripts/ci-job-steps.sh`、`scripts/list-images.sh` |
| 发布/回滚 | local adapter 原子切换；GitHub/Cloudflare Pages 明确拒绝回滚；`0062` 引入目标级 live pointer | `apps/worker/src/soymutdb_worker/publication/*.py`、`apps/api/migrations/versions/0062_publication_live_pointer.py` |
| 网关 | stage 1/2/3 部分实现；镜像不在 `list-images.sh`；CI 无 Go builder；公开搜索仍 planned | `docs/dev/go-gateway.md`、`scripts/list-images.sh`、`scripts/ci-job-steps.sh` |
| analyses | API（researcher RBAC）+ worker `run_fastp`/`run_scanpy` + client/shared 都在；门户 `/analyses` 已移除，admin 的 "Analysis" 只是吞吐/延迟/存储仪表盘；`analyses_service` docstring 仍称 worker 未注册任务 | `apps/api/app/api/v1/analyses.py`、`apps/api/app/services/analyses_service.py`、`apps/worker/src/soymutdb_worker/main.py`、`apps/admin/src/routes/dashboard/analysis.tsx` |
| SRA | 服务端只发 `source="ncbi"` 或 `"demo"`，失败 503；客户端类型却声明 `"ncbi" \| "fallback" \| "stub"`；`get_sra_run` docstring 仍承诺"失败返回 fallback 对象" | `apps/api/app/api/v1/sra.py`、`packages/api-client/src/sra.ts:45` |
| 导出/Primer | 7 个过滤标签无后端能力（API 拒绝）；Primer 为前端启发式，无 Primer3 | `apps/web/src/lib/export-query-filters.ts`、`apps/web/src/routes/search/primer.tsx` |
| 计算核心 | `bio-core` 仅密码表 1，默认引擎为 Biopython，Rust 可选；`enrichment-core` 未接入生产 | `packages/bio-core/README.md`、`docs/dev/bio-core-capability-surface.md`、`packages/enrichment-core/README.md` |
| W6 | `db-ab` CI job 明确是"可复现性门禁，不是性能门禁"；真实性能结论仍未取得 | `scripts/ci-job-steps.sh:603-612`、`scripts/verify-db-ab-harness.sh` |
| 交付面 | 12 个 CI job；smoke 5 层；acceptance 7 profile；发布 8 个镜像（无 gateway） | `scripts/ci-job-steps.sh list`、`scripts/smoke.sh --list`、`scripts/acceptance.sh`、`scripts/list-images.sh` |

## 5. 设计方向

### P1 · 写入路径单一所有者（最高优先级）

- **问题**：adapter 路径已能真实写库，但同一业务还留着 count-only 的 Celery 任务；它们被注册表守卫钉住，可被直接投递或重投递，报告"成功"却零持久化。这正是 2026-11-10 之前 GFF3 导入"绿色但目录为空"的同类缺陷，只是换了入口。
- **方案**：
  1. `ingest.import_gff3` / `ingest.import_mutant_lines` 改为**显式 fail-closed**（或直接重定向到 `run_import_adapter`），保留任务名注册以兼容在途消息；
  2. 同步 `scripts/check-worker-task-registry.py` 的期望集合、`packages/jobs-py` 与 `apps/api/app/core/task_contract.py` 的常量与测试；
  3. 新增守卫：任何 adapter kind 的成功结果都必须能被重新读回（chromosomes/genes/variant_facts/manifest），否则测试失败；
  4. `imports.fasta`/`imports.gff3`/`imports.vcf` 的默认值与文案按决策 D10 统一，并修正 `features.py` 注释与 `VcfAdapter` docstring 的 ClickHouse/PostgreSQL 矛盾。
- **边界**：`blast_db`/`seed_data` 本代不实现写入器，除非 D6 定义业务键与制品契约；保持 fail-closed 与 OFF。
- **验收**：注册表中不存在"只计数"任务；每个已启用 kind 有"写入后可读回"的 PG 集成测试；开关文案与实现一致。
- **风险**：在途消息与历史任务名兼容性；通过保留名称 + fail-closed/重定向规避。

### P2 · 检索与查询执行（先测量）

- **问题**：多列 `ILIKE '%q%'` + `OR` 是否真的无法利用 trigram 索引、是否值得改写，目前没有合规证据；v7.0 的"低效三连查"结论是 2026-09-11 的观察，keyset 与签名游标已改变执行形态。
- **方案**：
  1. 用 `scripts/run_db_ab_experiment.py` 的协议在受控主机 + 数据副本上做真实 A/B：同 SQL、同参数、两臂对称 `ANALYZE`、≥5 轮交替、记录完整 `EXPLAIN (ANALYZE, BUFFERS, TIMING)` JSON 与根节点读数；
  2. 只有当"计划形状 + 稳定收益"都成立时才提出索引/改写变更；否则把结论写成"未取得收益"并保留现状；
  3. 把"计划形状断言"（而非耗时）做成可长期运行的窄门禁，防止未来回归成全表扫描；
  4. 无 assembly 歧义与 crosswalk 展示（DB-CORE-3/4）按 D3/D4 决策实施，属 P0 契约但当前被业务输入阻塞。
- **边界**：不改 cursor 契约；不引入第二索引/搜索引擎；不做未测量的缓存层。
- **验收**：一份可复现的 A/B 记录（含 spread 与失败条件）；若变更，PG 集成测试 + 契约测试覆盖 assembly/release/site 作用域与负向泄漏。

### P3 · 发布与回滚闭环

- **问题**：local 目标可原子回滚，远端目标拒绝回滚（正确），但产品面缺少"远端不可回滚"的显式契约与运维路径；同时网关镜像不在发布契约内。
- **方案**：
  1. 远端回滚按 D8 二选一：实现（需要远端 API 的原子指针语义与验证）或正式声明不支持——API 契约、Admin UI、运维手册三处一致，且不存在返回旧 `remote_id` 伪装成功的路径；
  2. 发布证据补齐"指针只在 worker 确认后移动"的断言（`0062` 语义），纳入 release 门禁；
  3. 网关镜像按 D7 处置：进入 `scripts/list-images.sh` + 扫描/SBOM/签名/attest + `.env.example` digest + CI Go builder，或明确 staged-only 并在配置与文档中一致。
- **边界**：不重构建已验证制品；不改变不可变发布与租约语义。
- **验收**：任一目标上的回滚要么成功且可验证，要么在契约层明确失败；发布清单与镜像集合一致。

### P4 · 网关（分阶段、证据门控）

- **前置条件**（全部满足才允许把公开搜索放到网关）：
  1. OpenAPI/客户端契约先扩展，再由网关回答；
  2. 复用现有 keyset cursor（release + assembly + filters 绑定），不新发明；
  3. 只返回已发布、公开、`public_id` 非空的记录；内部标识既不返回也不透露存在性；
  4. parity 脚本与负向泄漏测试进入发布证据。
- **不做**：网关不承载任何写路径、鉴权或管理面；不引入缓存与新存储。
- **验收**：`apps/gateway-go/scripts/check-read-parity.sh` 覆盖新增路由；失败查询返回 503 而非空数组；未发布 assembly 返回 404。

### P5 · 能力诚实性

- **analyses**：D5 二选一——（a）暴露一个最小 researcher 入口（复用既有 RBAC、`useIsResearcher` 与导出控件模式），或（b）退役 API/worker/model/client/shared/注册表/测试。不允许"有能力、无入口、文档含糊"的第三态。
- **SRA**：客户端 `source` 联合类型改为服务端真实取值（`"ncbi" | "demo"`），删除从不产生的 `fallback`/`stub`；修正 `get_sra_run` docstring 中"失败返回 fallback 对象"的承诺，与同文件 no-fabrication 契约和 503 fail-closed 对齐。
- **导出过滤**：保留 7 个不支持标签的显式列出；若要支持，需先有后端查询能力（本代不做）。
- **Primer**：继续标注为启发式、无 Primer3、需湿实验验证。
- **bio-core**：仅密码表 1 的限制由 capabilities 端点如实广告；不静默回落。
- **分析页 demo 数据**：保持显式 opt-in，不进入统计口径。

### P6 · 文档与门禁真相

- 修复 `gap-register.md` 中所有 DRIFT 项（`features.py` 注释、`VcfAdapter` docstring、`analyses_service` docstring、MCP `pyproject` 的 "tool stubs"、SRA 词汇、`tasks/blast.py` 关于"Python 2 语法"的过期注释——未加括号 `except A, B:` 在 Python ≥3.14 是 PEP 758 合法语法）。
- 更正 `docs/aegis/INDEX.md` 中"W6 未入 CI"的表述：`db-ab` 已是可复现性门禁（明确不是性能门禁）。
- 为"三方声明必须一致"的地方补窄契约测试：adapter kinds ↔ feature flags ↔ worker 注册表；MCP manifest ↔ server ↔ OpenAPI（已有 inventory floor）；客户端联合类型 ↔ 服务端取值。

### P7 · 性能、供应链与 CI

- **W6**：在受控主机上完成一次真实 A/B 并归档；`db-ab` CI job 继续只做可复现性断言。
- **bio-core**：保持 Python 默认 + Rust 可选；供应链审计（含离线模式）与 wheel ABI 门禁不变。
- **enrichment-core**：保持实验状态，不进依赖图，不进镜像。
- **CI 关键路径**：先测量 12 个 job 的实际关键路径与耗时分布，再决定是否调整；遗留 lane（`clickhouse-migration`、`migrate-clickhouse` 镜像）按 D9 决定保留为显式历史 lane 还是在校验完成后移除。

## 6. 需要拍板的决策项（不得由执行方自行决定）

| 编号 | 决策 | 影响 | 建议（供拍板） |
| --- | --- | --- | --- |
| D1 | `public_id` 格式、签发时点、是否可废止、旧 ID alias/redirect 保留期 | 数据模型 + 外部契约 + 迁移 | 先冻结格式与签发时点；变更走 alias/redirect + 审计，不做原地改号 |
| D2 | 允许按 `internal_id` 检索的内部角色名单与审计保留期 | 授权模型 + 审计 | 复用服务端 `_ROLE_GRANTS`，名单显式化并写测试 |
| D3 | 无 assembly 查询：多版本分组 vs 要求先选版本 | 搜索 UX + 契约 | 分组并强制标注 assembly（契约允许的两种之一），不静默默认 |
| D4 | crosswalk 一对多/多对一/无映射的展示规则与证据等级 | 搜索结果 + 详情页 | 只展示有 provenance 的映射；无映射不生成关系 |
| D5 | analyses：暴露最小 researcher 入口 vs 退役 | API/worker/前端/测试面 | 若无明确科研场景需求，退役更符合"数据库优先"；否则做最小入口 |
| D6 | `blast_db`/`seed_data` 本代是否定义业务键与制品契约 | 导入能力面 | 本代不做，保持 fail-closed |
| D7 | 网关是否生产化（进发布契约 + parity 进发布证据） | 交付与运维 | 先补镜像契约与 parity，再谈切流；否则保持 staged |
| D8 | 远端静态目标是否实现回滚 | 发布语义 + 运维 | 若远端无原子指针语义，就正式声明不支持并写进契约与手册 |
| D9 | 遗留 ClickHouse lane 的最终处置 | CI + 镜像 + 文档 | 保留为显式历史 lane 直到生产回填核验完成，之后再单独审计移除 |
| D10 | FASTA/GFF3/VCF 导入开关默认值 | 运维与数据安全 | 写入器与验收齐备后再默认 ON；未验收保持 OFF，但文案必须准确 |

## 7. 里程碑

| 里程碑 | 内容 | 出口判据 |
| --- | --- | --- |
| M0 · 取证与冻结 | 脏工作树归类、当前基线门禁复跑、DRIFT 清单定稿 | 有可复现的基线记录；未提交改动归属清晰；无新增未记录改动 |
| M1 · 写入单一所有者 + 能力诚实 | P1、P5、P6 | 无 count-only 路径；SRA/analyses/开关/注释一致；契约测试全绿 |
| M2 · 检索测量与发布闭环 | P2、P3 | A/B 记录归档；回滚语义在每个目标上可判定；发布证据含指针断言 |
| M3 · 网关与远端能力（按决策） | P4、P3 远端部分 | 仅在 D7/D8 通过后执行；parity + 泄漏测试进发布证据 |
| M4 · 性能与供应链结论 | P7 | W6 真实 A/B 结论；CI 关键路径测量；遗留 lane 处置记录 |

## 8. 测量与证据协议

- **性能**：遵循 D-08——单因素、同 SQL 与参数、对称 `ANALYZE`、≥5 轮交替、根节点读数、完整 EXPLAIN JSON、记录 spread；不引用 CI runner 上的比值。
- **消融**：遵循 H-14——对照先通过，只改一个因素，在真实调用路径观察，恢复后复跑；导入/语法/环境失败不计"守卫杀死变异"。
- **证据记录**：遵循 H-15/H-16——命令、退出码、计数、原始证据路径；结论分级为源码确认 / 基线通过 / 变异被杀 / 组件行为 / 端到端 / 部署态。
- **公开边界**：按 `database-core-contract.md` Gate 0–6；P0 场景不得 skip/xfail。
- **未运行即未验证**：本设计中的所有 `[A]` 事实来自静态实读，不构成门禁通过。

## 9. 风险与回滚

| 风险 | 缓解 | 回滚 |
| --- | --- | --- |
| 脏工作树冲突（H-01） | 先归类再动手；冲突文件暂停并说明 | 不覆盖、不 reset |
| 移除/改写任务影响在途消息 | 保留任务名注册，改为 fail-closed 或重定向 | 恢复旧实现并重跑注册表守卫 |
| 开关默认变更影响生产导入 | 默认值变更单独 PR + 审计 + 运行时可覆盖 | `system_settings` 覆盖回旧值 |
| 网关生产化引入双实现漂移 | parity 脚本进发布证据；未通过不切流 | 回到 nginx + Python API |
| 远端回滚实现错误导致指针错乱 | 指针只在 worker 确认后移动；保留 previous | 目标级 live pointer 回指 + 审计 |
| 文档改动与代码不同步 | DRIFT 清单逐条关闭并留日期 | 文档回退 + 记录 |

## 10. 文档维护

1. 决策落地后，先改代码/契约，再更新本文档与 `gap-register.md`，并标注日期与证据。
2. 任何新结论必须标注证据等级；缺证据写"未验证"。
3. 被取代的文档移入归档并登记 `docs/ARCHIVE.md`，不删除。
4. 本文档与执行计划、模块档案互为引用；新增工作包必须同步三处。
