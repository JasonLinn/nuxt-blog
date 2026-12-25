import { publicArticles } from '../utils/public-data.js'
import { listArticles } from '../utils/public-articles.js'
import { withSiteImages } from '../utils/site-images.js'

export default defineEventHandler(async (event) => {
  try {
    const query = await getQuery(event)

    // 參數驗證和初始化
    const page = Math.max(parseInt(query.page) || 1, 1)
    const pageSize = Math.min(Math.max(parseInt(query.pageSize) || 10, 1), 100)
    const category = query.category?.trim() || null
    const township = query.township?.trim() || null
    const searchText = query.searchText?.trim() || null
    const sort = query.sort?.trim() || 'random'

    const { items, pagination } = listArticles(await publicArticles(), {
      category,
      township,
      searchText,
      sort,
      page,
      pageSize
    })

    return { items: items.map((row) => withSiteImages(row)), pagination }
  } catch (error) {
    console.error('Articles API error:', {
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
      message: '無法取得文章列表，請稍候再試'
    })
  }
})
