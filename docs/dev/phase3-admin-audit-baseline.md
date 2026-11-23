# Phase 3 基线：后台写接口的审计覆盖

工具：`scripts/check_admin_audit_coverage.py`（已接入 contracts CI，并钉入
`check_contracts_registry_collection.py` 的 guard/suite 清单）。本文保留发现
阶段的原始口径与历史计数；当前计数见 `docs/dev/go-no-go-evidence.md`。

## 先说结论里最容易搞错的一件事

我最初按「处理器体内是否出现 `AuditLog`」统计，得到 **2/59**，并据此写下
「57 条写接口没有审计」——**这个结论是错的**，已在同一批次内自我更正。

反例：`release_service.validate_release(db, release_id=..., actor_id=...)` 在
`apps/api/app/services/release_service.py:60` 就构造了 `AuditLog(user_id=actor_id, ...)`。
审计**存在**，只是写在服务层、在调用方的事务里。处理器体内看不到它。

所以任何「体内没有 `AuditLog` 就是没审计」的判据都会严重低估覆盖率。

## 现在的度量口径（以及它为什么只是下界）

门禁把以下三种情形都算作「有证据」：

1. 处理器体内构造 `AuditLog(...)`；
2. 处理器调用了某个函数，而该函数（在 `apps/api/app/**/*.py` 范围内）体内构造了 `AuditLog(...)`；
3. 处理器体内出现其他已知审计符号。

发现阶段结果：**9/59** 有静态证据，50 条需要人工定性。复审后 19 条原
「已知缺口」写接口已补真实 `log_action`，当前门禁为 70 写路由 / 27 audited /
23 exempted-with-reason，且台账禁止 known-gap。

**9 只是下界**：服务层审计通过不同的调用链、包装函数或仓储层发生时，
静态扫描看不到。真实覆盖率必须由人工逐条确认，不能直接引用这个数字。

## 待人工定性的 50 条（历史发现阶段记录）

| 路由（文件 / 方法 / 路径） |
| --- |
| admin_content.py |
| admin_content.py |
| admin_content.py |
| admin_content.py |
| admin_content.py |
| admin_content.py |
| admin_content.py |
| admin_data_views.py |
| admin_data_views.py |
| admin_data_views.py |
| admin_imports.py |
| admin_imports.py |
| admin_imports.py |
| admin_imports.py |
| admin_media.py |
| admin_media.py |
| admin_modules.py |
| admin_news.py |
| admin_news.py |
| admin_news.py |
| admin_news.py |
| admin_news.py |
| admin_news.py |
| admin_news.py |
| admin_page_builder.py |
| admin_page_builder.py |
| admin_page_builder.py |
| admin_page_builder.py |
| admin_page_builder.py |
| admin_page_builder.py |
| admin_page_builder.py |
| admin_page_builder.py |
| admin_page_builder.py |
| admin_plugins.py |
| admin_publications.py |
| admin_publications.py |
| admin_publications.py |
| admin_settings.py |
| admin_settings.py |
| admin_settings.py |
| admin_settings.py |
| admin_settings.py |
| admin_static.py |
| admin_table_views.py |
| admin_table_views.py |
| admin_table_views.py |
| admin_table_views.py |
| admin_table_views.py |
| admin_uploads.py |
| admin_uploads.py |

每一条要落到三个结论之一：
- **体内审计**：补 `AuditLog(...)`；
- **委派审计**：把服务层里写审计的函数名记进台账 `AUDITED`；
- **确实无需审计**：写进 `EXEMPT` 并给出理由（presign/complete 之类的中间步属此类）。

## 为什么台账现在还是空的，也不接 CI

用一个扫描结果自动填满台账，校验就变成自证——门永远绿，缺口永远看不见。
`declares_audit` 的 docstring 写得很清楚：它是 **metadata-only**，只声明意图，
行仍要由 route/service 写。所以「有声明」不能当作「有痕迹」。

接入 CI 的时机：50 条全部有归属之后，并补一条消融测试（删掉一条台账必须变红）。

## 下一步

1. 逐条定性上面 50 条。
2. 台账填满后接 CI。
3. 反向检查已经生效：新加的写接口无法不被发现。

## 另一项：Release 生命周期闭环的覆盖现状

契约要求「Release 创建→校验→发布→回滚 E2E 闭环」。实测现状：

| 环节 | 现有覆盖 |
| --- | --- |
| 创建 | `admin.py::POST /releases` 处理器（服务层无 `create_release`） |
| 校验 | `test_release_service.py::test_validate_release_*`（2 项） |
| 就绪 | `test_ready_requires_jbrowse_blast_download_api_smoke`（真实 `db_session`） |
| 发布 | `test_publish_changes_pointer_and_audit_atomically`（fake DB） |
| 回滚 | `test_rollback_requires_reason_and_restores_previous_pointer`（fake DB） |

**每一步都有测试，但没有一条测试把四步串起来跑**。这是真实缺口，不是口径问题。

为什么没有直接补一个：在 fake DB 上把四步串起来，测到的是那个替身的状态机，
而不是 PostgreSQL 里的真实事务、指针更新与审计原子性——那正是这类闭环要证明的东西。
有意义的一条闭环必须在真实库上建 Release + Assembly + 数据集（含 ready 状态）+
活跃指针，成本高于本例的收益，且与 `test_ready_*` 的既有夹具重叠。

**下一步**：在真实 `db_session` 上建一条闭环测试，断言
「发布后公开 API 看到新版本 → 回滚后指针与可见数据都回到旧版本」，
而不只是断言服务函数的返回值。这条测试应放进 phase3 的验收清单。

## 「admin 测试全绿」实测

```
apps/admin  pnpm vitest run        40 files / 274 tests  passed
apps/api    pytest -k admin        257 passed, 2 skipped
```

两条都是 0 failed。该读数是 2026-11-21 的**历史基线**，不是当前模块清单。
2026-11-24 复审后，IAM / 种子审批 / 队列与 BLAST 运维 / 实体治理 / Token /
系统存储六个模块已由 `4b6a8b9c` 落地（API routes / schema / service /
migration / client / admin 页面 / RBAC），并由
`apps/api/tests/test_admin_governance_modules.py`（真实 PG）覆盖；当前口径
见 `docs/dev/go-no-go-evidence.md`。
