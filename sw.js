/**
 * SoyMutDB Service Worker — 静态资源缓存
 *
 * 构建期由 apps/web/scripts/gen-sw.js 处理（构建链最后一步）：
 *   CACHE_VERSION 常量     → 缓存版本号（site variant + 时间戳 + precache 清单 hash）
 *   PRECACHE_MANIFEST 常量 → precache 文件清单（dist/assets 下全部构建产物，相对路径）
 *   两处均为占位符替换，最终产物见 dist/sw.js
 *
 * 缓存策略分层（详见 docs/design/service-worker.md）：
 *   1. /api/ 请求              → network only（绝不拦截）
 *   2. assets 下 hash 文件      → cache-first（内容 immutable，命中即返回）
 *   3. 导航请求 (mode=navigate) → network-first，离线回退缓存 / 兜底首页（SSG 页离线可用）
 *   4. 其他静态资源             → stale-while-revalidate（先缓存后刷新）
 *
 * 部署注意：Web external/internal 各自注册独立 scope；所有路径均以
 * registration.scope 为基准解析，跨域请求一律放行。
 */
"use strict";

/* ============================ 构建期注入 ============================ */
const CACHE_VERSION = "external-20261208152517-b307c1c2";
const PRECACHE_MANIFEST = [
    "assets/158.e227d48a.async.js",
    "assets/204.1528179f.async.js",
    "assets/247.869a14ce.js",
    "assets/264.d1f0448b.async.js",
    "assets/270.a115a563.async.js",
    "assets/333.ed301993.async.js",
    "assets/386.4eae1d55.async.js",
    "assets/41.82921e0e.async.js",
    "assets/434.57ab2863.async.js",
    "assets/44.8ba0895e.async.js",
    "assets/472.341a7013.async.js",
    "assets/5.eebd1941.async.js",
    "assets/610.6eb3409f.async.js",
    "assets/614.161ba28e.async.js",
    "assets/619.aa31b96f.async.js",
    "assets/834.64c21a02.async.js",
    "assets/901.0bb3dc6d.async.js",
    "assets/902.f38e3aca.async.js",
    "assets/994.92450064.async.js",
    "assets/chart-dependencies-initial.aeb6c7e5.js",
    "assets/chart-dependencies.6bda5e8b.async.js",
    "assets/chart-facade.7d1bde04.async.js",
    "assets/charts.a527256d.async.js",
    "assets/jetbrains-mono-latin-400-normal.b0c7be19.woff",
    "assets/jetbrains-mono-latin-400-normal.db9d659a.woff2",
    "assets/jetbrains-mono-latin-500-normal.24c9023a.woff",
    "assets/jetbrains-mono-latin-500-normal.af2e87f5.woff2",
    "assets/query.2d18446a.async.js",
    "assets/react.08c71470.js",
    "assets/router.a225228f.js",
    "assets/ui.1aa3952e.async.js",
    "assets/umi-entry.efc92697.async.js",
    "assets/umi.3873e467.js",
    "preload_helper.7e575253.js",
    "ui.90cf9d27.chunk.css",
    "umi-entry.f56af282.chunk.css"
];
// 站点变体（external | internal）。DB-CORE-5 要求两个变体的 service worker
// 命名空间彼此隔离：外部站与内网站的导航 HTML 内容不同（内网站含私有记录），
// 一旦两者落在同一 origin，共享的运行时缓存就会把内网页面回给外部访问者。
// 变体由 gen-sw.js 在构建期注入，不依赖 origin 这一层隐含前提。
const SW_NAMESPACE = "external";

/* ============================ 缓存名 ============================ */
// 静态缓存随版本号整体轮换（hash 资源 immutable，旧版本在 activate 时删除）
const PRECACHE_CACHE = `soymutdb-static-v${CACHE_VERSION}`;
// 运行时缓存（导航 HTML / 非 hash 静态资源），跨版本保留，内容逐项刷新；
// 名字带变体前缀，两个变体互不可见、互不清理。
const RUNTIME_CACHE = `soymutdb-runtime-${SW_NAMESPACE}`;

/* ============================ 生命周期 ============================ */

// install：预缓存全部构建产物。逐条容错 —— 单个文件 404 / 网络失败
// 不阻塞整个 SW 激活（旧版本文件在 gh-pages 上可能已被清理）。
self.addEventListener("install", (event) => {
    event.waitUntil(
        caches
            .open(PRECACHE_CACHE)
            .then((cache) =>
                Promise.allSettled(
                    PRECACHE_MANIFEST.map((rel) => cache.add(rel).catch(() => {})),
                ),
            )
            // 立即接管（不等旧 SW 控制的页面全部关闭）
            .then(() => self.skipWaiting()),
    );
});

