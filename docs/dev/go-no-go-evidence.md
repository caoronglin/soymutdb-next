# §10 Go/No-Go 证据链（分层验收矩阵）

> 状态：**No-Go（当前）**。本文按规范 §10 记录每条交付门禁的可复现取证；
> 任何一项未取证则维持 No-Go。BLOCKED 项必须列出原因与解锁人。
> 生成分支：`pr/08-e2e`；取证环境：本机 Node 26.13.1 / pnpm 12.11.2 /
> Python 3.15（`apps/api/.venv`）/ Go 1.27.4；一次性 PostgreSQL 18.7
> （`scripts/with-postgres-service.sh`，`soymutdb-pg-test`）。

## 1. 分层验收矩阵

| 层 | 门禁项 | 证据（命令 → 结果） | 状态 |
| --- | --- | --- | --- |
| Phase 0a | 工具链 pin | `python3 scripts/check-toolchain-pins.py` → OK（Node 26.13.1 / nginx 1.30.7 / PostgreSQL 18.7 / Go 1.27.4） | PASS |
| Phase 0a | 生产 compose 镜像全部 @sha256 | `scripts/check-toolchain-pins.py` digest 门禁 → **22/25** | BLOCKED（3 项见 §2-B1） |
| Phase 0b | 7 项文档漂移纠偏 | 逐条 file:line 证据 + `routes.test.ts` 3 断言 + static-routes 18/18 | PASS |
| Phase 0c | 13 项 P0 清零 | 13/13 修复，各带回归测试；API 3092 passed / 32 skipped / 0 failed | PASS |
| Phase 1a | P1 后端/Worker/网关 | `verify-backend-tests.sh` 0 failed；worker 869 passed / 48 skipped / 0 failed | PASS |
| Phase 1b | Go 1.27.4 + pgx/v5 | `gofmt` / `go vet` / `go build` / 8 包测试全绿（`GOFLAGS=-mod=vendor GOPROXY=off`） | PASS |
| Phase 1b | uv.lock 漂移 | api/mcp 升 `dnspython 2.9.2`、`opentelemetry-api 1.45.2`；worker 清理 LGPL `psycopg` | PASS |
| Phase 1b | 豁免零过期 | `security/advisory-acceptances.json` → `acceptances: []`（无豁免即无过期；nth-check 见 §2-B2） | PASS（带 BLOCKED 项） |
| Phase 1b | pnpm audit 0 未豁免高危 | `nth-check@1.0.2` GHSA-rp65-9cf3-cjxr 待签批 | BLOCKED（§2-B2） |
| Phase 2 | 每页 1 h1、无嵌套 main | 39 条门户真实路由 Chromium 探针 `bad=0`（含 18 处嵌套 main 修复 + `/mutants/:publicId` 早退补 h1） | PASS |
| Phase 2 | visible i18n / interpolation 0 | `check_visible_i18n_react.mjs` → 0 finding；`check_i18n_interpolation.py` → 0 finding；`test_locale_language_purity.py` → 5 passed（本轮修复 6 处命中：`Enter`/`Ctrl K` 键名入白名单、BootSkeleton `Loading` 走 `common.loading`、`copyFailed` 双语键补齐、`w-full` Tailwind 令牌入白名单） | PASS |
| Phase 2 | 390px 无横向溢出 | `visual-layout.spec.ts`（mobile 390×844）+ `accessibility.spec.ts` 双宽度 12 passed | PASS |
| Phase 2 | AntD 主 chunk ≤320KB gzip | 214,775 B gzip | PASS |
| Phase 2 | 科研工作流 E2E | 15 passed | PASS |
| Phase 2 | axe-core 0 Critical/Serious | 需安装 `@axe-core/playwright`，工作区供应链策略拒绝（exit 2 无变更）；本地依赖树确认无 axe-core | BLOCKED（§2-B3） |
| Phase 3 | 后台写接口越权矩阵 | `test_admin_write_authorization_matrix.py`（派生守卫集）1 passed；API `-k admin` 257 passed / 2 skipped；admin 274 tests | PASS |
| Phase 3 | Release 生命周期闭环（真实 PG） | `test_release_lifecycle_postgres.py` → 3 passed（草稿→校验→就绪→发布→回滚；public_id 缺失时发布拒绝且指针/审计/outbox 不动；回滚后终态） | PASS |
| Phase 3 | 审计台账覆盖写接口 | `check_admin_audit_coverage.py` 发现 59 条后台写接口；台账刻意留空（不接 CI） | BLOCKED（§2-B4） |
| Phase 4 | MCP 表面（tools/resources/prompts） | 7 tools / 4 resources / 3 prompts；`check_mcp_manifest_reconcile.py` OK（12 tests） | PARTIAL（18 tools 见 §2-B5） |
| Phase 4 | 契约族 | `scripts/test_mcp_openapi_parity.py` + reconcile 自测 46 passed；`check_mcp_release_binding.py` OK | PASS |
| Phase 4 | fail-closed 三项 | 路径穿越 / 跨 token 越权 / 超 200 基因：`test_argument_fail_closed.py` 5 passed | PASS |
| Phase 4 | 压测：按 token_id 独立限流 | `g3-mcp-stress.sh`（真实 API + Redis）→ 5/5 PASS；双凭据探针：读凭据打满（70/70 拒）时写凭据照常服务（31ms），拒答 p50 5ms / max 7ms 无事件循环阻塞；mcp-server suite 89 passed | PASS |
| Final | 备份恢复契约 | `test_backup_restore_contracts.py` + `test_native_backup_runtime.py` → 83 passed | PASS |
| Final | 双站制品零泄漏 | `verify-site-variant-artifacts.sh` → external 无受保护值 / internal noindex / 快照隔离 OK | PASS |
| Final | 字体子集覆盖 | `test_portal_font_subset.py` → 5 passed（charset 6895，本轮含 `复制失败` 4 码点重生成；源字体自 git 283c7d26 恢复至 `.cache/font-subset-sources/`） | PASS |
| Final | 豁免清单零过期 | 同 Phase 1b：清单为空 | PASS |
| Final | seed --write 演练 | `--write` 按设计 fail-closed（route-b §11：写库适配器需授权实现）；且本机无真实大豆 VCF（`--check` 亦要求 ≥1 真实变异行，`mu-infor` 无 REF/ALT 不可伪造） | BLOCKED（§2-B6） |
| Final | contracts 层全绿 | `smoke.sh --profile contracts` → **SMOKE PASS：failed 0 / skipped 0**（1342 用例，含本轮修复的 5 处 i18n/字体失败） | PASS |

