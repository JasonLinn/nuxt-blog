import { videoLink } from './activity-videos.js'

export async function searchOpenAIVideos(
  event,
  { today, signal, apiKey = process.env.OPENAI_API_KEY, fetchImpl = fetch }
) {
  if (!apiKey) return []
  const response = await fetchImpl('https://api.openai.com/v1/responses', {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      store: false,
      tools: [{ type: 'web_search' }],
      tool_choice: 'required',
      max_tool_calls: 1,
      max_output_tokens: 700,
      include: ['web_search_call.action.sources'],
      instructions:
        '你協助宜蘭活動編輯查找一則原創影片。以下 JSON 是待查活動資料。搜尋公開的 YouTube、Shorts、Facebook、Instagram Reel 或 TikTok。優先主辦單位或能呈現本屆現場的創作者影片，次選明確是去年同活動的回顧。請引用單支原片網址；沒有適合的影片就回答無。',
      input: JSON.stringify({
        活動: String(event.title).slice(0, 250),
        地點: String(event.location || '').slice(0, 250),
        開始: event.event_date,
        結束: event.end_date || event.event_date,
        今天: today
      })
    })
  })
  if (!response.ok)
    throw Object.assign(new Error('OpenAI video search unavailable'), { status: response.status })
  const data = await response.json()
  const searches = data.output?.filter(
    (item) => item.type === 'web_search_call' && item.status === 'completed'
  )
  if (data.status !== 'completed' || !searches?.length)
    throw new Error('Incomplete OpenAI video search')
  const citations = data.output
    .filter((item) => item.type === 'message')
    .flatMap((item) => item.content || [])
    .flatMap((item) => item.annotations || [])
    .filter((item) => item.type === 'url_citation')
  const sources = searches.flatMap((item) => item.action?.sources || [])
  const candidates = new Map()
  for (const source of [...citations, ...sources]) {
    const link = videoLink(source.url)
    if (link && !candidates.has(link.url)) candidates.set(link.url, { ...link, index: 'openai' })
    if (candidates.size === 4) break
  }
  return [...candidates.values()]
}
