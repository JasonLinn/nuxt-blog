import { dateOnly, taipeiToday } from '../../utils/activity-dates.js'

export function videoLink(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const host = url.hostname.replace(/^(?:www\.|m\.)/, '')
  const path = url.pathname
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id =
      host === 'youtu.be'
        ? path.slice(1)
        : path === '/watch'
        ? url.searchParams.get('v')
        : path.match(/^\/(?:shorts|embed)\/([\w-]{11})\/?$/)?.[1]
    if (!/^[\w-]{11}$/.test(id || '')) return null
    return {
      platform: 'YouTube',
      url: 'https://www.youtube.com/' + (path.startsWith('/shorts/') ? 'shorts/' : 'watch?v=') + id
    }
  }
  if (host === 'instagram.com' && /^\/reel\/[\w-]+\/?$/.test(path))
    return { platform: 'Instagram', url: 'https://www.instagram.com' + path.replace(/\/?$/, '/') }
  if (
    host === 'facebook.com' &&
    (/^\/reel\/\d+\/?$/.test(path) || /^\/[\w.-]+\/videos\/\d+\/?$/.test(path))
  )
    return { platform: 'Facebook', url: 'https://www.facebook.com' + path.replace(/\/$/, '') }
  if (
    host === 'facebook.com' &&
    /^\/watch\/?$/.test(path) &&
    /^\d+$/.test(url.searchParams.get('v') || '')
  )
    return {
      platform: 'Facebook',
      url: 'https://www.facebook.com/watch/?v=' + url.searchParams.get('v')
    }
  if (host === 'tiktok.com' && /^\/@[\w.-]+\/video\/\d+\/?$/.test(path))
    return { platform: 'TikTok', url: 'https://www.tiktok.com' + path.replace(/\/$/, '') }
  return null
}

const compact = (value) =>
  String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]/gu, '')
const towns = /宜蘭|羅東|礁溪|頭城|蘇澳|冬山|五結|三星|員山|壯圍|大同鄉|南澳/g
const visual =
  /實拍|現場|直擊|花絮|精華|導覽|記錄|紀錄|盛況|回顧|逛展|開幕|登場|起跑|完賽|巡禮|預告片|文宣影片|特展亮點|after.?movie|#shorts\b|#reels?\b/i

export function eventTerms(title) {
  const clean = String(title || '')
    .replace(/[—－]/g, '｜')
    .normalize('NFKC')
    .replace(/20\d{2}年?|第\s*\d+\s*屆/g, '')
    .trim()
  return clean
    .split(/[｜|—－]/)
    .map((s) => s.replace(/^[「《【\s]+|[」》】\s]+$/g, '').trim())
    .filter((s) => compact(s).length >= 4)
}

// Require the original video's event name. A publication timestamp by itself
// cannot turn an older clip of the same venue into a previous edition.
export function matchEdition(event, clip, today) {
  const start = dateOnly(event.event_date),
    end = dateOnly(event.end_date) || start
  if (!start) return null
  const year = Number(start.slice(0, 4))
  const [name, subtitle] = eventTerms(event.title)
  const title = String(clip.title || '').normalize('NFKC')
  const normalized = compact(title)
  if (
    !name ||
    !normalized.includes(compact(name)) ||
    /報名|取消|延期|延至|延後|順延|改期|異動|徵件|說明會|爭議|代跑|抽獎|去年|上屆|上年度/.test(
      title
    )
  )
    return null
  const subject = compact(subtitle).replace(/(?:歌仔戲)?特展$/, '')
  const subtitleMatches = Boolean(
    subtitle &&
      (normalized.includes(compact(subtitle)) ||
        (subject.length >= 3 && normalized.includes(subject) && normalized.includes('特展')))
  )
  const nameNeedsContext =
    compact(event.location).includes(compact(name)) || (subtitle && compact(name).length <= 5)
  if (nameNeedsContext && !subtitleMatches) return null
  const places = (event.title + String(event.location || '')).match(towns) || []
  const local = places.some((place) => title.includes(place))
  const localChannel = places.some((place) => String(clip.creator || '').includes(place))
  if (
    !subtitleMatches &&
    !local &&
    /台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|花蓮|台東|臺東/.test(title)
  )
    return null
  if ((!local && !localChannel && !subtitleMatches) || !visual.test(title)) return null
  const years = new Set(
    [...title.matchAll(/(?<!\d)(20\d{2})(?!\d)|(1\d{2})年/g)].map((m) =>
      m[1] ? Number(m[1]) : Number(m[2]) + 1911
    )
  )
  if (years.size > 1) return null
  const published = dateOnly(clip.published)
  const edition = years.size
    ? [...years][0]
    : published && published >= start && published <= end
    ? year
    : null
  if (edition !== year && edition !== year - 1) return null
  if (published && today && published > today) return null
  const trailer = /預告片/.test(title)
  if (
    !trailer &&
    edition === year &&
    ((published && published < start) || (today && today < start))
  )
    return null
  if (!trailer && published && Number(published.slice(0, 4)) < edition) return null
  // A numbered edition distinguishes consecutive editions of the same series.
  const eventNumber = String(event.title).match(/第\s*(\d+)\s*屆/)
  const clipNumber = title.match(/第\s*(\d+)\s*屆/)
  if (
    eventNumber &&
    (!clipNumber || Number(clipNumber[1]) !== Number(eventNumber[1]) - (year - edition))
  )
    return null
  return edition
}

