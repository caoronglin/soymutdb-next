# §10 Go/No-Go 证据链（分层验收矩阵）

> 状态：**Go（2026-11-23 复评）**。本文按规范 §10 记录每条交付门禁的可复现取证。
> 原 No-Go 的六项 BLOCKED（§2-B1~B6）已逐条解锁，解锁证据保留在 §2；
> 已知边界与设计性 fail-closed 项如实列在 §5，不计为阻断。
> 生成分支：`pr/08-e2e`；取证环境：本机 Node 26.13.1 / pnpm 12.11.2 /
> Python 3.15（`apps/api/.venv`，注意以绝对路径引用 venv 并带 `--all-extras`）/ Go 1.27.4；
> 一次性 PostgreSQL 18.7（`scripts/with-postgres-service.sh`，`soymutdb-pg-test`）。

## 1. 分层验收矩阵

| 层 | 门禁项 | 证据（命令 → 结果） | 状态 |
| --- | --- | --- | --- |
| Phase 0a | 工具链 pin | `python3 scripts/check-toolchain-pins.py` → OK（Node 26.13.1 / pnpm 12.11.2 / nginx 1.30.7 / PostgreSQL 18.7 / Go 1.27.4 / uv 0.13.1） | PASS |
| Phase 0a | 生产 compose 镜像 @sha256（含例外治理） | digest 门禁 22/22 + 3 个运营签批 tag 例外（`TAG_PIN_EXCEPTIONS`：minio×2 quay 401、redis-exporter denied；每项含 rationale/accepted_by/review_before=2027-02-18；stale/缺字段/新增 tag-only 均 FAIL） | PASS（例外到期前） |
| Phase 0b | 7 项文档漂移纠偏 | 逐条 file:line 证据 + `routes.test.ts` 3 断言 + static-routes 18/18 | PASS |
| Phase 0c | 13 项 P0 清零 | 13/13 修复，各带回归测试；API 3092 passed / 32 skipped / 0 failed | PASS |
| Phase 1a | P1 后端/Worker/网关 | `verify-backend-tests.sh` 0 failed；worker 869 passed / 48 skipped / 0 failed | PASS |
| Phase 1b | Go 1.27.4 + pgx/v5 | 复跑 `gofmt` / `go vet` / `go build` / 8 包测试全绿（`GOFLAGS=-mod=vendor GOPROXY=off`，2026-11-23 fresh 读数） | PASS |
| Phase 1b | uv.lock 漂移 | api/worker/mcp `uv sync --frozen --all-extras` OK ×3（2026-11-23 fresh 读数） | PASS |
| Phase 1b | 供应链豁免零过期 | `nth-check@1.0.2` GHSA-rp65-9cf3-cjxr 签批接受项（ecosystem=npm、reachability 论证、到期 2027-02-18，`security/advisory-acceptances.json`）；pip-audit ×3 passed | PASS（到期前） |
| Phase 2 | 每页 1 h1、无嵌套 main | 39 条门户真实路由 Chromium 探针 `bad=0`；重构后的 `/login` 双宽度复探 `h1=1 / main=1 无嵌套 / 0 JS 错误` | PASS |
| Phase 2 | visible i18n / interpolation 0 | `check_visible_i18n_react.mjs` → 0 finding；`check_i18n_interpolation.py` → 0 finding；`test_locale_language_purity.py` 5 passed | PASS |
| Phase 2 | 390px 无横向溢出 | `accessibility.spec.ts` 12 passed（全量套件内）+ `/login` 390px 复探无溢出 | PASS |
| Phase 2 | AntD 主 chunk ≤320KB gzip | `assets/ui.*.js` = 214,775 B gzip（登录页重构后复测不变） | PASS |
| Phase 2 | 科研工作流 E2E | public 全量套件 **199/199 passed（8.0m）**：含 axe 128、blast signed-in（回归出会话缺陷并修复为 `adoptSignIn`）、public-login、科研工作流 15、/browser 顶层无第二 header | PASS |
| Phase 2 | axe-core 0 Critical/Serious | `e2e/tests/axe-core.spec.ts` 32 路由 × 1440/390 × light/dark = **128/128 passed**，0 Critical / 0 Serious；artifact freshness guard 拒绝陈旧制品（方法学见 `phase2-portal-hf-evidence.md` 追记） | PASS |
| Phase 3 | 后台写接口越权矩阵 | `test_admin_write_authorization_matrix.py`（派生守卫集）passed；API `-k admin` 257 passed / 2 skipped；admin vitest **40 文件 / 274 tests**（2026-11-23 fresh 读数） | PASS |
| Phase 3 | Release 生命周期闭环（真实 PG） | `test_release_lifecycle_postgres.py` → 3 passed（本轮真实 PG 复跑通过） | PASS |
| Phase 3 | 审计台账覆盖写接口 | `check_admin_audit_coverage.py` → OK（70 写路由：27 audited / 23 exempted-with-reason；19 条原「已知缺口」已改为同事务 `log_action`，台账无 known-gap；消融自测 `test_admin_audit_coverage.py`（8 passed）接入 contracts 层） | PASS |
| Phase 4 | MCP 表面 | **18 tools / 4 resources / 3 prompts**；`check_mcp_manifest_reconcile.py` OK（3 声明一致，2026-11-23 fresh）；`check_mcp_release_binding.py` OK（18 tools，11 pinned） | PASS |
| Phase 4 | 契约族 | parity 族 46 passed；OpenAPI guard 家族 **12/12 OK** + `check_bio_core_openapi_fields` OK（families 路由序修复后重生成客户端并经 `repin_openapi_guard.py` 重钉 5 个顺序 digest，36 自测 OK） | PASS |
| Phase 4 | fail-closed 三项 | 路径穿越 / 跨 token 越权 / 超 200 基因：`test_argument_fail_closed.py` 5 passed | PASS |
| Phase 4 | 压测：按 token 独立限流 | `g3-mcp-stress.sh`（真实 API + Redis）→ 5/5 PASS；双凭据独立预算实测；拒答 p50 5ms / max 7ms；mcp-server suite 105 passed | PASS |
| Final | 备份恢复契约 | `test_backup_restore_contracts.py` + `test_native_backup_runtime.py` → 83 passed | PASS |
| Final | 双站制品零泄漏 | `verify-site-variant-artifacts.sh` → external 无受保护值 / internal noindex / 快照隔离 OK（2026-11-23 fresh） | PASS |
| Final | 字体子集覆盖 | `test_portal_font_subset.py` → 5 passed（charset 6895） | PASS |
| Final | seed --write | 真实 PostgreSQL 写库适配器 + in-repo 合成夹具演练：`bash scripts/verify-seed-write-rehearsal.sh` PASS，draft→validated→ready→published→rolled_back→restored；写入 genes/transcripts/exons/aliases/mutants/variants/provenance/release_data_sets，审计 2 条 outbox；夹具明示 SYNTHETIC TEST FIXTURE，不冒充权威数据 | PASS |
| Final | 契约注册表完备性 | `check_contracts_registry_collection.py` → OK（66 gating suites / 38 guard calls）；本轮接入的 admin-audit 门禁补钉 REQUIRED_GUARD_CALLS + PINNED_SUITES，消融 42 tests OK | PASS |
| Final | contracts 层全绿 | `bash scripts/smoke.sh --profile contracts`（`SOYMUTDB_SMOKE_PYTHON=<repo>/apps/api/.venv/bin/python3`）→ **SMOKE PASS：failed 0 / skipped 0**（终跑计数见 §6） | PASS |

