import test from 'node:test'
import assert from 'node:assert/strict'
import { collectActivities } from '../server/services/activity-sources.js'

const feed = 'https://lcwh.e-land.gov.tw/News.aspx?n=2773&sms=13719'
const detail = 'https://lcwh.e-land.gov.tw/News_Content.aspx?n=2773&s=412077'
const photo = 'https://www-ws.e-land.gov.tw/001/Upload/463/relpic/13719/412077/5dd24132-ea97-4c48-a7da-ac860d58af05.jpg'
const heading = '115.11.21~116.03.14 | 虛實交映—日本當代女性藝術家的雙向感知'
async function collect({ title = heading, articleTitle = title, body = '主展場為羅東文化工場天空藝廊。', image = photo, listing } = {}) {
  const row = '<tr><td data-title="上版日期">115-11-06</td><td data-title="主題"><a href="News_Content.aspx?n=2773&amp;s=412077">' + title + '</a></td></tr>'
  const list = listing ?? '<table><tbody>' + row + row + '</tbody></table>'
  const article = '<meta property="og:url" content="' + detail + '"><div id="CCMS_Content"><h3>' + articleTitle + '</h3><div class="essay"><p>' + body + '</p><img src="' + image + '"></div></div>'
  const urls = []
  const [source] = await collectActivities({ sourceIds: ['luodong-cwh'], now: new Date('2026-12-02T00:00:00Z'), fetcher: async url => {
    urls.push(url)
    assert.ok([feed, detail].includes(url))
    return new Response(url === feed ? list : article)
  } })
  return { source, urls }
}

test('the gallery index discovers an exhibition once, with its cross-year dates and matching official poster', async () => {
  const { source, urls } = await collect()
  assert.ok(source?.ok)
  assert.deepEqual(urls, [feed, detail])
  const [item] = source.items
  assert.equal(item.title, '虛實交映—日本當代女性藝術家的雙向感知')
  assert.equal(item.external_id, '412077')
  assert.equal(item.event_date, '2026-11-21')
  assert.equal(item.end_date, '2027-03-14')
  assert.match(item.location, /天空藝廊/)
  assert.deepEqual(item.reasons, [])
  assert.deepEqual(item.images, [photo])
})

test('unknown dates and venues go to review, publication dates and unrelated photos stay out', async () => {
  const { source } = await collect({ title: '四季攝影展', body: '最新展出', image: photo.replace('/412077/', '/999999/') })
  assert.ok(source?.ok)
  const [item] = source.items
  assert.equal(item.event_date, null)
  assert.equal(item.end_date, null)
  assert.ok(item.reasons.includes('缺少活動地點'))
  assert.ok(item.reasons.includes('缺少開始日期'))
  assert.deepEqual(item.images, [])
})

test('a mismatched article or a changed list cannot replace existing exhibition data', async () => {
  for (const options of [{ articleTitle: '另一檔展覽' }, { listing: '<p>網站維護中</p>' }]) {
    assert.equal((await collect(options)).source?.ok, false)
  }
})
test('explicitly labelled exhibition details supply dates and a venue; conflicting dates require review', async () => {
  const body = '展期：2026/11/22～2027/03/14\n展出地點：羅東文化工場天空藝廊'
  const { source } = await collect({ title: '新的冬季展覽', body })
  assert.equal(source.items[0].event_date, '2026-11-22')
  assert.deepEqual(source.items[0].reasons, [])
  const conflict = await collect({ body })
  assert.ok(conflict.source.items[0].reasons.includes('來源日期或場地不一致'))
})
test('new exhibition announcements on a second listing page are discovered without duplicating rows', async () => {
  const second = feed + '&page=2&PageSize=20'
  const row = (id, title) => '<table><tr><td data-title="上版日期">115-11-06</td><td data-title="主題"><a href="News_Content.aspx?n=2773&amp;s=' + id + '">' + title + '</a></td></tr></table>'
  const [s] = await collectActivities({sourceIds:['luodong-cwh'], fetcher: async url => {
    if (url === feed) return new Response(row('11','第一展') + '<a href="/News.aspx?n=2773&amp;sms=13719&amp;page=2&amp;PageSize=20">2</a>')
    if (url === second) return new Response(row('12','第二展'))
    const title = url.endsWith('s=11') ? '第一展' : '第二展'
    return new Response('<meta property="og:url" content="' + url + '"><div id="CCMS_Content"><h3>' + title + '</h3><div class="essay">展覽</div></div>')
  }})
  assert.ok(s.ok)
  assert.deepEqual(s.items.map(i => i.external_id), ['11','12'])
})
test('an ambiguous or conflicting period remains reviewable even when its printed end is in the past', async () => {
  for (const options of [
    { title: '115.12.20~03.14 | 跨年展' },
    { title: '115.12.20~115.03.14 | 日期誤植' },
    { title: '115.10.01~115.11.01 | 日期衝突', body: '展期：2026/11/22～2027/03/14' },
    { title: '115.13.01~115.11.01 | 無效月份' }
  ]) {
    const { source } = await collect(options)
    assert.equal(source.items[0].expired, false)
    assert.ok(source.items[0].reasons.length)
  }
})

test('a prior exhibition venue cannot supply the current exhibition venue', async () => {
  for (const body of ['上一屆於羅東文化工場天空藝廊展出。本屆展出地點另行公告。', '上屆展出地點：羅東文化工場天空藝廊。']) {
    const { source } = await collect({body})
    assert.ok(source.items[0].reasons.includes('缺少活動地點'))
  }
})
