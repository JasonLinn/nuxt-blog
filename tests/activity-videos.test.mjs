import test from 'node:test'
import assert from 'node:assert/strict'
import {
  videoLink,
  matchEdition,
  discoverVideo,
  publicVideo
} from '../server/services/activity-videos.js'

const event = {
  title: '2026礁溪溫泉馬拉松',
  event_date: '2026-12-12',
  end_date: '2026-12-12',
  location: '宜蘭縣礁溪鄉'
}
const clip = {
  title: '2025 礁溪溫泉馬拉松 現場精華',
  creator: '宜蘭新聞',
  published: '2025-12-14',
  url: 'https://www.youtube.com/watch?v=abcdefghijk'
}
const now = new Date('2026-12-13T00:00:00Z')
test('only individual public video links are eligible', () => {
  assert.equal(videoLink('https://youtu.be/abcdefghijk?t=20').url, clip.url)
  for (const url of [
    'https://www.facebook.com/reel/hashtag/?q=test',
    'https://www.instagram.com/account/',
    'https://youtu.be.invalid/abcdefghijk',
    'javascript:alert(1)'
  ])
    assert.equal(videoLink(url), null)
  assert.equal(videoLink('https://www.facebook.com/reel/123456789').platform, 'Facebook')
  assert.equal(videoLink('https://www.instagram.com/reel/Abc_123/').platform, 'Instagram')
})

test('event identity and evidence of the edition are required', () => {
  assert.equal(matchEdition(event, clip), 2025)
  for (const title of [
    '2024 礁溪溫泉馬拉松 現場精華',
    '2025 台北馬拉松現場',
    '2026 礁溪溫泉馬拉松 報名開放',
    '2026 礁溪溫泉馬拉松 回顧2024現場'
  ])
    assert.equal(matchEdition(event, { ...clip, title }), null)
  assert.equal(
    matchEdition(event, { ...clip, title: '礁溪溫泉馬拉松精華', published: '2025-12-14' }),
    null
  )
  assert.equal(
    matchEdition(event, { ...clip, title: '礁溪溫泉馬拉松終點現場', published: '2026-12-12' }),
    2026
  )
})

test('only one verified current clip wins over last year, and no suitable clip stays empty', async () => {
  const current = {
    ...clip,
    title: '2026礁溪溫泉馬拉松起跑現場',
    url: 'https://www.youtube.com/watch?v=lmnopqrstuv',
    published: '2026-12-12'
  }
  const search = async () => ({ candidates: [clip, current], incomplete: false })
  const verify = async (c) => c
  const result = await discoverVideo(event, { search, verify, now })
  assert.equal(result.clip.url, current.url)
  assert.equal(result.clip.year, 2026)
  assert.equal(
    (await discoverVideo(event, { search, verify: async (c) => (c === current ? null : c), now }))
      .clip.year,
    2025
  )
  assert.equal((await discoverVideo(event, { search, verify: async () => null, now })).clip, null)
  assert.equal(
    (
      await discoverVideo(event, {
        search: async () => {
          throw Error()
        },
        verify,
        now
      })
    ).incomplete,
    true
  )
})

test('the public detail suppresses video after an event edit or evidence expiry', () => {
  const state = {
    key: [event.title, event.event_date, event.end_date, event.location],
    clip: { ...clip, platform: 'YouTube', year: 2025, index: 'observe' },
    validUntil: '2026-12-25T00:00:00Z'
  }
  assert.equal(publicVideo({ ...event, video_lookup: state }, now).year, 2025)
  assert.equal(publicVideo({ ...event, title: '新活動', video_lookup: state }, now), null)
  assert.equal(publicVideo({ ...event, video_lookup: state }, new Date('2027-01-01')), null)
})
test('a postponement notice is not footage of the current event', () => {
  const festival = { ...event, title: '2026草嶺古道芒花季' }
  assert.equal(
    matchEdition(festival, {
      title: '受颱風影響 2026 草嶺古道芒花季 開幕日延至11月14日',
      creator: '宜蘭新聞'
    }),
    null
  )
})
test('an event distinguished only by its venue or a different named exhibition is not a match', () => {
  const show = { ...event, title: '羅東文化工場｜四季創作展', location: '羅東文化工場' }
  assert.equal(
    matchEdition(show, { title: '2026 羅東文化工場 另一檔展覽開幕', creator: '宜蘭新聞' }),
    null
  )
})
test('a search result cannot publish a mislabeled, missing or private original', async (t) => {
  const { verifyOriginal } = await import('../server/services/activity-video-providers.js')
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ type: 'video', title: '另一場比賽', author_name: '宜蘭新聞' })
  )
  const lookup = () =>
    discoverVideo(event, {
      now,
      search: async () => ({ candidates: [clip], incomplete: false }),
      verify: verifyOriginal
    })
  assert.equal((await lookup()).clip, null)
  assert.equal(new URL(fetch.mock.calls[0].arguments[0]).hostname, 'www.youtube.com')
  fetch.mock.mockImplementation(async () => new Response(null, { status: 404 }))
  assert.equal((await lookup()).clip, null)
})

