import { publicArticles } from '../utils/public-data.js'

export default defineEventHandler(async (event) => {
  try {
    const query = await getQuery(event)
    const limit = Math.min(parseInt(query.limit) || 3, 10)

    // 定義要分析的標籤關鍵字
    const tagKeywords = [
      '伴手禮', '租車', '湯屋', '溫泉', '美食', '住宿', 
      '體驗', '活動', '優惠', '特價', '免費', '限時',
      '餐廳', '咖啡', '甜點', '民宿', '飯店', '景點',
      '親子', '家庭', '情侶', '團體', '個人'
    ]

    // 為每個標籤計算總使用次數 (使用 used_times 代替 view_count)
    const articles = await publicArticles()
    const tagResults = tagKeywords.map((tag) => {
      const matched = articles.filter((row) =>
        [row.title, row.content, row.tags].some((value) => value?.includes(tag))
      )
      return {
        tag,
        totalViews: matched.reduce((sum, row) => sum + (row.used_times || 0), matched.length)
      }
    })

    // 按使用量和文章數排序，取前 N 個
    const hotTags = tagResults
      .filter(item => item.totalViews > 0)
      .sort((a, b) => b.totalViews - a.totalViews)
      .slice(0, limit)
      .map(item => item.tag)

    // 如果沒有足夠的熱門標籤，用預設值補足
    const defaultTags = ['伴手禮', '租車', '湯屋']
    if (hotTags.length < limit) {
      defaultTags.forEach(tag => {
        if (!hotTags.includes(tag) && hotTags.length < limit) {
          hotTags.push(tag)
        }
      })
    }

    return {
      hotTags,
      message: hotTags.length > 0 ? '基於使用量和文章數生成' : '使用預設標籤'
    }
  } catch (error) {
    console.error('獲取熱門標籤失敗:', error)
    
    // 發生錯誤時返回預設標籤
    return {
      hotTags: ['伴手禮', '租車', '湯屋'],
      message: '使用預設標籤（發生錯誤）'
    }
  }
})
