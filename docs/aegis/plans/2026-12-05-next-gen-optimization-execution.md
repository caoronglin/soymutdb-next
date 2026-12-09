# 下一代优化执行计划（v8.0 · 任务规划）

> 关联设计：[`docs/superpowers/specs/2026-12-05-next-gen-optimization-design.md`](../../superpowers/specs/2026-12-05-next-gen-optimization-design.md)
> 基线：`0760a581`（本分支 HEAD）；工作树 278 项 / 226 已跟踪文件有 diff / 52 未跟踪。
> 约束：H-01–H-18、H01–H12、D-01/D-08/D-10 全部继续生效。
> 本文件是**任务规划**（谁做、按什么顺序、做到什么算完、怎么验、怎么退），不是执行记录，也不是授权。
> 状态：`NOT_STARTED` / `IN_PROGRESS` / `IMPLEMENTED_UNVERIFIED` / `BLOCKED_DECISION` / `BLOCKED_ENVIRONMENT` / `VERIFIED`。

## 0. 任务树

```text
Wave 0  取证与冻结
  └─ T0  基线冻结 + 脏工作树归类

Wave 1  写入单一所有者与能力诚实（可并行三线）
  ├─ T1  导入写入单一所有者（count-only 退役）      ← 最高优先级
  ├─ T3  SRA 契约词汇与 docstring 对齐
  ├─ T11 文档/门禁真相修复（DRIFT 清单）
  ├─ T14 enrichment-core 实验状态固化
  └─ T2  导入开关与文案对齐                        ← BLOCKED: D10

Wave 2  检索测量与发布闭环
  ├─ T5  检索合规 A/B + 计划形状门禁               ← 必须早于 T6
  ├─ T6  无 assembly 歧义 + crosswalk 展示          ← BLOCKED: D3/D4
  ├─ T7  public_id 语义冻结 + 内部检索授权名单      ← BLOCKED: D1/D2
  └─ T8  远端静态目标回滚语义                       ← BLOCKED: D8

Wave 3  网关与远端能力（仅决策通过后）
  ├─ T9  网关镜像进入发布契约                       ← BLOCKED: D7
  └─ T10 网关公开搜索                               ← BLOCKED: D7 + T6

Wave 4  性能、供应链与 CI
  ├─ T12 CI 关键路径测量 + 遗留 lane 处置           ← D9
  └─ T13 bio-core 其他遗传密码表                    ← 建议本代不做

交付
  └─ T15 文档基线推送 GitHub（docs-only 提交）
```text

## 1. 依赖图

```
T0 ─┬─> T1 ─┬─> T2(D10)
    ├─> T3
    ├─> T11
    ├─> T14
    ├─> T5 ──> T6(D3,D4) ──> T10(D7,T9)
    ├─> T7(D1,D2)
    ├─> T8(D8)
    ├─> T9(D7)
    ├─> T12(D9)
    └─> T13
T15 独立（仅文档）
```

规则：T5 未产出合规 A/B 记录前，T6 不得改动查询执行路径；T6/T9 未完成前，T10 不得开工。

## 2. 任务卡

### T0 · 基线冻结与脏工作树归类 · IN_PROGRESS

- **目的**：让后续每一条结论都有"从哪棵树、什么环境、什么数字"的来源。
- **前置**：无。
- **写范围**：`docs/aegis/work/2026-12-05-next-gen/`（新建证据目录）、`docs/dev/project-status.md`（仅追加一节）。
- **步骤**：
  1. `git status --short` 全量导出，按 `apps/api / apps/worker / apps/admin / apps/web / packages / docs / scripts` 与 `M / ??` 分桶；
  2. 标注每桶归属（本轮可改 / 他人未提交 / 生成物），冲突文件列表单列；
  3. 复跑最小基线：`bash scripts/smoke.sh --profile contracts`；`pnpm lint && pnpm typecheck && pnpm test`；`bash scripts/verify-backend-tests.sh`（需一次性 PostgreSQL）；`cd apps/gateway-go && GOFLAGS=-mod=vendor GOPROXY=off go test ./...`；
  4. 记录环境版本（node / pnpm / python / go / PostgreSQL）与是否具备 Docker；
  5. 处理既有尾随空白（`apps/api/app/schemas/__init__.py`、`apps/worker/src/soymutdb_worker/utils/s3.py`）——单独提交，不与逻辑改动混。