// Called only with a canonical single-video URL returned by videoLink.
function platformPlayer(link) {
  const url = new URL(link.url)
  const parts = url.pathname.split('/').filter(Boolean)
  if (link.platform === 'YouTube') {
    const id = url.searchParams.get('v') || parts[1]
    return {
      embedUrl: 'https://www.youtube-nocookie.com/embed/' + id + '?playsinline=1',
      vertical: parts[0] === 'shorts'
    }
  }
  if (link.platform === 'Instagram') {
    return { embedUrl: link.url + 'embed/', vertical: true }
  }
  if (link.platform === 'TikTok') {
    return {
      embedUrl: 'https://www.tiktok.com/player/v1/' + parts.at(-1) + '?autoplay=0',
      vertical: true
    }
  }
  const params = new URLSearchParams({ href: link.url, show_text: 'false', autoplay: 'false' })
  return {
    embedUrl: 'https://www.facebook.com/plugins/video.php?' + params,
    vertical: parts[0] === 'reel'
  }
}

export function publicVideo(event, now = new Date()) {
  const state = event.video_lookup
  const clip = state?.clip
  const key = [
    event.title,
    dateOnly(event.event_date),
    dateOnly(event.end_date) || dateOnly(event.event_date),
    event.location || ''
  ]
  const link = videoLink(clip?.url)
  if (
    !link ||
    !clip.creator ||
    !clip.title ||
    !Number.isFinite(Date.parse(state.validUntil)) ||
    Date.parse(state.validUntil) <= now.getTime() ||
    JSON.stringify(key) !== JSON.stringify(state.key) ||
    ![Number(key[1]?.slice(0, 4)), Number(key[1]?.slice(0, 4)) - 1].includes(clip.year)
  )
    return null
  return {
    ...link,
    ...platformPlayer(link),
    title: clip.title,
    creator: clip.creator,
    year: clip.year,
    previous: clip.year < Number(key[1].slice(0, 4)),
    index: clip.index
  }
}

export async function discoverVideo(event, options = {}) {
  const { searchVideos, verifyOriginal } = await import('./activity-video-providers.js')
  const now = options.now || new Date()
  const search = options.search || searchVideos,
    verify = options.verify || verifyOriginal
  const today = taipeiToday(now)
  const currentYear = Number(dateOnly(event.event_date)?.slice(0, 4))
  let incomplete = false
  const verified = []
  let previousUnavailable = false
  async function verifyCandidates(list) {
    const seen = new Set(verified.map((clip) => clip.url))
    for (const c of list) {
      const link = videoLink(c.url)
      if (!link || seen.has(link.url)) continue
      seen.add(link.url)
      try {
        const original = await verify(c, options.signal)
        if (!original?.creator) continue
        // Editorial selections are bound to the event key when claimed from the DB.
        const sameReviewedFilm =
          c === options.previous &&
          c.index === 'editorial' &&
          original.title === c.title &&
          original.creator === c.creator &&
          [currentYear, currentYear - 1].includes(c.year)
        const year = sameReviewedFilm ? c.year : matchEdition(event, original, today)
        if (year)
          verified.push({
            ...link,
            title: original.title.slice(0, 300),
            creator: original.creator.slice(0, 160),
            year,
            published: dateOnly(original.published),
            index: c.index || null
          })
      } catch {
        incomplete = true
        if (c === options.previous) previousUnavailable = true
      }
    }
  }
  if (options.previous) {
    await verifyCandidates([options.previous])
    if (verified.length) return { clip: verified[0], incomplete, previousUnavailable }
  }
  try {
    const result = await search(event, { today, signal: options.signal })
    incomplete ||= result.incomplete
    await verifyCandidates(result.candidates)
  } catch {
    incomplete = true
  }
  if (options.fallbackSearch && !verified.length) {
    try {
      const extra = await options.fallbackSearch(event, {
        today,
        signal: options.signal
      })
      await verifyCandidates(extra)
    } catch {
      incomplete = true
    }
  }
  verified.sort(
    (a, b) =>
      b.year - a.year ||
      Number(/實拍|直擊|精華|現場|導覽/.test(b.title)) -
        Number(/實拍|直擊|精華|現場|導覽/.test(a.title)) ||
      String(b.published || '').localeCompare(String(a.published || ''))
  )
  return { clip: verified[0] || null, incomplete, previousUnavailable }
}
