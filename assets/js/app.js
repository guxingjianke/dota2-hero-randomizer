/* ==========================================================================
   Dota 2 英雄命运轮盘 · 交互逻辑
   - 不依赖任何第三方库，直接打开 index.html 即可运行
   - 随机抽取使用“本轮不重复”的袋抽模型，并用 crypto 做无偏随机
   ========================================================================== */

(function () {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  // 头像源：优先 Cloudflare，失败时依次回退到 Akamai 与旧版 Steam CDN
  const CDN_HOSTS = [
    'https://cdn.cloudflare.steamstatic.com',
    'https://cdn.akamai.steamstatic.com',
    'https://steamcdn-a.akamaihd.net',
  ];
  const IMG_PATH = '/apps/dota2/images/dota_react/heroes/';

  const ATTRS = {
    str: { zh: '力量', en: 'STRENGTH', icon: 'icon-str', color: '#ff705c', rgb: '255,112,92' },
    agi: { zh: '敏捷', en: 'AGILITY', icon: 'icon-agi', color: '#62d98c', rgb: '98,217,140' },
    int: { zh: '智力', en: 'INTELLIGENCE', icon: 'icon-int', color: '#5fb9ff', rgb: '95,185,255' },
    all: { zh: '全才', en: 'UNIVERSAL', icon: 'icon-all', color: '#e9c26c', rgb: '233,194,108' },
  };
  const ATTR_FILTER_ORDER = ['str', 'agi', 'int', 'all'];
  const ROLE_ZH = {
    Carry: '核心',
    Support: '辅助',
    Nuker: '爆发',
    Disabler: '控制',
    Initiator: '先手',
    Durable: '耐久',
    Pusher: '推进',
    Escape: '逃生',
  };
  const ATTACK_ZH = { Melee: '近战', Ranged: '远程' };

  // 老虎机式减速节奏：约 1.96 秒内完成 18 次预览后揭晓结果
  const ROLL_DELAYS = [44, 44, 48, 48, 54, 58, 64, 70, 80, 90, 102, 116, 132, 150, 172, 198, 228, 262];
  const ALL_FILTER = '*';
  const BAN_STORAGE_KEY = 'dota2-hero-randomizer:bans:v1';

  const HEROES = Array.isArray(window.DOTA_HEROES) ? window.DOTA_HEROES.slice() : [];

  // ---------- DOM ----------
  const spotlight = $('#spotlight');
  const spotlightLabel = $('#spotlightLabel');
  const roundCount = $('#roundCount');
  const roundTotal = $('#roundTotal');
  const resetRound = $('#resetRound');

  const stage = $('#stage');
  const stageImgs = [$('#stageImgA'), $('#stageImgB')];
  const sparksEl = $('#sparks');

  const heroName = $('#heroName');
  const heroNameEn = $('#heroNameEn');
  const pillAttr = $('#pillAttr');
  const pillAttrUse = $('#pillAttrUse');
  const pillAttrText = $('#pillAttrText');
  const pillAttack = $('#pillAttack');
  const pillDiff = $('#pillDiff');
  const diffDots = $$('#diffDots i');
  const heroRoles = $('#heroRoles');
  const statStr = $('#statStr');
  const statAgi = $('#statAgi');
  const statInt = $('#statInt');
  const statMs = $('#statMs');
  const statRange = $('#statRange');

  const drawBtn = $('#drawBtn');
  const drawBtnLabel = $('#drawBtnLabel');
  const mobileDrawBtn = $('#mobileDrawBtn');
  const mobileDrawLabel = $('#mobileDrawLabel');

  const headerCount = $('#headerCount');
  const headerChip = $('.header__chip');
  const mobileDock = $('#mobileDock');
  const heroGrid = $('#heroGrid');
  const visibleCount = $('#visibleCount');
  const emptyState = $('#emptyState');
  const emptyReset = $('#emptyReset');
  const attrFilters = $('#attrFilters');

  const banBar = $('#banBar');
  const banList = $('#banList');
  const banEmpty = $('#banEmpty');
  const banCount = $('#banCount');
  const banClear = $('#banClear');

  const searchBox = $('#searchBox');
  const searchInput = $('#searchInput');
  const searchClear = $('#searchClear');

  const srAnnouncer = $('#srAnnouncer');

  if (!HEROES.length) {
    if (heroGrid) {
      heroGrid.innerHTML = '<p class="noscript">英雄数据加载失败，请确认 assets/js/heroes.js 是否存在后刷新页面。</p>';
    }
    return;
  }

  // ---------- 状态 ----------
  const heroById = new Map(HEROES.map((hero) => [hero.id, hero]));
  const searchIndex = new Map();
  const state = {
    selectedId: null,
    source: null, // 'random' | 'manual'
    rolling: false,
    filterAttr: ALL_FILTER,
    query: '',
    bag: new Set(), // 本轮已抽到的英雄 id
    banned: new Set(), // 已 ban 的英雄 id，数量不限，不参与抽取
  };

  // 首次加载时记录面板的占位状态，ban 掉当前展示的英雄时用它恢复空面板
  const initialUI = {
    name: heroName.textContent,
    nameEn: heroNameEn.textContent,
    rolesHtml: heroRoles.innerHTML,
    stats: [statStr, statAgi, statInt, statMs, statRange].map((el) => el.textContent),
    pillAttrEmpty: pillAttr.classList.contains('is-empty'),
    pillAttrHref: pillAttrUse.getAttribute('href'),
    pillAttrText: pillAttrText.textContent,
    pillAttack: pillAttack.textContent,
    pillDiffLabel: pillDiff.getAttribute('aria-label'),
    dotsOn: diffDots.map((dot) => dot.classList.contains('is-on')),
  };

  let cards = [];
  let cardById = new Map();
  let banBtnById = new Map();
  let activeLayer = -1;
  let preferredHost = 0; // 当前优先使用的 CDN 下标；某个源出现加载失败后自动提升到下一个源
  let displayedHeroId = null;
  let roamCell = null;
  let rollTimer = null;
  let rollToken = 0;
  let sparkTimer = null;

  const reduceMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  const mobileQuery = window.matchMedia('(max-width: 980px)');

  // ---------- 工具函数 ----------
  function randomInt(max) {
    if (max <= 0) return 0;
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      const limit = Math.floor(0x100000000 / max) * max;
      const buffer = new Uint32Array(1);
      let value = 0;
      do {
        window.crypto.getRandomValues(buffer);
        value = buffer[0];
      } while (value >= limit);
      return value % max;
    }
    return Math.floor(Math.random() * max);
  }

  function normalizeText(value) {
    return String(value ?? '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '');
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => {
      switch (char) {
        case '&':
          return '&amp;';
        case '<':
          return '&lt;';
        case '>':
          return '&gt;';
        case '"':
          return '&quot;';
        case "'":
          return '&#39;';
        default:
          return char;
      }
    });
  }

  function imageUrl(file, hostIndex = preferredHost) {
    return `${CDN_HOSTS[hostIndex]}${IMG_PATH}${file}`;
  }

  function formatStat(value) {
    return value === null || value === undefined || Number.isNaN(Number(value)) ? '—' : String(value);
  }

  // ---------- 搜索索引 ----------
  function buildSearchIndex() {
    for (const hero of HEROES) {
      const attr = ATTRS[hero.attr] || ATTRS.all;
      const roles = Array.isArray(hero.roles) ? hero.roles : [];
      const terms = [
        hero.zh,
        hero.en,
        hero.rawEn,
        hero.key,
        hero.key.replace(/_/g, ' '),
        attr.zh,
        attr.en,
        ATTACK_ZH[hero.attack] || '',
        hero.attack || '',
        ...roles,
        ...roles.map((role) => ROLE_ZH[role] || ''),
        ...(hero.aliases || []),
      ];
      const aliases = (hero.aliases || []).map(normalizeText).filter(Boolean);
      searchIndex.set(hero.id, {
        terms: Array.from(new Set(terms.map(normalizeText).concat(aliases).filter(Boolean))),
        aliases: new Set(aliases),
      });
    }
  }

  // ---------- 筛选按钮 ----------
  function buildFilters() {
    const counts = Object.create(null);
    for (const hero of HEROES) {
      counts[hero.attr] = (counts[hero.attr] || 0) + 1;
    }

    const items = [
      {
        key: ALL_FILTER,
        label: '全部',
        icon: 'icon-all',
        color: '#f2d08a',
        rgb: '242,208,138',
        count: HEROES.length,
      },
      ...ATTR_FILTER_ORDER.map((key) => {
        const attr = ATTRS[key];
        return {
          key,
          label: attr.zh,
          icon: attr.icon,
          color: attr.color,
          rgb: attr.rgb,
          count: counts[key] || 0,
        };
      }),
    ];

    attrFilters.innerHTML = items
      .map(
        (item) => `
        <button class="filter" type="button" data-filter="${item.key}" aria-pressed="false" style="--attr-color:${item.color};--tint:${item.rgb}">
          <svg class="icon" aria-hidden="true"><use href="#${item.icon}"></use></svg>
          <span>${escapeHtml(item.label)}</span>
          <span class="filter__count">${item.count}</span>
        </button>`
      )
      .join('');
  }

  function syncFilterButtons() {
    for (const button of $$('.filter', attrFilters)) {
      const active = button.dataset.filter === state.filterAttr;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  function setFilter(nextFilter) {
    if (!nextFilter) return;
    state.filterAttr = nextFilter;
    syncFilterButtons();
    applyFilters();
  }

  // ---------- 英雄图鉴 ----------
  function buildGallery() {
    heroGrid.innerHTML = HEROES.map((hero, index) => {
      const attr = ATTRS[hero.attr] || ATTRS.all;
      const stagger = Math.min(index, 18) * 16;
      const label = `选择英雄：${hero.zh}，${hero.en}`;
      const banLabel = `把 ${hero.zh} 加入 ban 位`;
      return `
        <div class="hero-cell" data-id="${hero.id}" style="--attr-color:${attr.color};--attr-rgb:${attr.rgb};--stagger:${stagger}">
          <button class="hero-card" type="button" data-id="${hero.id}" aria-label="${escapeHtml(label)}" aria-pressed="false" title="${escapeHtml(`${hero.zh} · ${hero.en}`)}">
            <span class="hero-card__media">
              <img src="${imageUrl(hero.file)}" alt="" loading="lazy" decoding="async" draggable="false" data-file="${escapeHtml(hero.file)}" data-fallback-step="${preferredHost}">
            </span>
            <span class="hero-card__shade" aria-hidden="true"></span>
            <span class="hero-card__attr" aria-hidden="true"><svg class="icon"><use href="#${attr.icon}"></use></svg></span>
            <span class="hero-card__check" aria-hidden="true"><svg class="icon"><use href="#icon-check"></use></svg></span>
            <span class="hero-card__banmark" aria-hidden="true">BANNED</span>
            <span class="hero-card__text">
              <span class="hero-card__zh">${escapeHtml(hero.zh)}</span>
              <span class="hero-card__en">${escapeHtml(hero.en)}</span>
            </span>
          </button>
          <button class="hero-ban" type="button" data-id="${hero.id}" aria-pressed="false" aria-label="${escapeHtml(banLabel)}" title="${escapeHtml(banLabel)}">
            <svg class="icon" aria-hidden="true"><use href="#icon-ban"></use></svg>
          </button>
        </div>`;
    }).join('');

    cards = $$('.hero-card', heroGrid);
    cardById = new Map(cards.map((card) => [Number(card.dataset.id), card]));
    banBtnById = new Map($$('.hero-ban', heroGrid).map((button) => [Number(button.dataset.id), button]));
  }

  // ---------- Ban 位（数量不限） ----------
  function availableHeroes() {
    return HEROES.filter((hero) => !state.banned.has(hero.id));
  }

  function availableCount() {
    let count = 0;
    for (const hero of HEROES) {
      if (!state.banned.has(hero.id)) count += 1;
    }
    return count;
  }

  function loadBanned() {
    state.banned.clear();
    try {
      const raw = window.localStorage.getItem(BAN_STORAGE_KEY);
      if (!raw) return;
      const ids = JSON.parse(raw);
      if (!Array.isArray(ids)) return;
      for (const value of ids) {
        const id = Number(value);
        if (heroById.has(id)) state.banned.add(id);
      }
    } catch (error) {
      // localStorage 不可用（无痕模式或部分 file:// 环境）时，ban 位只在本次会话内生效
    }
  }

  function saveBanned() {
    try {
      window.localStorage.setItem(BAN_STORAGE_KEY, JSON.stringify([...state.banned]));
    } catch (error) {
      // 同上：存不了就只保留在内存里
    }
  }

  function applyBanStateToCard(heroId) {
    const hero = heroById.get(heroId);
    const card = cardById.get(heroId);
    const banBtn = banBtnById.get(heroId);
    if (!hero || !card || !banBtn) return;

    const banned = state.banned.has(heroId);
    const cell = card.closest('.hero-cell');
    const label = banned ? `解除 ban：${hero.zh}` : `把 ${hero.zh} 加入 ban 位`;

    card.classList.toggle('is-banned', banned);
    card.classList.remove('is-denied');
    if (cell) cell.classList.toggle('is-banned', banned);
    banBtn.setAttribute('aria-pressed', String(banned));
    banBtn.setAttribute('aria-label', label);
    banBtn.title = label;
  }

  function renderBanBar() {
    const bannedHeroes = HEROES.filter((hero) => state.banned.has(hero.id));
    const count = bannedHeroes.length;

    banBar.classList.toggle('has-bans', count > 0);
    banCount.textContent = String(count);
    banClear.hidden = count === 0;
    banClear.disabled = state.rolling || count === 0;
    banEmpty.hidden = count !== 0;
    banList.hidden = count === 0;

    banList.innerHTML = bannedHeroes
      .map((hero) => {
        const attr = ATTRS[hero.attr] || ATTRS.all;
        return `
          <button class="ban-chip" type="button" data-id="${hero.id}" style="--attr-color:${attr.color};--attr-rgb:${attr.rgb}" aria-label="解除 ban：${escapeHtml(hero.zh)}" title="点击解除 ban">
            <span class="ban-chip__avatar" aria-hidden="true">
              <span class="ban-chip__initial">${escapeHtml(hero.zh.slice(0, 1))}</span>
              <img src="${imageUrl(hero.file)}" alt="" loading="lazy" decoding="async" draggable="false" data-file="${escapeHtml(hero.file)}" data-fallback-step="${preferredHost}">
            </span>
            <span class="ban-chip__name">${escapeHtml(hero.zh)}</span>
            <svg class="icon ban-chip__x" aria-hidden="true"><use href="#icon-close"/></svg>
          </button>`;
      })
      .join('');
  }

  /** 让卡片、Ban 位列表、本轮计数与抽取按钮全部同步到最新的 ban 状态 */
  function syncBanUI() {
    for (const hero of HEROES) applyBanStateToCard(hero.id);
    renderBanBar();
    updateRoundUI();
    refreshButtonLabels();
  }

  /** 把当前展示的英雄退回“尚未揭晓”的空面板 */
  function clearSelection() {
    state.selectedId = null;
    state.source = null;

    spotlight.classList.remove('has-hero', 'is-revealed', 'is-rolling');
    spotlight.dataset.attr = 'none';
    spotlightLabel.textContent = '本局天选';

    for (const image of stageImgs) image.classList.remove('is-active');
    stage.classList.remove('is-revealed', 'is-image-failed');
    activeLayer = -1;
    displayedHeroId = null;

    heroName.textContent = initialUI.name;
    heroNameEn.textContent = initialUI.nameEn;
    pillAttr.classList.toggle('is-empty', initialUI.pillAttrEmpty);
    pillAttrUse.setAttribute('href', initialUI.pillAttrHref);
    pillAttrText.textContent = initialUI.pillAttrText;
    pillAttack.textContent = initialUI.pillAttack;
    pillDiff.setAttribute('aria-label', initialUI.pillDiffLabel);
    diffDots.forEach((dot, index) => dot.classList.toggle('is-on', Boolean(initialUI.dotsOn[index])));
    heroRoles.innerHTML = initialUI.rolesHtml;
    [statStr, statAgi, statInt, statMs, statRange].forEach((el, index) => {
      el.textContent = initialUI.stats[index];
    });

    updateSelectedCard(null);
    refreshButtonLabels();
  }

  function toggleBan(heroId) {
    if (state.rolling) return;
    const hero = heroById.get(heroId);
    if (!hero) return;

    const banning = !state.banned.has(heroId);
    if (banning) {
      state.banned.add(heroId);
      // 已 ban 的英雄不再计入本轮抽签记录
      state.bag.delete(heroId);
      // 正在展示的英雄被 ban：撤回展示，避免“本局天选”是被 ban 的英雄
      if (state.selectedId === heroId) clearSelection();
    } else {
      state.banned.delete(heroId);
    }

    saveBanned();
    syncBanUI();

    const left = availableCount();
    if (banning) {
      srAnnouncer.textContent =
        left === 0
          ? `${hero.zh} 已加入 ban 位。全部 ${HEROES.length} 位英雄都已被 ban，无法继续抽取，请先解除至少一位英雄。`
          : `${hero.zh} 已加入 ban 位，当前共 ban ${state.banned.size} 位，剩余 ${left} 位可抽取。`;
    } else {
      srAnnouncer.textContent = `已解除 ${hero.zh} 的 ban，当前共 ban ${state.banned.size} 位，剩余 ${left} 位可抽取。`;
    }
  }

  function clearAllBans() {
    if (state.rolling || state.banned.size === 0) return;
    const removed = state.banned.size;
    state.banned.clear();
    saveBanned();
    syncBanUI();
    srAnnouncer.textContent = `已解除全部 ban 位（原 ${removed} 位），${HEROES.length} 位英雄均可抽取。`;
  }

  function pulseDenied(card) {
    card.classList.remove('is-denied');
    void card.offsetWidth;
    card.classList.add('is-denied');
  }

  /**
   * 搜索匹配：
   * - 两字母英文缩写（如 pa、ck、io、sk）只做精确匹配，避免误伤 pangolier、clockwerk 等前缀相同的英雄；
   * - 其余关键词（中文、全名、定位等）做包含匹配，方便边输入边筛选。
   */
  function matchesToken(index, token) {
    if (/^[a-z0-9]{2}$/.test(token)) {
      return index.aliases.has(token) || index.terms.some((term) => term === token);
    }
    return index.aliases.has(token) || index.terms.some((term) => term.includes(token));
  }

  function applyFilters() {
    const tokens = state.query
      .trim()
      .split(/\s+/)
      .map(normalizeText)
      .filter(Boolean);
    const onlyAttr = state.filterAttr === ALL_FILTER;
    let shown = 0;

    for (const card of cards) {
      const hero = heroById.get(Number(card.dataset.id));
      if (!hero) continue;

      let visible = onlyAttr || hero.attr === state.filterAttr;
      if (visible && tokens.length) {
        const index = searchIndex.get(hero.id);
        visible = Boolean(index) && tokens.every((token) => matchesToken(index, token));
      }

      card.hidden = !visible;
      const cell = card.parentElement;
      if (cell) cell.hidden = !visible;
      if (visible) shown += 1;
    }

    const unfiltered = onlyAttr && tokens.length === 0;
    visibleCount.textContent = unfiltered ? `${HEROES.length} 位` : `${shown} / ${HEROES.length}`;
    visibleCount.setAttribute('aria-label', `当前显示 ${shown} 位英雄，共 ${HEROES.length} 位`);

    emptyState.hidden = shown !== 0;
    heroGrid.hidden = shown === 0;
  }

  function updateSearchUI() {
    const hasValue = searchInput.value.length > 0;
    searchBox.classList.toggle('has-value', hasValue);
    searchClear.hidden = !hasValue;
  }

  function clearSearch({ focus = false } = {}) {
    searchInput.value = '';
    state.query = '';
    updateSearchUI();
    applyFilters();
    if (focus) searchInput.focus({ preventScroll: true });
  }

  function resetAllFilters() {
    state.filterAttr = ALL_FILTER;
    searchInput.value = '';
    state.query = '';
    updateSearchUI();
    syncFilterButtons();
    applyFilters();
  }

  // ---------- 抽取面板渲染 ----------
  function setStageImage(hero) {
    const nextLayer = activeLayer === 0 ? 1 : 0;
    const next = stageImgs[nextLayer];
    const previous = activeLayer >= 0 ? stageImgs[activeLayer] : null;

    stage.classList.remove('is-image-failed');
    next.dataset.file = hero.file;
    next.dataset.fallbackStep = String(preferredHost);
    next.src = imageUrl(hero.file);
    next.classList.add('is-active');
    if (previous && previous !== next) previous.classList.remove('is-active');
    activeLayer = nextLayer;
  }

  function setPills(hero) {
    const attr = ATTRS[hero.attr] || ATTRS.all;
    const complexity = Math.max(1, Math.min(3, Number(hero.complexity) || 1));

    pillAttr.classList.remove('is-empty');
    pillAttrUse.setAttribute('href', `#${attr.icon}`);
    pillAttrText.textContent = attr.zh;

    pillAttack.textContent = ATTACK_ZH[hero.attack] || hero.attack || '—';

    pillDiff.setAttribute('aria-label', `难度 ${complexity} / 3`);
    diffDots.forEach((dot, index) => dot.classList.toggle('is-on', index < complexity));
  }

  function renderDetails(hero) {
    heroName.textContent = hero.zh;
    heroNameEn.textContent = hero.en;

    const roles = Array.isArray(hero.roles) ? hero.roles : [];
    heroRoles.innerHTML = roles.length
      ? roles
          .map((role, index) => `<span class="role" style="--n:${index}">${escapeHtml(ROLE_ZH[role] || role)}</span>`)
          .join('')
      : '<span class="roles__empty">暂无定位数据</span>';

    const stats = hero.stats || {};
    statStr.textContent = formatStat(stats.str);
    statAgi.textContent = formatStat(stats.agi);
    statInt.textContent = formatStat(stats.int);
    statMs.textContent = formatStat(stats.ms);
    statRange.textContent = formatStat(stats.range);
  }

  /** 更新名字、头像与属性标签；roll 预览时也会调用，但不更新定位与数值 */
  function applyPreview(hero) {
    spotlight.classList.add('has-hero');
    spotlight.dataset.attr = hero.attr;

    if (displayedHeroId !== hero.id) {
      setStageImage(hero);
      displayedHeroId = hero.id;
    }

    heroName.textContent = hero.zh;
    heroNameEn.textContent = hero.en;
    setPills(hero);
  }

  function updateSelectedCard(selectedId) {
    for (const card of cards) {
      const selected = selectedId !== null && Number(card.dataset.id) === selectedId;
      card.classList.toggle('is-selected', selected);
      card.setAttribute('aria-pressed', String(selected));
    }
  }

  function highlightRoam(heroId) {
    if (roamCell) roamCell.classList.remove('is-roaming');
    roamCell = null;
    if (heroId === null || heroId === undefined) return;
    const card = cardById.get(heroId);
    const cell = card ? card.closest('.hero-cell') : null;
    if (cell) {
      roamCell = cell;
      cell.classList.add('is-roaming');
    }
  }

  function spawnSparks(count) {
    window.clearTimeout(sparkTimer);
    sparksEl.innerHTML = '';

    const stageWidth = stage.clientWidth || 340;
    for (let index = 0; index < count; index += 1) {
      const spark = document.createElement('i');
      spark.className = 'stage__spark';

      const angle = (360 / count) * index + (Math.random() * 26 - 13);
      const distance = stageWidth * (0.18 + Math.random() * 0.26);
      spark.style.setProperty('--angle', `${angle.toFixed(1)}deg`);
      spark.style.setProperty('--dist', `${distance.toFixed(0)}px`);
      spark.style.setProperty('--dur', `${Math.round(620 + Math.random() * 380)}ms`);
      spark.style.setProperty('--delay', `${Math.round(Math.random() * 60)}ms`);

      if (index % 3 === 0) {
        spark.style.background = 'var(--attr-color)';
        spark.style.boxShadow = '0 0 10px 2px rgba(var(--attr-rgb), 0.72)';
      }
      if (index % 4 === 0) {
        spark.style.width = '3px';
        spark.style.height = '3px';
      }

      sparksEl.appendChild(spark);
    }

    sparkTimer = window.setTimeout(() => {
      sparksEl.innerHTML = '';
    }, 1250);
  }

  function playReveal(sparkCount) {
    stage.classList.remove('is-revealed');
    void stage.offsetWidth; // 强制回流，确保连续抽取时闪光动画能重新触发
    stage.classList.add('is-revealed');
    if (reduceMotionQuery.matches) return;
    spawnSparks(sparkCount);
  }

  function describeHero(hero, prefix) {
    const attr = ATTRS[hero.attr] || ATTRS.all;
    const roles = (hero.roles || []).map((role) => ROLE_ZH[role] || role).join('、') || '未知';
    const attack = ATTACK_ZH[hero.attack] || hero.attack || '未知';
    return `${prefix}：${hero.zh}（${hero.en}），${attr.zh}英雄，${attack}，难度 ${hero.complexity} 星，定位：${roles}。`;
  }

  function refreshButtonLabels() {
    const exhausted = availableCount() === 0;
    const locked = state.rolling || exhausted;

    drawBtn.classList.toggle('is-exhausted', exhausted && !state.rolling);
    mobileDrawBtn.classList.toggle('is-exhausted', exhausted && !state.rolling);
    drawBtn.disabled = locked;
    mobileDrawBtn.disabled = locked;
    drawBtn.setAttribute('aria-busy', String(state.rolling));

    if (state.rolling) {
      drawBtnLabel.textContent = '命运轮转中…';
      mobileDrawLabel.textContent = '命运轮转中…';
      return;
    }
    if (exhausted) {
      drawBtnLabel.textContent = '全部英雄已被 ban';
      mobileDrawLabel.textContent = '全部英雄已被 ban';
      return;
    }
    const hasSelection = state.selectedId !== null;
    drawBtnLabel.textContent = hasSelection ? '再抽一位英雄' : '随机选择英雄';
    mobileDrawLabel.textContent = hasSelection ? '再抽一位英雄' : '随机一位英雄';
  }

  function setRollingUI(rolling) {
    state.rolling = rolling;
    resetRound.disabled = rolling;
    heroGrid.classList.toggle('is-rolling', rolling);
    if (banClear) banClear.disabled = rolling || state.banned.size === 0;
    refreshButtonLabels();
  }

  function updateRoundUI() {
    roundCount.textContent = String(state.bag.size);
    roundTotal.textContent = String(availableCount());
    resetRound.hidden = state.bag.size === 0;
  }

  /** 选中并展示一位英雄（最终揭晓或手动点选） */
  function selectHero(hero, source, { animate = true, blurTarget = null } = {}) {
    state.selectedId = hero.id;
    state.source = source;

    applyPreview(hero);
    renderDetails(hero);

    spotlightLabel.textContent = source === 'random' ? '本局天选' : '手动选定';
    updateSelectedCard(hero.id);

    if (animate) {
      playReveal(source === 'random' ? 16 : 9);
    }

    srAnnouncer.textContent = describeHero(hero, source === 'random' ? '命运选中了' : '已选定');

    if (!state.rolling) refreshButtonLabels();
    if (blurTarget) blurTarget.blur();
  }

  // ---------- 随机抽取 ----------
  function finishRoll(finalHero, newRound) {
    highlightRoam(null);

    if (newRound) state.bag.clear();
    state.bag.add(finalHero.id);
    updateRoundUI();

    spotlight.classList.remove('is-rolling');
    selectHero(finalHero, 'random', { animate: true });
    setRollingUI(false);

    const availableTotal = availableCount();
    if (state.bag.size === availableTotal) {
      srAnnouncer.textContent = `${describeHero(finalHero, '命运选中了')}本轮全部 ${availableTotal} 位可抽英雄已抽完，再抽将自动开启新一轮。`;
    }

    // 按钮被禁用时浏览器可能会把焦点丢回 body，这里帮键盘用户把焦点还回抽取按钮
    if (document.activeElement === document.body && finePointerQuery.matches) {
      drawBtn.focus({ preventScroll: true });
    }
  }

  function startRoll() {
    if (state.rolling || HEROES.length === 0) return;

    const available = availableHeroes();
    if (available.length === 0) {
      srAnnouncer.textContent = '全部英雄都已被 ban，请先解除至少一位英雄。';
      return;
    }

    // 本轮不重复：从既没被 ban、本轮也没抽到过的英雄里等概率选择；抽完一轮后自动开启新一轮
    let pool = available.filter((hero) => !state.bag.has(hero.id));
    let newRound = false;
    if (pool.length === 0) {
      newRound = true;
      pool = available.slice();
    }
    const finalHero = pool[randomInt(pool.length)];

    setRollingUI(true);
    spotlight.classList.remove('is-revealed');
    spotlight.classList.add('has-hero');
    stage.classList.remove('is-revealed');
    updateSelectedCard(null);
    srAnnouncer.textContent = '命运轮转中。';

    // 减少动态效果：跳过轮转动画，直接揭晓
    if (reduceMotionQuery.matches) {
      finishRoll(finalHero, newRound);
      return;
    }

    spotlight.classList.add('is-rolling');
    const token = (rollToken += 1);
    let lastPreviewId = state.selectedId;

    // 轮转预览只从可抽取的英雄里挑，不会闪出已被 ban 的头像
    const pickPreview = () => {
      let candidate = available[randomInt(available.length)];
      let guard = 0;
      while (
        available.length > 1 &&
        (candidate.id === lastPreviewId || candidate.id === finalHero.id) &&
        guard < 60
      ) {
        candidate = available[randomInt(available.length)];
        guard += 1;
      }
      if (available.length > 1 && candidate.id === finalHero.id) {
        const candidateIndex = available.findIndex((hero) => hero.id === candidate.id);
        candidate = available[(candidateIndex + 1 + randomInt(available.length - 1)) % available.length];
      }
      lastPreviewId = candidate.id;
      return candidate;
    };

    const firstPreview = pickPreview();
    applyPreview(firstPreview);
    highlightRoam(firstPreview.id);

    let step = 0;

    const scheduleNext = () => {
      if (token !== rollToken) return;
      const delay = ROLL_DELAYS[step] || 160;

      rollTimer = window.setTimeout(() => {
        if (token !== rollToken) return;

        if (step === ROLL_DELAYS.length - 1) {
          rollTimer = null;
          finishRoll(finalHero, newRound);
          return;
        }

        const preview = pickPreview();
        applyPreview(preview);
        highlightRoam(preview.id);
        step += 1;
        scheduleNext();
      }, delay);
    };

    scheduleNext();
  }

  // ---------- 图片兜底 ----------
  function handleImageError(target) {
    if (!(target instanceof HTMLImageElement)) return;

    const isStageImage = target.classList.contains('stage__img');
    const card = target.closest('.hero-card');
    const chip = target.closest('.ban-chip');
    if (!isStageImage && !card && !chip) return;

    const file = target.dataset.file;
    if (!file) return;

    const currentStep = Number(target.dataset.fallbackStep || 0);
    const nextStep = currentStep + 1;
    if (nextStep < CDN_HOSTS.length) {
      // 如果当前优先源也失败了，把后续头像的优先源一并提升，避免每张图都先撞一次坏源
      if (currentStep === preferredHost) preferredHost = nextStep;
      target.dataset.fallbackStep = String(nextStep);
      target.src = imageUrl(file, nextStep);
      return;
    }

    if (isStageImage) {
      const wasActive = target.classList.contains('is-active');
      target.classList.remove('is-active');
      if (wasActive) stage.classList.add('is-image-failed');
      return;
    }

    if (chip) {
      chip.classList.add('is-img-failed');
      target.removeAttribute('src');
      return;
    }

    if (card) {
      card.classList.add('is-img-failed');
      target.removeAttribute('src');
    }
  }

  function schedulePreload() {
    // 省流模式或 2G 网络下不后台预载全部头像，交给卡片懒加载
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (connection && (connection.saveData || /(^|-)2g$/.test(connection.effectiveType || ''))) return;

    const start = () => {
      let index = 0;
      const preloadNext = () => {
        if (index >= HEROES.length) return;
        const hero = HEROES[index];
        index += 1;
        const image = new Image();
        image.decoding = 'async';
        image.src = imageUrl(hero.file);
        window.setTimeout(preloadNext, 24);
      };
      preloadNext();
    };

    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(start, { timeout: 2200 });
    } else {
      window.setTimeout(start, 900);
    }
  }

  function revealSpotlightIfNeeded() {
    if (!mobileQuery.matches) return;
    const rect = spotlight.getBoundingClientRect();
    const outOfView = rect.top < 0 || rect.top > window.innerHeight * 0.5;
    if (outOfView) {
      spotlight.scrollIntoView({
        behavior: reduceMotionQuery.matches ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  }

  /** 移动端：主抽取按钮出现在视野中时收起底部悬浮按钮，滚到图鉴深处时再出现 */
  function initMobileDock() {
    if (!('IntersectionObserver' in window)) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const hideDock = entry.isIntersecting;
          mobileDock.classList.toggle('is-hidden', hideDock);
          mobileDock.setAttribute('aria-hidden', String(hideDock));
          mobileDrawBtn.tabIndex = hideDock ? -1 : 0;
        }
      },
      { threshold: 0.2 }
    );

    observer.observe(drawBtn);
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    // 抽取按钮
    drawBtn.addEventListener('click', startRoll);
    mobileDrawBtn.addEventListener('click', () => {
      if (state.rolling) return;
      if (mobileQuery.matches) {
        spotlight.scrollIntoView({
          behavior: reduceMotionQuery.matches ? 'auto' : 'smooth',
          block: 'start',
        });
      }
      startRoll();
    });

    // 重置本轮
    resetRound.addEventListener('click', (event) => {
      if (state.rolling) return;
      state.bag.clear();
      updateRoundUI();
      srAnnouncer.textContent = '本轮抽取记录已重置。';
      if (event.detail > 0) resetRound.blur();
    });

    // 图鉴：左上角 ban 开关与卡片选定
    heroGrid.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const banBtn = target.closest('.hero-ban');
      if (banBtn) {
        if (state.rolling) return;
        toggleBan(Number(banBtn.dataset.id));
        if (event.detail > 0) banBtn.blur();
        return;
      }

      const cardEl = target.closest('.hero-card');
      if (!cardEl || state.rolling) return;

      const hero = heroById.get(Number(cardEl.dataset.id));
      if (!hero) return;

      if (state.banned.has(hero.id)) {
        // 已 ban 的英雄不能被选定：给一点晃动反馈并提示如何解除
        pulseDenied(cardEl);
        srAnnouncer.textContent = `${hero.zh} 已被 ban，点击卡片左上角的按钮可解除 ban。`;
        if (event.detail > 0) cardEl.blur();
        return;
      }

      if (state.selectedId === hero.id) {
        if (event.detail > 0) cardEl.blur();
        return;
      }

      selectHero(hero, 'manual', {
        animate: true,
        blurTarget: event.detail > 0 ? cardEl : null,
      });
      revealSpotlightIfNeeded();
    });

    // Ban 位列表：点击已 ban 的小头像即可解除
    banList.addEventListener('click', (event) => {
      const chip = event.target instanceof Element ? event.target.closest('.ban-chip') : null;
      if (!chip || state.rolling) return;
      const heroId = Number(chip.dataset.id);
      toggleBan(heroId);
      if (event.detail === 0) {
        // 键盘操作时 chip 会随重渲染消失，把焦点交给对应卡片上的 ban 开关
        const button = banBtnById.get(heroId);
        if (button) button.focus({ preventScroll: true });
      }
    });

    // 清空全部 ban 位
    banClear.addEventListener('click', (event) => {
      clearAllBans();
      if (event.detail > 0) banClear.blur();
    });

    // 属性筛选
    attrFilters.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target.closest('.filter') : null;
      if (!target) return;
      setFilter(target.dataset.filter);
      // 鼠标点击后归还焦点：之后按空格可以立刻抽取，而不是再次触发筛选按钮
      if (event.detail > 0) target.blur();
    });

    // 空状态：清除全部筛选
    emptyReset.addEventListener('click', () => {
      resetAllFilters();
    });

    // 搜索
    searchInput.addEventListener('input', () => {
      state.query = searchInput.value;
      updateSearchUI();
      applyFilters();
    });

    searchInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      if (searchInput.value) {
        clearSearch({ focus: true });
      } else {
        searchInput.blur();
      }
    });

    searchClear.addEventListener('click', () => {
      clearSearch({ focus: true });
    });

    // 全局快捷键：空格抽取，/ 聚焦搜索，Esc 清空搜索
    document.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.isComposing) return;

      const target = event.target instanceof Element ? event.target : null;
      const typing = Boolean(
        target && target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')
      );

      if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        searchInput.focus();
        searchInput.select();
        return;
      }

      if (event.key === 'Escape' && !typing && state.query) {
        event.preventDefault();
        clearSearch();
        return;
      }

      // B：把当前选中的英雄加入 / 移出 ban 位
      if (
        (event.key === 'b' || event.key === 'B') &&
        !typing &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        if (!state.rolling && state.selectedId !== null) {
          event.preventDefault();
          toggleBan(state.selectedId);
        }
        return;
      }

      if (
        (event.code === 'Space' || event.key === ' ') &&
        !typing &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        const interactive = Boolean(
          target && target.closest('button, a, summary, [role="button"], [tabindex]')
        );
        if (interactive) return; // 让按钮 / 链接保留原生的空格激活行为

        event.preventDefault(); // 防止页面滚动
        if (!event.repeat && !state.rolling) startRoll();
      }
    });

    // 图片加载失败：捕获阶段监听，统一走 CDN 回退
    document.addEventListener(
      'error',
      (event) => {
        handleImageError(event.target);
      },
      true
    );

    for (const image of stageImgs) {
      image.addEventListener('load', () => {
        if (image.classList.contains('is-active') && image.dataset.file) {
          stage.classList.remove('is-image-failed');
        }
      });
    }

    window.addEventListener('pagehide', () => {
      window.clearTimeout(rollTimer);
      window.clearTimeout(sparkTimer);
    });
  }

  // ---------- 初始化 ----------
  function init() {
    headerCount.textContent = String(HEROES.length);
    if (headerChip) headerChip.setAttribute('aria-label', `图鉴收录 ${HEROES.length} 位英雄`);
    roundTotal.textContent = String(HEROES.length);

    loadBanned();
    buildSearchIndex();
    buildFilters();
    buildGallery();
    syncBanUI();
    syncFilterButtons();
    updateSearchUI();
    applyFilters();
    bindEvents();
    initMobileDock();
    schedulePreload();
  }

  init();
})();