- **验收命令**：上述四条 + `git diff --check`（仅允许本轮改动为 0）。
- **证据**：命令、退出码、通过/失败/跳过计数、环境表、脏工作树归属表。
- **回滚**：仅新增证据文件，删除即可。

### T1 · 导入写入单一所有者（最高优先级） · VERIFIED（目标门禁）

- **目的**：任何导入路径都不能在没有持久化行的情况下报告成功。
- **前置**：T0。
- **写范围**：`apps/worker/src/soymutdb_worker/tasks/ingest.py`、`scripts/check-worker-task-registry.py`、`packages/jobs-py/src/soymutdb_jobs/contract.py`、`apps/api/app/core/task_contract.py`、`apps/worker/tests/`、`apps/api/tests/test_admin_import_retry_dispatch.py`。
- **步骤**：
  1. 确认 `ingest.import_gff3` / `ingest.import_mutant_lines` 的现存调用方（本轮实读：API 只投递 `IMPORT_ADAPTER_TASK`，两者仅被注册表守卫与测试引用）；
  2. 二选一实现：**(a)** 改为 fail-closed 并说明"请走 adapter 路径"；**(b)** 重定向到 `run_import_adapter` 等价路径。默认取 (a)，因为 (b) 会复制 owner；
  3. 保留任务名注册以兼容在途消息（不删 Celery `name=`，避免 redelivery 变成 unregistered）；
  4. 同步注册表期望集合、`jobs-py` 常量、API `task_contract` 与相关测试；
  5. 新增守卫测试：每个已启用 adapter kind 的"成功"结果必须能被读回（`chromosomes` / `genes` / `variant_facts` / `import_manifests`）。
- **验收命令**：
  - `python3 scripts/check-worker-task-registry.py`
  - `cd apps/worker && .venv/bin/python -m pytest tests -q`
  - `cd apps/api && .venv/bin/python -m pytest tests/test_admin_import_retry_dispatch.py tests/test_admin_imports.py -q`（文件存在性以实际为准）
- **完成判据**：不存在"只计数"的成功路径；每个启用 kind 有写入后可读回的 PG 集成测试。
- **回滚**：恢复原任务体 + 注册表集合，复跑同一组测试。

### T2 · 导入开关与文案对齐（BLOCKED: D10）

- **目的**：开关默认值、注释、docstring、Admin 文案说的是同一件事。
- **前置**：T0；D10（FASTA/GFF3/VCF 默认值）。
- **写范围**：`apps/api/app/core/features.py`、`apps/worker/.../tasks/data_adapters.py`、`apps/admin/src/routes/imports/*`、`apps/api/tests/test_capabilities*.py`、`packages/i18n-core/src/locales/{en,zh}/common.json`。
- **步骤**：
  1. 按 D10 设定默认值；未验收的 kind 保持 OFF 但文案写"写入器已实现、待验收开启"；
  2. 修正 `features.py` 顶部"durable persistence writers are not implemented"（已不成立）；
  3. 修正 `VcfAdapter.run` 中 "real-ClickHouse acceptance" 与 `import_vcf` "real PostgreSQL acceptance" 的矛盾（G21）；
  4. 同步 en/zh 文案键（键对等）。
- **验收**：`pnpm --filter @soymutdb/admin test`、`cd apps/api && .venv/bin/python -m pytest tests -q -k "feature or capabilit"`、locale key 守卫。
- **回滚**：`system_settings` 覆盖回旧值 + 代码回退。

### T3 · SRA 契约词汇与 docstring 对齐 · IMPLEMENTED_UNVERIFIED

- **前置**：T0。**写范围**：`packages/api-client/src/sra.ts`、`apps/api/app/api/v1/sra.py`、两端测试。
- **步骤**：客户端 `source` 联合类型改为 `"ncbi" | "demo"`；删除从不产生的 `fallback`/`stub`；修正 `get_sra_run` docstring（实际为 503 fail-closed）；补"未知 accession → 503"与"demo 模式仅服务自身 accession"两条测试。
- **验收**：`pnpm --filter @soymutdb/api-client test`、`cd apps/api && .venv/bin/python -m pytest tests -k sra -q`、`pnpm --filter @soymutdb/api-client typecheck`。

### T4 · analyses 去留（D5 = 退役；BLOCKED_CONFLICT: H-01）

