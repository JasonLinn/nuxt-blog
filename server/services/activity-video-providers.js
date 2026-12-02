import { parse } from 'node-html-parser'
import { get } from 'node:https'
import { videoLink, eventTerms, matchEdition } from './activity-videos.js'

// Only fixed provider endpoints and canonical links returned by videoLink are fetched.
async function responseText(url, signal, headers = {}) {
  const timeout = AbortSignal.timeout(6500)
  const response = await fetch(url, {
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers
  })
  if (!response.ok)
    throw Object.assign(new Error('Video source unavailable'), { status: response.status })
  const parts = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.length
    if (length > 2_000_000) throw new Error('Video response exceeds limit')
    parts.push(chunk)
  }
  return Buffer.concat(parts).toString('utf8')
}

const json = async (url, signal, headers) => JSON.parse(await responseText(url, signal, headers))
function endpoint(base, params) {
  const url = new URL(base)
  url.search = new URLSearchParams(params)
  return url
}
function originalLinks(text) {
  return [
    ...String(text || '')
      .replaceAll('&amp;', '&')
      .matchAll(/https:\/\/[^\s<>"'，。；）】]+/g)
  ]
    .map((m) => videoLink(m[0]))
    .filter(Boolean)
}

async function fromObserve(event, q, today, signal) {
  const year = Number(String(event.event_date).slice(0, 4))
  const params = { q, from: year - 1 + '-01-01', to: today, limit: '12' }
  if (params.from > today) return []
  const response = await json(endpoint('https://youtube.observe.tw/api/v1/videos', params), signal)
  if (!Array.isArray(response.data?.rows)) throw new Error('Unrecognized video index')
  return response.data.rows
    .map((v) => ({
      url: v.youtubeUrl,
      title: v.title,
      creator: v.channelTitle,
      published: v.publishedAt,
      index: 'observe'
    }))
    .filter((v) => matchEdition(event, v, today))
}

async function fromLocalNews(event, q, today, signal) {
  const year = Number(String(event.event_date).slice(0, 4))
  if (year - 1 + '-01-01' > today) return []
  const articles = await json(
    endpoint('https://www.bignews.tw/wp-json/wp/v2/posts', {
      search: q,
      after: year - 1 + '-01-01T00:00:00',
      per_page: '6',
      _fields: 'content'
    }),
    signal
  )
  if (!Array.isArray(articles)) throw new Error('Unrecognized news index')
  return articles
    .flatMap((a) =>
      originalLinks(a.content?.rendered).map((link) => ({ ...link, index: 'local-news' }))
    )
    .slice(0, 6)
}

// Optional wider discovery includes creators whose clips are not in local reporting.
async function fromBrave(q, signal) {
  const key = process.env.BRAVE_SEARCH_API_KEY
  if (!key) return []
  const result = await json(
    endpoint('https://api.search.brave.com/res/v1/videos/search', {
      q: q + ' 宜蘭',
      country: 'TW',
      search_lang: 'zh-hant',
      count: '12'
    }),
    signal,
    { 'X-Subscription-Token': key }
  )
  if (!Array.isArray(result.results)) throw new Error('Unrecognized video search results')
  return result.results
    .flatMap((row) => {
      const link = videoLink(row.url)
      return link ? [{ ...link, index: 'brave' }] : []
    })
    .slice(0, 6)
}

export async function searchVideos(event, { today, signal }) {
  const [name] = eventTerms(event.title)
  if (!name) return { candidates: [], incomplete: false }
  const q = name.slice(0, 100)
  const results = await Promise.allSettled([
    fromObserve(event, q, today, signal),
    fromLocalNews(event, q, today, signal),
    fromBrave(q, signal)
  ])
  const links = originalLinks(
    [event.source_url, event.website, event.description].filter(Boolean).join(' ')
  ).slice(0, 4)
  return {
    candidates: [...results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])), ...links],
    incomplete: results.some((r) => r.status === 'rejected')
  }
}

// YouTube oEmbed omits the upload date. Read the original watch page's public
// structured metadata for undated web-search results; never use a model's date.
async function youtubePublishDate(link, signal) {
  const id = new URL(link.url).searchParams.get('v') || link.url.split('/').at(-1)
  const timeout = AbortSignal.timeout(6500)
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  return new Promise((resolve, reject) => {
    const request = get(
      'https://www.youtube.com/watch?v=' + id,
      {
        signal: requestSignal,
        maxHeaderSize: 131072
      },
      async (response) => {
        try {
          if (response.statusCode !== 200) {
            response.resume()
            resolve(null)
            return
          }
          let text = ''
          response.setEncoding('utf8')
          for await (const chunk of response) {
            text += chunk
            const date =
              text.match(/<meta\s+itemprop="datePublished"\s+content="(\d{4}-\d\d-\d\d)/)?.[1] ||
              text.match(
                /"playerMicroformatRenderer"\s*:\s*\{[\s\S]{0,45000}?"publishDate"\s*:\s*"(\d{4}-\d\d-\d\d)/
              )?.[1]
            if (date) {
              resolve(date)
              return
            }
            if (text.length > 2000000) break
          }
          resolve(null)
        } catch (error) {
          reject(error)
        }
      }
    )
    request.on('error', reject)
  })
}

export async function verifyOriginal(candidate, signal) {
  const link = videoLink(candidate.url)
  if (!link) return null
  try {
    if (link.platform === 'YouTube' || link.platform === 'TikTok') {
      const base =
        link.platform === 'YouTube'
          ? 'https://www.youtube.com/oembed'
          : 'https://www.tiktok.com/oembed'
      const data = await json(endpoint(base, { url: link.url, format: 'json' }), signal)
      if (data.type !== 'video' || !data.author_name || !data.title) return null
      return {
        title: data.title,
        creator: data.author_name,
        published:
          candidate.published ||
          (candidate.index === 'openai' && link.platform === 'YouTube'
            ? await youtubePublishDate(link, signal)
            : null)
      }
    }
    const page = parse(await responseText(link.url, signal))
    const meta = (key) =>
      page
        .querySelector('meta[property="' + key + '"],meta[name="' + key + '"]')
        ?.getAttribute('content')
        ?.trim()
    const canonical = videoLink(meta('og:url'))
    if (
      canonical?.url !== link.url ||
      !(meta('og:video') || meta('og:video:url') || /^video/.test(meta('og:type') || ''))
    )
      return null
    const creator = meta('twitter:creator') || meta('author')
    const title = meta('og:title')
    if (!creator || !title || /^https?:/.test(creator)) return null
    return {
      title,
      creator,
      published: meta('article:published_time') || meta('video:release_date') || null
    }
  } catch (error) {
    if ([400, 401, 403, 404, 410].includes(error.status)) return null
    throw error
  }
}