## 2. 原六项 BLOCKED 的解锁记录

**B1 · 边缘镜像 digest（3/25）→ 解锁**。quay.io 匿名拉取 401 与
redis-exporter denied 无法取得 digest；运营方书面签批「tag + 理由 +
review_before」例外路径，`scripts/check-toolchain-pins.py` 落地
`TAG_PIN_EXCEPTIONS` 强校验：缺字段、过期、新增 tag-only、stale 例外
一律 FAIL；`toolchain pins OK` 全绿。到期复审：2027-02-18。

**B2 · nth-check GHSA-rp65-9cf3-cjxr → 解锁**。责任人签批
`security/advisory-acceptances.json` 接受项：`ecosystem: "npm"`、独立
reachability 论证（`nth-check@1.0.2 ← css-select@2.1.0 ←
svgo-browser@1.3.8`，仅构建期 SVG 压缩路径，非运行时可达）、到期
2027-02-18。pip 侧不静默抑制：pip-audit ×3 passed。

**B3 · axe-core 门禁 → 解锁**。运营方批准安装 `@axe-core/playwright`；
门禁扩为 128 用例（32 路由 × 双宽度 × light/dark）并实跑 **128/128 passed，
0 Critical / 0 Serious**。根因修复而非 disable：见 `phase2-portal-hf-evidence.md`
追记（亮/暗双主题 token、可访问名一致性、轮播 inert、/compare 徽标与
滚动区、/login 面板对比度）。唯一排除是 `/browser` 第三方 iframe，
范围钉在 `[data-testid="browser-iframe"]` 且对"iframe 缺席"状态如实断言；
双顶栏由 standalone 布局修复并有浏览器断言。

