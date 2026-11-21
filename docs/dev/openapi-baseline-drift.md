# OpenAPI 基线 pin 落后于已提交快照

> 进度：`check_openapi_field_constraints.py` 已重钉完成（84 passed，
> 该 guard 的 46 项失败降为 0）。其余 11 个 guard 待按本文方法处理。

## 结论

`packages/api-client/openapi.json` 与其固定字面量（`_EXPECTED_*` / `_*_DIGEST`）
不同步。`bash scripts/smoke.sh --profile contracts` 因此在
`scripts/test_openapi_*.py` 上红约 140 条断言。

## 根因（已定位到提交）

| 制品 | 最后变更 |
| --- | --- |
| `packages/api-client/openapi.json` | `0b06de5c` 2026-11-20 |
| `scripts/check_openapi_field_constraints.py` 的 pin | `38ce8cbd` 2026-11-10 |

`0b06de5c` 的提交信息是 "keep the contract snapshot and the guards in step"，
但它只移动了快照，没有移动 pin。**这是那次提交的遗留债，不是运行期缺陷。**

## 漂移方向：只有新增，没有删减

已核对（`check_openapi_field_constraints.failures()` 的完整输出）：

```
constraint rows   1790 -> 1839   (+49)
component schemas  268 -> 274    (+6)
by keyword: default 925->945, exclusiveMinimum 6->8, maxItems 28->35,
            maxLength 203->209, maximum 61->65, minItems 20->22, ...
generated @default tags  924 -> 940   (+16)
additionalProperties     111 -> 112   (+1)
client index signatures   71 -> 72    (+1)
```

每一类都是 **+**。没有任何一类的计数下降，也就是没有字段或约束被静默移除——
这是判断"是否可以安全重钉"的关键信号。

## 为什么必须重钉而不是回滚

快照本身与代码一致：用
`packages/api-client/scripts/export_contract.py --openapi /tmp/x.json`
从 `app.main:app` 重新导出，得到的文档与已提交快照**语义完全相同**
（结构比对 0 处差异，仅键序不同）。因此错的不是快照，是 pin。

## 正确做法

重钉是每个 guard 自己的"一次受审动作"，digest 必须用**该 guard 自己的**函数从
当前制品算出，不能手写：

```python
import importlib.util, json, pathlib
spec = importlib.util.spec_from_file_location("g", "scripts/check_openapi_field_constraints.py")
g = importlib.util.module_from_spec(spec); spec.loader.exec_module(g)
doc = json.loads(pathlib.Path("packages/api-client/openapi.json").read_text())
# 用 g.rows / g._by_key / g._digest / g.default_tag_rows / g._client_type ...
```

涉及文件（至少）：`check_openapi_field_constraints.py`、
`check_openapi_schema_descriptions.py`、`check_openapi_required_fields.py`、
`check_openapi_response_surface.py`、`check_openapi_operation_id_floor.py`、
`check_openapi_baseline_sync.py`、`check_openapi_document_metadata.py`、
`check_openapi_operation_parameter_floor.py`、`check_openapi_auth_surface_floor.py`、
`check_openapi_inline_body_integrity.py`。

## 不要做的事

- 不要为了让 guard 变绿而删断言或放宽阈值。
- 不要只重钉其中一个 guard：其余 11 个会各自继续红，且掩盖真实回归。
- 重钉必须与"这次 schema 增长是预期的"这一结论一起评审；本次已核实为纯新增。