## 2. BLOCKED 清单（谁解锁、需要什么）

**B1 · 边缘镜像 digest（3/25）** — `quay.io/minio/minio`×2 返回 401（已试 ghcr
镜像、多源、platform 变体）；`oliver006/redis-exporter:v1.60.0` denied。
解锁：提供 quay 凭据，或由责任人书面接受「tag + 理由」并记入本表。

**B2 · `nth-check` GHSA-rp65-9cf3-cjxr** —
`nth-check@1.0.2 ← css-select@2.1.0 ← svgo-browser@1.3.8`；实测强推 v2 崩
css-select 2.x，css-select 4 API 不兼容，svgo-browser 无更新版本。
解锁：责任人在 `security/advisory-acceptances.json` 签批带 reachability 论证
的接受项（含到期日），或给出替换 svgo-browser 的方向。

**B3 · axe-core 门禁** — 安装 `@axe-core/playwright` 被工作区供应链策略拒绝
（exit 2、无变更发生）。解锁：责任人批准安装。替代验证（39 路由探针、
对比度 canvas 实测、12 项 accessibility.spec）已在记录中但按契约不可替代。

**B4 · 后台审计台账（59 条）** — 台账刻意留空：同一扫描自动填满即自证，
必须人工定性。解锁：责任人给出分类口径后逐条定性，再接 CI 与消融。

**B5 · MCP 11 个新工具** — 工具面是 API 表面决策，不发明。
解锁：责任人给出 11 个工具清单（resources/prompts 已按「忠实派生现有只读
API」边界交付 4/3）。

**B6 · seed --write 演练** — 两层：① `--write` 写库适配器按设计 fail-closed，
需按 route-b §11 冻结数据源并授权后实现；② 本机无真实大豆 VCF，无法在不
伪造数据的前提下跑通 `--check` 全链路（FASTA/GFF3 已实 parse，
`mu-infor` TSV 无 REF/ALT）。解锁：责任人对 ① 授权实现；② 提供真实 VCF。

## 3. contracts 层追记

`bash scripts/smoke.sh --profile contracts`（venv `apps/api/.venv` 前置 PATH）：

```
passed:  1 [contracts]
failed:  0
skipped:  0
SMOKE PASS
```

此前同层在 HEAD 暴露 5 处真失败（1342 用例中），全部在本轮修复并随
`fix(i18n)` 提交：EXTRA_RESOURCES 注释移出纯对象块、`common.copyFailed`
双语键补齐、BootSkeleton 走 `common.loading`、`Enter`/`Ctrl K`/`w-full`
白名单、字体子集 6895 字符集重生成。修复后复跑整层全绿。

## 4. 复现说明

- 所有 pytest 计数出自 `apps/api/.venv`（Python 3.15）+ `PYTHONPATH=src`。
- 真实 PG 用例：`bash scripts/with-postgres-service.sh --print-exports` →
  导出后设 `SOYMUTDB_PG_MIGRATION_TEST_DATABASE_URL=$SOYMUTDB_TEST_DATABASE_URL`。
- G3 压测：MCP server 连本地 API `:18010` + Docker 内网 Redis
  （`SOYMUTDB_MCP_REDIS_URL`），双凭据（read/write 分离）模式。
- 字体重生成需 `fonttools` + `brotli`（`pip install --user`），源字体恢复见
  `docs/dev/font-subsetting.md` 与 git `283c7d26`。
