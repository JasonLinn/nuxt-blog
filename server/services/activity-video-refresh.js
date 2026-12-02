import { randomUUID } from 'node:crypto'
import { discoverVideo } from './activity-videos.js'
import { taipeiToday } from '../../utils/activity-dates.js'

// Bind a selection to the public event facts. Changed events hide the old video
// immediately, even when an earlier network lookup is still in flight.
const identity =
  "jsonb_build_array(a.title, a.event_date::text, COALESCE(a.end_date,a.event_date)::text, COALESCE(a.location,''))"
export async function refreshActivityVideos(
  db,
  { activityId = null, discover = discoverVideo, now = new Date(), fallbackSearch } = {}
) {
  const budget = fallbackSearch ? 47000 : 18000
  const deadline = Date.now() + budget
  const signal = AbortSignal.timeout(budget)
  const results = []
  do {
    const batch = await refreshBatch(db, { activityId, discover, now, signal, fallbackSearch })
    if (batch.incomplete) return { checked: results.length, results, incomplete: true }
    results.push(...batch.results)
    if (activityId || fallbackSearch || batch.checked < 4) break
  } while (Date.now() < deadline - 3000)
  return { checked: results.length, results }
}

async function refreshBatch(db, { activityId, discover, now, signal, fallbackSearch }) {
  const stamp = now.toISOString(),
    token = randomUUID()
  try {
    const { rows } = await db.query(
      `
      WITH due AS (
        SELECT a.id FROM yilan_activities a
        WHERE a.status='approved' AND COALESCE(a.end_date,a.event_date) >= $1::date
          AND ($2::int IS NULL OR a.id=$2)
          AND (a.video_lookup->'key' IS DISTINCT FROM ${identity} OR
            CASE WHEN $5::boolean THEN
              (a.video_lookup->>'token' IS NULL OR (a.video_lookup->>'after')::timestamptz <= $3::timestamptz)
              AND (a.video_lookup->>'aiAfter' IS NULL OR (a.video_lookup->>'aiAfter')::timestamptz <= $3::timestamptz)
              AND (a.video_lookup->'clip'->>'year' IS DISTINCT FROM to_char(a.event_date,'YYYY') OR (a.video_lookup->>'validUntil')::timestamptz <= $3::timestamptz)
            ELSE (a.video_lookup->>'after')::timestamptz <= $3::timestamptz END)
        ORDER BY (CASE WHEN $5::boolean THEN a.video_lookup->>'aiAfter' ELSE a.video_lookup->>'after' END)::timestamptz ASC NULLS FIRST, a.id DESC
        LIMIT $6 FOR UPDATE SKIP LOCKED
      )
      UPDATE yilan_activities a SET video_lookup =
        (CASE WHEN a.video_lookup->'key' = ${identity} THEN a.video_lookup ELSE '{}'::jsonb END)
        || jsonb_build_object('key',${identity},'token',$4::text,'after',$3::timestamptz + interval '2 minutes')
        || (CASE WHEN $5::boolean THEN jsonb_build_object('aiAfter',$3::timestamptz + interval '7 days') ELSE '{}'::jsonb END)
      FROM due WHERE a.id=due.id
      RETURNING a.id,a.title,a.event_date::text,a.end_date::text,a.location,a.website,a.source_url,a.description,a.video_lookup`,
      [taipeiToday(now), activityId, stamp, token, Boolean(fallbackSearch), fallbackSearch ? 3 : 4]
    )
    const outcomes = await Promise.allSettled(
      rows.map(async (row) => {
        const result = await discover(row, {
          previous: row.video_lookup.clip,
          fallbackSearch,
          now,
          signal
        })
        const days = result.incomplete
          ? 1
          : result.clip?.year === Number(row.event_date.slice(0, 4))
          ? 7
          : 2
        const keepPrevious =
          !result.clip &&
          result.previousUnavailable &&
          Date.parse(row.video_lookup.validUntil) > now.getTime()
        const validUntil = keepPrevious
          ? row.video_lookup.validUntil
          : new Date(now.getTime() + 14 * 86400000).toISOString()
        const after = new Date(now.getTime() + days * 86400000).toISOString()
        const state = {
          key: row.video_lookup.key,
          aiAfter: row.video_lookup.aiAfter,
          clip: keepPrevious ? row.video_lookup.clip : result.clip,
          validUntil,
          after
        }
        const stored = await db.query(
          `UPDATE yilan_activities a SET video_lookup=$1::jsonb WHERE a.id=$2 AND a.status='approved'
        AND a.video_lookup->>'token'=$3 AND a.video_lookup->'key'=${identity}`,
          [JSON.stringify(state), row.id, token]
        )
        return {
          id: row.id,
          stored: stored.rowCount === 1,
          found: !!result.clip,
          incomplete: result.incomplete
        }
      })
    )
    return {
      checked: rows.length,
      results: outcomes.map((r) => (r.status === 'fulfilled' ? r.value : { incomplete: true }))
    }
  } catch (error) {
    // Video is optional. Even a missing migration must not fail or undo publication.
    console.warn('Activity video lookup unavailable', error.code || 'lookup_error')
    return { checked: 0, incomplete: true }
  }
}
