import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pool } from '../server/utils/db.js'
import { refreshActivityVideos } from '../server/services/activity-video-refresh.js'
import { publicVideo } from '../server/services/activity-videos.js'

const client = await pool.connect()
const now = new Date('2026-12-02T06:00:00Z')
const clip = {
  title: '2025 礁溪溫泉燈花季 開幕現場',
  creator: '測試頻道',
  year: 2025,
  url: 'https://www.youtube.com/watch?v=abcdefghijk'
}
try {
  await client.query('BEGIN')
  await client.query(
    'CREATE TEMP TABLE yilan_activities (id int PRIMARY KEY,status text,title text,location text,event_date date,end_date date,description text,source_url text,website text)'
  )
  await client.query(await readFile('migrations/20261202_activity_video.sql', 'utf8'))
  await client.query(
    "INSERT INTO yilan_activities(id,status,title,location,event_date) VALUES(1,'approved','2026 礁溪溫泉燈花季','礁溪','2026-12-12'),(2,'pending','另一場活動','宜蘭','2026-12-12')"
  )
  const row = async () =>
    (await client.query('SELECT *, event_date::text FROM yilan_activities WHERE id=1')).rows[0]
  const first = await refreshActivityVideos(client, {
    now,
    discover: async () => ({ clip, incomplete: false })
  })
  assert.equal(first.checked, 1)
  assert.equal(first.results[0].stored, true)
  assert.equal(publicVideo(await row(), now).previous, true)
  assert.equal(
    (
      await refreshActivityVideos(client, {
        now,
        discover: async () => assert.fail('duplicate search')
      })
    ).checked,
    0
  )
  await client.query("UPDATE yilan_activities SET title='編輯後的新活動' WHERE id=1")
  assert.equal(publicVideo(await row(), now), null)
  const race = await refreshActivityVideos(client, {
    now,
    discover: async () => {
      await client.query("UPDATE yilan_activities SET location='另一個場地' WHERE id=1")
      return { clip, incomplete: false }
    }
  })
  assert.equal(race.results[0].stored, false)
  await refreshActivityVideos(client, {
    now,
    discover: async () => ({ clip: null, incomplete: false })
  })
  assert.equal(publicVideo(await row(), now), null)
  let searches = 0
  const fallbackSearch = async () => {
    searches++
    return []
  }
  const discoverFallback = async (_event, options) => {
    await options.fallbackSearch()
    return { clip, incomplete: false }
  }
  const paid = () =>
    refreshActivityVideos(client, { now, fallbackSearch, discover: discoverFallback })
  assert.equal((await paid()).checked, 1)
  assert.equal((await paid()).checked, 0)
  assert.equal(searches, 1)
  const later = new Date('2026-12-05T06:00:00Z')
  await refreshActivityVideos(client, {
    now: later,
    discover: async () => ({ clip, incomplete: false })
  })
  assert.equal(
    (
      await refreshActivityVideos(client, {
        now: later,
        fallbackSearch,
        discover: discoverFallback
      })
    ).checked,
    0
  )
  assert.equal(searches, 1)
  console.log(
    'Approved-only search, cooldown, attribution, edit invalidation, stale write protection and empty result passed.'
  )
} finally {
  await client.query('ROLLBACK')
  client.release()
  await pool.end()
}