**B4 · 后台审计台账（59 条）→ 解锁并经复审加固**。运营方给出 rubric 后
人工定性；复审指出的 19 条「已知缺口：无审计行」已全部改为真实同事务
`log_action` 并转 AUDITED，台账不得再出现 known-gap；当前
`check_admin_audit_coverage.py` OK（70 写路由：27 audited / 23
.exempted-with-reason），8 项消融自测证明 gate 对 rotted claim 有信号。

**B5 · MCP 工具面 → 解锁**。11 个新只读 GET 薄投影交付
（`mutant_lines`、`mutant_by_public_id`、`gene_search`、
`global_search`、`search_suggest`、`variant_by_id`、`blast_databases`、
`downloads_list`、`news_detail`、`featured_news`、
`sequence_capabilities`），不发明 API；parity 抓出
`/api/v1/releases` 受 HTTPBearer 保护，替换为公开
`/api/v1/news/featured`。当前 18 tools / 4 resources / 3 prompts，
reconcile、release-binding、parity、fail-closed、限流压测全绿。

**B6 · seed --write 演练 → 已满足**。新增 PostgreSQL 权威表写库适配器
`apps/api/app/services/seed_release_writer.py`，CLI `--write` 接入真实数据库
而不写已退役 ClickHouse；in-repo 合成夹具 `apps/api/tests/fixtures/seed-rehearsal/`
明确标注 SYNTHETIC TEST FIXTURE，不冒充权威大豆数据。
`bash scripts/verify-seed-write-rehearsal.sh` 在一次性真实 PG 上驱动
`seed_release_data.py --write`，并断言写入计数、release status 与 active pointer：
draft→validated→ready→published→rolled_back/restored 全部通过。

## 3. contracts 层追记（2026-11-23 终跑）

```
profile: contracts
passed:  1 [contracts]
failed:  0
skipped:  0
SMOKE PASS
```

同一层在本轮暴露并修复的三处真失败（修复各自独立提交）：

1. `families/compare` 路由序 P0 修复后 OpenAPI 制品未再生成 →
   CONTRACT DEBT：重生成 `openapi.json` + 客户端（纯顺序旋转），
   5 个顺序 digest 经 `repin_openapi_guard.py --write` 重钉，
   11 guard OK + 36 自测 OK。
2. `downloads.convert.action` 内容键未注册（对比度轮引入的读取）→
   补注册 `settings_registry.py`：123 消费 / 123 注册，
   `test_admin_settings` + 消融 43 passed。
3. admin-audit 门禁接入 smoke.sh 但未钉注册表 →
   `check_contracts_registry_collection.py` FAIL：补钉
   REQUIRED_GUARD_CALLS + PINNED_SUITES（66 suites / 38 guard calls），
   消融 42 tests OK；并修正 smoke.sh 中错位到 visible-i18n 的注释。