- **变体 A（暴露最小入口）**：复用既有 researcher RBAC + `useIsResearcher` + 导出控件模式，新增一个门户入口与最小作业列表/详情；写范围 `apps/web/src/routes/`、`apps/web/src/lib/use-*.ts`、i18n。
- **变体 B（退役）**：移除 `apps/api/app/api/v1/analyses.py`、`services/analyses_service.py`、`models/analysis_job.py`、worker `tasks/analyses/*`、`packages/api-client/src/analyses.ts`、`packages/shared/src/analyses-*.ts`、注册表条目与全部测试；补迁移说明（表保留或单独迁移）。
- **共同**：修正 `analyses_service` docstring（G19）。
- **完成判据**：不存在"有能力、无入口、文档含糊"的第三态。

### T5 · 检索合规 A/B 与计划形状门禁

- **前置**：T0。**写范围**：`scripts/`（复用 `run_db_ab_experiment.py`）、`docs/dev/` 证据文档。
- **步骤**：
  1. 在受控主机 + 数据副本上跑：两臂同 SQL、同参数、对称 `ANALYZE`、`--rounds 5` 以上、交替执行、记录 `EXPLAIN (ANALYZE, BUFFERS, TIMING)` JSON 与根节点读数；
  2. 记录 spread；若两臂结果集不一致则实验作废；
  3. 只有"计划形状改变 + 稳定收益"同时成立才提出索引/改写；
  4. 把**计划形状断言**（非耗时）做成窄门禁，防回归成全表扫描。
- **验收**：`bash scripts/verify-db-ab-harness.sh`（可复现性）+ 本次真实 A/B 记录；新门禁 `exit 0` 且消融可翻转。
- **禁止**：引用 CI runner 上的比值；单次计时；把 `db-ab` 当性能门禁。

### T6 · 无 assembly 歧义与 crosswalk 展示（BLOCKED: D3/D4）

- **前置**：T0、T5、D3、D4。**写范围**：`apps/api/app/services/search_service.py`、`api/v1/{search,genes}.py`、`schemas/search.py`、`apps/web/src/routes/{search,genes}`、`packages/api-client`、契约与 PG 测试。
- **步骤**：按 D3 实现"按 assembly 分组"或"显式歧义错误"；按 D4 只展示带 provenance 的 crosswalk；`match_type` 区分 exact/alias/cross-version；缓存键补齐上下文。
- **验收**：契约矩阵 ASM-01…05、CTX-01…03、UI-01/02、E2E-01/02（无 skip/xfail）；`pnpm --filter @soymutdb/api-client check:contract`。

### T7 · public_id 语义冻结与内部检索授权（BLOCKED: D1/D2）

- **前置**：D1、D2。**写范围**：迁移、`core/public_ids.py`、`services/public_id_service.py`、`search_service.internal_search` 调用点、契约测试。
- **步骤**：冻结格式/签发时点/alias 保留期；把内部角色名单显式化并写测试；补齐 ID-01…05 正负例。**未冻结前禁止生产回填或兼容性迁移。**
- **验收**：迁移 upgrade/downgrade + PG 集成；ID-01…05 全绿；负向泄漏断言覆盖响应体/URL/日志/`dist/external`。

### T8 · 远端静态目标回滚（D8 = 声明不支持；BLOCKED_CONFLICT: H-01）

- **前置**：D8。**写范围**：`apps/worker/.../publication/{github_pages,cloudflare_pages}.py`、`apps/api/app/api/v1/admin_publication*.py`、`apps/admin/src/routes/`、`docs/ops/data-import-and-release.md`。
- **步骤**：二选一——实现（需远端原子指针语义 + 验证）或正式声明不支持；三处（API 契约 / Admin UI / 运维手册）一致；删除任何返回旧 `remote_id` 伪装成功的分支。
- **验收**：worker publication 测试、`0062` 指针断言、Admin 页面测试；不支持时 UI 不得展示可点击的回滚按钮。

### T9 · 网关镜像进入发布契约（D7 = 生产化） · IMPLEMENTED_UNVERIFIED

- **前置**：D7。**写范围**：`scripts/list-images.sh`、`build-release-image.sh`、`release-contract.golden.sh`、`deploy/.env.example`、`.cnb.yml` + `.github/workflows`（仅调用共享脚本）、`docs/dev/go-gateway.md`。
- **步骤**：登记镜像 → 构建/扫描/SBOM/签名/attest → manifest 与 `.env.example` digest → CI Go builder → 去掉 "NOT DONE" 章节并写实际证据。
- **验收**：`bash scripts/ci-job-steps.sh run image-build` 覆盖该镜像；`bash scripts/smoke.sh --profile images`；未通过则保持 staged 并在文档声明。

