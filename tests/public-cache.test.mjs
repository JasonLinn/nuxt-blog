import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { createSnapshotCache } from '../server/utils/public-cache.js'
import { groupsChangedBy } from '../server/utils/public-cache-rules.js'
import { listHomestays } from '../server/utils/public-homestays.js'
import { listArticles } from '../server/utils/public-articles.js'

function memory() {
  const items = new Map()
  return {
    items,
    get: async (key) => items.get(key) ?? null,
    set: async (key, value) => void items.set(key, structuredClone(value))
  }
}
function setup(options = {}) {
  const clock = { now: 1_000_000 }
  const store = options.store || memory()
  return {
    clock,
    store,
    cache: createSnapshotCache({ store: () => store, now: () => clock.now, freshMs: 1000 })
  }
}

test('repeat reads use one database load until the snapshot expires', async () => {
  const { cache, clock } = setup()
  let loads = 0
  const load = async () => ({ loads: ++loads, at: new Date(0) })
  const first = await cache.read('articles', load)
  assert.deepEqual(first, { loads: 1, at: '1970-01-01T00:00:00.000Z' })
  assert.deepEqual(await cache.read('articles', load), first)
  clock.now += 1001
  assert.equal((await cache.read('articles', load)).loads, 2)
})

test('concurrent misses share one database load', async () => {
  const { cache } = setup()
  let loads = 0
  const load = async () => {
    loads++
    await new Promise((r) => setTimeout(r, 5))
    return loads
  }
  await Promise.all([cache.read('a', load), cache.read('a', load), cache.read('a', load)])
  assert.equal(loads, 1)
})

test('an admin change is visible to the next read and only affects its group', async () => {
  const { cache, clock } = setup()
  let value = 'old'
  await cache.read('articles', async () => value)
  await cache.read('homestays', async () => value)
  value = 'new'
  clock.now += 1
  await cache.invalidate(['articles'])
  clock.now += 1
  assert.equal(await cache.read('articles', async () => value), 'new')
  assert.equal(await cache.read('homestays', async () => value), 'old')
})