4. 离线审计模式（4840f0e1）把 cargo 调用改写成 `${AUDIT_FLAGS}` /
   `${DENY_FLAGS}` 形态后，bio-core 消融测试的攻击植入替换了已不存在的
   字符串，植入退化为 no-op、门禁"应当变红"却保持绿 → 植入目标改为
   已提交字节（裸 cargo / 包装调用 / deny 策略覆盖 / 判定委派四项性质
   不变）。在 HEAD 复跑确认旧套件 1 failed / 33 passed，修复后 34 passed。
5. `families/compare` 重生成后 `test_openapi_snapshot_body_integrity`
   的两个制品 blob 漂移 → 按该 guard 的指引用 `git hash-object` 同时
   重钉两个 blob id（计数与 `_BODY_PAIR_DIGEST` 均未动，说明只是文档
   顺序旋转），`openapi-snapshot-bodies: OK (19 checks)`。

2026-11-23 读数：`1349 passed, 60 subtests passed in 493.32s (0:08:13)`；
提交 `a0e65a19` 后的终跑计数见 §6。

取证方法学注记：本机跑此层必须
`SOYMUTDB_SMOKE_PYTHON=<repo 绝对路径>/apps/api/.venv/bin/python3`
且 venv 以绝对路径引用；相对路径会破坏 venv 的 site-packages 解析，
`uv sync --frozen`（不带 `--all-extras`）会剥掉 dev extras 里的
pytest——这两点在本轮各造成过一次假失败，已复核定位。

## 4. 复现说明

- 所有 pytest 计数出自 `apps/api/.venv`（Python 3.15，绝对路径引用）。
- contracts 层：`SOYMUTDB_SMOKE_PYTHON=$PWD/apps/api/.venv/bin/python3
  bash scripts/smoke.sh --profile contracts`（变量名是
  `SOYMUTDB_SMOKE_PYTHON`；拼错会静默回落到系统 `python3`）。
- 真实 PG 用例：`bash scripts/with-postgres-service.sh --print-exports` →
  导出后设 `SOYMUTDB_PG_MIGRATION_TEST_DATABASE_URL=$SOYMUTDB_TEST_DATABASE_URL`。
- G3 压测：MCP server 连本地 API `:18010` + Docker 内网 Redis，
  双凭据（read/write 分离）模式。
- 字体重生成需 `fonttools` + `brotli`，源字体恢复见
  `docs/dev/font-subsetting.md` 与 git `283c7d26`。
- public 全量套件：`cd e2e && npx playwright test -c
  playwright-public.config.ts`（external 制品经
  `pnpm --filter @soymutdb/web build:sites` 重建）。

## 5. 已知边界（不阻断，带复审日期）

1. **生产种子数据源仍需运营方冻结**：rehearsal 使用的是明确标注的
   SYNTHETIC TEST FIXTURE，仅验证 `--write` 适配器与 release 生命周期；
   权威 Wm82v4.0 FASTA/GFF3/VCF 与 mutant_line 映射未随仓库冻结，生产
   `seed_release_data.py` 仍未种子源时 fail-closed，不伪造生物学事实。
2. **3 个 tag 例外与 nth-check 接受项**：`review_before=2027-02-18`
   到期复审；届时应取得 quay 凭据/替换镜像，以及 svgo-browser 的
   替代方向。
3. **`/browser` JBrowse iframe 内的发现属上游**：门禁排除范围钉在
   iframe 元素本身；上游 JBrowse 主题的对比度由上游治理。
4. **JBrowse iframe 内 UI** 属上游第三方；门户侧双顶栏已修复：`/browser`
   为 standalone 布局，静态制品断言顶层 `header=0`，部署 embed spec
   断言 iframe 自身 header 可见。iframe 内 axe 结果仍不纳入本仓库判据。
5. **离线供应链审计模式**：`SOYMUTDB_BIO_CORE_AUDIT_OFFLINE=1`
   为显式 opt-in，RustSec advisory DB 快照 HEAD
   `d1fe6ac3eba823a3515e849045f36dc34543885d` 随证据留档；联网环境
   应跑默认在线模式。


## 6. 2026-11-24 复审补充（审计二次返工）

独立审计发现五个实质缺口，均已由代码/门禁而非文字说明修复：

