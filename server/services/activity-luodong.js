import { parse } from 'node-html-parser'
import { dateOnly } from '../../utils/activity-dates.js'

const feed = 'https://lcwh.e-land.gov.tw/News.aspx?n=2773&sms=13719'
export const luodongExhibitions = {
  id: 'luodong-cwh', name: '羅東文化工場', official: true, organizerOptional: true,
  descriptionOptional: true, url: feed, feed, format: 'luodong-exhibitions'
}

// The venue also lists years of completed exhibitions. Start with the first
// announcement selected by the editors, retaining older explicitly ongoing shows.
const firstPublication = '2026-11-06'
function calendarDate(year, month, day) {
  const fullYear = year.length === 3 ? Number(year) + 1911 : Number(year)
  return dateOnly(`${fullYear}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`)
}

function exhibitionDates(value) {
  const dates = value.match(/^(\d{3,4})[./年-](\d{1,2})[./月-](\d{1,2})日?\s*[~～–－至-]\s*(?:(\d{3,4})[./年-])?(\d{1,2})[./月-](\d{1,2})(?!\d)/)
  if (!dates) return { event_date: null, end_date: null }
  const [, year, month, day, endYear, endMonth, endDay] = dates
  return { event_date: calendarDate(year, month, day), end_date: calendarDate(endYear || year, endMonth, endDay) }
}

function exhibitionIndex(html, page, listings) {
  const root = parse(html)
  const rows = root.querySelectorAll('tr').filter(row => row.querySelector('td[data-title="主題"]'))
  if (!rows.length) throw new Error('羅東文化工場近期展覽清單格式不符')
  for (const row of rows) {
    const link = row.querySelector('td[data-title="主題"] a')
    const heading = link?.text.trim()
    const href = link?.getAttribute('href') || ''
    const url = new URL(href, feed)
    const id = url.searchParams.get('s')
    const published = row.querySelector('td[data-title="上版日期"]')?.text.trim().match(/^(\d{3,4})-(\d{1,2})-(\d{1,2})$/)
    const day = published && calendarDate(...published.slice(1))
    if (!heading || !day || url.origin !== new URL(feed).origin || url.pathname !== '/News_Content.aspx' ||
        url.searchParams.get('n') !== '2773' || !/^\d+$/.test(id || '')) throw new Error('羅東文化工場展覽清單欄位改變')
    const datePrefix = heading.match(/^(\d+[./年][^|｜]+)[|｜]\s*/)
    const title = datePrefix ? heading.slice(datePrefix[0].length).trim() : heading
    const dates = exhibitionDates(datePrefix?.[1] || '')
    if (day < firstPublication && (!dates.end_date || dates.end_date < firstPublication)) continue
    listings.set(id, { ...dates, title, heading, external_id: id, source_url: `https://lcwh.e-land.gov.tw/News_Content.aspx?n=2773&s=${id}` })
  }
  const next = `${feed}&page=${page + 1}&PageSize=20`
  const hasNext = root.querySelectorAll('a[href*="page="]').some(link =>
    URL.parse(link.getAttribute('href'), feed)?.href === next)
  return { next: hasNext ? next : null, count: rows.length }
}

export function isLuodongCover(url) {
  return url.hostname === 'www-ws.e-land.gov.tw' &&
    /^\/001\/Upload\/463\/relpic\/13719\/\d+\/[a-f\d-]+\.(?:jpe?g|png|webp)$/i.test(url.pathname)
}

function exhibitionDetail(html, listing) {
  const root = parse(html.replaceAll('\0', ''))
  const { heading, ...item } = listing
  const article = root.querySelector('#CCMS_Content')
  const essay = article?.querySelector('.essay')
  if (!essay || article.querySelector('h3')?.text.trim() !== heading ||
      root.querySelector('meta[property="og:url"]')?.getAttribute('content') !== item.source_url) {
    throw new Error('羅東文化工場展覽清單與內頁不符')
  }
  const body = essay.structuredText.trim()
  const images = []
  for (const img of essay.querySelectorAll('img[src]')) {
    const url = URL.parse(img.getAttribute('src'), feed)
    if (url && url.protocol === 'https:' && isLuodongCover(url) &&
        url.pathname.split('/').at(-2) === item.external_id) images.push(url.origin + url.pathname)
  }
  const period = body.match(/(?:^|[\n。；])\s*(?:本屆|本次)?(?:展期|展覽期間|展出期間|展覽日期)\s*[：:]\s*([^\n]+)/)
  const detailDates = exhibitionDates(period?.[1] || '')
  const conflict = !!(period && item.event_date &&
    (item.event_date !== detailDates.event_date || item.end_date !== detailDates.end_date))
  const dates = item.event_date ? item : detailDates
  // The importer skips past candidates before review. Only a consistent period can establish expiry.
  const endDate = dates.event_date && dates.end_date >= dates.event_date && !conflict ? dates.end_date : null
  const venue = body.match(/(?:^|[\n。；])\s*(?:本屆|本次)?(?:展覽地點|展出地點|主展場|展場)\s*[：:為]\s*(羅東文化工場\s*(?:[2二]樓\s*)?(?:天空藝廊|棚架廣場|飄浮月台))(?=[\s，。、；（(]|$)/)
  return { ...item, event_date: dates.event_date, end_date: endDate, description: body, activity_type: '文化藝術',
    location: venue ? '宜蘭縣羅東鎮純精路一段96號 ' + venue[1] : '', source_conflict: conflict,
    organizer_name: '', images: [...new Set(images)].slice(0, 8),
    cancelled: /取消|延期|停辦|停展/.test(heading + ' ' + body) }
}

export async function fetchLuodongExhibitions(readHtml) {
  const byId = new Map()
  let rawCount = 0
  let url = feed
  for (let page = 1; url; page++) {
    if (page > 50) throw new Error('羅東文化工場清單頁數異常')
    const { next, count } = exhibitionIndex(await readHtml(url), page, byId)
    rawCount += count
    url = next
  }
  const listings = [...byId.values()]
  const items = []
  for (let start = 0; start < listings.length; start += 4) {
    const batch = listings.slice(start, start + 4)
    items.push(...await Promise.all(batch.map(async entry => exhibitionDetail(await readHtml(entry.source_url), entry))))
  }
  return { items, rawCount }
}
