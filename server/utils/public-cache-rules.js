// 哪些請求會改到公開資料。新增寫入端點時要補在這裡，tests/public-cache.test.mjs 會檢查有沒有漏。
const counters = /^\/api\/(articles|homestays)\/view\//

const rules = [
  [
    'articles',
    /^\/api\/(articles|cupon|received|coupons\/review|admin\/coupons|user\/(appendCoupon|updateCoupon)|hash\/generate)(\/|$)/
  ],
  ['relatives', /^\/api\/relative(\/|$)/],
  [
    'homestays',
    /^\/api\/(admin-fix-pricing|admin-quick-fix|admin-review-homestay|admin-update-availability|homestay-register|update-homestay|admin\/association-sync)(\/|$)/
  ],
  ['activities', /^\/api\/(activities|yilan-activities|admin\/activity-imports)(\/|$)/],
  ['places', /^\/api\/(places|admin\/places|admin\/place-categories)(\/|$)/],
  ['features', /^\/api\/admin\/features(\/|$)/],
  ['itineraries', /^\/api\/(admin\/recommended-itineraries|recommended-itineraries)(\/|$)/]
]

export function groupsChangedBy(method, path) {
  // Vercel Cron 用 GET 觸發活動更新
  if (/^\/api\/cron\//.test(path)) return ['activities']
  if (['GET', 'HEAD', 'OPTIONS'].includes(method) || counters.test(path)) return []
  return rules.filter(([, pattern]) => pattern.test(path)).map(([group]) => group)
}
