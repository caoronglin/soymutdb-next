# 模块清单：实现、技术栈、缺口

> 基线：`0760a581`；盘点对象为当前工作树（见 [`README.md`](README.md) §2）。
> 每条证据的 `[A]` = 本轮实读源码/清单，`[B]` = 仓库现行验收/状态文档的既有实测数字。
> “未完成”只写有代码、清单或现行文档支撑的事项；没有证据的功能不编造。

## 一、应用（`apps/`）

### `apps/api` — 权威 REST/OpenAPI 控制面

- **技术栈**：Python ≥3.15、FastAPI `0.143.3`、SQLAlchemy async + asyncpg、Alembic（迁移已到 `0063`）、Pydantic v2、Redis、boto3/MinIO、Celery 任务投递、Jinja2 + bleach、structlog、OpenTelemetry、Prometheus。
- **怎么实现**：`app/main.py` 创建应用、统一错误信封、中间件和 lifespan；`app/api/v1/router.py` 汇总 60+ 个模块化 router（检索、基因/变异/突变体、BLAST、分析、内容、统计、Admin 等），没有占位路由。业务逻辑在 `app/services/`，ORM 在 `app/models/`，schema 在 `app/schemas/`。`app/core/features.py` 把能力开关作为 server-owned 原子配置，`system_settings` 中 `feature.<key>` 覆盖并写审计。发布/回滚、JWT/RBAC、outbox、release context、双站隔离、20 项导出查询过滤（G09）与远端 `supports_rollback` 声明（G04）也在这里收口。
- **状态**：核心能力已实现并接线；OpenAPI 是客户端生成的唯一契约。
- **未完成/边界**：`imports.blast_db` 与 `imports.seed_data` 写入器已实现并带单元测试，开关仍默认 OFF 等待验收；`seed_inventory` 通过迁移 `0063` 补齐 `(mutant_line_id, seed_lot)` 唯一键约束。不新增第二权威存储。
- **证据**：[A] `apps/api/app/main.py`、`apps/api/app/api/v1/router.py`、`apps/api/app/core/features.py`、`apps/api/migrations/versions/0063_seed_inventory_mutant_lot_unique.py`、`apps/api/app/schemas/{publication,export_query,variant}.py`。

### `apps/worker` — Celery 任务与后台写入

- **技术栈**：Python ≥3.15、Celery + Redis、SQLAlchemy Core + psycopg2、boto3、BioPython、pysam/cyvcf2/polars/pyarrow、scanpy/anndata、Jinja2/bleach、Prometheus。`jobs-py` 提供共享任务名与队列常量。
- **怎么实现**：`src/soymutdb_worker/main.py` 注册 18 个任务模块和 ingest/export/stats/cleanup/blast/analyses/default 队列，beat 负责统计、保留期、导出清理、BLAST 索引健康等周期任务。`tasks/ingest.py` + `tasks/data_adapters.py`（含 `BlastDbAdapter` / `SeedDataAdapter`）+ `tasks/annotation_writers.py` 负责导入；`tasks/blast*.py` 负责比对与索引；`tasks/export.py`（含 20 项参数化 SQL 过滤）、`tasks/gwas.py`、`tasks/analyses/*`、`tasks/comparative.py` 负责科研作业；`publication/*` 是 local / GitHub Pages / Cloudflare Pages 三适配器；`wecom/*` 是策略 + outbox + CLI 边界。
- **状态**：导入、导出、BLAST、分析、统计、静态发布与通知已实现；`move from ClickHouse to PostgreSQL` 的原生回填/保留期任务存在，但 ClickHouse 仍只在 legacy lane。
- **未完成/边界**：`blast_db` 与 `seed_data` 写入器已闭合，开关仍默认 OFF 等待真实 BLAST/种子验收；WeCom 的真实投递、入站回调验签/解密、带 ACL 的文档检索未实现；GitHub/Cloudflare 发布目标明确拒绝回滚而不是伪装成功；`tasks/clickhouse_engine.py` 是历史协议端口，个别 protocol 方法故意 `raise NotImplementedError`。
- **证据**：[A] `apps/worker/src/soymutdb_worker/main.py`、`tasks/annotation_writers.py`、`tasks/data_adapters.py`、`tasks/export.py`、`publication/{local,github_pages,cloudflare_pages}.py`、`wecom/README.md`。

### `apps/web` — 公共门户（external/internal 双站 SSG）

