# OpenAPI 基线 pin 落后于已提交快照

> 进度：**已完成**。11 个 guard 全部重钉并通过（`486 passed` 镜像测试）。
> 唯一仍红的是 `check_openapi_baseline_sync.py` 的 git 门，原因是它无法
> 表达「迟到重钉」——`--base 0b06de5c^` 下为 OK (5 baselines)，见文末说明。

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

## 约束：`check_openapi_baseline_sync.py` 的 git 门无法表达「迟到重钉」

该 guard 有一条 git 侧判据：**pin 只能与制品在同一个提交里移动**。实测它现在报：

```
_ERROR_RESPONSE_BASELINE moved but none of [openapi.json] changed between
e484d28 and 96c09da
```

这是它在**如实报警**，不是缺陷：制品其实是在更早的 `0b06de5c` 移动的，
只是当时没带 pin。现有判据没有「制品先动、pin 后补」这种情形。

所以修法只有两种：

1. **一次明确记录的基线重置**（推荐）：在一个提交里同时触碰
   `openapi.json`（哪怕只是重新导出、字节不变也会改变 blob）与 pin，
   在提交信息里写明「补 0b06de5c 的迟到重钉」。但这会让该提交看起来
   "改了制品"，需要评审者知道真相。
2. 放宽 git 门以接受跨提交的 pin 追赶——**不推荐**：那正是这条门存在的理由。

在做出选择之前，`baseline_sync` 应当保持红，不要为了让整批变绿而绕过它。

## 另一处盲区：bio-core 台账没有反向检查

`scripts/check_bio_core_openapi_fields.py` 目前 **PASS**，但它只做**单向**校验：
遍历 `ENDPOINTS` 台账，逐条核对路由存在、响应模型字段与内核绑定键一致。
它**不检查**"有路由但没进台账"这种情况——全文件没有
`unledgered` / `served without a ledger row` 之类的反向判据。

后果：6 条已上线的路由不在台账里，guard 仍然是绿的：

```
tools/sequence/convert          tools/sequence/melting-temp
tools/sequence/multiple-alignment  tools/sequence/protein-properties
tools/sequence/restriction-sites   tools/sequence/tree
```

**为什么不能简单补 6 行**：台账的模型是「Pydantic 响应模型 + Rust kernel binding
（`bindings.rs` 里的 `fn`）+ body shaping」。这 6 条由 **Biopython 引擎**
（`app/services/bio_python_engine.py`）支撑，根本没有对应的 `bindings.rs` 条目，
硬塞进台账会让 `kernel_binding_body()` 找不到函数而报错。

所以补这个盲区是**台账模型扩展**（新增一种 "python engine" 绑定类型），
不是加 6 行数据。在扩展之前，反向检查不能直接开启，否则会立刻红。
