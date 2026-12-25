import { publicHomestays } from '../utils/public-data.js';
import { toSiteImageUrl } from '../utils/site-images.js';

/**
 * 民宿地圖資料 API
 * 提供經緯度座標的民宿資料，用於地圖顯示
 */

export default defineEventHandler(async (event) => {
  try {
    const query = getQuery(event);
    
    // 獲取篩選參數
    const filters = {
      area: query.area || '',
      featured_only: query.featured_only === 'true',
      limit: Math.min(parseInt(query.limit) || 50, 100)
    };

    // 精選優先，其次評分、評論數由高到低（沒有值的排最後）
    const high = (a, b) => (b == null ? -Infinity : Number(b)) - (a == null ? -Infinity : Number(a)) || 0;
    const area = filters.area.toLowerCase();
    const homestays = (await publicHomestays()).homestays
      .filter((h) =>
        h.latitude != null && h.longitude != null &&
        (!area || String(h.location ?? '').toLowerCase().includes(area)) &&
        (!filters.featured_only || h.featured === true)
      )
      .sort((a, b) => (b.featured === true) - (a.featured === true) || high(a.rating, b.rating) || high(a.total_reviews, b.total_reviews))
      .slice(0, filters.limit);

    // 轉換為地圖資料格式
    const mapData = homestays.map(homestay => {
      // 處理圖片
      let imageUrl = homestay.image_url;
      if (!imageUrl && homestay.images && homestay.images.length > 0) {
        imageUrl = homestay.images[0];
      }

      // 處理價格顯示
      let priceDisplay = '請洽詢';
      if (homestay.min_price && homestay.max_price) {
        if (homestay.min_price === homestay.max_price) {
          priceDisplay = `NT$ ${new Intl.NumberFormat('zh-TW').format(homestay.min_price)}`;
        } else {
          priceDisplay = `NT$ ${new Intl.NumberFormat('zh-TW').format(homestay.min_price)} - ${new Intl.NumberFormat('zh-TW').format(homestay.max_price)}`;
        }
      } else if (homestay.average_price) {
        priceDisplay = `NT$ ${new Intl.NumberFormat('zh-TW').format(homestay.average_price)}`;
      }

      return {
        id: homestay.id,
        title: homestay.name,
        category: 'housing', // 對應地圖的 '住' 類別
        content: homestay.capacity_description || '',
        description: `${homestay.location}${homestay.city ? `, ${homestay.city}` : ''}`,
        position: {
          lat: parseFloat(homestay.latitude),
          lng: parseFloat(homestay.longitude)
        },
        image_url: toSiteImageUrl(imageUrl),
        website: homestay.website,
        phone: homestay.phone,
        price: priceDisplay,
        rating: homestay.rating ? parseFloat(homestay.rating) : null,
        total_reviews: homestay.total_reviews || 0,
        featured: homestay.featured || false,
        min_guests: homestay.min_guests,
        max_guests: homestay.max_guests,
        // 添加民宿特有的連結
        detailUrl: `/homestays/${homestay.id}`
      };
    });

    return {
      success: true,
      data: {
        items: mapData,
        total: mapData.length
      },
      source: 'homestay',
      database_info: {
        connection: '✅ 已連接到 Neon 資料庫',
        table: 'homestays',
        total_records: mapData.length,
        has_coordinates: true
      }
    };

  } catch (error) {
    console.error('民宿地圖資料 API 錯誤:', error);
    
    return {
      success: false,
      error: '無法獲取民宿地圖資料',
      details: error.message,
      data: {
        items: [],
        total: 0
      }
    };
  }
});