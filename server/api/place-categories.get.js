// 前台 - 取得地點分類（供使用者瀏覽）
import { publicPlaces } from '../utils/public-data.js';

export default defineEventHandler(async (event) => {
  try {
    return { success: true, data: (await publicPlaces()).categories };

  } catch (error) {
    console.error('取得分類列表失敗:', error);
    throw createError({
      statusCode: 500,
      statusMessage: '取得分類列表失敗'
    });
  }
});
