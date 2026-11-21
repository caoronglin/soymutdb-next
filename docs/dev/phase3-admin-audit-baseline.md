# Phase 3 基线：后台写接口的审计覆盖

工具：`scripts/check_admin_audit_coverage.py`（本次新增，**尚未接入 CI**）。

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

当前结果：**9/59** 有静态证据，50 条需要人工定性。

**9 只是下界**：服务层审计通过不同的调用链、包装函数或仓储层发生时，
静态扫描看不到。真实覆盖率必须由人工逐条确认，不能直接引用这个数字。

## 待人工定性的 50 条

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