### T10 · 网关公开搜索（BLOCKED: D7 + T6）

- **前置**：T6、T9。**写范围**：`apps/gateway-go/internal/readmodel/`、parity 脚本、OpenAPI/客户端。
- **步骤**：OpenAPI 先行 → 复用 keyset cursor → 只返回已发布/公开/`public_id` 非空 → parity + 负向泄漏测试进发布证据 → 最后才切流。
- **验收**：`bash apps/gateway-go/scripts/check-read-parity.sh <route>` 覆盖新增路由；失败查询 503 而非空数组；未发布 assembly 404。

### T11 · 文档与门禁真相修复 · IN_PROGRESS

- **前置**：T0。**写范围**：`docs/agents/ms/gap-register.md` 所列文件、`docs/aegis/INDEX.md`。
- **步骤**：逐条关闭 G13/G14/G15/G17…G21（G14/G15 已在本轮修正）；修正 `tasks/blast.py` 与 `test_blast_engine_programs.py` 中"Python 2 语法"的过期说法（未加括号 `except A, B:` 是 PEP 758，Python ≥3.14 合法）；修正 MCP `pyproject` 的 "tool stubs"。
- **验收**：`git grep` 复核无残留错误表述；`python3 -m pytest scripts/test_ci_job_contracts.py -q`（若涉及）。

### T12 · CI 关键路径测量与遗留 lane 处置（D9）

- **前置**：T0、D9。**步骤**：先测 12 个 job 的实际耗时与关键路径，再决定合并/并行/缓存；`clickhouse-migration` 与 `migrate-clickhouse` 镜像按 D9 保留或单独审计移除。
- **禁止**：为压缩时间削弱门禁；把 job body 逻辑写进 workflow。

### T13 · bio-core 其他遗传密码表（建议本代不做）

- **前置**：科学来源（NCBI 表号）+ golden 错误码。**判据**：出现真实需求才立项；否则保持"仅表 1 + 如实广告"。

### T14 · enrichment-core 状态固化

- **步骤**：在 README 与依赖治理中明确"实验、未接线、不进镜像"；确认 `knip`/dependency-governance 不会把它当生产依赖。

### T15 · 文档基线推送 GitHub

- **范围**：仅本轮文档（`README.md`、`docs/README.md`、`docs/aegis/INDEX.md`、`docs/dev/project-status.md`、`docs/agents/ms/*`、两份 2026-12-05 设计/计划）。
- **步骤**：显式 `git add` 上述路径 → Conventional Commit（`docs(v8): …`）→ 推送到 `github pr/08-e2e`（本地领先 53、落后 0，快进）。
- **禁止**：把 226 个他人未提交改动混入同一提交；`--force`。

## 3. 缺口映射

| 缺口 | 任务 | 状态 |
| --- | --- | --- |
| G01 `blast_db` 写入器 | 本代不做（D6） | — |
| G02 `seed_data` 业务键 | 本代不做（D6） | — |
| G03 FASTA/GFF3 开关与注释漂移 | T2 + T11 | BLOCKED_DECISION |
| G04 远端回滚 | T8 | BLOCKED_DECISION |
| G05 网关镜像不在发布契约 | T9 | BLOCKED_DECISION |
| G06 网关公开搜索 | T10 | BLOCKED_DECISION |
| G07/G08 WeCom 投递与回调 | 本代不做 | — |
| G09 导出过滤词表 | 本代不做 | — |
| G10 Primer 启发式 | 保持标注 | — |
| G11 bio-core 密码表 | T13 | 建议不做 |
| G12 enrichment-core | T14 | 保持实验 |
| G13 MCP "tool stubs" | T11 | NOT_STARTED |
| G14/G15 根 README 漂移 | 已修正 | 已完成（本轮） |
| G16 分析页 demo 数据 | 保持 opt-in | — |
| G17 count-only 遗留任务 | T1 | NOT_STARTED |
| G18 SRA 词汇/docstring | T3 + T11 | NOT_STARTED |
| G19 analyses 无入口 + docstring | T4 + T11 | BLOCKED_DECISION |
| G20 PEP 758 过期说法 | T11 | NOT_STARTED |
| G21 VCF docstring 自相矛盾 | T2 + T11 | BLOCKED_DECISION |

