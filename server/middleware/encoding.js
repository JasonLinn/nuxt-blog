/**
 * 全域編碼設定中介軟體
 * 確保所有 API 響應都使用正確的 UTF-8 編碼
 */

export default defineEventHandler((event) => {
  // 只處理 API 路由
  if (!event.node.req.url?.startsWith('/api/')) {
    return
  }

  // 設定響應標頭
  setHeader(event, 'Content-Type', 'application/json; charset=utf-8')
})
