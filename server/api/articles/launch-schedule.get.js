import { publicArticles, publicRelatives } from '../../utils/public-data.js'

export default defineEventHandler(async (event) => {
  try {
    const [articles, relatives] = await Promise.all([
      publicArticles().catch(() => []),
      publicRelatives().catch(() => [])
    ])

    // 為代訂服務添加標識
    const relativeItems = relatives.map(item => ({
      ...item,
      isReferral: true,
      isreferral: true,
      source: 'relative'
    }))
    
    // 為文章添加來源標識
    const articleItems = articles.map(item => ({
      ...item,
      source: 'article'
    }))

    // 合併並排序所有項目
    const allItems = [...articleItems, ...relativeItems]
    
    // 按更新時間重新排序
    allItems.sort((a, b) => {
      const dateA = new Date(a.updated_at || 0)
      const dateB = new Date(b.updated_at || 0)
      return dateB - dateA
    })

    console.log('Query successful:', { 
      articles: articles.length,
      relatives: relatives.length,
      total: allItems.length 
    })

    return {
      items: allItems
    }
  } catch (error) {
    console.error('Launch Schedule API error:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      stack: error.stack
    })
    // 額外 log 原始錯誤
    console.error(error)
    
    // 如果是表格不存在的錯誤，返回空結果而不是錯誤
    if (error.code === '42P01') { // relation does not exist
      console.log('Article table does not exist, returning empty result')
      return {
        items: [],
        message: 'Article table not available - returning empty result'
      }
    }
    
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
      message: '無法取得上架時間列表，請稍候再試'
    })
  }
})
