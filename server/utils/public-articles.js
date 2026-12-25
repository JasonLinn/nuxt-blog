const contains = (value, text) =>
  String(value ?? '')
    .toLowerCase()
    .includes(text)
// 由大到小，沒有數值的排最後
const descending = (a, b) => (b ?? -Infinity) - (a ?? -Infinity) || 0

export function shuffle(rows) {
  const result = [...rows]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

export function paginate(rows, page, pageSize) {
  const total = rows.length
  const totalPages = Math.ceil(total / pageSize)
  return {
    items: rows.slice((page - 1) * pageSize, page * pageSize),
    pagination: { page, pageSize, total, totalPages, hasNext: page < totalPages, hasPrev: page > 1 }
  }
}

// rows 只含未封存的優惠券
export function listArticles(rows, { category, township, searchText, sort, page, pageSize }) {
  const text = searchText?.toLowerCase()
  const matched = rows.filter(
    (row) =>
      (!category || row.category === category) &&
      (!township || row.township?.includes(township)) &&
      (!text ||
        contains(row.title, text) ||
        contains(row.content, text) ||
        contains(row.tags, text))
  )
  if (sort === 'popular') {
    matched.sort(
      (a, b) =>
        descending(a.view_count_monthly, b.view_count_monthly) ||
        descending(a.view_count, b.view_count) ||
        b.id - a.id
    )
  } else if (sort === 'newest') {
    matched.sort((a, b) => b.id - a.id)
  }
  // 其他值沿用原本的預設：隨機
  return paginate(['popular', 'newest'].includes(sort) ? matched : shuffle(matched), page, pageSize)
}

export function listRelatives(rows, { category, searchText, page, pageSize }) {
  const text = searchText?.toLowerCase()
  const matched = rows.filter(
    (row) =>
      (!category || row.category === category) &&
      (!text || contains(row.title, text) || contains(row.content, text))
  )
  return paginate(shuffle(matched), page, pageSize)
}
