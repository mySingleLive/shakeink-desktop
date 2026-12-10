/**
 * 协议处理器守卫（docs/623）。
 *
 * 处理器永不抛出：Electron 会把处理器抛出的主框架请求判为网络级失败（ERR_UNEXPECTED），
 * 窗口直接落到 Chromium 的 `chrome-error://` 死胡同页。守卫把异常转成响应，
 * 并对应用主文档返回中文说明页，避免空白窗口。
 *
 * 纯模块：不 import electron，便于单测。
 */

export type ProtocolHandler = (request: Request) => Response | Promise<Response>

/** 仅应用主文档（shakeink://app/）视为文档请求；index.html 等其余路径不算。 */
export function isDocumentRequest(url: URL): boolean {
  return url.hostname === "app" && url.pathname === "/"
}

/** 日志用的路径形状分类：只表达请求种类，不含任何用户派生标识（小说/场景 ID、文件名等）。 */
export function pathShapeOf(url: URL): "doc" | "asset" | "font" | "image" | "other" {
  if (url.hostname === "asset") return "asset"
  if (isDocumentRequest(url)) return "doc"
  if (url.pathname.startsWith("/reader-fonts/")) return "font"
  if (url.pathname.startsWith("/_desktop/assets/") || (url.pathname.startsWith("/api/novels/") && url.pathname.endsWith("/asset"))) return "image"
  return "other"
}

const FAILURE_PAGE = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>工作台页面未能读取</title>
<style>
body{margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#111;color:#ece7e1;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
main{max-width:32rem;padding:2rem;line-height:1.75}
h1{font-size:1.1rem;margin:0 0 .75rem}
p{margin:0 0 .75rem}
</style>
</head>
<body>
<main>
<h1>工作台页面未能读取</h1>
<p>应用界面文件暂时无法读取，可能是程序文件不完整或正在被替换。</p>
<p>请重新打开应用；如果仍然出现，请通过项目问题反馈，并附上日志目录中的 window-load.log。</p>
</main>
</body>
</html>
`

/** 主文档失败说明页：无脚本、严格 CSP、nosniff、不缓存。 */
export function documentFailurePage(status: number): Response {
  return new Response(FAILURE_PAGE, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  })
}

/**
 * 包装协议处理器：永不抛出。
 * - 文档请求异常 → 500 + 中文说明页；
 * - 其它请求异常 → 500 空响应；
 * - onError 只收到错误与路径形状分类，不含原始 URL。
 */
export function guardProtocolHandler(handler: ProtocolHandler, onError: (error: unknown, shape: string) => void): ProtocolHandler {
  return async request => {
    let shape = "other"
    try { shape = pathShapeOf(new URL(request.url)) } catch { /* 形状未知不影响兜底 */ }
    try {
      const response = await handler(request)
      if (response instanceof Response) return response
      try { onError(new Error("PROTOCOL_HANDLER_INVALID_RESPONSE"), shape) } catch { /* 记录失败不影响兜底 */ }
      return shape === "doc" ? documentFailurePage(500) : new Response(null, { status: 500 })
    } catch (error) {
      try { onError(error, shape) } catch { /* 记录失败不影响兜底 */ }
      return shape === "doc" ? documentFailurePage(500) : new Response(null, { status: 500 })
    }
  }
}
