import { getAdmin } from '../../utils/admin-auth.js'
import { publicActivities } from '../../utils/public-data.js'
import { withSiteImages } from '../../utils/site-images.js'
import { query } from '~/server/utils/db.js'
import { publicVideo } from '../../services/activity-videos.js'

export default defineEventHandler(async (event) => {
  try {
    const id = getRouterParam(event, 'id')
    
    if (!id || isNaN(parseInt(id))) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid activity ID'
      })
    }
    
    const admin = getAdmin(event)
    setHeader(event, 'Cache-Control', 'private, no-store')
    if (!admin) {
      const row = (await publicActivities()).find(({ activity }) => activity.id === parseInt(id))
      if (!row) throw createError({ statusCode: 404, statusMessage: 'Activity not found' })
      return {
        success: true,
        data: withSiteImages({ ...row.activity, video: row.video }),
        message: 'Activity fetched successfully'
      }
    }

    const sql = `
      SELECT 
        id, title, description, images, event_date, event_time, end_date, end_time, is_multi_day,
        location, activity_type, organizer_name, organizer_email, organizer_phone, contact_info, price, capacity, website,
        status, rejection_reason, submitter_name, submitter_email, admin_notes,
        created_at, updated_at, approved_at, approved_by,
        to_jsonb(yilan_activities)->>'image_source_name' AS image_source_name,
        to_jsonb(yilan_activities)->>'image_source_url' AS image_source_url,
        to_jsonb(yilan_activities)->>'source_name' AS source_name,
        to_jsonb(yilan_activities)->>'source_url' AS source_url,
        to_jsonb(yilan_activities)->>'last_synced_at' AS last_synced_at,
        to_jsonb(yilan_activities)->'video_lookup' AS video_lookup
      FROM yilan_activities 
      WHERE id = $1
    `
    
    const result = await query(sql, [parseInt(id)])
    
    if (result.rows.length === 0) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Activity not found'
      })
    }
    
    const activity = { ...result.rows[0], video: publicVideo(result.rows[0]) }
    delete activity.video_lookup
    return {
      success: true,
      data: withSiteImages(activity),
      message: 'Activity fetched successfully'
    }
    
  } catch (error) {
    console.error('Error fetching activity:', error)
    console.error('Error details:', {
      message: error.message,
      stack: error.stack,
      code: error.code
    })
    
    if (error.statusCode) {
      throw error
    }
    
    throw createError({
      statusCode: 500,
      statusMessage: `Failed to fetch activity: ${error.message}`
    })
  }
})
