import { publicHomestays } from '../utils/public-data.js';
import { toSiteImageUrl } from '../utils/site-images.js';

export default defineEventHandler(async (event) => {
  try {
    const query = getQuery(event);
    const { id } = query;

    if (!id) {
      return {
        success: false,
        error: '缺少民宿 ID 參數'
      };
    }

    // 保持ID為字符串格式，避免前導零被丟失
    let homestayId = String(id).trim();
    if (!homestayId) {
      return {
        success: false,
        error: 'ID 不能為空'
      };
    }

    const { homestays, pricing, links } = await publicHomestays();

    // 協會編號已連結到本站民宿時，改用本站的 ID
    if (homestayId.startsWith('ythma_')) {
      const linked = links.find((link) => link.external_id === homestayId.slice(6));
      if (linked) homestayId = linked.homestay_id;
    }

    const homestay = homestays.find((row) => row.id === homestayId);
    if (!homestay) {
      throw createError({ statusCode: 404, statusMessage: 'Homestay Not Found' });
    }

    // 處理圖片資料 - 優先使用 images 陣列
    let imageUrls = [];
    if (homestay.images && Array.isArray(homestay.images) && homestay.images.length > 0) {
      // 使用新的 images 陣列，過濾掉空值
      imageUrls = homestay.images.filter(url => url && url.trim());
    } else if (homestay.image_url) {
      // 備用：使用舊的 image_url 欄位
      imageUrls = [homestay.image_url];
    }

    // 轉換為舊格式以相容現有頁面
    const bnb = {
      id: homestay.id,
      name: homestay.name,
      area: homestay.location,
      address: homestay.city,
      description: homestay.capacity_description,
      image_urls: imageUrls.map(toSiteImageUrl),
      features: {
        peopleTypes: [homestay.capacity_description],
        themeFeatures: homestay.theme_features || [],
        serviceAmenities: homestay.service_amenities || []
      },
      prices: {
        weekday: null,
        weekend: null,
        fullRentWeekday: null,
        fullRentWeekend: null
      },
      contact: {
        phone: homestay.phone,
        website: homestay.website,
        line: homestay.social_line,
        instagram: homestay.social_instagram,
        facebook: homestay.social_facebook
      },
      // 新增欄位
      rating: homestay.rating,
      total_reviews: homestay.total_reviews,
      featured: homestay.featured,
      view_count: homestay.view_count,
      min_price: homestay.min_price,
      max_price: homestay.max_price,
      min_guests: homestay.min_guests,
      max_guests: homestay.max_guests
    };

    // 處理價格資訊
    pricing.filter((row) => row.homestay_id === homestayId).forEach(pricing => {
      const formattedPrice = `NT$ ${new Intl.NumberFormat('zh-TW').format(pricing.price_amount)}`;
      
      if (pricing.is_package) {
        if (pricing.is_weekday) {
          bnb.prices.fullRentWeekday = formattedPrice;
        } else {
          bnb.prices.fullRentWeekend = formattedPrice;
        }
      } else {
        if (pricing.is_weekday) {
          bnb.prices.weekday = formattedPrice;
        } else {
          bnb.prices.weekend = formattedPrice;
        }
      }
    });

    return {
      success: true,
      bnb: bnb
    };

  } catch (error) {
    if (error.statusCode === 404) throw error;
    console.error('獲取民宿詳情錯誤:', { code: error.code || 'QUERY_FAILED' });
    throw createError({ statusCode: 503, statusMessage: 'Service Unavailable' });
  }
});