- **技术栈**：React 19、Umi Max 4/webpack、TanStack Router + Query、Ant Design 6 + ProComponents、i18next/react-i18next、zod、DOMPurify、Service Worker、Vitest；SSG 由 `scripts/build-sites.ts` / 静态路由生成器驱动。
- **怎么实现**：`src/routes/` 是 file-based 路由入口，核心交互路由（`search`、`variants`、`mutants`、`downloads`、`blast`）已迁移到严格 MVU 分层 `src/features/<feature>/{model.ts,update.ts,view.tsx,effects.ts,index.ts}`，由 `scripts/check_mvu_architecture.py` 与 ESLint `no-restricted-imports` 强制保障前后/UI/副作用隔离；`src/router/routes.ts` 同时给 SPA 和静态路由生成器提供纯数据元数据。`src/lib/` 集中 release/site-variant/assembly 作用域、查询键、会话、CSP/URL 安全、分析、静态内容与运行时 i18n。`ExportQueryCard` 已接入全部 20 项导出查询过滤条件。external/internal 分开构建，缓存键包含站点变体、release、assembly、query、filters。
- **状态**：数据库优先门户已实现；预渲染路由数按现行证据为 32（indexable 25）。`/analyses` 已按“数据库不是分析平台”整体移除。
- **未完成/边界**：primer 设计是前端启发式，无 Primer3 后端且需湿实验验证；联邦搜索已彻底下线，不是待补功能；demo 数据仅在 `?demo=true` 且明确标注时用于图表。
- **证据**：[A] `apps/web/src/router/routes.ts`、`src/features/{search,variants,mutants,downloads,blast}/`、`src/components/export-query-card.tsx`、`src/lib/export-query-filters.ts`、`src/routes/search/primer.tsx`、`docs/architecture/mvu-frontend-backend-isolation.md`。

### `apps/admin` — Web-only 管理控制台

- **技术栈**：React 19、Umi Max 4、TanStack Router + Query、Ant Design 6 + ProComponents、TipTap 富文本、dnd-kit、mammoth/docx 导入、i18next、Vitest。
- **怎么实现**：`src/App.tsx` 手写懒加载路由树，JWT 登录与 `InstanceContextProvider` 区分本地/远程实例；`static-publications`、`features`、`imports` 已迁移至严格 MVU 分层 `src/features/<feature>/{model.ts,update.ts,view.tsx,effects.ts,index.ts}`，其中 `static-publications` 读取 `supports_rollback` 禁用不支持回滚的远端目标操作并保留工具提示。页面覆盖 dashboard、Import Studio、数据视图、Release、静态发布、内容/新闻/媒体、设置、治理、审计、特性开关等。UI 统一从 `@soymutdb/ui-react` 和 `@/lib/antd` 门面取组件，避免散落裸 antd。
- **状态**：主要 CRUD 与发布闭环已实现；设置页、导入向导、三大 MVU 特性模块与六大治理模块已拆分。
- **未完成/边界**：Page Builder/Widget 与 resource catalog 是退役路由，仅保留说明页，不执行写入；`/site-control` 与旧 `/imports` 保留直达但不再作为推荐导航；远程管理能力需要实例连接器授权，不能靠隐藏 UI 冒充权限。
- **证据**：[A] `apps/admin/src/App.tsx`、`src/features/{static-publications,features,imports}/`、`src/routes/legacy-unavailable.tsx`、`src/lib/capability-state.ts`、`src/lib/instance-connector.ts`。

### `apps/jbrowse` — 基因组浏览器壳

- **技术栈**：React + Umi Max 4、`@jbrowse/react-linear-genome-view`、Ant Design 6 + ProComponents、TanStack Query、mobx、共享 i18n/主题/bridge。
- **技术边界**：静态托管在 `/soymutdb-jbrowse/`，部署上属于 `jbrowse` profile；不写数据库，数据从 API 读取；通过 `bridge.ts` 与门户互传定位/装配信息，深链携带 release + assembly。
- **状态**：已实现轨道渲染、基因搜索、assembly 选择、深链和 postMessage 桥接；UI 中的 loading/error placeholder 是运行时状态，不是未实现功能。
- **未完成/边界**：core-only 部署可通过构建开关隐藏；不是权威数据面，也没有新增数据源语义。
- **证据**：[A] `apps/jbrowse/src/App.tsx`、`src/bridge.ts`、`src/deep-link.ts`、`src/config.ts`、`scripts/build-artifact.ts`；[B] `README.md` 核心功能部署节、`docs/ops/core-only-deployment.md`。

