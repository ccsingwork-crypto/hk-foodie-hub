/**
 * HK Foodie Hub — 香港人氣搵食＆Book位控制台
 * Pure ES Module frontend powered by data/restaurants.json & daily auto-updated data/daily_feed.json.
 */

const STORAGE_KEYS = {
  theme: 'hkfh_theme',
  prefs: 'hkfh_booking_prefs',
  bookings: 'hkfh_my_bookings',
  route: 'hkfh_my_route',
};

const ROUTE_PRESETS = {
  'central-foodie': {
    label: '中上環話題新店＋烘焙半日遊',
    ids: ['focazzina-central', 'bakehouse-soho', 'bbbond-central', 'the-chater-central'],
  },
  'cwb-japan': {
    label: '銅鑼灣日本過江龍暴食線',
    ids: ['ramenya-shima', 'ganso-hakata-yatai', 'coucou-hotpot-cwb'],
  },
  'tst-harbour': {
    label: '尖沙咀維港約會＋宵夜攻略',
    ids: ['sushizanmai-tst', 'bayfare-social', 'soi-29-tst'],
  },
};

const SLOT_LABELS = ['午市 / 第一站', '下午茶 / 第二站', '晚市主場', '小酌 / 宵夜', '加碼第五站', '加碼第六站'];

const state = {
  restaurants: [],
  feed: null,
  activeTab: 'discover',
  filters: {
    search: '',
    region: 'all',
    category: 'all',
    budget: 'all',
    bookingMode: 'all',
    sort: 'buzz',
    noDepositOnly: false,
  },
  buzzFilters: {
    topic: 'all',
    search: '',
  },
  msgLang: 'zh',
  selectedDeskId: '',
  randomPickedId: '',
  bookings: [],
  routeIds: [],
  prefs: {
    name: '',
    phone: '',
  },
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let toastTimer = null;
function showToast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2600);
}

function loadLocalState() {
  try {
    const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);
    if (savedTheme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
      $('#theme-icon').textContent = '☀';
    }
    const prefs = JSON.parse(localStorage.getItem(STORAGE_KEYS.prefs) || '{}');
    state.prefs = { name: prefs.name || '', phone: prefs.phone || '' };
    const bookings = JSON.parse(localStorage.getItem(STORAGE_KEYS.bookings) || '[]');
    if (Array.isArray(bookings)) state.bookings = bookings;
    const routeIds = JSON.parse(localStorage.getItem(STORAGE_KEYS.route) || '[]');
    if (Array.isArray(routeIds)) state.routeIds = routeIds;
  } catch {
    // Ignore storage quota / privacy mode issues
  }
}

function saveLocal(key, value) {
  try {
    localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  } catch {
    // Ignore
  }
}

function getHktNow() {
  const now = new Date();
  return new Date(now.getTime() + 8 * 60 * 60 * 1000);
}

function getDefaultBookingDateIso() {
  const hkt = getHktNow();
  // Default to tomorrow HKT
  const tomorrow = new Date(hkt.getTime() + 86400000);
  const y = tomorrow.getUTCFullYear();
  const m = String(tomorrow.getUTCMonth() + 1).padStart(2, '0');
  const d = String(tomorrow.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function startClocks() {
  const tick = () => {
    const hkt = getHktNow();
    const hh = String(hkt.getUTCHours()).padStart(2, '0');
    const mm = String(hkt.getUTCMinutes()).padStart(2, '0');
    const ss = String(hkt.getUTCSeconds()).padStart(2, '0');
    const clockEl = $('#live-hkt-clock');
    if (clockEl) clockEl.textContent = `${hh}:${mm}:${ss}`;

    // Countdown to next 00:00 HKT
    const secPassedToday = hkt.getUTCHours() * 3600 + hkt.getUTCMinutes() * 60 + hkt.getUTCSeconds();
    const secLeft = (86400 - secPassedToday) % 86400;
    const rh = String(Math.floor(secLeft / 3600)).padStart(2, '0');
    const rm = String(Math.floor((secLeft % 3600) / 60)).padStart(2, '0');
    const rs = String(secLeft % 60).padStart(2, '0');
    const countdownEl = $('#midnight-countdown');
    if (countdownEl) countdownEl.textContent = `${rh}:${rm}:${rs}`;
  };
  tick();
  setInterval(tick, 1000);
}

function getSignal(restaurant) {
  const sig = state.feed?.restaurantSignals?.[restaurant.id];
  return {
    score: sig?.score ?? restaurant.baseScore ?? 90,
    mentionsCount: sig?.mentionsCount ?? 0,
    recentMentions: sig?.recentMentions ?? [],
  };
}

function getBookingModeLabel(mode) {
  if (mode === 'online') return '網上 / WhatsApp 訂位';
  if (mode === 'advance') return '需預早搶位';
  return 'Walk-in / 排隊';
}

function formatRelativeDate(isoStr) {
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    const diffHours = Math.floor((Date.now() - d.getTime()) / 3600000);
    if (diffHours < 1) return '剛剛更新';
    if (diffHours < 24) return `${diffHours} 小時前`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays <= 7) return `${diffDays} 日前`;
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  } catch {
    return '';
  }
}

/* ==================== RENDERING: DISCOVER ==================== */

