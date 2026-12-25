import { waitUntil } from '@vercel/functions'
import { invalidatePublic } from '../utils/public-cache.js'
import { groupsChangedBy } from '../utils/public-cache-rules.js'

const changedGroups = (event) => groupsChangedBy(event.method, event.path.split('?')[0])

export default defineNitroPlugin((nitroApp) => {
  // 後台或排程寫入成功後、回應送出前清除對應快取，下一次開頁就會讀到新資料
  nitroApp.hooks.hook('beforeResponse', async (event) => {
    const groups = changedGroups(event)
    if (groups.length) await invalidatePublic(groups)
  })

  // 執行到一半才失敗（5xx）可能已經寫入一部分，也要清除；未授權等 4xx 沒有寫入，不清
  nitroApp.hooks.hook('error', (error, { event } = {}) => {
    if (!event || (error.statusCode || 500) < 500) return
    const groups = changedGroups(event)
    if (groups.length) waitUntil(invalidatePublic(groups))
  })
})
