import { couponPool } from '../../utils/coupon-db.js'
import { getAdmin } from '../../utils/admin-auth.js'
import { publicArticles } from '../../utils/public-data.js'
import { withSiteImages } from '../../utils/site-images.js'

export default defineEventHandler(async (event) => {
  try {
    const articleId = getRouterParam(event, 'id')

    if (!articleId) {
      throw createError({
        statusCode: 400,
        statusMessage: '缺少優惠券 ID'
      })
    }

    // 管理員要看到封存與即時資料，直接查資料庫；其他人讀共用快取（只含未封存）
    const article = getAdmin(event)
      ? (await couponPool.query('SELECT * FROM article WHERE id = $1', [articleId])).rows[0]
      : (await publicArticles()).find((row) => String(row.id) === articleId)

    if (!article) {
      throw createError({
        statusCode: 404,
        statusMessage: '找不到此優惠券'
      })
    }

    return withSiteImages(article)
  } catch (error) {
    console.error('取得優惠券詳情錯誤:', error)
    
    if (error.statusCode) {
      throw error
    }
    
    throw createError({
      statusCode: 500,
      statusMessage: '伺服器錯誤，請稍後再試'
    })
  }
})