function renderHeaderMeta() {
  const feed = state.feed;
  $('#nav-count-restaurants').textContent = state.restaurants.length;
  $('#nav-count-bookings').textContent = state.bookings.length;
  $('#nav-count-route').textContent = state.routeIds.length;
  $('#nav-count-buzz').textContent = feed?.liveBuzz?.length ?? 0;

  if (feed) {
    $('#last-updated-text').textContent = `已同步 ${feed.updatedAtHkt}`;
    $('#hero-date-label').textContent = `香港搵食日報 · ${feed.hktDateLabel}`;
    $('#hero-buzz-count').textContent = feed.liveBuzz?.length ?? 0;
    $('#spotlight-date-tag').textContent = `每日輪換 · ${feed.runDateHkt}`;
    $('#footer-sync-meta').textContent = `上次自動同步：${feed.updatedAtHkt}`;
  }
}

function renderHeroRadar() {
  const container = $('#hero-radar-list');
  const items = state.feed?.bookingRadar || [];
  if (!container) return;

  container.innerHTML = items
    .slice(0, 3)
    .map(
      (item) => `
      <div class="radar-item">
        <div>
          <strong>${escapeHtml(item.name)}</strong>
          <small>${escapeHtml(item.windowType)} → 目標 ${escapeHtml(item.targetDateLabel)}</small>
        </div>
        <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" class="radar-link">搶位 ↗</a>
      </div>
    `
    )
    .join('');
}