### `apps/mcp-server` — MCP 工具服务

- **技术栈**：Python ≥3.15、FastMCP 3.4.x（Streamable HTTP）、httpx、Redis 固定窗口限流、uvicorn、OpenTelemetry。
- **怎么实现**：`src/mcp_server/server.py` 注册 18 个工具（基因/变异/突变体/新闻/统计/序列/BLAST 等）；`manifest.py` 声明工具类型（public read / researcher write）与端点；所有数据访问通过 httpx 调内部 REST API，不直连数据库。写工具需要 bearer token。
- **状态**：工具与限流已实现；manifest 与 API 清单有 parity 约束。
- **未完成/边界**：`pyproject.toml` 的 “tool stubs” 描述已过时——当前 handler 是真实 REST 调用；MCP 不新增权威数据、不做 Admin 授权。
- **证据**：[A] `apps/mcp-server/src/mcp_server/server.py`、`manifest.py`、`ratelimit.py`、`pyproject.toml`；[B] `docs/dev/mcp-openapi-parity.md`、`docs/dev/mcp-manifest-reconcile.md`。

### `apps/gateway-go` — staged Go serving layer

- **技术栈**：Go 1.27、pgx/v5、 vendored `lib/pq`/pgx 相关依赖、离线构建（`GOFLAGS=-mod=vendor GOPROXY=off`, `CGO_ENABLED=0`）、alpine 镜像。
- **怎么实现**：`cmd/gateway` 单二进制里有两个阶段：`internal/httpapi` 提供静态 Admin 制品、`/api/*` 反代、压缩、限流、readiness 与 `/api/v1/search` 公开只读搜索（Stage 3）；`internal/readmodel` 用只读 PostgreSQL 连接直接回答公开 GET（homepage stats、assembly/chromosome、active release、news/publications/pages/downloads、track categories 与跨语言 cursor parity 公开搜索）。发布指针必须 join `releases.status='published'`，失败返回 503 而不是空数组。
- **状态**：stage 1/2/3 与 Stage 3 公开搜索已实现，`go test -v ./...` 129 passed in 9 packages，opt-in `gateway` profile；核心路径仍是 nginx + Python API。
- **未完成/边界**：CI 镜像里没有 Go，因此没有 CI Go 门禁；线上启用仍以真实库与发布演练为准。
- **证据**：[A] `apps/gateway-go/internal/{httpapi,readmodel,stats,apiproxy}/*.go`、`apps/gateway-go/internal/readmodel/{cursor,search}.go`、`cmd/gateway/main.go`。

### `apps/docs` — 组件文档站

- **技术栈**：dumi、React、Ant Design 6 + ProComponents、`@soymutdb/charts`、`@soymutdb/ui-react`、`@soymutdb/genome-view`。
- **怎么实现**：`docs/*.md` 提供指南、设计 token、动效、ChartCanvas、GenomeView、Provider 等组件示例；不是生产数据路径。
- **状态**：文档站可用；knip 对 Markdown 代码围栏中的依赖有已知例外配置。
- **未完成/边界**：不承载权威 API/数据契约；历史设计稿的旧结论不能从文档站反推为现状。
- **证据**：[A] `apps/docs/docs/*.md`、`apps/docs/package.json`；[B] `docs/dev/project-status.md` §2026-11-10 关于 dumi/knip 的处理。

## 二、共享包（`packages/`）

### `packages/api-client` — 类型化 API 客户端

- **技术栈**：TypeScript/fetch；`src/generated/openapi.d.ts` 由 FastAPI OpenAPI 生成。
- **怎么实现**：`client.ts` 是纯 transport，`auth.ts` 负责 401 刷新、重试、退出事件和 CSRF；按领域导出 genes/variants/blast/search/admin-*/popgen 等模块函数。release ID、token、base URL 是进程级上下文。
- **状态**：已实现；`check:contract` 守卫生成一致性。
- **未完成/边界**：客户端不能自行解释业务状态；release/assembly/公开 ID 必须沿用 API 契约。
- **证据**：[A] `packages/api-client/src/index.ts`、`client.ts`、`auth.ts`、`generated/openapi.d.ts`；[B] `docs/dev/project-status.md`。

### `packages/bio-core` — Rust 生物计算核心（已接入）

