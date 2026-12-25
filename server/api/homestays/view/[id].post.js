import { pool } from '../../../utils/db.js'

// 由民宿頁在瀏覽器開啟後呼叫；伺服器產生頁面時不再寫入，爬蟲就不會叫醒資料庫
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  try {
    await pool.query('UPDATE homestays SET view_count = view_count + 1 WHERE id = $1', [id])
    return { success: true }
  } catch (error) {
    console.error('更新民宿瀏覽數失敗:', error?.code || 'QUERY_FAILED')
    return { success: false }
  }
})
