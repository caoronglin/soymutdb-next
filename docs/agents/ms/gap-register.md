# 未完成 / 未接入 / 刻意退役清单

> 基线：`0760a581`，当前工作树见 [`README.md`](README.md) §2。
> 本清单只记录有源码、manifest 或现行文档支撑的事项；“未运行本轮门禁”不等于“门禁失败”。
> 状态词：**OPEN**（功能缺口）、**GATED**（实现存在但默认关闭/需外部条件）、**DRIFT**（文档或描述落后于代码）、**RETIRED**（刻意不做，不应恢复）。

## 1. OPEN / GATED 功能缺口

| ID | 状态 | 缺口 | 当前实现到哪一步 | 证据与后续判据 |
| --- | --- | --- | --- | --- |
| G01 | GATED | `imports.blast_db` 写入器未闭合，开关默认 OFF | `BlastDbAdapter` 持久化写入器与校验已在 `data_adapters.py` 实现，测试 59 passed；开关仍默认 OFF | `apps/api/app/core/features.py`；`apps/worker/src/soymutdb_worker/tasks/data_adapters.py`；`apps/worker/tests/test_data_adapters.py`。需要真实 BLAST 二进制与制品上传后启用。 |
| G02 | GATED | `imports.seed_data` 业务键与写入器未闭合，开关默认 OFF | 已迁移 `0063`（`(mutant_line_id, seed_lot)` 唯一约束）并实现 `SeedDataAdapter` 写入器；开关仍默认 OFF | `apps/api/migrations/versions/0063_seed_inventory_mutant_lot_unique.py`；`apps/worker/src/soymutdb_worker/tasks/data_adapters.py`；`apps/api/tests/test_migrations.py`（13 passed）。 |
| G03 | CLOSED | FASTA/GFF3 写入器已实现，但 `features.py` 注释仍称未实现 | `annotation_writers.py` 已写 chromosomes/genes/transcripts/parts/exons；两项开关仍默认 OFF | `apps/worker/src/soymutdb_worker/tasks/annotation_writers.py`；`apps/api/app/core/features.py`。注释需要跟随代码更正，开关开启是独立运维决策。 — 2026-12-05：`features.py` 注释已改为区分"写入器已实现、开关待验收"与"无写入器"，默认值未动（D10 未决） |
| G04 | CLOSED | 远端静态发布目标不支持回滚 | `local` `supports_rollback=True`，`github_pages`/`cloudflare_pages` `supports_rollback=False`；API/OpenAPI/Worker/Admin UI/ops 文档五处一致拒绝 | `apps/api/app/services/{publication_targets,publication_service}.py`、`apps/admin/src/features/static-publications/`、`apps/api/tests/test_static_publications.py`（16 passed）、`apps/admin/src/routes/static-publications.test.tsx`（7 passed）。 |
| G05 | CLOSED | Go 网关镜像不在 release 契约 | 镜像可由 `apps/gateway-go/Dockerfile` 带外构建，`GATEWAY_IMAGE_REF` 是 digest；`scripts/list-images.sh` 没有 gateway | `docs/dev/go-gateway.md` §NOT DONE。要进入生产需补 image list、scan、SBOM、sign、attest、manifest、`.env.example` digest 与 CI Go builder。 — 2026-12-05：`gateway` 已登记进 `scripts/list-images.sh`，构建/扫描/SBOM/签名/attest 与 manifest 校验同源；本地 `docker build` exit 0 |
| G06 | CLOSED | Go 网关公开搜索未实现 | stage 3 `/api/v1/search` 已在 `gateway-go` 实现，复用 `release+assembly+filter` keyset cursor 与 cross-language cursor parity，并含负向泄露测试 | `apps/gateway-go/internal/readmodel/{cursor,search}.go`、`apps/gateway-go/internal/httpapi/server.go`；`GOFLAGS=-mod=vendor GOPROXY=off go test -v ./...` → 129 passed in 9 packages。 |
| G07 | OPEN | WeCom 真实投递链未闭合 | `policy.py`/`outbox.py`/`cli.py` 有本地策略与 dry-run 边界，`OutboxProcessor._deliver` 仍抛错 | `apps/worker/src/soymutdb_worker/wecom/README.md`、`wecom/outbox.py`。缺目标 chat id、回调加解密方案、表单字段映射、ACL 模型确认。 |
| G08 | OPEN | WeCom 入站回调验签/解密与带 ACL 文档检索未实现 | 刻意不接 placeholder verifier，避免负向用例空过 | `apps/worker/src/soymutdb_worker/wecom/README.md` §Not implemented / Pending confirmation。 |
| G09 | CLOSED | 导出查询过滤词表仍有 7 个无后端能力项 | 全量 20 项过滤器（含 `gene_list`/`species`/`biotype`/`go_term`/`kegg_term`/`expression_threshold`/`homolog_species`）已打通 API/Worker SQL/OpenAPI/Web 表单与 i18n | `apps/api/app/schemas/{variant,export_query}.py`、`apps/worker/src/soymutdb_worker/tasks/export.py`、`apps/web/src/components/export-query-card.tsx`。 |
| G10 | OPEN | Primer 设计是启发式，不是 Primer3 服务 | 前端滑动 18–25 nt 窗口，按 Tm/GC/length/clamp 排名，附湿实验验证提示 | `apps/web/src/routes/search/primer.tsx`、`packages/shared/src/primer-design.ts`。若需要科研级设计，必须先定义后端与验证契约。 |
| G11 | CLOSED | `bio-core` 只支持标准遗传密码表 1 | 已实现 NCBI 遗传密码表 `{1, 2, 4, 5, 11}` 与 64 密码子查表及 parity 守卫；未实现表仍明确拒绝 `UNKNOWN_GENETIC_CODE` | `packages/bio-core/src/translation.rs`、`apps/api/app/schemas/sequence_tools.py`；`cargo test --all-targets` → 42 passed；`check_bio_core_capability_parity.py` & `check_sequence_capabilities_parity.py` PASS。 |
| G12 | OPEN | `enrichment-core` 未接入生产 | Python 仍是统计 owner，BH 在 Python；真实注释回放未达到 ≥20% p95 改善 | `packages/enrichment-core/README.md`、`docs/aegis/plans/2026-10-05-blast-diamond-and-enrichment-rust.md`。不要把实验 wheel 写成生产依赖。 |
| G13 | CLOSED | MCP 包描述仍写 “tool stubs” | `server.py` 已有 18 个真实 REST 调用工具 | `apps/mcp-server/pyproject.toml` description 与 `src/mcp_server/server.py`。描述需要更正，工具数仍要与 manifest/OpenAPI parity。 — 2026-12-05：`pyproject.toml` description 改为 read/write tools over the internal REST API |
| G14 | DRIFT | 根 `README.md` 架构图仍把 ClickHouse 画成运行时存储 | 正文已明确 ClickHouse 只作 legacy 迁移源 | `README.md` 顶部架构图 vs `AGENTS.md` Product and Data Invariants、`docker-compose.legacy-clickhouse.yml`。 |
| G15 | DRIFT | 根 `README.md` 仍把 `genome-view` 写成“旧 Vue 待迁移清理”，迁移目录仍写 `0001…0017` | 实际是 React/SVG 重建；迁移已到 `0062` | `README.md` Project layout vs `packages/genome-view/src/index.ts`、`apps/api/migrations/versions/0062_publication_live_pointer.py`。 |
| G16 | GATED | 分析页 demo 数据默认关闭 | 实时 API 是默认；`?demo=true` 才显示明确标注的演示图表 | `apps/web/src/routes/analytics.tsx`。demo 数字不是统计事实。 |
| G17 | CLOSED | 遗留 count-only 导入任务仍注册，可被直接投递并报告"成功但零写入" | `ingest.import_gff3`、`ingest.import_mutant_lines` 只统计行数不写库；API 只投递 `IMPORT_ADAPTER_TASK`，但任务名被注册表守卫钉住 | `apps/worker/src/soymutdb_worker/tasks/ingest.py`、`scripts/check-worker-task-registry.py`、`apps/api/app/api/v1/admin_imports.py`。属 v8.0 任务 T1。 — 2026-12-05：两个任务改为 fail-closed 并保留注册名；新增 6 项守卫测试；注册表守卫 30 tasks OK |
| G18 | CLOSED | SRA 客户端 `source` 取值与服务端不一致，且服务端 docstring 与自身契约矛盾 | 服务端只发 `ncbi` / `demo`，失败 503；客户端声明 `ncbi \| fallback \ — 2026-12-05：客户端 `source` 改为 `"ncbi" \| "demo"`，UI 只渲染 demo 标签，`get_sra_run` docstring 改为 503 fail-closed；locale 键 `sra.status.demo` 已补 | stub`；`get_sra_run` docstring 仍承诺"网络失败返回 fallback 对象" | `apps/api/app/api/v1/sra.py`、`packages/api-client/src/sra.ts`。属 v8.0 任务 T3/T11。 |
| G19 | GATED | analyses 能力（API + worker + client + shared）为内部 API 保留，门户 `/analyses` 已按 R02 退役 | 2026-12-09 已对齐 `apps/api/app/services/analyses_service.py` 文档说明（明确内部 API 定位与已注册 worker 任务）；保留服务端能力供受控内网/脚本调用，公共门户不再恢复 `/analyses` | `apps/api/app/api/v1/analyses.py`、`apps/api/app/services/analyses_service.py`、`apps/worker/src/soymutdb_worker/main.py`。 |
| G20 | CLOSED | 未加括号的 `except A, B:` 依赖 PEP 758（Python ≥ 3.14），但注释与测试仍称其为 Python 2 语法 | 仓库 pin ≥3.15，语法合法；过期说法会误导后续判断或让旧工具链误报 | `apps/worker/src/soymutdb_worker/tasks/blast.py`、`apps/worker/tests/test_blast_engine_programs.py`、`apps/worker/src/soymutdb_worker/tasks/gwas.py` 等。属 v8.0 任务 T11。 — 2026-12-05：`blast.py` 与测试改为 PEP 758 说法；worker venv（Python 3.15.0）实测该类 except 合法，全树 `ast.parse` 0 语法错误 |
| G21 | CLOSED | VCF 导入 docstring 自相矛盾（ClickHouse vs PostgreSQL 验收） | `VcfAdapter.run` 称启用开关需要 "real-ClickHouse acceptance"；`import_vcf` 与实现要求 "real PostgreSQL acceptance" | `apps/worker/src/soymutdb_worker/tasks/data_adapters.py`、`tasks/ingest.py`。属 v8.0 任务 T2/T11。 — 2026-12-05：`VcfAdapter.run` 改为 PostgreSQL 验收语义，并说明 engine 参数仅用于历史协议测试 |