- **技术栈**：Rust edition 2024、PyO3/maturin、bio 4.2.2、bio-seq、rust-lapper、noodles；wheel 安装到 API/worker 环境。
- **怎么实现**：单一 Rust kernel 暴露匹配、对齐、ORF、统计、翻译、k-mer、区间重叠和格式校验；内部 0-based half-open，公开坐标 1-based inclusive，转换只在 `coordinates.rs`。错误统一为 `BioCoreException((code, message))`，不把 panic/序列内容跨 FFI 传播。
- **状态**：已实现 NCBI 遗传密码表 `{1, 2, 4, 5, 11}` 与全 64 密码子查表，并有 Rust `cargo test` 42 passed 及参数/能力 parity 门禁；API 有 `bio_core_bridge` 与 `bio_python_engine` 双路径。
- **未完成/边界**：超出 `{1, 2, 4, 5, 11}` 的密码表仍明确拒绝 `UNKNOWN_GENETIC_CODE`；不做鉴权、release/assembly 解析、SQL 或对象存储。
- **证据**：[A] `packages/bio-core/README.md`、`src/translation.rs`、`src/*.rs`、`pyproject.toml`、`scripts/check_bio_core_capability_parity.py`。

### `packages/charts` — AntV G2 门面

- **技术栈**：TypeScript、React、`@antv/g2`。
- **怎么实现**：`ChartFigure`/`ChartCanvas` 负责容器、动画、主题和状态；`definitions.ts` 是允许的数据结构，`theme.ts`/`color.ts` 从 CSS 变量派生主题。对外不导出引擎类型。
- **状态**：已实现，供 web/admin 使用。
- **未完成/边界**：未发现 stub；图表定义只能通过门面扩展。
- **证据**：[A] `packages/charts/src/index.ts`、`ChartFigure.tsx`、`ChartCanvas.tsx`、`definitions.ts`。

### `packages/enrichment-core` — 实验性超几何 SF 核

- **技术栈**：Rust edition 2024、PyO3（可选 feature）、CLI、libm/serde_json；独立 Cargo lock 与 toolchain。
- **怎么实现**：常量空间的完整有限尾递推，整批先校验再计算；提供 `sf_batch`、标量包装和 stdin/stdout JSON CLI；有资源上限与 Python 信号取消。
- **状态**：实验候选，**未接入生产**；BH 仍在 Python，统计所有权未转移。
- **未完成/边界**：真实注释数据回放没有达到 ≥20% p95 改善；只验证过特定 Linux x86_64/CPython 3.14 ABI；无 streaming/NDJSON，log-gamma 抵消是已知数值限制。
- **证据**：[A] `packages/enrichment-core/README.md`、`Cargo.toml`、`src/lib.rs`；[B] `docs/aegis/plans/2026-10-05-blast-diamond-and-enrichment-rust.md`。

### `packages/genome-data` — 基因组文件/轨道数据适配

- **技术栈**：TypeScript、`@gmod/{bam,bbi,indexedfasta,tabix,trix,vcf}`、`generic-filehandle`。
- **怎么实现**：`factory.ts` 按轨道类型创建数据源；`readers/` 覆盖 alignment/feature/interval/quantitative/sequence/variant/trix；`file-provider.ts`、`cache.ts`、`location.ts`、`assembly.ts` 负责来源、缓存和 assembly 上下文。
- **状态**：已实现；有 Web Worker/浏览器文件读取相关测试。
- **未完成/边界**：只是读取适配层，不定义权威事实，不决定 release/visibility。
- **证据**：[A] `packages/genome-data/src/index.ts`、`factory.ts`、`readers/*.ts`。

### `packages/genome-view` — React/SVG 自研基因组视图

- **技术栈**：TypeScript/React、SVG、纯几何函数。
- **怎么实现**：`viewport.ts`/`ruler.ts`/`track-layout.ts`/`gene-structure.ts` 是可单测的布局与坐标函数；`svg-renderer.ts` 是预渲染与交互路径共用的纯函数；`registry.ts` + `components/` 提供 React 渲染器和默认轨道。
- **状态**：已实现并接入门户；旧 Vue 包已退役（根 `README.md` 的“旧 Vue 待清理”描述是本轮发现的文档漂移）。
- **未完成/边界**：`genome-view-model` 注释里提到“future Vue app”，当前产品没有 Vue 运行时，不要据此恢复 Vue 路线。
- **证据**：[A] `packages/genome-view/src/index.ts`、`svg-renderer.ts`、`components/GenomeView.tsx`；[B] `docs/dev/project-status.md` “自研基因组视图”条。

