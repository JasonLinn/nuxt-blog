import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import * as h3 from 'h3';

Object.assign(globalThis, h3);
await mkdir('.cache/seo-tests', { recursive: true });
async function load(name) {
  const outfile = resolve(`.cache/seo-tests/${name}.mjs`);
  await build({ entryPoints: [`server/api/${name}.js`], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent', plugins: [{
    name: 'mock-db', setup(builder) {
      builder.onResolve({ filter: /\/(coupon-)?db\.js$/ }, () => ({ path: 'db', namespace: 'test' }));
      // 快取另由 public-cache.test.mjs 測試；這裡每次都直接讀假資料庫
      builder.onResolve({ filter: /\/public-cache\.js$/ }, () => ({ path: 'cache', namespace: 'test-cache' }));
      builder.onLoad({ filter: /.*/, namespace: 'test-cache' }, () => ({ contents: 'export const readPublic = async (group, load) => JSON.parse(JSON.stringify(await load()));' }));
      builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const pool = { query: (...args) => globalThis.seoDb(...args) }; export const couponPool = pool;' }));
      // Nitro 在 build 時產生的已部署圖片清單；測試用空清單（不改寫圖片網址）
      builder.onResolve({ filter: /^#public-image-files$/ }, () => ({ path: 'public-image-files', namespace: 'test-images' }));
      builder.onLoad({ filter: /.*/, namespace: 'test-images' }, () => ({ contents: 'export default [];' }));
    }
  }] });
  return (await import(pathToFileURL(outfile).href)).default;
}
async function request(handler, query) {
  const app = h3.createApp().use(handler);
  const server = createServer(h3.toNodeListener(app));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/?${query}`);
    return { status: r.status, body: await r.json() };
  } finally { await new Promise(resolve => server.close(resolve)); }
}
const detail = await load('fetchBnbDetail');
const list = await load('fetchBnbs');

test('unknown/unpublished detail is 404; database outage is 503, never a false removal', async () => {
  globalThis.seoDb = async sql => {
    if (sql.includes('FROM public_homestays')) assert.match(sql, /h\.status = 'approved'/);
    return { rows: [] };
  };
  assert.equal((await request(detail, 'id=missing')).status, 404);
  globalThis.seoDb = async () => { throw new Error('private database failure'); };
  const outage = await request(detail, 'id=070');
  assert.equal(outage.status, 503);
  assert.doesNotMatch(JSON.stringify(outage.body), /private database failure/);
});

const stay = id => ({ id, name: `民宿${id}`, location: '羅東鎮', images: [], theme_features: [], service_amenities: [], latitude: '24.6', longitude: '121.7' });

test('list and detail only load approved homestays, and reading a page never writes', async () => {
  const statements = [];
  globalThis.seoDb = async sql => {
    statements.push(sql);
    if (!sql.includes('FROM public_homestays')) return { rows: [] };
    assert.match(sql, /h\.available = true AND h\.status = 'approved'/);
    return { rows: Array.from({ length: 42 }, (_, i) => stay(String(i).padStart(3, '0'))) };
  };
  const r = await request(list, 'page=99');
  assert.equal(r.status, 200);
  assert.equal(r.body.total_count, 42);
  assert.equal(r.body.total_pages, 4);
  const found = await request(detail, 'id=007');
  assert.equal(found.status, 200);
  assert.equal(found.body.bnb.id, '007');
  assert.ok(statements.every(sql => !/\b(UPDATE|INSERT|SET CLIENT_ENCODING)\b/i.test(sql)));
});

test('an association listing id opens the homestay it is linked to', async () => {
  globalThis.seoDb = async sql => {
    if (sql.includes('FROM public_homestays')) return { rows: [stay('007')] };
    if (sql.includes('association_member_links')) return { rows: [{ external_id: '88', homestay_id: '007' }] };
    return { rows: [] };
  };
  assert.equal((await request(detail, 'id=ythma_88')).body.bnb.id, '007');
  assert.equal((await request(detail, 'id=ythma_99')).status, 404);
});