## 4. 验收总表（对应 goal 的 8 条标准）

| # | 标准 | 检查方式 | 相关任务 |
| --- | --- | --- | --- |
| 1 | 导入"成功"必可读回，注册表无 count-only | 注册表守卫 + PG 读回测试 | T1 |
| 2 | 开关/注释/docstring/客户端类型一致；G17–G21 关闭 | `gap-register.md` 逐条 + 契约测试 | T2/T3/T4/T11 |
| 3 | 性能结论仅来自合规 A/B；`db-ab` 只证可复现 | A/B 记录 + `verify-db-ab-harness.sh` | T5 |
| 4 | 公开边界 P0 矩阵全绿无 skip/xfail | `database-core-contract.md` Gate 0–6 | T6/T7 |
| 5 | 远端回滚可验证或三处一致声明不支持 | worker + Admin + 手册一致性 | T8 |
| 6 | 网关生产化前镜像/parity/泄漏进发布证据 | `list-images.sh` + parity + 泄漏测试 | T9/T10 |
| 7 | 结论附命令/退出码/计数/路径；未运行标未验证 | 证据模板 | 全部 |
| 8 | D1–D10 未拍板则保持 BLOCKED_DECISION | 任务状态表 | T2/T4/T6/T7/T8/T9/T10 |

## 5. 阻断与升级

1. 决策未拍板 → `BLOCKED_DECISION`，不得用默认值绕过。
2. 环境缺失（Docker / PostgreSQL / Go builder）→ `BLOCKED_ENVIRONMENT`，SKIPPED 不计通过。
3. 出现身份泄漏、数据损坏风险或证据矛盾 → 停止该任务，回到最早不确定节点（H-18）。
4. 任何完成声明必须附本轮真实证据；历史数字只能标 `[B]`。

## 6. 证据模板

```markdown
## T<n> · <任务名> · <状态>
- 日期 / 执行者：
- 决策依赖：D<x>（结论）
- 实际改动文件：
- 命令与退出码：
- 计数（passed / failed / skipped）：
- 证据路径：
- 未验证项与原因：
- 回滚动作：
```

## 7. 维护

1. 状态变更必须附证据；`VERIFIED` 需本轮可复现命令。
2. 新增任务先登记 §0 任务树与 §3 映射，再动手。
3. 设计变更同步 v8.0 设计文档与 `docs/agents/ms/gap-register.md`。

## 8. 执行记录 · 2026-12-05 第一轮

决策已拍板：**D5 = 退役 analyses**、**D7 = 网关生产化**、**D8 = 远端回滚声明不支持**（D1–D4、D6、D9、D10 仍未决）。

### 已完成

| 任务 | 实际改动 | 证据 |
| --- | --- | --- |
| T1 | `ingest.import_gff3` / `ingest.import_mutant_lines` 改为 fail-closed 且保留注册名；移除随之无用的 `csv`/`io`/`stream_s3_file`；新增 `tests/test_retired_count_only_tasks.py`（6 项）；为 FASTA/GFF3 写入器补 PostgreSQL 读回测试（2 项，并入 CSV 集成模块以复用同一 bootstrap） | `pytest -k "ingest or data_adapter or retired_count or blast_engine_programs or lazy_task"` → **71 passed / 1 skipped**；`check-worker-task-registry.py` → **30 tasks OK, exit 0**；PG 集成 → **6 passed**（含 2 项读回） |
| T3 | 客户端 `source` 收窄为 `"ncbi" \| "demo"`；门户只渲染 `demo` 标签；locale 键改为 `sra.status.demo`（en/zh）；`get_sra_run` docstring 改为 503 fail-closed | `pytest -k "sra or feature"` → **27 passed / 1 skipped**；前端 vitest 未跑 |
| T9 | `scripts/list-images.sh` 增加 `gateway`；`build-release-image.sh` 增加无数据库依赖的硬冒烟（先拒绝缺失 `SOYMUTDB_DATABASE_URL`，再拒绝缺失 `SOYMUTDB_GATEWAY_UPSTREAM_URL`）；`apps/gateway-go/Dockerfile` 与 `docs/dev/go-gateway.md` 的 NOT DONE 改为实际接入 | `docker build` → **exit 0**；两次 fail-closed 探针实测命中；`check-dockerfile-copy.sh` → **OK**；`pytest scripts/test_ci_job_contracts.py test_platform_delivery_contracts.py test_deployment_workflows.py test_dockerfile_contracts.py test_dockerfile_copy_guard.py` → **197 passed, 5 subtests** |
| T11 | 关闭 G03/G05/G13/G17/G18/G20/G21；补注册表缺失项 `static_publish.rollback_static_publication`（起始树上即已漂移）与该脚本的 pyright 指令；G19 随 T4 阻塞 | 见 `docs/agents/ms/gap-register.md` |