// activate：清理旧版本静态缓存 + 立即控制所有已打开的客户端。
self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) =>
                Promise.all(
                    keys
                        // 只清理本变体的旧静态缓存：CACHE_VERSION 以变体名开头
                        // （`${SITE_VARIANT}-${version}`），因此这个前缀不会碰到
                        // 另一个变体的缓存。
                        .filter(
                            (k) =>
                                k.startsWith(`soymutdb-static-v${SW_NAMESPACE}`) &&
                                k !== PRECACHE_CACHE,
                        )
                        .map((k) => caches.delete(k)),
                ),
            )
            .then(() => self.clients.claim()),
    );
});

/* ============================ fetch 策略 ============================ */

// Umi/Webpack 产物形如 /assets/ui.abcdef12.js 或 /assets/ui.abcdef12.async.js；
// 兼容旧 Vite 的 name-hash 格式。内容 hash 资源 immutable，可安全 cache-first。
const HASHED_ASSET_RE = /\/assets\/[^/]+[._-][A-Za-z0-9_-]{8,}(?:\.async)?\.[a-z0-9]+$/;

/** 相对路径（相对 SW scope，即部署前缀）→ 完整 URL。 */
function scopeUrl(rel) {
    return new URL(rel, self.registration.scope).href;
}

/** 缓存写入容错（配额满 / opaque 响应等失败不影响主流程）。 */
async function cachePut(cacheName, request, response) {
    try {
        const cache = await caches.open(cacheName);
        await cache.put(request, response);
    } catch {
        /* ignore — cache is best-effort */
    }
}

/** 策略 2：cache-first —— hash 资源命中即返回；未命中走网络并回填缓存。 */
async function cacheFirst(request) {
    const cache = await caches.open(PRECACHE_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) {
        await cachePut(PRECACHE_CACHE, request, response.clone());
    }
    return response;
}

/** 策略 3：network-first —— 在线优先（HTML 永远最新）；离线回退缓存，兜底首页。 */
async function networkFirst(request) {
    const cache = await caches.open(RUNTIME_CACHE);
    try {
        const response = await fetch(request);
        if (response.ok) {
            await cachePut(RUNTIME_CACHE, request, response.clone());
        }
        return response;
    } catch {
        // 离线：先试该请求自身缓存，再试 scope 根页（index.html / SSG 入口）
        const cached = await cache.match(request);
        if (cached) return cached;
        const root = await cache.match(scopeUrl("./index.html"));
        if (root) return root;
        const scopeRoot = await cache.match(new URL(self.registration.scope).href);
        if (scopeRoot) return scopeRoot;
        return Response.error();
    }
}

/** 策略 4：stale-while-revalidate —— 命中先返回，后台刷新；未命中等网络。 */
async function staleWhileRevalidate(request) {
    const cache = await caches.open(RUNTIME_CACHE);
    const cached = await cache.match(request);
    const refresh = fetch(request)
        .then(async (response) => {
            if (response.ok) {
                await cachePut(RUNTIME_CACHE, request, response.clone());
            }
            return response;
        })
        .catch(() => undefined);
    if (cached) {
        // 命中：立即返回缓存，后台静默刷新（不阻塞响应）
        void refresh;
        return cached;
    }
    return (await refresh) ?? Response.error();
}

self.addEventListener("fetch", (event) => {
    const { request } = event;
    // 只处理 GET；POST 等（登录、上传）一律放行
    if (request.method !== "GET") return;

    const url = new URL(request.url);

    // 跨域请求（生产 API 源、CF 分析 beacon、JBrowse iframe 资源等）一律不拦截
    if (url.origin !== self.location.origin) return;

    const { pathname } = url;

    // 策略 1：API 请求 network only —— 永不拦截、永不写入共享缓存。
    // 理由：API 响应携带后端自己的 Cache-Control 语义（内部站 viewer 变体是
    // `private, no-store`），一旦落进 runtime 缓存，登出/切换身份后就会命中旧
    // 数据；且会话态响应不能与静态资源共用「命中即返回」的假设。
    //
    // 按「完整路径段」判定而非 includes("/api/")：后者漏掉裸 /api（无尾斜杠），
    // 而 /api 恰好是 VITE_API_BASE_URL 可以是的最小形态，一旦漏判就掉进策略 4
    // 被写进 soymutdb-runtime。正则同时覆盖子路径部署下的 /<base>/api/v1/...。
    // 跨域 API 源在更上面的 origin 判断已经放行，这里是同源 API 的兜底。
    if (/(?:^|\/)api(?:\/|$)/.test(pathname)) return;

    // 策略 2：assets 下 hash 文件 → cache-first
    if (HASHED_ASSET_RE.test(pathname)) {
        event.respondWith(cacheFirst(request));
        return;
    }

    // 内容快照（data/content.json）→ network-first（快照更新频繁，
    // 首屏永远在线优先；离线回退缓存）
    if (pathname.endsWith("/data/content.json")) {
        event.respondWith(networkFirst(request));
        return;
    }

    // 策略 3：导航请求（SSG HTML 页）→ network-first，离线回退缓存
    if (request.mode === "navigate") {
        event.respondWith(networkFirst(request));
        return;
    }

    // 策略 4：其他静态资源（非 hash 字体、favicon、samples 等）→ SWR
    event.respondWith(staleWhileRevalidate(request));
});
