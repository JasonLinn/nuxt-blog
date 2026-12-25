import { publicRelatives } from '~/server/utils/public-data.js'
import { withSiteImages } from '~/server/utils/site-images.js'

export default defineEventHandler(async (event) => {
  const relativeId = getRouterParam(event, 'id')

  const relativeRecord = await publicRelatives()
    .then((rows) => rows.find((row) => String(row.id) === relativeId))
    .catch((error) => {
      console.error(error)
      throw createError({
        statusCode: 500,
        message: '無法取得優惠券，請稍候再試'
      })
    })

  if (!relativeRecord) {
    throw createError({
      statusCode: 400,
      message: '取得優惠券失敗，請稍候再試'
    })
  }

  return withSiteImages(relativeRecord)
})
