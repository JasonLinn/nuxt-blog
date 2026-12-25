import { createHash } from 'node:crypto'

const contains = (value, text) =>
  String(value ?? '')
    .toLowerCase()
    .includes(text)
const compareText = (a, b) => Buffer.compare(Buffer.from(String(a)), Buffer.from(String(b)))
const includesAll = (list, wanted) =>
  Array.isArray(list) && wanted.every((item) => list.includes(item))
const sortFields = { rating: 'rating', price: 'min_price', name: 'name', view_count: 'view_count' }

function compareField(a, b, field, direction) {
  if (a[field] == null || b[field] == null) return (a[field] == null) - (b[field] == null) // 沒有值的排最後
  // Postgres numeric 會以字串回傳，要轉成數字比較
  return (
    direction *
    (field === 'name' ? compareText(a[field], b[field]) : Number(a[field]) - Number(b[field]))
  )
}

// homestays 只含已審核且開放的民宿
export function listHomestays({ homestays, pricing }, filters) {
  const text = filters.search?.toLowerCase()
  const guests = filters.guest_count
  const matched = homestays.filter(
    (h) =>
      (!text ||
        [h.name, h.location, h.capacity_description].some((value) => contains(value, text)) ||
        contains(JSON.stringify(h.theme_features ?? ''), text)) &&
      (!filters.location || h.location === filters.location) &&
      (!filters.featured_only || h.featured === true) &&
      (!guests ||
        ((h.min_guests == null || h.min_guests <= guests) &&
          (h.max_guests == null || h.max_guests >= guests))) &&
      (!filters.themes.length || includesAll(h.theme_features, filters.themes)) &&
      (!filters.amenities.length || includesAll(h.service_amenities, filters.amenities)) &&
      (!filters.is_package ||
        pricing.some(
          (p) => p.homestay_id === h.id && p.is_package === (filters.is_package === 'true')
        ))
  )

  // 從協會官網匯入、尚未在本站註冊的民宿（id 以 ythma_ 開頭）一律排在最後
  const associationLast = (a, b) => a.id.startsWith('ythma_') - b.id.startsWith('ythma_')
  let order
  if (filters.sort_by === 'random') {
    // 以種子雜湊排序，同一個種子翻頁時順序固定；沒帶種子時以當天日期為種子
    const seed = filters.seed || new Date().toISOString().slice(0, 10)
    const rank = new Map(
      matched.map((h) => [
        h.id,
        createHash('md5')
          .update(h.id + seed)
          .digest('hex')
      ])
    )
    order = (a, b) => compareText(rank.get(a.id), rank.get(b.id))
  } else {
    const field = sortFields[filters.sort_by] || 'rating'
    order = (a, b) => compareField(a, b, field, filters.order === 'asc' ? 1 : -1)
  }
  matched.sort((a, b) => associationLast(a, b) || order(a, b) || compareText(a.id, b.id))

  const start = (filters.page - 1) * filters.limit
  return { total: matched.length, homestays: matched.slice(start, start + filters.limit) }
}
