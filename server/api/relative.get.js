import { publicRelatives } from '../utils/public-data.js'
import { listRelatives } from '../utils/public-articles.js'
import { withSiteImages } from '../utils/site-images.js'

export default defineEventHandler(async (event) => {
  try {
    const query = await getQuery(event)
    
    // 參數驗證和初始化
    const page = Math.max(parseInt(query.page) || 1, 1)
    const pageSize = Math.min(Math.max(parseInt(query.pageSize) || 10, 1), 100)
    const category = query.category?.trim() || null
    const searchText = query.searchText?.trim() || null

    const { items, pagination } = listRelatives(await publicRelatives(), { category, searchText, page, pageSize })

    return { items: items.map((row) => withSiteImages(row)), pagination }
  } catch (error) {
    console.error('Relative API error:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      stack: error.stack
    })
    
    // 區分不同類型的錯誤
    if (error.code) {
      // 資料庫錯誤
      throw createError({
        statusCode: 500,
        message: `資料庫查詢失敗: ${error.message}`
      })
    }
    
    // 其他錯誤
    throw createError({
      statusCode: 500,
      message: '無法取得店家列表，請稍候再試'
    })
  }
})