function renderSpotlights() {
  const grid = $('#spotlight-grid');
  if (!grid) return;

  const ids = state.feed?.dailySpotlightIds || [];
  const picks = ids
    .map((id) => state.restaurants.find((r) => r.id === id))
    .filter(Boolean);
  const fallbackPicks = picks.length ? picks : state.restaurants.slice(0, 4);

  grid.innerHTML = fallbackPicks
    .map((r, idx) => {
      const sig = getSignal(r);
      return `
        <article class="spotlight-card" data-spot-id="${escapeHtml(r.id)}" tabindex="0">
          <div class="spot-top">
            <span class="spot-rank">今日焦點 #0${idx + 1}</span>
            <span class="spot-score">熱度 ${sig.score}</span>
          </div>
          <div>
            <h3>${escapeHtml(r.nameZh)}</h3>
            <div class="spot-meta">${escapeHtml(r.district)} · ${escapeHtml(r.category)} · $${r.budgetMin}–$${r.budgetMax}</div>
          </div>
          <p class="spot-hook">${escapeHtml(r.buzzHook)}</p>
        </article>
      `;
    })
    .join('');

  $$('.spotlight-card').forEach((card) => {
    const open = () => openRestaurantInBookingDesk(card.dataset.spotId);
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}

function getFilteredRestaurants() {
  const { search, region, category, budget, bookingMode, sort, noDepositOnly } = state.filters;
  const q = search.trim().toLowerCase();

  let list = state.restaurants.filter((r) => {
    if (region !== 'all' && r.region !== region) return false;
    if (category !== 'all' && r.category !== category && !(r.tags || []).includes(category)) return false;
    if (budget !== 'all' && r.budgetTier !== budget) return false;
    if (bookingMode !== 'all' && r.bookingMode !== bookingMode) return false;
    if (noDepositOnly && r.hasDepositWarning) return false;

    if (q) {
      const hay = [
        r.nameZh,
        r.nameEn,
        r.region,
        r.district,
        r.mtr,
        r.address,
        r.category,
        r.buzzHook,
        r.bookingPlatform,
        ...(r.mustOrder || []),
        ...(r.tags || []),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list.sort((a, b) => {
    const sigA = getSignal(a);
    const sigB = getSignal(b);
    if (sort === 'mentions') {
      return sigB.mentionsCount - sigA.mentionsCount || sigB.score - sigA.score;
    }
    if (sort === 'newest') {
      return (b.openedYear || 0) - (a.openedYear || 0) || sigB.score - sigA.score;
    }
    if (sort === 'budget-asc') {
      return a.budgetMin - b.budgetMin;
    }
    if (sort === 'budget-desc') {
      return b.budgetMax - a.budgetMax;
    }
    return sigB.score - sigA.score;
  });

  return list;
}

function renderRestaurants() {
  const grid = $('#restaurant-grid');
  const emptyEl = $('#empty-restaurants');
  const summaryEl = $('#results-summary');
  if (!grid) return;

  const list = getFilteredRestaurants();
  summaryEl.textContent = `顯示 ${list.length} / ${state.restaurants.length} 間全港人氣餐廳`;

  if (list.length === 0) {
    grid.innerHTML = '';
    emptyEl.classList.remove('hidden');
    return;
  }

  emptyEl.classList.add('hidden');

  grid.innerHTML = list
    .map((r) => {
      const sig = getSignal(r);
      const inRoute = state.routeIds.includes(r.id);
      const modeBadgeClass = `badge-${r.bookingMode}`;
      const primaryBtnText =
        r.bookingMode === 'walkin'
          ? `查資料 / 排隊攻略 ↗`
          : `去 ${r.bookingPlatform} Book位 ↗`;

      return `
        <article class="rest-card mode-${escapeHtml(r.bookingMode)}" id="card-${escapeHtml(r.id)}">
          <div class="rest-head">
            <div>
              <div class="rest-badges">
                <span class="badge badge-cat">${escapeHtml(r.region)} · ${escapeHtml(r.district)}</span>
                <span class="badge badge-cat">${escapeHtml(r.category)}</span>
                <span class="badge ${modeBadgeClass}">${escapeHtml(getBookingModeLabel(r.bookingMode))}</span>
                ${
                  sig.mentionsCount > 0
                    ? `<span class="badge badge-media">今日媒體熱議 ×${sig.mentionsCount}</span>`
                    : ''
                }
              </div>
              <h3 class="rest-title">
                ${escapeHtml(r.nameZh)}
                <span class="rest-title-en">${escapeHtml(r.nameEn)}</span>
              </h3>
            </div>
            <div class="buzz-pill" title="綜合人氣及今日香港媒體熱度指數">
              <span>人氣指數</span>
              <strong>${sig.score}</strong>
            </div>
          </div>

          <div class="rest-location">
            <span class="rest-mtr">${escapeHtml(r.mtr)}</span>
            <span>${escapeHtml(r.address)}</span>
          </div>

          <p class="rest-hook">${escapeHtml(r.buzzHook)}</p>

          <div class="must-order-row">
            <span class="must-label">必叫：</span>
            ${(r.mustOrder || []).map((d) => `<span class="dish-tag">${escapeHtml(d)}</span>`).join('')}
          </div>

          <dl class="rest-meta-grid">
            <dt>人均預算</dt>
            <dd class="mono">$${r.budgetMin} – $${r.budgetMax}</dd>
            <dt>營業時間</dt>
            <dd>${escapeHtml(r.hours)}</dd>
            <dt>訂位貼士</dt>
            <dd>${escapeHtml(r.queueTip)}</dd>
          </dl>

          ${
            r.hasDepositWarning
              ? `<div class="deposit-alert"><strong>訂金／取消提醒：</strong>${escapeHtml(r.depositPolicy)}</div>`
              : ''
          }

          <div class="rest-actions">
            <a
              href="${escapeHtml(r.bookingUrl)}"
              target="_blank"
              rel="noopener noreferrer"
              class="btn ${r.bookingMode === 'online' ? 'btn-jade' : 'btn-primary'} btn-sm"
            >
              ${escapeHtml(primaryBtnText)}
            </a>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-action="book-desk"
              data-id="${escapeHtml(r.id)}"
            >
              Book位助手
            </button>
            <button
              type="button"
              class="btn ${inRoute ? 'btn-jade' : 'btn-ghost'} btn-sm"
              data-action="toggle-route"
              data-id="${escapeHtml(r.id)}"
            >
              ${inRoute ? '✓ 已入行程' : '＋ 加入行程'}
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-action="book-desk"]').forEach((btn) => {
    btn.addEventListener('click', () => openRestaurantInBookingDesk(btn.dataset.id));
  });

  grid.querySelectorAll('[data-action="toggle-route"]').forEach((btn) => {
    btn.addEventListener('click', () => toggleRouteStop(btn.dataset.id));
  });
}

/* ==================== RENDERING: BOOKING DESK ==================== */

function initBookingDeskForm() {
  const select = $('#desk-restaurant-select');
  if (!select) return;

  select.innerHTML = state.restaurants
    .map(
      (r) =>
        `<option value="${escapeHtml(r.id)}">${escapeHtml(r.nameZh)}（${escapeHtml(r.district)} · ${escapeHtml(
          r.bookingPlatform
        )}）</option>`
    )
    .join('');

  if (!state.selectedDeskId && state.restaurants[0]) {
    state.selectedDeskId = state.restaurants[0].id;
  }
  select.value = state.selectedDeskId;

  const dateInput = $('#desk-date');
  if (dateInput && !dateInput.value) {
    dateInput.value = getDefaultBookingDateIso();
  }
  $('#desk-name').value = state.prefs.name;
  $('#desk-phone').value = state.prefs.phone;

  updateBookingDeskPreview();
  renderMyBookings();
  renderReleaseRadarFull();
}

function getSelectedDeskRestaurant() {
  return state.restaurants.find((r) => r.id === state.selectedDeskId) || state.restaurants[0];
}

function getMobileWhatsAppDigits(phoneStr = '') {
  const digits = phoneStr.replace(/\D/g, '');
  // HK mobile numbers are 8 digits starting with 5, 6, 8, or 9
  if (digits.length === 8 && /^[5689]/.test(digits)) {
    return `852${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('852') && /^[5689]/.test(digits.slice(3))) {
    return digits;
  }
  return null;
}

function updateBookingDeskPreview() {
  const r = getSelectedDeskRestaurant();
  if (!r) return;

  const dateVal = $('#desk-date').value || getDefaultBookingDateIso();
  const timeVal = $('#desk-time').value || '19:00';
  const guestsVal = $('#desk-guests').value || '2';
  const nameVal = $('#desk-name').value.trim() || '陳先生 / 小姐';
  const phoneVal = $('#desk-phone').value.trim();
  const occasionVal = $('#desk-occasion').value;
  const notesVal = $('#desk-notes').value.trim();

  // Save prefs locally
  state.prefs = { name: $('#desk-name').value.trim(), phone: phoneVal };
  saveLocal(STORAGE_KEYS.prefs, state.prefs);

  // Policy box
  const policyBox = $('#desk-policy-box');
  policyBox.className = `policy-box ${r.hasDepositWarning ? 'is-warning' : ''}`;
  policyBox.innerHTML = `
    <div><strong>訂座途徑：</strong>${escapeHtml(r.bookingPlatform)}（${escapeHtml(r.bookingWindow)}）</div>
    <div><strong>地址／電話：</strong>${escapeHtml(r.address)}${r.phone ? ` · 電話 ${escapeHtml(r.phone)}` : ''}</div>
    <div><strong>訂金及取消條款：</strong>${escapeHtml(r.depositPolicy)}</div>
  `;

  // Generate message
  const extraBitsZh = [];
  if (occasionVal && occasionVal !== '一般用餐') extraBitsZh.push(occasionVal);
  if (notesVal) extraBitsZh.push(notesVal);

  const msgZh = [
    `你好，請問 ${r.nameZh} 可唔可以預約訂位？`,
    `• 日期：${dateVal}`,
    `• 時間：${timeVal}`,
    `• 人數：${guestsVal} 位`,
    `• 稱呼：${nameVal}${phoneVal ? `（電話：${phoneVal}）` : ''}`,
    extraBitsZh.length ? `• 備註：${extraBitsZh.join('；')}` : null,
    `唔該晒，麻煩幫忙確認有冇位！`,
  ]
    .filter(Boolean)
    .join('\n');

  const extraBitsEn = [];
  if (occasionVal && occasionVal !== '一般用餐') extraBitsEn.push(occasionVal.split('（')[0]);
  if (notesVal) extraBitsEn.push(notesVal);

  const msgEn = [
    `Hi ${r.nameEn} team, I would like to make a table reservation:`,
    `• Date: ${dateVal}`,
    `• Time: ${timeVal}`,
    `• Party size: ${guestsVal} guests`,
    `• Name: ${nameVal}${phoneVal ? ` (Tel: ${phoneVal})` : ''}`,
    extraBitsEn.length ? `• Notes: ${extraBitsEn.join('; ')}` : null,
    `Please let me know if a table is available. Thank you!`,
  ]
    .filter(Boolean)
    .join('\n');

  const finalMsg = state.msgLang === 'en' ? msgEn : msgZh;
  $('#desk-message-output').value = finalMsg;

  // Platform button
  const platformBtn = $('#open-platform-link-btn');
  platformBtn.href = r.bookingUrl;
  platformBtn.textContent = `前往 ${r.bookingPlatform} ↗`;

  // Direct WhatsApp button if mobile number available
  const waBtn = $('#open-whatsapp-btn');
  const waDigits = getMobileWhatsAppDigits(r.phone);
  if (waDigits) {
    waBtn.href = `https://wa.me/${waDigits}?text=${encodeURIComponent(finalMsg)}`;
    waBtn.classList.remove('hidden');
  } else {
    waBtn.classList.add('hidden');
  }
}

function downloadIcs({ title, description, location, startDateIso, startTimeHHMM, durationMins = 120 }) {
  const [y, m, d] = startDateIso.split('-').map(Number);
  const [hh, mm] = startTimeHHMM.split(':').map(Number);
  // Convert HKT (UTC+8) to UTC for standard ICS Z format
  const startUtc = new Date(Date.UTC(y, m - 1, d, hh - 8, mm, 0));
  const endUtc = new Date(startUtc.getTime() + durationMins * 60000);

  const fmt = (dt) =>
    dt
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z');

  const icsLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HK Foodie Hub//Booking Console//ZH',
    'BEGIN:VEVENT',
    `UID:${Date.now()}@hk-foodie-hub`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(startUtc)}`,
    `DTEND:${fmt(endUtc)}`,
    `SUMMARY:${title.replace(/\n/g, ' ')}`,
    `LOCATION:${(location || '').replace(/\n/g, ' ')}`,
    `DESCRIPTION:${(description || '').replace(/\n/g, '\\n')}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([icsLines], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hk-foodie-${startDateIso}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function renderMyBookings() {
  const container = $('#my-bookings-list');
  if (!container) return;
  $('#nav-count-bookings').textContent = state.bookings.length;

  if (state.bookings.length === 0) {
    container.innerHTML = `<p class="small-note">暫未有記錄。喺左邊揀好餐廳同時間後按「＋ 記低到訂位清單」，方便統一管理確認狀態同下載行事曆。</p>`;
    return;
  }

  container.innerHTML = state.bookings
    .map(
      (b) => `
      <div class="booking-record">
        <div class="booking-record-top">
          <strong>${escapeHtml(b.restaurantName)}</strong>
          <span class="badge ${b.status === '已確認' ? 'badge-online' : 'badge-advance'}">${escapeHtml(b.status)}</span>
        </div>
        <div class="booking-record-meta mono">
          ${escapeHtml(b.date)} ${escapeHtml(b.time)} · ${escapeHtml(b.guests)} 位 · ${escapeHtml(b.platform)}
        </div>
        ${b.notes ? `<div class="booking-record-meta">備註：${escapeHtml(b.notes)}</div>` : ''}
        <div class="booking-record-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-booking-toggle="${escapeHtml(b.id)}">
            ${b.status === '已確認' ? '改回待確認' : '標記已確認'}
          </button>
          <button type="button" class="btn btn-ghost btn-sm" data-booking-ics="${escapeHtml(b.id)}">下載 .ics</button>
          <button type="button" class="btn btn-ghost btn-sm" data-booking-del="${escapeHtml(b.id)}">刪除</button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-booking-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = state.bookings.find((x) => x.id === btn.dataset.bookingToggle);
      if (!rec) return;
      rec.status = rec.status === '已確認' ? '待確認' : '已確認';
      saveLocal(STORAGE_KEYS.bookings, state.bookings);
      renderMyBookings();
    });
  });

  container.querySelectorAll('[data-booking-ics]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = state.bookings.find((x) => x.id === btn.dataset.bookingIcs);
      if (!rec) return;
      downloadIcs({
        title: `香港搵食訂位：${rec.restaurantName}（${rec.guests}位）`,
        location: rec.address,
        description: `訂座平台：${rec.platform}\\n備註：${rec.notes || '無'}`,
        startDateIso: rec.date,
        startTimeHHMM: rec.time,
      });
      showToast('已下載訂位行事曆 .ics 檔案');
    });
  });

  container.querySelectorAll('[data-booking-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bookings = state.bookings.filter((x) => x.id !== btn.dataset.bookingDel);
      saveLocal(STORAGE_KEYS.bookings, state.bookings);
      renderMyBookings();
      showToast('已刪除該筆訂位記錄');
    });
  });
}

function renderReleaseRadarFull() {
  const container = $('#release-radar-full');
  const items = state.feed?.bookingRadar || [];
  if (!container) return;

  container.innerHTML = items
    .map(
      (item, idx) => `
      <div class="release-row">
        <div class="release-row-head">
          <strong>${escapeHtml(item.name)}</strong>
          <span class="badge badge-advance">${escapeHtml(item.platform)}</span>
        </div>
        <p><span class="mono">${escapeHtml(item.windowType)}</span> · 目標日期：<strong>${escapeHtml(
        item.targetDateLabel
      )}</strong></p>
        <p>${escapeHtml(item.tip)}</p>
        <div class="booking-record-actions">
          <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">前往訂位頁 ↗</a>
          <button type="button" class="btn btn-secondary btn-sm" data-alarm-idx="${idx}">加 23:55 搶位提醒 (.ics)</button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-alarm-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = items[Number(btn.dataset.alarmIdx)];
      if (!item) return;
      const todayIso = state.feed?.runDateHkt || getDefaultBookingDateIso();
      downloadIcs({
        title: `搶位鬧鐘：${item.name}（目標 ${item.targetDateLabel}）`,
        location: item.url,
        description: `${item.windowType}\\n${item.tip}\\n訂座連結：${item.url}`,
        startDateIso: todayIso,
        startTimeHHMM: '23:55',
        durationMins: 15,
      });
      showToast(`已下載 ${item.name} 今晚 23:55 搶位提醒`);
    });
  });
}

function openRestaurantInBookingDesk(restaurantId) {
  state.selectedDeskId = restaurantId;
  const select = $('#desk-restaurant-select');
  if (select) select.value = restaurantId;
  updateBookingDeskPreview();
  switchTab('booking');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ==================== RENDERING: ROUTE PLANNER ==================== */

function toggleRouteStop(id) {
  if (state.routeIds.includes(id)) {
    state.routeIds = state.routeIds.filter((x) => x !== id);
    showToast('已從覓食路線移除');
  } else {
    state.routeIds.push(id);
    showToast('已加入覓食路線！可到「覓食路線策劃」排序分享');
  }
  saveLocal(STORAGE_KEYS.route, state.routeIds);
  renderHeaderMeta();
  renderRestaurants();
  renderRoutePlanner();
}

function renderRoutePlanner() {
  const timeline = $('#route-timeline');
  const stats = $('#route-stats');
  const quickAdd = $('#route-quick-add');
  if (!timeline || !stats || !quickAdd) return;

  const stops = state.routeIds
    .map((id) => state.restaurants.find((r) => r.id === id))
    .filter(Boolean);

  const totalMin = stops.reduce((sum, r) => sum + (r.budgetMin || 0), 0);
  const totalMax = stops.reduce((sum, r) => sum + (r.budgetMax || 0), 0);
  const districts = [...new Set(stops.map((r) => r.district))];

  stats.innerHTML = `
    <span class="route-stat-pill">站數：<strong>${stops.length} 站</strong></span>
    <span class="route-stat-pill">涵蓋地區：<strong>${districts.length ? escapeHtml(districts.join(' → ')) : '未選擇'}</strong></span>
    <span class="route-stat-pill">預計人均總預算：<strong class="mono">$${totalMin} – $${totalMax}</strong></span>
  `;

  if (stops.length === 0) {
    timeline.innerHTML = `
      <div class="empty-state">
        <h3>暫未加入任何覓食站點</h3>
        <p>你可以按上面「一鍵載入精選路線」，或者由右邊快速加入餐廳。</p>
      </div>
    `;
  } else {
    timeline.innerHTML = stops
      .map(
        (r, i) => `
        <div class="route-stop">
          <div class="stop-slot">${SLOT_LABELS[i] || `第 ${i + 1} 站`}</div>
          <div class="stop-info">
            <h4>${escapeHtml(r.nameZh)} <span class="subtle-meta">(${escapeHtml(r.district)})</span></h4>
            <p><strong>交通：</strong>${escapeHtml(r.mtr)}</p>
            <p><strong>必叫：</strong>${escapeHtml((r.mustOrder || []).slice(0, 2).join('、'))} · <span class="mono">$${r.budgetMin}–$${r.budgetMax}</span></p>
            <p><strong>訂座：</strong>${escapeHtml(r.bookingPlatform)} — ${escapeHtml(r.queueTip)}</p>
          </div>
          <div class="stop-controls">
            <button type="button" class="btn btn-ghost btn-sm" data-move-up="${i}" ${i === 0 ? 'disabled' : ''}>↑</button>
            <button type="button" class="btn btn-ghost btn-sm" data-move-down="${i}" ${i === stops.length - 1 ? 'disabled' : ''}>↓</button>
            <button type="button" class="btn btn-ghost btn-sm" data-remove-stop="${escapeHtml(r.id)}">移除</button>
          </div>
        </div>
      `
      )
      .join('');

    timeline.querySelectorAll('[data-move-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.moveUp);
        if (i <= 0) return;
        [state.routeIds[i - 1], state.routeIds[i]] = [state.routeIds[i], state.routeIds[i - 1]];
        saveLocal(STORAGE_KEYS.route, state.routeIds);
        renderRoutePlanner();
      });
    });

    timeline.querySelectorAll('[data-move-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.moveDown);
        if (i >= state.routeIds.length - 1) return;
        [state.routeIds[i + 1], state.routeIds[i]] = [state.routeIds[i], state.routeIds[i + 1]];
        saveLocal(STORAGE_KEYS.route, state.routeIds);
        renderRoutePlanner();
      });
    });

    timeline.querySelectorAll('[data-remove-stop]').forEach((btn) => {
      btn.addEventListener('click', () => toggleRouteStop(btn.dataset.removeStop));
    });
  }

  quickAdd.innerHTML = state.restaurants
    .map((r) => {
      const added = state.routeIds.includes(r.id);
      return `
        <div class="quick-add-row">
          <div>
            <strong>${escapeHtml(r.nameZh)}</strong>
            <small>${escapeHtml(r.region)} · ${escapeHtml(r.district)} · ${escapeHtml(r.category)} · $${r.budgetMin}–$${r.budgetMax}</small>
          </div>
          <button
            type="button"
            class="btn ${added ? 'btn-jade' : 'btn-secondary'} btn-sm"
            data-quick-route="${escapeHtml(r.id)}"
          >
            ${added ? '已加入' : '＋ 加站'}
          </button>
        </div>
      `;
    })
    .join('');

  quickAdd.querySelectorAll('[data-quick-route]').forEach((btn) => {
    btn.addEventListener('click', () => toggleRouteStop(btn.dataset.quickRoute));
  });
}

/* ==================== RENDERING: DAILY LIVE BUZZ ==================== */

function renderBuzzFeed() {
  const telemetry = $('#source-telemetry');
  const grid = $('#buzz-grid');
  if (!telemetry || !grid || !state.feed) return;

  telemetry.innerHTML = (state.feed.sourceStats || [])
    .map(
      (s) => `
      <div class="telemetry-card">
        <span class="telemetry-name">
          <i class="dot ${s.ok ? 'dot-online' : 'dot-advance'}"></i>
          ${escapeHtml(s.name)}
        </span>
        <span class="telemetry-count">${s.ok ? `${s.count} 篇` : '待重試'}</span>
      </div>
    `
    )
    .join('');

  const { topic, search } = state.buzzFilters;
  const q = search.trim().toLowerCase();

  const items = (state.feed.liveBuzz || []).filter((item) => {
    if (topic !== 'all' && !(item.topics || []).includes(topic)) return false;
    if (q) {
      const hay = `${item.title} ${item.publisher} ${item.snippet} ${(item.districts || []).join(' ')} ${(
        item.topics || []
      ).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (items.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><h3>未有符合此關鍵字的今日速報</h3><p>請嘗試切換其他主題標籤或清空搜尋框。</p></div>`;
    return;
  }

  grid.innerHTML = items
    .map(
      (item) => `
      <article class="buzz-card">
        <div class="buzz-meta-top">
          <span class="buzz-publisher">${escapeHtml(item.publisher)}</span>
          <span class="mono">${escapeHtml(formatRelativeDate(item.publishedAt))}</span>
        </div>
        <h3>
          <a href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer">
            ${escapeHtml(item.title)} ↗
          </a>
        </h3>
        ${item.snippet ? `<p class="buzz-snippet">${escapeHtml(item.snippet)}</p>` : ''}
        <div class="buzz-tags">
          ${(item.districts || []).map((d) => `<span class="badge badge-online">${escapeHtml(d)}</span>`).join('')}
          ${(item.topics || []).map((t) => `<span class="badge badge-cat">${escapeHtml(t)}</span>`).join('')}
        </div>
      </article>
    `
    )
    .join('');
}

/* ==================== RANDOM PICKER MODAL ==================== */

function openRandomModal() {
  const pool = getFilteredRestaurants();
  const candidates = pool.length ? pool : state.restaurants;
  if (!candidates.length) return;

  const picked = candidates[Math.floor(Math.random() * candidates.length)];
  state.randomPickedId = picked.id;
  const sig = getSignal(picked);

  $('#random-modal-body').innerHTML = `
    <div class="rest-badges" style="margin-bottom:8px">
      <span class="badge badge-cat">${escapeHtml(picked.region)} · ${escapeHtml(picked.district)}</span>
      <span class="badge badge-cat">${escapeHtml(picked.category)}</span>
      <span class="badge badge-${escapeHtml(picked.bookingMode)}">人氣 ${sig.score}</span>
    </div>
    <h4 style="margin:0 0 6px;font-size:1.15rem;font-family:var(--font-serif)">${escapeHtml(picked.nameZh)} <small style="color:var(--ink-muted);font-family:var(--font-sans)">${escapeHtml(picked.nameEn)}</small></h4>
    <p style="margin:0 0 10px;font-size:0.88rem;color:var(--ink-secondary)">${escapeHtml(picked.buzzHook)}</p>
    <p style="margin:0 0 6px;font-size:0.84rem"><strong>港鐵：</strong>${escapeHtml(picked.mtr)}</p>
    <p style="margin:0 0 6px;font-size:0.84rem"><strong>必叫：</strong>${escapeHtml((picked.mustOrder || []).join('、'))}</p>
    <p style="margin:0;font-size:0.84rem"><strong>預算：</strong><span class="mono">$${picked.budgetMin}–$${picked.budgetMax}</span> · <strong>訂座：</strong>${escapeHtml(picked.bookingPlatform)}</p>
  `;

  $('#random-modal').classList.remove('hidden');
}

function closeRandomModal() {
  $('#random-modal').classList.add('hidden');
}

/* ==================== TAB SWITCHING & EVENTS ==================== */

function switchTab(tabName) {
  state.activeTab = tabName;
  $$('.nav-tab').forEach((tab) => {
    const active = tab.dataset.tab === tabName;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  $$('.tab-panel').forEach((panel) => {
    const active = panel.id === `panel-${tabName}`;
    panel.classList.toggle('is-active', active);
    panel.hidden = !active;
  });
}

function resetFilters() {
  state.filters = {
    search: '',
    region: 'all',
    category: 'all',
    budget: 'all',
    bookingMode: 'all',
    sort: 'buzz',
    noDepositOnly: false,
  };
  $('#search-input').value = '';
  $('#budget-select').value = 'all';
  $('#booking-mode-select').value = 'all';
  $('#sort-select').value = 'buzz';
  $('#no-deposit-only').checked = false;
  $$('#region-filters .seg-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.region === 'all'));
  $$('#category-filters .chip-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.category === 'all'));
  renderRestaurants();
}

function bindEvents() {
  // Navigation tabs
  $$('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });

  $('#brand-home-link').addEventListener('click', (e) => {
    e.preventDefault();
    switchTab('discover');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Theme toggle
  $('#theme-toggle-btn').addEventListener('click', () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (isDark) {
      document.documentElement.removeAttribute('data-theme');
      $('#theme-icon').textContent = '☾';
      saveLocal(STORAGE_KEYS.theme, 'light');
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
      $('#theme-icon').textContent = '☀';
      saveLocal(STORAGE_KEYS.theme, 'dark');
    }
  });

  // Hero CTAs
  $('#random-pick-btn').addEventListener('click', openRandomModal);
  $('#jump-booking-desk-btn').addEventListener('click', () => switchTab('booking'));
  $('#jump-live-buzz-btn').addEventListener('click', () => switchTab('buzz'));

  // Random Modal
  $('#close-random-modal').addEventListener('click', closeRandomModal);
  $('#reroll-random-btn').addEventListener('click', openRandomModal);
  $('#random-open-booking-btn').addEventListener('click', () => {
    closeRandomModal();
    if (state.randomPickedId) openRestaurantInBookingDesk(state.randomPickedId);
  });
  $('#random-modal').addEventListener('click', (e) => {
    if (e.target === $('#random-modal')) closeRandomModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeRandomModal();
  });

  // Discover Filters
  $('#search-input').addEventListener('input', (e) => {
    state.filters.search = e.target.value;
    renderRestaurants();
  });

  $$('#region-filters .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.region = btn.dataset.region;
      $$('#region-filters .seg-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderRestaurants();
    });
  });

  $$('#category-filters .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.category = btn.dataset.category;
      $$('#category-filters .chip-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderRestaurants();
    });
  });

  $('#budget-select').addEventListener('change', (e) => {
    state.filters.budget = e.target.value;
    renderRestaurants();
  });

  $('#booking-mode-select').addEventListener('change', (e) => {
    state.filters.bookingMode = e.target.value;
    renderRestaurants();
  });

  $('#sort-select').addEventListener('change', (e) => {
    state.filters.sort = e.target.value;
    renderRestaurants();
  });

  $('#no-deposit-only').addEventListener('change', (e) => {
    state.filters.noDepositOnly = e.target.checked;
    renderRestaurants();
  });

  $('#reset-filters-btn').addEventListener('click', resetFilters);
  $('#empty-reset-btn').addEventListener('click', resetFilters);

  // Booking Desk Form
  $('#desk-restaurant-select').addEventListener('change', (e) => {
    state.selectedDeskId = e.target.value;
    updateBookingDeskPreview();
  });

  ['#desk-date', '#desk-time', '#desk-guests', '#desk-name', '#desk-phone', '#desk-occasion', '#desk-notes'].forEach(
    (sel) => {
      $(sel).addEventListener('input', updateBookingDeskPreview);
      $(sel).addEventListener('change', updateBookingDeskPreview);
    }
  );

  $$('[data-msg-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.msgLang = btn.dataset.msgLang;
      $$('[data-msg-lang]').forEach((b) => b.classList.toggle('is-active', b === btn));
      updateBookingDeskPreview();
    });
  });

  $('#copy-booking-msg-btn').addEventListener('click', async () => {
    const text = $('#desk-message-output').value;
    try {
      await navigator.clipboard.writeText(text);
      showToast('已複製訂座訊息！可直接貼上 WhatsApp / 電郵');
    } catch {
      $('#desk-message-output').select();
      document.execCommand('copy');
      showToast('已複製訂座訊息');
    }
  });

  $('#save-to-tracker-btn').addEventListener('click', () => {
    const r = getSelectedDeskRestaurant();
    if (!r) return;
    const record = {
      id: `${Date.now()}`,
      restaurantId: r.id,
      restaurantName: r.nameZh,
      address: r.address,
      platform: r.bookingPlatform,
      date: $('#desk-date').value || getDefaultBookingDateIso(),
      time: $('#desk-time').value || '19:00',
      guests: $('#desk-guests').value || '2',
      notes: $('#desk-notes').value.trim(),
      status: '待確認',
    };
    state.bookings.unshift(record);
    saveLocal(STORAGE_KEYS.bookings, state.bookings);
    renderMyBookings();
    showToast(`已將「${r.nameZh}」加入你的訂位清單`);
  });

  $('#clear-bookings-btn').addEventListener('click', () => {
    const before = state.bookings.length;
    state.bookings = state.bookings.filter((b) => b.status !== '已確認');
    saveLocal(STORAGE_KEYS.bookings, state.bookings);
    renderMyBookings();
    showToast(before === state.bookings.length ? '目前未有已確認訂位可清空' : '已清空已確認訂位');
  });

  // Route Presets & Share
  $$('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = ROUTE_PRESETS[btn.dataset.preset];
      if (!preset) return;
      state.routeIds = [...preset.ids];
      saveLocal(STORAGE_KEYS.route, state.routeIds);
      renderHeaderMeta();
      renderRestaurants();
      renderRoutePlanner();
      showToast(`已載入「${preset.label}」`);
    });
  });

  $('#clear-route-btn').addEventListener('click', () => {
    state.routeIds = [];
    saveLocal(STORAGE_KEYS.route, state.routeIds);
    renderHeaderMeta();
    renderRestaurants();
    renderRoutePlanner();
    showToast('已清空覓食路線');
  });

  $('#copy-route-btn').addEventListener('click', async () => {
    const stops = state.routeIds
      .map((id) => state.restaurants.find((r) => r.id === id))
      .filter(Boolean);
    if (!stops.length) {
      showToast('請先加入至少 1 間餐廳到路線');
      return;
    }
    const text = [
      `🇭🇰 香港人氣覓食路線（由 HK Foodie Hub 生成）`,
      ...stops.map(
        (r, i) =>
          `${i + 1}. 【${SLOT_LABELS[i] || `第${i + 1}站`}】${r.nameZh}（${r.district}）\n   🚇 ${r.mtr}\n   🍽️ 必叫：${(
            r.mustOrder || []
          )
            .slice(0, 2)
            .join('、')}｜預算 $${r.budgetMin}–$${r.budgetMax}\n   📅 訂座：${r.bookingPlatform} ${r.bookingUrl}`
      ),
    ].join('\n\n');

    try {
      await navigator.clipboard.writeText(text);
      showToast('已複製完整港鐵覓食路線，可以直接貼上 WhatsApp 群組！');
    } catch {
      showToast('複製失敗，請手動選取內容');
    }
  });

  // Buzz Feed Filters
  $$('#buzz-topic-filters .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.buzzFilters.topic = btn.dataset.topic;
      $$('#buzz-topic-filters .chip-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderBuzzFeed();
    });
  });

  $('#buzz-search-input').addEventListener('input', (e) => {
    state.buzzFilters.search = e.target.value;
    renderBuzzFeed();
  });
}

