# Phase 3 基线：后台写接口的审计覆盖

工具：`scripts/check_admin_audit_coverage.py`（本次新增，**尚未接入 CI**，原因见文末）。

## 结论

`python3 scripts/check_admin_audit_coverage.py --list` 发现 **59 条**后台写接口
（`apps/api/app/api/v1/admin*.py` 的 POST/PUT/PATCH/DELETE）。逐条检查处理器体内
是否出现审计符号（`AuditLog` / `audit_log` / `record_audit` / `_audit` /
`log_audit` / `write_audit`）：

- **2 条在处理器体内直接审计**：
    - `admin.py::POST /releases`
  - `admin_imports.py::POST /{import_id}/retry`
- **57 条没有**。

也就是说 phase3 契约里的「100% 覆盖写接口」目前是 **2/59**。
这是一个真实的可问责性缺口，不是度量口径问题。

## 待补的 57 条

| 路由文件 | 方法 | 路径 |
| --- | --- | --- |
| `admin.py` | POST | `/releases/{release_id}/publish` |
| `admin.py` | POST | `/releases/{release_id}/ready` |
| `admin.py` | POST | `/releases/{release_id}/rollback` |
| `admin.py` | POST | `/releases/{release_id}/validate` |
| `admin_content.py` | DELETE | `/pages/{page_id}` |
| `admin_content.py` | POST | `/pages` |
| `admin_content.py` | POST | `/pages/migrate-to-page-builder/dry-run` |
| `admin_content.py` | POST | `/pages/{page_id}/publish` |
| `admin_content.py` | POST | `/pages/{page_id}/unpublish` |
| `admin_content.py` | POST | `/pages/{page_id}/versions/{version_num}/restore` |
| `admin_content.py` | PUT | `/pages/{page_id}` |
| `admin_data_views.py` | DELETE | `/{view_id}` |
| `admin_data_views.py` | POST | `` |
| `admin_data_views.py` | PUT | `/{view_id}` |
| `admin_features.py` | PUT | `` |
| `admin_imports.py` | DELETE | `/{import_id}` |
| `admin_imports.py` | POST | `` |
| `admin_imports.py` | POST | `/uploads/multipart` |
| `admin_imports.py` | POST | `/uploads/multipart/{upload_id}/complete` |
| `admin_media.py` | DELETE | `/{asset_id}` |
| `admin_media.py` | PATCH | `/{asset_id}` |
| `admin_modules.py` | POST | `/{module_key}/inspect` |
| `admin_news.py` | DELETE | `/{news_id}` |
| `admin_news.py` | DELETE | `/{news_id}/purge` |
| `admin_news.py` | PATCH | `/reorder` |
| `admin_news.py` | POST | `` |
| `admin_news.py` | POST | `/external-preview` |
| `admin_news.py` | POST | `/{news_id}/restore` |
| `admin_news.py` | PUT | `/{news_id}` |
| `admin_page_builder.py` | DELETE | `/templates/{key}` |
| `admin_page_builder.py` | POST | `/pages` |
| `admin_page_builder.py` | POST | `/pages/{page_id}/preview` |
| `admin_page_builder.py` | POST | `/pages/{page_id}/publish` |
| `admin_page_builder.py` | POST | `/pages/{page_id}/publish-request` |
| `admin_page_builder.py` | POST | `/templates` |
| `admin_page_builder.py` | POST | `/templates/{key}/validate` |
| `admin_page_builder.py` | PUT | `/pages/{page_id}/draft` |
| `admin_page_builder.py` | PUT | `/templates/{key}` |
| `admin_plugins.py` | PATCH | `/{key}/state` |
| `admin_publication.py` | POST | `/request` |
| `admin_publication.py` | POST | `/{publication_id}/rollback` |
| `admin_publications.py` | DELETE | `/{publication_id}` |
| `admin_publications.py` | POST | `` |
| `admin_publications.py` | PUT | `/{publication_id}` |
| `admin_settings.py` | PATCH | `/site-brand` |
| `admin_settings.py` | PATCH | `/{section}` |
| `admin_settings.py` | POST | `/validate` |
| `admin_settings.py` | POST | `/{section}/rollback` |
| `admin_settings.py` | PUT | `/{section}` |
| `admin_static.py` | POST | `` |
| `admin_table_views.py` | DELETE | `/{instance_id}` |
| `admin_table_views.py` | DELETE | `/{template_id}` |
| `admin_table_views.py` | POST | `` |
| `admin_table_views.py` | PUT | `/{instance_id}` |
| `admin_table_views.py` | PUT | `/{template_id}` |
| `admin_uploads.py` | POST | `/complete` |
| `admin_uploads.py` | POST | `/presign` |

## 为什么现在不把门禁接进 CI

门禁的台账（`AUDITED` / `EXEMPT`）必须是人签的判断：某条写接口是直接审计、
经服务层审计、还是确实不需要审计（例如 presign/complete 这类多步上传的中间步，
真正的提交在别处审计）。用一个扫描结果自动填满台账，会让校验变成自证——
门永远绿，缺口永远看不见。

所以在台账被逐条reviewed 之前，`EXEMPT` 不做任何填充，门禁保持「跑起来就是红」。
接入 CI 的时机是：57 条全部有归属（审计符号或带理由的豁免）之后。

## 下一步（phase3）

1. 先做**反向检查**：门禁已经能保证「新加的写接口不能不登记」，这是当前
   bio-core 台账缺的那一半。
2. 逐条给 57 条定性：能直接审计的补 `AuditLog(...)`；
   经服务层审计的把服务里的符号写进台账；确实无需审计的写明理由。
3. 台账填满后再接 CI，并加一条消融测试（删掉一条台账必须变红）。