1. **后台六大模块**：新增 API routes / schema / service / migration /
   client / admin 页面 / RBAC guard / PG 集成测试，见提交 `4b6a8b9c`。
2. **B6 seed --write**：实现 PostgreSQL 写库适配器（PG 为权威存储，不写已退役
   ClickHouse），写入 assemblies/chromosomes/genes/transcripts/exons/aliases/
   mutant_lines/variant_facts/data_sets/provenance/release_data_sets，并在真实
   PostgreSQL 上演练 draft→validated→ready→published→rolled_back/restored；
   见提交 `8a7eaf11` 与 `bash scripts/verify-seed-write-rehearsal.sh` → PASS。
3. **axe 在 HEAD 不可复现**：暗色主题 token 修正 + 双配色 128 用例门禁 +
   artifact freshness guard；最新实跑 `axe-core` **128 passed（5.2m）**，
   0 Critical / 0 Serious。
4. **B4 自证式豁免**：19 条原「已知缺口」写接口改为真实 `log_action` 行，
   台账改为 AUDITED，消融自测断言不得再出现 known-gap；见提交 `dac6c11d`。
5. **陈旧文档**：`docs/dev/phase2-portal-hf-evidence.md` 的 axe/H1 状态更新为
   实测结果；`/browser` 改走 standalone 布局，单元测试 + 静态制品 +
   部署 embed spec 三层断言顶层不再出现第二个 header。

复核命令（均 0 退出码）：
`python3 scripts/check_admin_audit_coverage.py` → OK (70 writes, 27 audited,
23 exempted with reason)；`pytest scripts/test_admin_audit_coverage.py -q` →
8 passed；`python3 -m unittest discover -s scripts -p 'test_openapi_*.py' -q`
→ 36 OK；全部 `check_openapi_*` OK。

## 7. 2026-11-24 终态复跑（提交 a0e65a19）

以下读数均在提交 `a0e65a19` 的工作树上复跑，且不再并发重建 `dist`：

| 门禁 | 命令 | 结果 |
| --- | --- | --- |
| contracts 层 | `SOYMUTDB_SMOKE_PYTHON=$PWD/apps/api/.venv/bin/python3 bash scripts/smoke.sh --profile contracts` | **SMOKE PASS**；1351 passed / 60 subtests，failed 0 / skipped 0，525.22s；环境附属套件 10 passed |
| public E2E | `cd e2e && npx playwright test -c playwright-public.config.ts` | **199 passed（8.0m）**；含 axe 双配色 128、双宽度 route smoke 与 `/browser` 顶层 `header=0` 断言 |
| backend | `bash scripts/verify-backend-tests.sh` | API **3113 passed / 17 skipped**；worker **895 passed / 22 skipped**；`backend verification passed` |
| 前端单测 | `pnpm --filter @soymutdb/web exec vitest run` 与 admin vitest | web **99 文件 / 806 tests**；admin **40 文件 / 274 tests** |
| 质量门 | `pnpm lint && pnpm typecheck` | 13/13 Turbo tasks successful |
| Go 网关 | `gofmt` + `go vet` + `go build` + `go test`（vendor / GOPROXY=off / Go 1.27.4） | 全绿 |
| seed `--write` | `bash scripts/verify-seed-write-rehearsal.sh` | PASS：draft→validated→ready→published→rolled_back/restored；outbox_events=2 |
| 制品 | `verify-site-variant-artifacts.sh` + `verify-frontend-artifacts.sh` | 全绿 |
| MCP / 供应链 | MCP pytest 105 passed；`verify-bio-core-supply-chain.sh`（离线模式） | 全绿 |
| 其他静态门 | toolchain pins / admin audit / MCP reconcile+release binding / registry / OpenAPI guards | 全绿；admin audit 70 writes / 27 audited / 23 exempted-with-reason |

审计员指出的五个 objection 已分别由 §6 的代码/门禁修复和本节终态复跑闭环。遗留的
生产数据源冻结、第三方 iframe 内部 a11y、例外到期复审仍是**有日期的边界**，
不再冒充已完成，也不阻断本轮 Go 判定。