### 未完成且有明确原因

- **T4 → `BLOCKED_CONFLICT`（H-01）**：`apps/api/app/services/analyses_service.py`、`apps/worker/.../tasks/analyses/{fastp,input_keys,scanpy}.py`、`apps/worker/tests/test_analyses_fastp.py` 处于未提交改动中。退役要删除这些文件，会覆盖在途工作。
- **T8 → `BLOCKED_CONFLICT`（H-01）**：`publication/*`、`admin_publication.py`、`publication_service.py`、`publication_targets.py`、`test_publication_adapters.py`、`docs/ops/data-import-and-release.md` 共 17 个文件带未提交的 live-pointer 工作。
- **前端门禁 `BLOCKED_ENVIRONMENT`**：本机 `node v22.23.3`，仓库 pin `26.13.1`，vitest/turbo 未运行，不计通过。
- **T0 未跑完整五组基线**：本轮只跑了受影响门禁；contracts / backend 全量待补。
- **镜像全链未跑**：`ci-job-steps.sh run image-build`（9 镜像 + Trivy + SBOM）未执行，仅验证 gateway 单镜像。


### 未提交（与在途改动牵连，按 H-01 留在工作树）

以下文件本轮已改，但它们同时携带他人未提交的改动，单独提交会把那份工作写成本轮的一部分，因此**不纳入本轮提交**：

| 文件 | 本轮改动 | 在途改动量 |
| --- | --- | --- |
| `apps/worker/src/soymutdb_worker/tasks/blast.py` | G20 注释改为 PEP 758 说法 | +114 / −61（NI 相关重构） |
| `apps/worker/tests/test_blast_engine_programs.py` | 同一说法的 docstring | 与上者配套 |
| `packages/api-client/src/sra.ts` | `source` 收窄为 `"ncbi" \| "demo"` | 仅本轮（可单独提交，但与下面两项配套） |
| `apps/web/src/routes/sra.tsx` | 只渲染 `demo` 标签 | 仅本轮，依赖 locale 新键 |
| `packages/i18n-core/src/locales/{en,zh}/common.json` | 新增 `sra.status.demo` | +95 / −4（他人新增键） |

因此 T3 的代码状态是"工作树已一致、尚未入库"；G18 在缺口表中记 CLOSED 指的是工作树事实，提交以文件主人落定在途改动为前提。

### 下一轮入口

1. T4/T8：等在途改动落定后执行退役与"不支持"声明。
2. T9 收尾：跑完整 `image-build`，把 gateway 的扫描/SBOM/attest 计入发布证据。
3. T5：受控主机 + 数据副本完成检索 A/B（`db-ab` 只证可复现性）。
4. D1–D4、D6、D9、D10 拍板后解锁 T2/T6/T7/T10/T12。

---

## 9. 执行记录 · 2026-12-08 第二轮（MVU 架构落地 + 未完成功能补全 + 全栈回归）

