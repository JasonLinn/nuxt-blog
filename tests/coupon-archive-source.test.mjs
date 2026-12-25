import { access, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
import { parse } from 'vue/compiler-sfc'
import { effectScope, nextTick, reactive, ref, watch } from 'vue'

const source = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

// 公開頁面共用 public-data.js 的快取，封存過濾寫在載入優惠券的那一句 SQL
const publicArticlesLoader = async () => {
  const publicData = await source('server/utils/public-data.js')
  return publicData.match(/export const publicArticles[\s\S]*?\n {2}\}\)/)[0]
}

test('public coupon surfaces read the shared data, which excludes archived coupons', async () => {
  assert.match(await publicArticlesLoader(), /archived_at"?\s+IS\s+NULL/i)

  for (const path of [
    'server/api/articles.get.js',
    'server/api/articles/[id].get.js',
    'server/api/hot-tags.get.js',
    'server/api/site-stats.get.js',
    'server/api/articles/launch-schedule.get.js',
    'server/routes/sitemap.xml.ts',
    'server/routes/llms-full.txt.get.js'
  ]) {
    assert.match(await source(path), /publicArticles/, path)
  }
})

test('only admins bypass the shared data on the coupon detail', async () => {
  const detailApi = await source('server/api/articles/[id].get.js')

  assert.equal(detailApi.match(/FROM article/g).length, 1)
  assert.match(detailApi, /getAdmin\(event\)\s*\?\s*\(await couponPool\.query\('SELECT \* FROM article/)
})

test('other coupon surfaces that query directly filter archived coupons', async () => {
  const [webhookApi, viewApi] = await Promise.all([
    source('server/api/webhook.post.js'),
    source('server/api/articles/view/[id].post.js')
  ])

  assert.match(webhookApi, /archived_at"?\s+IS\s+NULL/i)
  assert.match(viewApi, /archived_at"?\s+IS\s+NULL/i)
})

test('admin archive endpoints preserve rows and update archived_at', async () => {
  await access(new URL('../server/api/admin/coupons/[id]/archive.post.js', import.meta.url))
  await access(new URL('../server/api/admin/coupons/[id]/restore.post.js', import.meta.url))

  const [archiveApi, restoreApi] = await Promise.all([
    source('server/api/admin/coupons/[id]/archive.post.js'),
    source('server/api/admin/coupons/[id]/restore.post.js')
  ])

  assert.match(archiveApi, /UPDATE\s+"article"\s+SET\s+"archived_at"\s*=\s*NOW\(\)/i)
  assert.doesNotMatch(archiveApi, /DELETE\s+FROM\s+"article"/i)
  assert.match(restoreApi, /UPDATE\s+"article"\s+SET\s+"archived_at"\s*=\s*NULL/i)
})

test('admin archive endpoint removes already issued coupon snapshots', async () => {
  const archiveApi = await source('server/api/admin/coupons/[id]/archive.post.js')

  assert.match(archiveApi, /UPDATE\s+"user"\s+SET\s+"coupons"/i)
  assert.match(archiveApi, /JSON\.parse/)
})

test('redemption mutations reject archived coupons', async () => {
  const [couponPatchApi, appendCouponApi, receivedApi, updateCouponApi] = await Promise.all([
    source('server/api/cupon.patch.js'),
    source('server/api/user/appendCoupon.patch.js'),
    source('server/api/received.post.js'),
    source('server/api/user/updateCoupon.patch.js')
  ])

  assert.match(couponPatchApi, /archived_at"?\s+IS\s+NULL/i)
  assert.match(appendCouponApi, /archived_at"?\s+IS\s+NULL/i)
  assert.match(receivedApi, /archived_at"?\s+IS\s+NULL/i)
  assert.match(updateCouponApi, /archived_at"?\s+IS\s+NULL/i)
})

test('user coupon reads hide archived coupons from claimed snapshots', async () => {
  const userCouponApi = await source('server/api/user/[id].get.js')

  assert.match(userCouponApi, /archived_at"?\s+IS\s+NULL/i)
  assert.match(userCouponApi, /activeCouponIds/)
})

test('admin coupons page forwards cookies during SSR data fetch', async () => {
  const adminCouponsPage = await source('pages/admin/coupons.vue')

  assert.match(adminCouponsPage, /headers:\s*useRequestHeaders\(\['cookie'\]\)/)
})

test('admin coupons page refetches when route query changes', async (t) => {
  const { descriptor } = parse(await source('pages/admin/coupons.vue'))
  const route = reactive({ query: {} })
  const requests = []
  const setup = new Function('useRoute', 'useRouter', 'definePageMeta', 'ref', 'watch', 'useRequestHeaders', '$fetch',
    `return (async () => { ${descriptor.scriptSetup.content} })()`)
  const scope = effectScope()
  t.after(() => scope.stop())
  await scope.run(() => setup(() => route, () => ({}), () => {}, ref, watch, () => ({}), async (url, { query }) => {
    requests.push({ url, ...query })
    return { items: [] }
  }))

  route.query = { status: 'archived', search: '冬山', page: '2' }
  await nextTick()
  route.query = {}
  await nextTick()

  const activeRequest = { url: '/api/admin/coupons', status: 'active', searchText: undefined, page: 1, pageSize: 100 }
  assert.deepEqual(requests, [
    activeRequest,
    { ...activeRequest, status: 'archived', searchText: '冬山', page: 2 },
    activeRequest
  ])
})

test('admin coupons page exposes pagination controls', async () => {
  const adminCouponsPage = await source('pages/admin/coupons.vue')

  assert.match(adminCouponsPage, /const pagination = ref/)
  assert.match(adminCouponsPage, /page:\s*pagination\.value\.page/)
  assert.match(adminCouponsPage, /pagination\.value\s*=\s*response\.pagination/)
  assert.match(adminCouponsPage, /const changePage = async/)
  assert.match(adminCouponsPage, /pagination\.hasPrev/)
  assert.match(adminCouponsPage, /pagination\.hasNext/)
})

test('coupon detail admin action archives instead of deleting', async () => {
  const detailPage = await source('pages/articles/[id].vue')

  assert.match(detailPage, /封存/)
  assert.match(detailPage, /\/api\/admin\/coupons\/\$\{route\.params\.id\}\/archive/)
  assert.doesNotMatch(detailPage, /你確定要刪除優惠券嗎/)
})
