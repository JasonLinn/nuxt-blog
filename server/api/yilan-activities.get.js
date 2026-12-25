import { getAdmin } from '../utils/admin-auth.js'
import { publicActivities } from '../utils/public-data.js'
import { query } from '~/server/utils/db.js'
import { activityWindow } from '../../utils/activity-dates.js'
import { withSiteImages } from '../utils/site-images.js'

export default defineEventHandler(async event => {
  const input = getQuery(event)
  const admin = getAdmin(event)
  const status = input.status
  setHeader(event, 'Cache-Control', 'private, no-store')
  const params = [], conditions = []
  if (status) { params.push(status); conditions.push(`status = $${params.length}`) }
  const filter = !admin && input.dateFilter === 'all' ? 'upcoming' : input.dateFilter
  const [start, end] = activityWindow(filter)
  if (start) { params.push(start); conditions.push(`COALESCE(end_date, event_date) >= $${params.length}`) }
  if (end) { params.push(end); conditions.push(`${filter === 'past' ? 'COALESCE(end_date, event_date)' : 'event_date'} <= $${params.length}`) }
  const paging = (value, fallback, max) => Math.min(max, Math.max(0, Number.parseInt(value, 10) || fallback))
  if (!admin) {
    const rows = (await publicActivities()).filter((row) =>
      (!start || row.last_day >= start) && (!end || (filter === 'past' ? row.last_day : row.first_day) <= end))
    // 快取已依上架時間排序；過去的活動改依結束日由近到遠
    if (filter === 'past') rows.sort((a, b) => (a.last_day < b.last_day) - (a.last_day > b.last_day))
    const offset = input.offset ? paging(input.offset, 0, 100000) : 0
    const limit = input.limit ? paging(input.limit, 100, 500) : rows.length
    return { success: true, data: rows.slice(offset, offset + limit).map((row) => withSiteImages(row.activity)), total: rows.length }
  }
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''
  const countParams = [...params]
  let pagination = ''
  if (input.limit) { params.push(paging(input.limit, 100, 500)); pagination += ` LIMIT $${params.length}` }
  if (input.offset) { params.push(paging(input.offset, 0, 100000)); pagination += ` OFFSET $${params.length}` }
  const order = filter === 'past'
    ? 'COALESCE(end_date, event_date) DESC, created_at DESC NULLS LAST, id DESC'
    : 'created_at DESC NULLS LAST, id DESC'
  const [result, count] = await Promise.all([
    query(`SELECT id, title, description, images, event_date, event_time, end_date, end_time, is_multi_day,
      location, activity_type, organizer_name, organizer_email, organizer_phone, contact_info, price, capacity, website,
      status, rejection_reason, submitter_name, submitter_email, admin_notes,
      created_at, updated_at, approved_at, approved_by,
      to_jsonb(yilan_activities)->>'image_source_name' AS image_source_name,
        to_jsonb(yilan_activities)->>'image_source_url' AS image_source_url,
        to_jsonb(yilan_activities)->>'source_name' AS source_name,
      to_jsonb(yilan_activities)->>'source_url' AS source_url,
      to_jsonb(yilan_activities)->>'last_synced_at' AS last_synced_at
      FROM yilan_activities${where} ORDER BY ${order}${pagination}`, params),
    query(`SELECT COUNT(*) AS total FROM yilan_activities${where}`, countParams)
  ])
  return { success: true, data: result.rows.map((row) => withSiteImages(row)), total: Number(count.rows[0].total) }
})
