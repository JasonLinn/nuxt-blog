import { equalSecret } from '../../utils/security.js'
import { pool } from '../../utils/db.js'
import { refreshActivityVideos } from '../../services/activity-video-refresh.js'
import { searchOpenAIVideos } from '../../services/activity-video-openai.js'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  if (
    !process.env.CRON_SECRET ||
    !equalSecret(getHeader(event, 'authorization'), 'Bearer ' + process.env.CRON_SECRET)
  )
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  if (process.env.ACTIVITY_IMPORT_ENABLED !== 'true' || !process.env.OPENAI_API_KEY)
    return { skipped: true }
  const result = await refreshActivityVideos(pool, { fallbackSearch: searchOpenAIVideos })
  if (result.incomplete) setResponseStatus(event, 503)
  return result
})
