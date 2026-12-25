// 前台 - 取得已審核的地點（供使用者瀏覽）
import { publicPlaces } from '../utils/public-data.js';

export default defineEventHandler(async (event) => {
  try {
    const query = getQuery(event);
    const { category, featured, private: isPrivate, search, limit = 50 } = query;
    
    const text = search ? String(search).toLowerCase() : '';
    // 快取已依精選、評分、瀏覽數排序
    const data = (await publicPlaces()).places
      .filter((place) =>
        (!category || String(place.category_id) === String(category)) &&
        (featured !== 'true' || place.is_featured === true) &&
        (isPrivate !== 'true' || place.is_private === true) &&
        (!text || [place.name, place.formatted_address].some((value) => value?.toLowerCase().includes(text)))
      )
      .slice(0, parseInt(limit));

    return { success: true, data, total: data.length };
    
  } catch (error) {
    console.error('獲取地點列表失敗:', error);
    throw createError({
      statusCode: 500,
      statusMessage: '獲取地點列表失敗'
    });
  }
});
