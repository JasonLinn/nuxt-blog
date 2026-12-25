import { publicHomestays } from '../utils/public-data.js';
import { listHomestays } from '../utils/public-homestays.js';
import { toSiteImageUrl } from '../utils/site-images.js';

export default defineEventHandler(async (event) => {
  try {
    const query = getQuery(event);

    // 設置篩選參數
    const page = Math.max(1, parseInt(query.page) || 1);
    const limit = Math.min(Math.max(1, parseInt(query.limit) || 12), 100); // 預設 12，最大 100

    const filters = {
      search: query.search || '',
      location: query.location || '',
      type: query.type || '',
      sort_by: query.sort_by || 'rating',
      // 隨機排序的種子：同一個種子在翻頁時順序固定，不會重複或漏掉民宿
      seed: String(query.seed || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 32),
      order: query.order || 'desc',
      featured_only: query.featured_only === 'true',
      is_package: query.is_package || '',
      guest_count: parseInt(query.guest_count) || null,
      themes: query.themes ? (Array.isArray(query.themes) ? query.themes : [query.themes]) : [],
      amenities: query.amenities ? (Array.isArray(query.amenities) ? query.amenities : [query.amenities]) : []
    };

    const data = await publicHomestays();
    const { total: totalCount, homestays } = listHomestays(data, { ...filters, page, limit });

    if (homestays.length === 0) {
      const emptyResult = {
        homestays: [],
        total_count: totalCount,
        total_pages: Math.ceil(totalCount / limit),
        current_page: page,
        database_info: {
          connection: '✅ 已連接到 Neon 資料庫',
          query_time: new Date().toISOString()
        }
      };
      return { success: true, ...emptyResult };
    }

    // 組織價格資料
    const pricingMap = {};
    data.pricing.forEach(row => {
      if (!pricingMap[row.homestay_id]) {
        pricingMap[row.homestay_id] = [];
      }
      pricingMap[row.homestay_id].push({
        amount: row.price_amount,
        is_weekday: row.is_weekday,
        is_package: row.is_package,
        description: row.price_description
      });
    });

    // 合併資料
    const enrichedHomestays = homestays.map(({ latitude, longitude, updated_at, ...homestay }) => {
      // 處理圖片資料
      let imageUrls = [];
      if (homestay.images && Array.isArray(homestay.images) && homestay.images.length > 0) {
        imageUrls = homestay.images.filter(url => url && url.trim());
      } else if (homestay.image_url) {
        imageUrls = [homestay.image_url];
      }

      // 處理價格資訊
      const prices = {
        weekday: homestay.min_price ? `NT$ ${new Intl.NumberFormat('zh-TW').format(homestay.min_price)}` : null,
        weekend: homestay.max_price ? `NT$ ${new Intl.NumberFormat('zh-TW').format(homestay.max_price)}` : null,
        fullRentWeekday: null,
        fullRentWeekend: null
      };

      const pricingOptions = pricingMap[homestay.id] || [];
      pricingOptions.forEach(pricing => {
        const formattedPrice = `NT$ ${new Intl.NumberFormat('zh-TW').format(pricing.amount)}`;
        if (pricing.is_package) {
          if (pricing.is_weekday) {
            prices.fullRentWeekday = formattedPrice;
          } else {
            prices.fullRentWeekend = formattedPrice;
          }
        }
      });

      return {
        ...homestay,
        area: homestay.location,
        address: homestay.city,
        description: homestay.capacity_description,
        image_url: toSiteImageUrl(homestay.image_url),
        images: Array.isArray(homestay.images) ? homestay.images.map(toSiteImageUrl) : homestay.images,
        image_urls: imageUrls.map(toSiteImageUrl),
        pricing_options: pricingMap[homestay.id] || [],
        features: {
          peopleTypes: [homestay.capacity_description].filter(Boolean),
          themeFeatures: homestay.theme_features || [],
          serviceAmenities: homestay.service_amenities || []
        },
        prices: prices,
        contact: {
          phone: homestay.phone,
          website: homestay.website,
          line: homestay.social_line,
          instagram: homestay.social_instagram,
          facebook: homestay.social_facebook
        }
      };
    });

    const finalResult = {
      homestays: enrichedHomestays,
      total_count: totalCount,
      total_pages: Math.ceil(totalCount / limit),
      current_page: page,
      database_info: {
        connection: '✅ 已連接到 Neon 資料庫',
        project: 'yilan-homestay-real-data',
        query_time: new Date().toISOString(),
        cache_enabled: true
      }
    };

    return { success: true, ...finalResult };

  } catch (error) {
    console.error('資料庫查詢錯誤:', error);
    return {
      success: false,
      error: '載入民宿資料時發生錯誤: ' + error.message,
      database_info: {
        connection: '❌ 資料庫連接失敗',
        error: error.message
      }
    };
  }
});

// 輔助函數：從容量描述中提取最大人數
function extractMaxGuests(description) {
  if (!description) return null;

  // 尋找最大的數字
  const numbers = description.match(/\d+/g);
  if (numbers) {
    return Math.max(...numbers.map(Number));
  }
  return null;
} 