### `packages/genome-view-model` — 框架中立坐标模型

- **技术栈**：纯 TypeScript，零依赖。
- **怎么实现**：`GenomicInterval` 必须带 `assemblyKey`，坐标 1-based inclusive；跨 assembly 的重叠/包含直接抛 `AssemblyMismatchError`；提供 normalize、sort、clip、pack 等纯函数。
- **状态**：已实现；可用于任何 UI 框架，但目前主要作为契约 seam。
- **未完成/边界**：没有 Vue 消费者；不是存储层。
- **证据**：[A] `packages/genome-view-model/src/index.ts`、`viewport.ts`、`errors.ts`。

### `packages/i18n-core` — 中立 locale 目录

- **技术栈**：TypeScript + JSON，无框架依赖。
- **怎么实现**：`src/locales/{en,zh}/common.json` 是唯一字典；`detectLanguage`、`buildBaseI18nOptions`、`translateFallback` 提供通用能力。
- **状态**：已实现；有 locale key parity 与插值守卫。
- **未完成/边界**：自动翻译 provider 默认不注册，缺 key 时返回原文；不会因翻译服务不可用阻塞页面。
- **证据**：[A] `packages/i18n-core/src/index.ts`、`locales/`、`i18n-core.test.ts`。

### `packages/i18n` — React i18next 适配

- **技术栈**：i18next + react-i18next。
- **怎么实现**：复用 core 的 catalogs/options，只在 `initI18n` / `setLanguage` 增加 React 单例与 `<html lang>` 更新。
- **状态**：已实现，web/admin/jbrowse 共用。
- **未完成/边界**：未来 Vue 适配未实现；新增文案必须同时进入 en/zh。
- **证据**：[A] `packages/i18n/src/index.ts`。

### `packages/import-protocol` — 导入 manifest 状态机契约

- **技术栈**：Python ≥3.15，零运行时依赖。
- **怎么实现**：`manifest.py` 定义 `created → parsing → writing → verifying → published`，失败回 `created`；只有 `published` 对门户可见。`fingerprint.py` 提供逻辑导入指纹。
- **状态**：已实现，API 与 worker 共享。
- **未完成/边界**：模块 docstring 仍以 ClickHouse 语义解释“为什么需要 manifest”；当前权威存储是 PostgreSQL，该表述只作历史原因。
- **证据**：[A] `packages/import-protocol/src/soymutdb_import_protocol/{manifest,fingerprint}.py`；[B] `AGENTS.md` PostgreSQL 权威数据不变量。

### `packages/jobs-py` — API/worker 作业契约

- **技术栈**：Python ≥3.15、Pydantic v2。
- **怎么实现**：`contract.py` 定义任务名、队列、payload version 和 queue map；`schemas.py`、`blast_catalog*.py`、`module_schema.py`、`import_studio.py` 等定义共享 payload。API dispatcher 和 worker 都从这里导入，避免反向依赖 API 源码。
- **状态**：已实现。
- **未完成/边界**：新增任务必须同步更新常量、worker `task_routes` 与测试；未知 payload version 应拒绝而不是猜测。
- **证据**：[A] `packages/jobs-py/src/soymutdb_jobs/contract.py`、`__init__.py`；[B] `packages/jobs-py/tests/test_contract.py`。

### `packages/query-keys` — TanStack 缓存键契约

- **技术栈**：纯 TypeScript。
- **怎么实现**：中心化键树，生物读操作带 release、site variant、assembly、query、filters、pagination；联邦搜索下线后 `federated` 维度已移除。
- **状态**：已实现，并由 web 查询键守卫检查。
- **未完成/边界**：不能手写跨站点变体/跨 release 的共享键。
- **证据**：[A] `packages/query-keys/src/index.ts`；[B] `docs/dev/project-status.md` 关于联邦搜索下线的更正。

### `packages/shared` — 跨端工具与构建 seam

