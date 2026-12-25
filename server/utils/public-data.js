import { pool } from './db.js'
import { couponPool } from './coupon-db.js'
import { readPublic } from './public-cache.js'
import { publicActivity } from './security.js'
import { publicVideo } from '../services/activity-videos.js'

// 每種公開資料整批讀一次再共用，不論開了幾個不同頁面都只叫醒資料庫一次。
// 只放可以公開的內容；管理員要看的即時或未公開資料請直接查資料庫。

export const publicArticles = () =>
  readPublic('articles', async () => {
    const { rows } = await couponPool.query(
      'SELECT * FROM "article" WHERE "archived_at" IS NULL ORDER BY id DESC'
    )
    return rows
  })

export const publicRelatives = () =>
  readPublic('relatives', async () => {
    const { rows } = await couponPool.query('SELECT * FROM "relative" ORDER BY id DESC')
    return rows
  })

export const publicHomestays = () =>
  readPublic('homestays', async () => {
    const [homestays, pricing, links] = await Promise.all([
      pool.query(`
        SELECT h.id, h.name, h.location, h.city, h.image_url, h.images, h.website, h.phone,
          h.social_line, h.social_instagram, h.social_facebook, h.capacity_description,
          h.min_guests, h.max_guests, h.theme_features, h.service_amenities,
          h.min_price, h.max_price, h.average_price, h.rating, h.total_reviews, h.featured, h.view_count,
          h.latitude, h.longitude, h.updated_at
        FROM public_homestays h
        WHERE h.available = true AND h.status = 'approved'
        ORDER BY h.id ASC`),
      pool.query(`
        SELECT homestay_id, price_amount, is_weekday, is_package, price_description
        FROM homestay_pricing
        ORDER BY homestay_id, price_amount`),
      pool.query(
        `SELECT external_id, homestay_id FROM association_member_links WHERE source_id = 'ythma'`
      )
    ])
    const ids = new Set(homestays.rows.map((row) => row.id))
    return {
      homestays: homestays.rows,
      pricing: pricing.rows.filter((row) => ids.has(row.homestay_id)),
      links: links.rows.filter((row) => ids.has(row.homestay_id))
    }
  })

export const publicActivities = () =>
  readPublic('activities', async () => {
    const { rows } = await pool.query(`
      SELECT id, title, description, images, event_date, event_time, end_date, end_time, is_multi_day,
        location, activity_type, organizer_name, organizer_email, organizer_phone, contact_info, price, capacity, website,
        status, created_at, updated_at, approved_at,
        to_jsonb(yilan_activities)->>'image_source_name' AS image_source_name,
        to_jsonb(yilan_activities)->>'image_source_url' AS image_source_url,
        to_jsonb(yilan_activities)->>'source_name' AS source_name,
        to_jsonb(yilan_activities)->>'source_url' AS source_url,
        to_jsonb(yilan_activities)->>'last_synced_at' AS last_synced_at,
        to_jsonb(yilan_activities)->'video_lookup' AS video_lookup,
        to_char(event_date, 'YYYY-MM-DD') AS first_day,
        to_char(COALESCE(end_date, event_date), 'YYYY-MM-DD') AS last_day
      FROM yilan_activities
      WHERE status = 'approved'
      ORDER BY created_at DESC NULLS LAST, id DESC`)
    return rows.map(({ first_day, last_day, video_lookup, ...row }) => ({
      first_day,
      last_day,
      video: publicVideo({ ...row, video_lookup }),
      activity: publicActivity(row)
    }))
  })

// 有些舊資料把 JSON 存成了字串，要再解析一次；格式壞掉時退回預設值
function parsePlaceJson(place) {
  const result = { ...place }
  for (const [field, fallback] of [
    ['photos', []],
    ['opening_hours', null],
    ['place_types', []]
  ]) {
    if (!result[field] || typeof result[field] !== 'string') continue
    try {
      result[field] = JSON.parse(result[field])
    } catch {
      result[field] = fallback
    }
  }
  return result
}

export const publicPlaces = () =>
  readPublic('places', async () => {
    const [places, categories] = await Promise.all([
      pool.query(`
        SELECT p.id, p.name, p.category_id, p.description, p.formatted_address, p.latitude, p.longitude,
          p.phone_number, p.website, p.business_status, p.rating, p.user_ratings_total, p.price_level,
          p.opening_hours, p.photos, p.place_types, p.is_featured, p.is_private, p.view_count, p.created_at,
          pc.name AS category_name, pc.icon AS category_icon, pc.color AS category_color
        FROM places p
        LEFT JOIN place_categories pc ON p.category_id = pc.id
        WHERE p.status = 'approved'
        ORDER BY CASE WHEN p.is_featured = true THEN 0 ELSE 1 END,
          p.rating DESC NULLS LAST, p.view_count DESC, p.created_at DESC`),
      pool.query(`
        SELECT pc.id, pc.name, pc.icon, pc.color, pc.description, COUNT(p.id)::int AS place_count
        FROM place_categories pc
        LEFT JOIN places p ON pc.id = p.category_id AND p.status = 'approved'
        WHERE pc.is_active = true
        GROUP BY pc.id, pc.name, pc.icon, pc.color, pc.description, pc.sort_order
        ORDER BY pc.sort_order ASC, pc.name ASC`)
    ])
    return { places: places.rows.map(parsePlaceJson), categories: categories.rows }
  })

export const publicFeatures = () =>
  readPublic('features', async () => {
    const { rows } = await pool.query(`
      SELECT name, type FROM feature_items WHERE is_active = true ORDER BY type, sort_order, name`)
    return rows
  })

export const publicItineraries = () =>
  readPublic('itineraries', async () => {
    const { rows } = await pool.query(`
      SELECT ri.*, COALESCE(AVG(ir.rating), 0) AS average_rating, COUNT(ir.rating) AS rating_count
      FROM recommended_itineraries ri
      LEFT JOIN itinerary_ratings ir ON ri.id = ir.itinerary_id
      WHERE ri.is_active = true
      GROUP BY ri.id
      ORDER BY ri.created_at DESC`)
    return rows
  })