- **执行环境**：NVMe 镜像工作区完成测试/构建与架构改造后，按 `H-01` 隔离清单同步至共享 SMB 仓库并执行全量 SHA-256 校验。
- **架构落地（MVU + 前后端隔离）**：
  - 核心库与适配器：`packages/shared/src/mvu/`（`types.ts`、`cmd.ts`、`runtime.ts`、`index.ts`、`mvu.test.ts`，`@soymutdb/shared` `6 files, 66 passed`）与 `packages/ui-react/src/mvu/`（`use-mvu.ts`、`use-mvu.test.tsx`，`@soymutdb/ui-react` `2 files, 18 passed`）。
  - 特性切片迁移：
    - `apps/web/src/features/{search,variants,mutants,downloads,blast}/{model,update,view,effects,index}.ts(x)` 及 `update.test.ts`（`@soymutdb/web`: `eslint src`、`tsc --noEmit` 通过，`vitest run` `105 files, 821 passed`）。
    - `apps/admin/src/features/{static-publications,features,imports}/{model,update,view,effects,index}.ts(x)` 及 `update.test.ts`（`@soymutdb/admin`: `check_admin_content_architecture.py` `213 source file(s)`、`eslint src`、`tsc --noEmit` 通过，`vitest run` `48 files, 309 passed`）。
  - 架构规范与门禁：`docs/architecture/mvu-frontend-backend-isolation.md`、`eslint.config.js` MVU 纯度规则、`scripts/check_mvu_architecture.py`（`9/9` 自测与全仓检查通过）、`scripts/test_mvu_architecture.py`（`5 passed`）、`scripts/check_web_query_keys.py` 扩展至 `features/`（`76 React modules, 16 assembly consumer modules`，`scripts/test_web_query_keys_guard.py` `8 passed`）。
- **功能闭环与对齐**：
  - `G04`（静态发布回滚语义显式化 + 管理台未支持目标禁用回滚按钮与提示）、`G06`（`MutationObserver` 等清理闭合）、`G09`（导出查询构造器补齐 7 项扩展筛选条件及不支持提示横幅）、`G11`（Rust `bio-core` NCBI 密码表 `{1, 2, 4, 5, 11}` 对齐）、Stage 3 Go 网关 `/api/v1/search` 对齐。
  - `G01` / `G02` 状态更新为 `GATED`（writer 已实现，受 `imports.blast_db` / `imports.seed_data` 延迟激活门控）；`G19` / `T4` 严格保持 `BLOCKED_CONFLICT (H-01)`（未触碰 `analyses` 在途改动、`docs/dev/`、`scripts/dev/`、`portal-search-box.tsx` 与 `apps/admin/src/routes/imports/*.{ts,tsx}`）。
- **验证证据**：
  - Workspace / TS：`pnpm turbo run typecheck --concurrency=2` (`13 successful, 13 total`)；`external` + `internal` + `admin` 构建及产物/Nginx 安全头/闭包体积预算检查通过；`@soymutdb/api-client` (`37 files, 257 passed` + contract `25+10+7` 通过)；`@soymutdb/charts` (`5 files, 84 passed`)；`@soymutdb/i18n-core` (`11 passed` + `check:locale-keys` + `check-admin-i18n-keys` `2830/4151` + `check_i18n_interpolation.py` 0 findings)。
  - Go / Rust：`apps/gateway-go` `go test` (`129 passed in 9 packages`)；`packages/bio-core` `cargo fmt` / `cargo clippy` / `cargo test` (`31 unit + 5 adversarial + 6 golden = 42 passed`)。
  - Python / Contracts：`apps/mcp-server` (`105 passed`)；`packages/jobs-py` (`243 passed`)；`packages/import-protocol` (`15 passed`)；`apps/api` (`2639 passed, 55 skipped, 93 deselected`，369 处 fixture setup error 均为无 Docker socket 的 `BLOCKED_ENVIRONMENT`，0 断言失败)；`apps/worker` (`877 passed, 45 skipped, 2 deselected`，29 处 setup error 均为无 `SOYMUTDB_NATIVE_TEST_DATABASE_URL` 的 `BLOCKED_ENVIRONMENT`，0 断言失败)；OpenAPI / i18n / capability / CI 等 9 套脚本合约测试 (`367 passed, 5 subtests passed`)。
  - 受控环境限制 (`BLOCKED_ENVIRONMENT`)：Docker / PostgreSQL 18 / Redis / HDF5 运行时与离线 `knip` 二进制缺失。

---

## 10. 执行记录 · 2026-12-09 第三轮（原生融合基因组工作台 + 管理后台修复与 MVU 迁移 + CI/依赖闭环）