- **技术栈**：纯 TypeScript（部分构建期模块由 Node 调用）。
- **怎么实现**：`deployment.ts` 统一 deployment/site variant/analytics provider 解析；`mvu/`（`@soymutdb/shared/mvu`）提供纯 TypeScript MVU 核心原语（`Cmd`、`Sub`、`createMvuStore`、`createMvuTestHarness`）；`build/csp.ts` + `csp-hash.ts` 服务 Umi 配置与 CSP finalizer；另有 site navigation/footer、primer design、incremental SHA-256、analyses upload、genomics format 等工具。
- **状态**：已实现；native analytics 是默认，Cloudflare beacon 需显式 provider + token；MVU 核心保持框架中立（6 files, 66 tests passed）。
- **未完成/边界**：analytics 的 `cloudflare` provider 缺 token 会构建失败（刻意 fail-closed）；shared 不定义业务数据权威。
- **证据**：[A] `packages/shared/src/index.ts`、`packages/shared/src/mvu/index.ts`、`deployment.ts`、`build/csp.ts`。

### `packages/ui-react` — Ant Design 设计系统门面

- **技术栈**：React、Ant Design 6、ProComponents、TypeScript。
- **怎么实现**：单一入口重导出受支持的 antd/Pro 组件；`mvu/use-mvu.ts` 提供 React 19 `useMvu` hook 桥接 `@soymutdb/shared/mvu`（支持 StrictMode 重订阅清理与取消键）；`design-tokens.ts` 定义品牌 token；`createSoyMutdbTheme` / `SoyMutdbProvider` 处理明暗主题与对比度；`motion-policy.ts` 统一动效决策。
- **状态**：已实现（2 files, 18 tests passed），web/admin/jbrowse 三端通过门面消费。
- **未完成/边界**：绕过门面直接 import 引擎组件会破坏主题/可访问性守卫；不提供独立组件库发布流程。
- **证据**：[A] `packages/ui-react/src/index.tsx`、`packages/ui-react/src/mvu/use-mvu.ts`、`design-tokens.ts`、`motion-policy.ts`；[B] `apps/admin/src/regression/antd-facade-exports.test.ts`。

## 三、支撑层（非业务应用，但影响交付）

| 目录 | 实现方式与现状 | 未完成/边界 | 证据 |
| --- | --- | --- | --- |
| `scripts/` | CNB 主链路与 GitHub 镜像共用 `ci-job-steps.sh`；另有 OpenAPI/身份/assembly/artifact/CI 契约守卫、`smoke.sh`、`acceptance.sh`、镜像构建与发布脚本。 | 守卫必须沿 `job → 共享脚本 → guard` 判断接线，不能只看 workflow 文本。 | [A] `scripts/`；[B] `AGENTS.md` Delivery Pipeline |
| `e2e/` | Playwright 多配置覆盖 public/internal/admin/entity-detail/jbrowse/primer/visual/subpath 与 artifact freshness。 | 前置条件缺失应 `SKIPPED`，不能计为通过。 | [A] `e2e/playwright-*.config.ts`、`scripts/verify-artifact-e2e.sh` |
| `infra/` | nginx 反代与静态策略、Dockerfile、监控、历史 ClickHouse 配置。 | ClickHouse 只在 `docker-compose.legacy-clickhouse.yml` / `legacy-migration` profile；默认拓扑无 clickhouse 服务。 | [A] `infra/docker/*`、`infra/nginx/*`；[B] `AGENTS.md` |
| `deploy/` | Linux/conda/Windows 安装、升级、备份/恢复、蓝绿、Cloudflare tunnel、健康检查。 | 生产发布需要 digest、JWT/CORS/凭据等环境配置；历史路径 `cloudflare.md`、`no-docker-data-layer.md` 非主路径。 | [A] `deploy/`；[B] `README.md` Deployment |
| `tests/`, `tools/` | 负载/冒烟脚本、A0 证据工具、确定性代码评审。 | 不是产品功能；输出为契约证据。 | [A] `tests/load/*`、`tools/a0/*`、`tools/code-review/*` |

## 四、明确退役而非“待实现”

- Tauri 桌面壳与 Rust 热路径 `core-rs` 已清理；当前只有 Web-only Admin。
- `/analyses` 公共页面已移除：本项目是数据库，不是分析平台。
- Page Builder / Widget 编辑 UI 按 ADR-0009 退役；服务端 PageDefinition 与迁移仍在。
- 联邦搜索（NCBI/UniProt 等作为搜索源）已下线；外部适配器线索只作历史，不是待恢复项。
- Vue 运行时、Vue genome-view 包和 `ui-vue` 已退役；不要再按旧设计文档恢复。
