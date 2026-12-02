import test from 'node:test'
import assert from 'node:assert/strict'
import { discoverVideo, matchEdition } from '../server/services/activity-videos.js'
import { searchOpenAIVideos } from '../server/services/activity-video-openai.js'

const show = {
  title: '正港宜蘭－烏石港正口兩百年特展',
  location: '宜蘭縣立蘭陽博物館',
  event_date: '2026-04-13',
  end_date: '2027-05-18'
}
const url = 'https://www.youtube.com/watch?v=jzgT1Iiz0hs'
const current = {
  url,
  title: '【正港宜蘭－烏石港正口兩百年特展】文宣影片',
  creator: '宜蘭縣立蘭陽博物館',
  published: '2026-04-20'
}
const now = new Date('2026-12-02T02:00:00Z')

test('a reviewed previous-edition film is revalidated without searching again', async () => {
  const event = { title: '2027 杏輝宜蘭馬拉松', location: '宜蘭', event_date: '2027-04-10' }
  const previous = {
    url,
    year: 2026,
    title: '2026杏輝宜蘭馬拉松 跑進蘭陽平原感受春日活力',
    creator: '宜蘭新聞',
    index: 'editorial'
  }
  let searches = 0
  const search = async () => {
    searches++
    return { candidates: [], incomplete: false }
  }
  const fallbackSearch = async () => {
    searches++
    return []
  }
  const result = await discoverVideo(event, {
    now,
    previous,
    verify: async () => previous,
    search,
    fallbackSearch
  })
  assert.equal(result.clip?.year, 2026)
  assert.equal(searches, 0)
  const changed = await discoverVideo(event, {
    now,
    previous,
    verify: async () => ({ ...previous, title: '另一場活動' }),
    search,
    fallbackSearch
  })
  assert.equal(changed.clip, null)
})

test('only original platform links returned by web search can be used', async () => {
  let request
  const result = await searchOpenAIVideos(show, {
    apiKey: 'fixture',
    today: '2026-12-02',
    fetchImpl: async (endpoint, options) => {
      assert.equal(endpoint, 'https://api.openai.com/v1/responses')
      request = JSON.parse(options.body)
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'web_search_call',
            status: 'completed',
            action: { sources: [{ url: 'https://www.youtube.com/@museum' }] }
          },
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: 'https://youtu.be/abcdefghijk',
                annotations: [{ type: 'url_citation', url: url + '&utm_source=openai' }]
              }
            ]
          }
        ]
      })
    }
  })
  assert.equal(request.max_tool_calls, 1)
  assert.equal(request.store, false)
  assert.deepEqual(
    result.map((x) => x.url),
    [url]
  )
})

test('missing current clip invokes the fallback; existing current film saves a search', async () => {
  let calls = 0
  const fallbackSearch = async () => {
    calls++
    return [current]
  }
  const options = {
    now,
    fallbackSearch,
    verify: async (c) => c,
    search: async () => ({ candidates: [], incomplete: false })
  }
  assert.equal((await discoverVideo(show, options)).clip.url, url)
  assert.equal((await discoverVideo(show, { ...options, previous: current })).clip.url, url)
  assert.equal(calls, 1)
})

test('an official cross-year exhibition highlight has the identity of its opening edition', () => {
  const event = {
    title: '世紀初戀－楊麗花歌仔戲特展',
    location: '宜蘭傳藝園區',
    event_date: '2025-12-25',
    end_date: '2027-03-01'
  }
  const clip = {
    title: '✨世紀初戀楊麗花 特展亮點帶你看✨',
    creator: '宜蘭傳藝園區(NCFTA Yilan Park)',
    published: '2026-01-11'
  }
  assert.equal(matchEdition(event, clip, '2026-12-02'), 2025)
  assert.equal(
    matchEdition(event, { ...clip, title: '世紀初戀 王家班特展亮點' }, '2026-12-02'),
    null
  )
})

test('a fallback can verify an undated original previously linked by the activity', async () => {
  const result = await discoverVideo(show, {
    now,
    search: async () => ({ candidates: [{ url }], incomplete: false }),
    fallbackSearch: async () => [{ url, index: 'openai' }],
    verify: async (c) => ({
      ...current,
      published: c.index === 'openai' ? current.published : null
    })
  })
  assert.equal(result.clip?.url, url)
})
