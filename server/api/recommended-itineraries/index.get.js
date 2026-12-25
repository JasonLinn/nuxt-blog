import { publicItineraries } from '../../utils/public-data.js'

// 取得所有啟用中的推薦行程
export default defineEventHandler(async (event) => {
  try {
    const query = getQuery(event)
    const rows = (await publicItineraries()).filter((row) => !query.days || String(row.days) === String(query.days))

    return {
      success: true,
      data: rows.map((row) => ({
        ...row,
        average_rating: parseFloat(row.average_rating) || 0,
        rating_count: parseInt(row.rating_count) || 0,
        places: typeof row.places === 'string' ? JSON.parse(row.places) : row.places,
        tags: typeof row.tags === 'string' ? JSON.parse(row.tags) : row.tags
      }))
    }
  } catch (error) {
    console.error('取得推薦行程失敗:', error)
    throw createError({
      statusCode: 500,
      statusMessage: '取得推薦行程失敗'
    })
  }
})
