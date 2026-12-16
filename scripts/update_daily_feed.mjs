#!/usr/bin/env node
/**
 * HK Foodie Hub — Daily Auto-Update Pipeline
 * Fetches live Hong Kong dining RSS feeds, classifies headlines by district & topic,
 * calculates live media buzz for curated restaurants, computes HKT booking release windows,
 * and outputs data/daily_feed.json.
 *
 * Zero external dependencies — runs natively on Node.js 20/22+.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const RESTAURANTS_PATH = path.join(ROOT_DIR, 'data', 'restaurants.json');
const OUTPUT_PATH = path.join(ROOT_DIR, 'data', 'daily_feed.json');

const FEEDS = [
  {
    id: 'gnews-hk-new',
    name: 'Google News HK · 新餐廳＆過江龍',
    lang: 'zh',
    url: `https://news.google.com/rss/search?${new URLSearchParams({
      q: '香港 新餐廳 OR 過江龍 OR 排隊美食',
      hl: 'zh-HK',
      gl: 'HK',
      ceid: 'HK:zh-Hant',
    })}`,
    limit: 14,
  },
  {
    id: 'gnews-hk-hot',
    name: 'Google News HK · 人氣餐廳＆訂位',
    lang: 'zh',
    url: `https://news.google.com/rss/search?${new URLSearchParams({
      q: '香港 人氣餐廳 OR 必食 OR 餐廳訂位 OR 米芝蓮',
      hl: 'zh-HK',
      gl: 'HK',
      ceid: 'HK:zh-Hant',
    })}`,
    limit: 12,
  },
  {
    id: 'gnews-hk-en',
    name: 'Google News HK · Dining (EN)',
    lang: 'en',
    url: `https://news.google.com/rss/search?${new URLSearchParams({
      q: '"Hong Kong" ("new restaurant" OR "dining" OR "michelin" OR "best restaurants")',
      hl: 'en-HK',
      gl: 'HK',
      ceid: 'HK:en',
    })}`,
    limit: 10,
  },
  {
    id: 'sassy-hk',
    name: 'Sassy Hong Kong',
    lang: 'en',
    url: 'https://www.sassyhongkong.com/category/eat-and-drink/feed/',
    limit: 10,
  },
  {
    id: 'foodie-hk',
    name: 'Foodie HK',
    lang: 'en',
    url: 'https://www.afoodieworld.com/feed/',
    limit: 10,
  },
  {
    id: 'hk-editors-picks',
    name: 'Time Out / Tatler / SCMP Dining',
    lang: 'en',
    url: `https://news.google.com/rss/search?${new URLSearchParams({
      q: 'site:timeout.hk/restaurant OR site:tatlerasia.com/dining OR site:scmp.com/lifestyle/food-drink "Hong Kong"',
      hl: 'en-HK',
      gl: 'HK',
      ceid: 'HK:en',
    })}`,
    limit: 10,
  },
];

const DISTRICT_PATTERNS = [
  { label: '中環', regex: /中環|Central|SOHO|蘇豪|置地|Landmark|雲咸街|威靈頓街/i },
  { label: '上環', regex: /上環|Sheung Wan/i },
  { label: '銅鑼灣', regex: /銅鑼灣|Causeway Bay|時代廣場|羅素街|希慎|Cubus/i },
  { label: '灣仔', regex: /灣仔|Wan Chai|利東街|春園街|石水渠街/i },
  { label: '金鐘', regex: /金鐘|Admiralty|太古廣場/i },
  { label: '尖沙咀', regex: /尖沙咀|尖東|Tsim Sha Tsui|K11|海港城|瑰麗|麗晶|Rosewood/i },
  { label: '旺角', regex: /旺角|太子|Mong Kok|朗豪坊/i },
  { label: '大角咀', regex: /大角咀|奧海城|Olympic|Tai Kok Tsui/i },
  { label: '觀塘', regex: /觀塘|Kwun Tong|APM|九龍東/i },
  { label: '深水埗', regex: /深水埗|Sham Shui Po/i },
  { label: '西貢', regex: /西貢|Sai Kung/i },
  { label: '大埔', regex: /大埔|Tai Po/i },
  { label: '沙田', regex: /沙田|Sha Tin|新城市/i },
  { label: '屯門', regex: /屯門|Tuen Mun/i },
  { label: '荃灣', regex: /荃灣|Tsuen Wan/i },
];

const TOPIC_RULES = [
  { tag: '過江龍', regex: /過江龍|登港|登陸香港|海外首店|全球首間|日本|東京|福岡|名古屋|台灣|韓國|曼谷|first.*hong kong|overseas|japan|tokyo|fukuoka|bangkok/i },
  { tag: '話題新店', regex: /新餐廳|新店|開幕|進駐|試業|新張|new restaurant|opening|opens|debut|new dining/i },
  { tag: '排隊人氣', regex: /排隊|人龍|爆紅|必食|人氣|瘋傳|熱潮|排長龍|queue|viral|hottest|trending|popular/i },
  { tag: '米芝蓮・獎項', regex: /米芝蓮|亞洲50|世界50|黑珍珠|星級|michelin|50 best|tatler best|award/i },
  { tag: '優惠・放題', regex: /優惠|放題|自助餐|買一送一|半價|折|buffet|deal|discount|free-flow|brunch/i },
  { tag: '甜品・酒吧', regex: /甜品|烘焙|蛋撻|咖啡|cafe|酒吧|雞尾酒|bakery|pastry|coffee|bar|cocktail|tea/i },
];

const FOOD_RELEVANCE_REGEX =
  /餐廳|美食|飲食|食評|過江龍|拉麵|烏冬|壽司|火鍋|打邊爐|燒肉|串燒|薄餅|咖啡|甜品|烘焙|蛋撻|酒吧|米芝蓮|自助餐|放題|訂位|必食|排隊|粵菜|點心|泰菜|班戟|茶記|冰室|\b(restaurant|restaurants|dining|foodie|eatery|cafe|café|chef|michelin|sushi|ramen|udon|hotpot|bakery|pastry|brunch|menu|cocktail|bistro|noodle|noodles|pizza|tapas|omakase|dim sum|bar|bars|wine|whisky|tea|coffee|dessert|flagship|k11|soho|michelin-starred)\b/i;

const NOISE_EXCLUSION_REGEX =
  /招聘|人才博覽|求職|樓盤|地產|股市|期貨|加密貨幣|\b(ukraine|russia|pow|pows|customs officer|shot dead|tariff|tariffs|missile|election|parliament|lawsuit|arrested|murder|homicide|talent expo)\b/i;

function decodeHtmlEntities(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;|&#8217;|&rsquo;|&#8216;|&lsquo;|’|‘/g, "'")
    .replace(/&#8220;|&ldquo;|&#8221;|&rdquo;/g, '"')
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#8212;|&mdash;/g, '—')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanPublisherName(raw = '') {
  const s = raw.trim();
  if (/^https?:\/\//i.test(s)) {
    try {
      return new URL(s).hostname.replace(/^www\./, '');
    } catch {
      return s;
    }
  }
  return s;
}

function extractTag(block, tagName) {
  const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(regex);
  return match ? decodeHtmlEntities(match[1]) : '';
}

function parseRssXml(xml, feedMeta) {
  const items = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];

  for (const rawItem of itemMatches.slice(0, feedMeta.limit * 2)) {
    let title = extractTag(rawItem, 'title');
    let link = extractTag(rawItem, 'link');
    const pubDateRaw = extractTag(rawItem, 'pubDate') || extractTag(rawItem, 'dc:date');
    const description = extractTag(rawItem, 'description');
    const sourceTag = extractTag(rawItem, 'source');

    if (!title || !link) continue;

    // Clean Google News trailing " - Source Name"
    let publisher = sourceTag || feedMeta.name;
    if (feedMeta.id.startsWith('gnews-') && !sourceTag && title.includes(' - ')) {
      const idx = title.lastIndexOf(' - ');
      publisher = title.slice(idx + 3).trim();
      title = title.slice(0, idx).trim();
    } else if (sourceTag && title.endsWith(` - ${sourceTag}`)) {
      title = title.slice(0, -(sourceTag.length + 3)).trim();
    }
    publisher = cleanPublisherName(publisher);

    const combinedText = `${title} ${description}`;
    if (NOISE_EXCLUSION_REGEX.test(combinedText)) continue;
    if (!FOOD_RELEVANCE_REGEX.test(combinedText)) continue;

    const parsedDate = pubDateRaw ? new Date(pubDateRaw) : new Date();
    const publishedAt = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    const districts = DISTRICT_PATTERNS.filter((d) => d.regex.test(combinedText)).map((d) => d.label);
    const topics = TOPIC_RULES.filter((t) => t.regex.test(combinedText)).map((t) => t.tag);
    if (topics.length === 0) topics.push('飲食情報');

    // Keep snippet clean and concise
    let snippet = description;
    if (snippet && snippet.toLowerCase().includes(title.toLowerCase().slice(0, 24))) {
      snippet = '';
    }
    if (snippet.length > 140) {
      snippet = `${snippet.slice(0, 137).trim()}...`;
    }

    items.push({
      id: Buffer.from(`${link}|${title}`).toString('base64url').slice(0, 16),
      title,
      link,
      publisher,
      feedId: feedMeta.id,
      lang: feedMeta.lang,
      publishedAt,
      districts: districts.length ? districts.slice(0, 2) : ['全港'],
      topics: topics.slice(0, 3),
      snippet,
    });

    if (items.length >= feedMeta.limit) break;
  }

  return items;
}

async function fetchFeed(feedMeta, attempt = 1) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch(feedMeta.url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
        'Accept-Language': 'zh-HK,zh;q=0.9,en;q=0.8',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const xml = await res.text();
    const items = parseRssXml(xml, feedMeta);
    return { ok: true, count: items.length, items, error: null };
  } catch (err) {
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 1200));
      return fetchFeed(feedMeta, attempt + 1);
    }
    return { ok: false, count: 0, items: [], error: err.message || String(err) };
  } finally {
    clearTimeout(timer);
  }
}

function getHktDateParts(now = new Date()) {
  const hktMs = now.getTime() + 8 * 60 * 60 * 1000;
  const hkt = new Date(hktMs);
  const year = hkt.getUTCFullYear();
  const month = String(hkt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(hkt.getUTCDate()).padStart(2, '0');
  const hours = String(hkt.getUTCHours()).padStart(2, '0');
  const mins = String(hkt.getUTCMinutes()).padStart(2, '0');
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const weekday = weekdays[hkt.getUTCDay()];
  const dayOfYear = Math.floor((hktMs - Date.UTC(year, 0, 1)) / 86400000);

  return {
    isoDate: `${year}-${month}-${day}`,
    hktDateLabel: `${year}年${Number(month)}月${Number(day)}日 ${weekday}`,
    updatedAtHkt: `${year}-${month}-${day} ${hours}:${mins} HKT`,
    weekday,
    dayOfYear,
    hktDateObj: hkt,
  };
}

function formatOffsetHktDate(baseHktDate, offsetDays) {
  const target = new Date(baseHktDate.getTime() + offsetDays * 86400000);
  const y = target.getUTCFullYear();
  const m = target.getUTCMonth() + 1;
  const d = target.getUTCDate();
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  const w = weekdays[target.getUTCDay()];
  return {
    iso: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    label: `${m}月${d}日（週${w}）`,
  };
}

function deduplicateArticles(articles) {
  const seen = new Set();
  const out = [];
  for (const item of articles) {
    const normTitle = item.title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '')
      .slice(0, 36);
    if (!normTitle || seen.has(normTitle)) continue;
    seen.add(normTitle);
    out.push(item);
  }
  return out.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
}

async function loadPreviousFeed() {
  try {
    const raw = await fs.readFile(OUTPUT_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function main() {
  const now = new Date();
  const hkt = getHktDateParts(now);

  const restaurantsRaw = await fs.readFile(RESTAURANTS_PATH, 'utf8');
  const restaurants = JSON.parse(restaurantsRaw);

  console.log(`[HK Foodie Hub] Starting daily feed update (${hkt.updatedAtHkt})...`);

  const results = await Promise.all(FEEDS.map((f) => fetchFeed(f)));
  const sourceStats = FEEDS.map((f, idx) => ({
    id: f.id,
    name: f.name,
    ok: results[idx].ok,
    count: results[idx].count,
    error: results[idx].error,
  }));

  let allArticles = deduplicateArticles(results.flatMap((r) => r.items)).slice(0, 48);

  // Graceful fallback if every remote feed failed in an offline environment
  if (allArticles.length === 0) {
    const prev = await loadPreviousFeed();
    if (prev && Array.isArray(prev.liveBuzz) && prev.liveBuzz.length > 0) {
      console.warn('[HK Foodie Hub] Remote feeds unavailable; retaining previous liveBuzz cache.');
      allArticles = prev.liveBuzz;
    }
  }

  // Match live headlines to curated restaurants & compute dynamic buzz score
  const restaurantSignals = {};
  for (const r of restaurants) {
    const keywords = [r.nameZh, r.nameEn, ...(r.keywords || [])]
      .filter((k) => k && k.length >= 2)
      .map((k) => k.toLowerCase());

    const matched = allArticles.filter((article) => {
      const hay = `${article.title} ${article.snippet}`.toLowerCase();
      return keywords.some((kw) => hay.includes(kw));
    });

    // Subtle deterministic daily pulse (-1 to +2) + live news mention boost
    const hashSeed = r.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const dailyPulse = ((hkt.dayOfYear + hashSeed) % 4) - 1;
    const mentionBoost = Math.min(6, matched.length * 3);
    const dynamicScore = Math.min(100, Math.max(82, (r.baseScore || 90) + mentionBoost + dailyPulse));

    restaurantSignals[r.id] = {
      score: dynamicScore,
      mentionsCount: matched.length,
      recentMentions: matched.slice(0, 3).map((m) => ({
        title: m.title,
        publisher: m.publisher,
        link: m.link,
        publishedAt: m.publishedAt,
      })),
    };
  }

  // Build daily spotlight (top 4 balanced picks rotating daily + boosted by live news)
  const sortedByDynamic = [...restaurants].sort(
    (a, b) => (restaurantSignals[b.id]?.score || 0) - (restaurantSignals[a.id]?.score || 0)
  );
  const rotationOffset = hkt.dayOfYear % Math.max(1, Math.min(6, sortedByDynamic.length));
  const dailySpotlightIds = [];
  const regionsPicked = new Set();

  // Pick #1 highest dynamic buzz first
  if (sortedByDynamic[0]) {
    dailySpotlightIds.push(sortedByDynamic[0].id);
    regionsPicked.add(sortedByDynamic[0].region);
  }
  // Then rotate across remaining top picks ensuring variety
  for (let i = 0; i < sortedByDynamic.length && dailySpotlightIds.length < 4; i++) {
    const candidate = sortedByDynamic[(i + rotationOffset) % sortedByDynamic.length];
    if (dailySpotlightIds.includes(candidate.id)) continue;
    if (dailySpotlightIds.length < 3 && regionsPicked.has(candidate.region) && regionsPicked.size < 3) {
      continue;
    }
    dailySpotlightIds.push(candidate.id);
    regionsPicked.add(candidate.region);
  }

  // Compute tonight's / today's booking release calendar windows
  const midnightTarget30 = formatOffsetHktDate(hkt.hktDateObj, 30);
  const target60 = formatOffsetHktDate(hkt.hktDateObj, 60);
  const weekendOffset = (6 - hkt.hktDateObj.getUTCDay() + 7) % 7 || 7;
  const upcomingWeekend = formatOffsetHktDate(hkt.hktDateObj, weekendOffset);

  const bookingRadar = [
    {
      restaurantId: 'wing-central',
      name: '永 WING Restaurant',
      platform: 'SevenRooms',
      windowType: '今晚 00:00 HKT 準時搶位',
      targetDateLabel: midnightTarget30.label,
      targetDateIso: midnightTarget30.iso,
      tip: '提早 30 日午夜開放，須備妥信用卡經 Stripe 授權，72 小時內取消收全額。',
      url: 'https://wingrestaurant.hk/reserve',
    },
    {
      restaurantId: 'the-chairman',
      name: '大班樓 The Chairman',
      platform: '官網網上訂位',
      windowType: '官網定時釋放＋候補監察',
      targetDateLabel: midnightTarget30.label,
      targetDateIso: midnightTarget30.iso,
      tip: '只限網上預約，如已爆滿建議即刻登記候補名單（Waitlist）。',
      url: 'https://www.thechairmangroup.com/',
    },
    {
      restaurantId: 'lai-ching-heen',
      name: '麗晶軒 Lai Ching Heen',
      platform: 'SevenRooms',
      windowType: '提前 2 個月開放海景枱',
      targetDateLabel: target60.label,
      targetDateIso: target60.iso,
      tip: '週末飲茶及維港窗枱最快清光，建議今日鎖定兩個月後慶祝日子。',
      url: 'https://www.sevenrooms.com/reservations/Laichingheen',
    },
    {
      restaurantId: 'ramenya-shima',
      name: '拉麵屋嶋 Ramenya Shima',
      platform: 'inline',
      windowType: '本週末黃金時段搶位',
      targetDateLabel: upcomingWeekend.label,
      targetDateIso: upcomingWeekend.iso,
      tip: '銅鑼灣 Tabelog 4.03 分神店，週末午晚市經 inline 提早數日訂位免排隊。',
      url: 'https://inline.app/booking/-OnVw6Q53heK2HNHUnux:inline-live-4/-OnVw6Xj6bgisE30ZZvj?language=zh-hk',
    },
  ];

  // Topic breakdown summary
  const topicCounts = {};
  for (const article of allArticles) {
    for (const t of article.topics) {
      topicCounts[t] = (topicCounts[t] || 0) + 1;
    }
  }

  const output = {
    schemaVersion: 1,
    updatedAtUtc: now.toISOString(),
    updatedAtHkt: hkt.updatedAtHkt,
    runDateHkt: hkt.isoDate,
    hktDateLabel: hkt.hktDateLabel,
    stats: {
      totalRestaurants: restaurants.length,
      totalArticles: allArticles.length,
      sourcesHealthy: sourceStats.filter((s) => s.ok).length,
      sourcesTotal: sourceStats.length,
      topicCounts,
    },
    sourceStats,
    dailySpotlightIds,
    bookingRadar,
    restaurantSignals,
    liveBuzz: allArticles,
  };

  await fs.writeFile(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(
    `[HK Foodie Hub] Updated ${OUTPUT_PATH}: ${allArticles.length} live headlines across ${output.stats.sourcesHealthy}/${output.stats.sourcesTotal} sources.`
  );
}

main().catch((err) => {
  console.error('[HK Foodie Hub] Fatal update error:', err);
  process.exit(1);
});