## 2. RETIRED（刻意不做，不应按“待实现”恢复）

| ID | 项 | 现行处理 | 证据 |
| --- | --- | --- | --- |
| R01 | Tauri 桌面壳 / `core-rs` | 已清理；当前 Web-only Admin | `README.md` Current architecture |
| R02 | `/analyses` 公共页面 | 已移除；本项目是数据库不是分析平台 | `docs/dev/project-status.md` §公共站收敛为纯数据库 |
| R03 | Page Builder / Widget 编辑 UI | ADR-0009 退役；`/page-builder` 仅说明页 | `apps/admin/src/routes/legacy-unavailable.tsx`、`docs/adr/0009-retire-page-builder-and-widgets.md` |
| R04 | `/resource-catalog` | 无后端 API，不伪造目录数据 | `apps/admin/src/routes/legacy-unavailable.tsx` |
| R05 | 联邦搜索（NCBI/UniProt 等作为搜索源） | 已下线；缓存键中的 `federated` 已移除 | `docs/dev/project-status.md`、`packages/query-keys/src/index.ts` |
| R06 | Vue 运行时 / `ui-vue` / Vue genome-view | 已退役；`genome-view` 重建为 React/SVG | `docs/dev/project-status.md` §已完成并留证 |
| R07 | 默认 Compose 中的 ClickHouse 服务 | 只在 `legacy-migration` profile 通过 `docker-compose.legacy-clickhouse.yml` 启用 | `AGENTS.md`、`docker-compose.legacy-clickhouse.yml` |
| R08 | `@jbrowse/react-linear-genome-view` 与 `mobx` / `mobx-react` | 2026-12-09 已完全移除；改为 Go O(N+W) 滑动窗口引擎 + Canvas2D/SVG 原生融合基因组工作台（集成 SNPindexViewer + IGV + JBrowse 特性） | `apps/gateway-go/internal/genome/`、`packages/genome-view/src/workbench/`、`apps/web/src/features/browser/`、`apps/jbrowse/src/App.tsx`、`docs/architecture/genome-workbench.md` |

## 3. 更新规则

1. 关闭一条 OPEN/GATED 时，必须替换为本轮真实命令、退出码/计数与证据路径；不能只把状态写成 PASS。
2. DRIFT 关闭优先改错误一侧：代码行为错就改代码，代码对而文档旧就改文档，并保留日期说明。
3. RETIRED 只允许在明确审批的新设计里重新开启；旧设计稿或截图不构成依据。
4. 任何涉及公开边界的改动，按 `docs/dev/database-core-contract.md` 补 internal ID / 未发布记录 / assembly 作用域的负向测试。
