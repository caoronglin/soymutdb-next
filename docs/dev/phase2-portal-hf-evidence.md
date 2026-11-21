# Phase 2（门户人因）契约验证证据

日期：2026-11-21。命令在仓库根目录执行，`apps/web/dist/external` 为当日重建产物。

| 契约项 | 结果 | 证据 |
| --- | --- | --- |
| 每页 1 个 h1、无嵌套 main | **通过** | 39 条真实门户路由，真实 Chromium 探针 `bad=0` |
| `check_visible_i18n` | 通过 | `0 tracked string(s) in 0 file(s)` |
| `check_i18n_interpolation` | 通过 | `0 finding(s)` |
| 390px 无横向溢出 | 通过 | `accessibility.spec.ts` 12 passed |
| 科研工作流 E2E 无手动复制 | 通过 | `seqfetch` + `enrichment` + `expression-phenotype` 15 passed |
| AntD 主 chunk ≤320KB gzip | 通过 | `assets/ui.*.js` = **214,775 B** gzip |
| axe-core 0 Critical/Serious | **未验证** | 仓库无 axe-core；`pnpm add @axe-core/playwright` 被工作区供应链策略拒绝（exit 2，无变更）。需责任人批准放开后补测 |

## 本轮修掉的真实缺陷

- **18 处嵌套 `<main>`**，分布在 8 个路由文件（`mutants/$id`、`mutants/index`、
  `expression/$sampleId`、`expression/index`、`phenotypes/$lineId`、
  `phenotypes/index`、`login`、`browser`）。根布局 `__root.tsx` 已提供页面唯一的
  `<main id="main">`，路由层再开 `<main>` 就形成嵌套 landmark。这些包裹层只是布局
  容器，改为 `<div>`（`<section>` 需要具名标题才是有意义的语义）。
- **`/mutants/:publicId` 的早退分支没有 h1**（loading 与 not-found 各一处），
  是 39 条路由里唯一 h1 数为 0 的页面。not-found 用状态自身的文案作标题，
  loading 用 `sr-only` 标题。

## 复核为误报、未改动

- `/data-views`：初始探针报 `h1=0`，核实后该路径**不是门户路由**，
  命中的是 SPA fallback（响应体含 `soymutdb-shell`）。探针路由表已修正。

## 附：后台（phase3）侧的同批修复

- 未匹配路径此前渲染外壳但**没有任何标题**。已给根路由加 `notFoundComponent`
  （`AdminNotFound`），`/dashboard`、任意拼错路径现在都有可访问的一级标题。
  注意 `/dashboard` 不是侧边栏目的地，因此**没有**为它新增路由
  （`nav-reachability.test.ts` 正确地拦住了那次尝试）。
- `/legacy-unavailable` 是组件名而非 URL：它挂在 `/widgets`、`/layout`、
  `/widget-preview`、`/page-builder` 等退役路径上。该页原先用 antd `Result`，
  标题渲染在 `div` 里、没有标题元素；已改用 `PageContainer`（后台统一的
  一级标题机制）。
- 后台 `vitest`：40 文件 / 274 测试通过；`tsc --noEmit` 干净。

### 探针方法学提醒

后台页面是 `lazy()` 加载的。仅用 `waitUntil: "networkidle"` 取值会在懒加载
完成前读到外壳，使每页的标题都读成布局站点名。测量后台标题必须等目标节点
出现后再读，否则结论不可信。上表的**门户**结论不受影响：门户路由是静态
预渲染的，节点在 load 时已在 DOM 中。

## JBrowse 嵌入双顶栏：本环境无法测量

`/browser?assembly=1&chromosome=Gm01&position=78503&locus=…` 在静态预览
（`:8002`，服务 `apps/web/dist/external`）下测得：`headers=1`、`iframes=0`、
`h1=1`、`nestedMain=0`。

也就是**门户侧本身干净**，但 JBrowse iframe 根本没挂载，所以"双顶栏"
（门户 header + JBrowse 自有 header）在这里无法证伪也无法证实。真实判据需要
`apps/jbrowse` 的产物在同一预览里可达（`portalOrigin` 桥接指向门户），
属于部署拓扑而非静态产物问题。

结论：该项**未验证**，不要因为门户侧 `headers=1` 就记为通过。