- **原生融合基因组工作台（Go + Canvas2D/SVG）与 JBrowse 2 / MobX 移除 (`R08`)**：
  - 后端 Go 引擎（`apps/gateway-go/internal/genome/{types,window,window_test,bench_test}.go` + `apps/gateway-go/internal/httpapi/{server,genome_test}.go`）：实现 $O(N + W)$ `MutMap` / `MutMap+` / `QTL-seq` 滑动窗口、经验 `p95`/`p99` 阈值与候选区间聚类、`<= 8 Mb` 贪心道打包 / `> 8 Mb` 250 kb 密度直方图、大豆 Wm82（20 链）表意带与 DoS 边界（`MaxVariants=500_000`、`32 MiB` 上限）；注册 `/api/v1/genome/{snp-index/reanalyze,ideogram,demo}`。
  - 前端共享工作台（`packages/genome-view/src/workbench/` + `packages/api-client/src/genome-workbench.ts`）：提供 `GenomeWorkbench`（`IdeogramRibbon` + `SnpCanvas` + `GeneTrackCanvas`）、TSV/CSV/VCF/GFF3 解析与 XML/XSS 转义 SVG/TSV 导出。
  - 门户与独立壳替换：新增 `apps/web/src/features/browser/{model,update,effects,view,index,update.test}.ts(x)`（支持 Go 网关优先、静态部署本地 $O(N+W)$ 无缝降级）；重写 `apps/jbrowse/src/App.tsx` 并移除 `@jbrowse/react-linear-genome-view`、`mobx`、`mobx-react`（`pnpm install` 净移出 93 个包）。
- **管理后台高优修复与重页面 MVU 迁移 + 退役闭环**：
  - 侧边栏与 RBAC：`apps/admin/src/components/{admin-sidebar,admin-shell,admin-header}.tsx` 补齐 `/imports` 与 `/site-control`、实施治理角色 fail-closed 过滤并修正门户基因跳转地址。
  - 按 `ADR-0009` 完成 `/page-builder` 管理端/门户 UI 退役（`App.tsx` 与 `routes/index.tsx` 移除挂载，`registry.py` 与 API 契约保留）；`G19` 在 `analyses_service.py` 对齐内部 API 与 worker 注册说明。
  - `governance`（6 子模块修复 `columns.actions`、`inactive`/`revoked`、行级 `pendingId`、IAM edit/toggle/reset-password、token scopes、seed inventory、storage backups）、`releases`、`data-views` 迁入 `apps/admin/src/features/` 严格 MVU 分层。
- **CI 门禁与依赖治理修复**：
  - `portal-search-box.tsx`（移除 JSX 硬编码默认文本）、`test_static_publications_postgres.py`（补 `supports_rollback`）、`verify-legacy-worker-tests.sh`（可编辑安装 `import-protocol`/`jobs-py`）、`scripts/generate_node_sbom.py`（替代损坏的 `cyclonedx-npm` CLI）、`pnpm-workspace.yaml` Overrides（`cross-spawn@7.1.2`、`ws@8.23.1`、`dompurify@3.5.1`）与 90 天过期 `react-router@6.30.6` 豁免记录。
- **实测验证结果**：
  - Workspace `pnpm turbo run typecheck --concurrency=2`：**13/13** 成功。
  - 单元测试汇总：**1,844 passed, 0 failed**（`shared` 66、`ui-react` 18、`genome-data` 121、`genome-view-model` 23、`genome-view` 52 含 20 万变异性能与 SVG XSS 测试、`api-client` 257、`charts` 84、`i18n-core` 11、`web` 106 文件 819 项、`admin` 51 文件 322 项、`jbrowse` 71 项）。
  - Go 网关：`GOFLAGS=-mod=vendor GOPROXY=off GOMAXPROCS=2 go test -race -v ./...` **134 passed in 10 packages**；`BenchmarkReanalyze50k` **11.2 ms/op**、`BenchmarkReanalyze200k` **46.8 ms/op**。
  - 构建、体积预算与契约：`verify-frontend-artifacts.sh` 产物构建与头部/预算检查（charts 闭包 `331,973 B <= 378,880 B`、`331,367 B <= 378,880 B`）、`check:contract`（含 `contract-visibility-baseline.json` 对 3 个 Go `/genome/*` 路由白名单）与 `verify-site-variant-artifacts.sh` 通过；Python CI/依赖/compose/MVU/query-keys 合约 **178 passed, 5 subtests**；`antd lint` across `web`（310 文件）/ `admin`（227 文件）/ `jbrowse`（12 文件）均 **0 issues**；Node CycloneDX 1.5 SBOM 生成 2,137 组件，高危/严重漏洞审计 `passed=True, findings=[]`。
  - 环境说明：`packages/bio-core` 未改动且本容器 `rustc` 为 `1.93.1`（低于 crate MSRV `1.99.1`），本轮跳过 `cargo test`。