/* ==================== BOOTSTRAP ==================== */

async function init() {
  loadLocalState();
  startClocks();
  bindEvents();

  // Hourly cache-bust query param so daily GitHub Pages deploys reflect immediately
  const cacheBust = Math.floor(Date.now() / 3600000);
  try {
    const [restRes, feedRes] = await Promise.all([
      fetch(`./data/restaurants.json?v=${cacheBust}`),
      fetch(`./data/daily_feed.json?v=${cacheBust}`),
    ]);
    if (!restRes.ok) throw new Error('無法載入 restaurants.json');
    state.restaurants = await restRes.json();
    if (feedRes.ok) {
      state.feed = await feedRes.json();
    }

    // Seed a helpful default route on first visit so Route Planner looks immediately useful
    if (state.routeIds.length === 0 && !localStorage.getItem(STORAGE_KEYS.route)) {
      state.routeIds = [...ROUTE_PRESETS['central-foodie'].ids];
    }

    renderHeaderMeta();
    renderHeroRadar();
    renderSpotlights();
    renderRestaurants();
    initBookingDeskForm();
    renderRoutePlanner();
    renderBuzzFeed();
  } catch (err) {
    console.error('[HK Foodie Hub] Init error:', err);
    $('#results-summary').textContent = '載入資料時發生錯誤，請重新整理頁面。';
  }
}

init();
