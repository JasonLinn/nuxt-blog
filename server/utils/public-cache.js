import { getCache } from '@vercel/functions'

// 公開資料的共用快取。重複開頁、爬蟲與 sitemap 都讀這裡，Neon 才有機會休眠。
// 線上存在 Vercel Runtime Cache（各 function 執行個體共用），本機則是記憶體。
const FRESH_MS = 6 * 60 * 60 * 1000
const KEEP_SECONDS = 7 * 24 * 60 * 60 // 過期後仍保留，資料庫連不上時沿用
const VERSION = 'v1' // 快取內容的欄位有變動時遞增

export function createSnapshotCache({ store, now = Date.now, freshMs = FRESH_MS }) {
  const loading = new Map()
  const markerKey = (group) => `${VERSION}:changed:${group}`

  const get = async (key) => {
    try {
      return await store().get(key)
    } catch (error) {
      console.error('公開資料快取讀取失敗:', error?.message)
      return null
    }
  }
  const set = async (key, value) => {
    try {
      await store().set(key, value, { ttl: KEEP_SECONDS })
    } catch (error) {
      console.error('公開資料快取寫入失敗:', error?.message)
    }
  }

  async function read(group, load, name = 'all') {
    const key = `${VERSION}:${group}:${name}`
    const [saved, changedAt] = await Promise.all([get(key), get(markerKey(group))])
    // 以「開始讀資料庫的時間」判斷，修改途中讀到的舊資料不會被當成新的
    if (saved && saved.startedAt > (changedAt || 0) && now() - saved.startedAt < freshMs)
      return saved.data

    const running = loading.get(key)
    if (running && running.startedAt > (changedAt || 0)) return running.promise

    const startedAt = now()
    const promise = (async () => {
      try {
        // 先轉成 JSON，剛讀出與快取取回的資料型別才會一致（日期都是字串）
        const data = JSON.parse(JSON.stringify(await load()))
        await set(key, { startedAt, data })
        return data
      } catch (error) {
        if (!saved) throw error
        console.error(`讀取 ${group} 失敗，沿用上次的快取:`, error?.code || error?.message)
        return saved.data
      }
    })()
    const entry = { startedAt, promise }
    loading.set(key, entry)
    try {
      return await promise
    } finally {
      if (loading.get(key) === entry) loading.delete(key)
    }
  }

  const invalidate = (groups) => Promise.all(groups.map((group) => set(markerKey(group), now())))

  return { read, invalidate }
}

const publicCache = createSnapshotCache({ store: () => getCache({ namespace: 'public-data' }) })

export const readPublic = publicCache.read
export const invalidatePublic = publicCache.invalidate