test('an unavailable index does not suppress a qualifying local-news clip', async (t) => {
  const { searchVideos } = await import('../server/services/activity-video-providers.js')
  t.mock.method(globalThis, 'fetch', async (value) => {
    const url = new URL(value)
    if (url.hostname === 'www.bignews.tw')
      return Response.json([
        {
          content: { rendered: '<iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe>' }
        }
      ])
    return new Response(null, { status: 503 })
  })
  const result = await searchVideos(event, { today: '2026-12-13' })
  assert.equal(result.incomplete, true)
  assert.equal(result.candidates[0].url, clip.url)
})
test('a local channel cannot establish the identity of a different subtitled exhibition', () => {
  const show = {
    title: '虛實交映—日本當代女性藝術家的雙向感知',
    location: '宜蘭縣羅東鎮 羅東文化工場天空藝廊',
    event_date: '2026-11-21',
    end_date: '2027-03-14'
  }
  for (const title of [
    '2025 虛實交映—台北光雕藝術展 開幕現場',
    '2026 虛實交映—台北青年攝影展 開幕現場',
    '2026 虛實交映—另一檔展覽 開幕現場'
  ]) {
    assert.equal(matchEdition(show, { title, creator: '宜蘭新聞' }), null)
  }
  assert.equal(
    matchEdition(show, {
      title: '2026 虛實交映 日本當代女性藝術家的雙向感知 開幕現場',
      creator: '獨立創作者'
    }),
    2026
  )
})

test('a video released before opening cannot be footage of the current event', () => {
  const title = '2026 礁溪溫泉馬拉松 起跑現場'
  assert.equal(matchEdition(event, { title, published: '2026-01-01', creator: '宜蘭新聞' }), null)
  assert.equal(
    matchEdition(event, {
      title: '2026 礁溪溫泉馬拉松 預告片',
      published: '2026-12-01',
      creator: '宜蘭新聞'
    }),
    2026
  )
})

test('activity detail exposes only supported original platform players', () => {
  const sources = [
    [
      'https://www.youtube.com/watch?v=abcdefghijk',
      'https://www.youtube-nocookie.com/embed/abcdefghijk?playsinline=1',
      false
    ],
    [
      'https://www.youtube.com/shorts/abcdefghijk',
      'https://www.youtube-nocookie.com/embed/abcdefghijk?playsinline=1',
      true
    ],
    [
      'https://www.instagram.com/reel/Abc_123/',
      'https://www.instagram.com/reel/Abc_123/embed/',
      true
    ],
    [
      'https://www.tiktok.com/@creator/video/123456789',
      'https://www.tiktok.com/player/v1/123456789?autoplay=0',
      true
    ],
    [
      'https://www.facebook.com/reel/123456789',
      'https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Freel%2F123456789&show_text=false&autoplay=false',
      true
    ]
  ]
  for (const [url, src, vertical] of sources) {
    const video_lookup = {
      key: [event.title, event.event_date, event.end_date, event.location],
      clip: { ...clip, url, year: 2025 },
      validUntil: '2026-12-25T00:00:00Z'
    }
    const video = publicVideo({ ...event, video_lookup }, now)
    assert.equal(video.embedUrl, src)
    assert.equal(video.vertical, vertical)
    assert.equal(video.url, url)
  }
  const invalid = {
    key: [event.title, event.event_date, event.end_date, event.location],
    clip: { ...clip, url: 'https://unrelated.example/player', year: 2025 },
    validUntil: '2026-12-25T00:00:00Z'
  }
  assert.equal(publicVideo({ ...event, video_lookup: invalid }, now), null)
})