test('a load that began before a change is never kept as fresh', async () => {
  const { cache, clock } = setup()
  let finish
  const slow = cache.read(
    'articles',
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  await new Promise((r) => setTimeout(r, 5))
  clock.now += 10
  await cache.invalidate(['articles'])
  finish('before change')
  await slow
  clock.now += 1
  assert.equal(await cache.read('articles', async () => 'after change'), 'after change')
})

test('keys in the same group are cached separately and invalidated together', async () => {
  const { cache, clock } = setup()
  await cache.read('places', async () => 1, 'list')
  assert.equal(await cache.read('places', async () => 2, 'categories'), 2)
  clock.now += 1
  await cache.invalidate(['places'])
  clock.now += 1
  assert.equal(await cache.read('places', async () => 3, 'list'), 3)
  assert.equal(await cache.read('places', async () => 4, 'categories'), 4)
})

test('a database outage serves the last snapshot; with none it still fails', async () => {
  const { cache, clock } = setup()
  const down = async () => {
    throw new Error('compute quota exceeded')
  }
  await assert.rejects(cache.read('articles', down), /quota/)
  await cache.read('articles', async () => 'kept')
  clock.now += 5000
  assert.equal(await cache.read('articles', down), 'kept')
})

test('a broken cache service falls back to the database', async () => {
  const fail = async () => {
    throw new Error('cache down')
  }
  const { cache } = setup({ store: { get: fail, set: fail } })
  assert.equal(await cache.read('articles', async () => 'db'), 'db')
  await cache.invalidate(['articles'])
})

test('writes clear the matching data; counters and reads do not', () => {
  const cases = {
    'POST /api/articles': ['articles'],
    'PATCH /api/articles/5': ['articles'],
    'DELETE /api/articles/5/': ['articles'],
    'POST /api/admin/coupons/5/archive': ['articles'],
    'PATCH /api/user/appendCoupon': ['articles'],
    'POST /api/coupons/review': ['articles'],
    'PATCH /api/cupon': ['articles'],
    'POST /api/update-homestay': ['homestays'],
    'POST /api/admin/association-sync/run': ['homestays'],
    'PATCH /api/yilan-activities/7': ['activities'],
    'GET /api/cron/activity-import': ['activities'],
    'POST /api/relative': ['relatives'],
    'PUT /api/admin/features/1': ['features'],
    'POST /api/articles/view/5': [],
    'POST /api/homestays/view/5': [],
    'POST /api/pageview': [],
    'GET /api/articles': [],
    'HEAD /api/articles/5': [],
    'GET /articles/5': []
  }
  for (const [request, groups] of Object.entries(cases)) {
    assert.deepEqual(groupsChangedBy(...request.split(' ')), groups, request)
  }
})

test('every endpoint that writes cached tables clears its cache', async () => {
  const tables = {
    article: 'articles',
    relative: 'relatives',
    homestays: 'homestays',
    homestay_pricing: 'homestays',
    association_public_listings: 'homestays',
    association_member_links: 'homestays',
    yilan_activities: 'activities',
    places: 'places',
    place_categories: 'places',
    feature_items: 'features',
    recommended_itineraries: 'itineraries',
    itinerary_ratings: 'itineraries'
  }
  // 只累加瀏覽數、不影響公開內容的端點
  const counters = [
    'articles/view/[id].post.js',
    'homestays/view/[id].post.js',
    'homestay-login.post.js',
    'places/[id].get.js'
  ]
  const root = new URL('../server/api/', import.meta.url)
  let checked = 0
  for (const entry of await readdir(root, { recursive: true })) {
    const file = entry.replaceAll('\\', '/')
    if (!/\.(js|ts)$/.test(file) || counters.includes(file)) continue
    const sql = await readFile(
      new URL(file.replaceAll('[', '%5B').replaceAll(']', '%5D'), root),
      'utf8'
    )
    const changed = new Set(
      [...sql.matchAll(/(?:INSERT INTO|UPDATE|DELETE FROM)\s+"?(\w+)"?/g)]
        .map((m) => tables[m[1]])
        .filter(Boolean)
    )
    if (!changed.size) continue
    const suffix = file.match(/\.(get|post|put|patch|delete)\.(?:js|ts)$/)
    const path = `/api/${file
      .replace(/(\.(get|post|put|patch|delete))?\.(js|ts)$/, '')
      .replace(/\/index$/, '')
      .replace(/\[\w+\]/g, '5')}`
    for (const group of changed) {
      assert.ok(
        groupsChangedBy((suffix?.[1] || 'post').toUpperCase(), path).includes(group),
        `${file} writes ${group} but does not clear it`
      )
    }
    checked++
  }
  assert.ok(checked > 25, `only ${checked} writers found`)
})

const stay = (id, extra = {}) => ({
  id,
  name: id,
  location: '羅東鎮',
  city: null,
  capacity_description: null,
  theme_features: [],
  service_amenities: [],
  min_guests: null,
  max_guests: null,
  min_price: null,
  rating: null,
  featured: false,
  view_count: 0,
  ...extra
})

test('homestay list keeps numeric order, NULLS LAST and association listings last', () => {
  const data = {
    homestays: [
      stay('ythma_a', { min_price: '1' }),
      stay('1', { min_price: '900' }),
      stay('2', { min_price: '1000' }),
      stay('3')
    ],
    pricing: []
  }
  const ids = (filters) =>
    listHomestays(data, {
      page: 1,
      limit: 12,
      themes: [],
      amenities: [],
      ...filters
    }).homestays.map((h) => h.id)
  assert.deepEqual(ids({ sort_by: 'price', order: 'desc' }), ['2', '1', '3', 'ythma_a'])
  assert.deepEqual(ids({ sort_by: 'price', order: 'asc' }), ['1', '2', '3', 'ythma_a'])
})

test('homestay list pages without gaps and reports the full count', () => {
  const data = { homestays: Array.from({ length: 30 }, (_, i) => stay(String(i))), pricing: [] }
  const page = (n) =>
    listHomestays(data, {
      page: n,
      limit: 12,
      sort_by: 'random',
      seed: 's',
      themes: [],
      amenities: []
    })
  assert.equal(new Set([1, 2, 3].flatMap((n) => page(n).homestays.map((h) => h.id))).size, 30)
  assert.equal(page(9).total, 30)
  assert.deepEqual(page(9).homestays, [])
})

test('coupon list filters and sorts like the previous SQL', () => {
  const rows = [
    {
      id: 1,
      title: 'Cafe A',
      content: '',
      tags: null,
      category: 'eat',
      township: ['羅東鎮'],
      view_count: 5,
      view_count_monthly: null
    },
    {
      id: 2,
      title: 'B',
      content: 'cafe',
      tags: '',
      category: 'eat',
      township: ['宜蘭市', '羅東鎮'],
      view_count: 1,
      view_count_monthly: 3
    },
    {
      id: 3,
      title: 'C',
      content: '',
      tags: 'x',
      category: 'play',
      township: null,
      view_count: 9,
      view_count_monthly: null
    }
  ]
  const ids = (options) =>
    listArticles(rows, { page: 1, pageSize: 10, sort: 'popular', ...options }).items.map(
      (r) => r.id
    )
  assert.deepEqual(ids({}), [2, 3, 1])
  assert.deepEqual(ids({ sort: 'newest' }), [3, 2, 1])
  assert.deepEqual(ids({ searchText: 'CAFE' }), [2, 1])
  assert.deepEqual(ids({ township: '羅東鎮', category: 'eat' }), [2, 1])
  assert.equal(ids({ sort: 'random' }).length, 3)
})

test('endpoints moved to the shared data keep no leftover direct database calls', async () => {
  for (const path of [
    'api/articles.get.js',
    'api/articles/launch-schedule.get.js',
    'api/hot-tags.get.js',
    'api/fetchBnbs.js',
    'api/fetchBnbDetail.js',
    'api/homestay-map-data.get.js',
    'api/relative.get.js',
    'api/relative/[id].get.js',
    'api/places.get.js',
    'api/place-categories.get.js',
    'api/features-options.get.js',
    'api/recommended-itineraries/index.get.js',
    'routes/sitemap.xml.ts',
    'routes/llms-full.txt.get.js',
    'routes/homestays/[id]/llms.txt.get.js',
    'middleware/encoding.js'
  ]) {
    const url = new URL(
      `../server/${path.replaceAll('[', '%5B').replaceAll(']', '%5D')}`,
      import.meta.url
    )
    assert.doesNotMatch(await readFile(url, 'utf8'), /[pP]ool\b|\.query\(/, path)
  }
})
