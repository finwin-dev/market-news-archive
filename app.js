let allArticles = [];
let currentSection = 'all';   // 'all' | 'briefing' | 'digest'
let currentCategory = 'all';
let filterUnreadOnly = false;
let filterBookmarkedOnly = false;
let currentId = null;
let currentDailyDate = null;  // 1日まとめビュー選択中の日付 (YYYY-MM-DD | null)

const STORAGE_KEYS = {
  theme: 'mna_theme',
  font: 'mna_font',
  read: 'mna_read_ids',
  bookmarks: 'mna_bookmark_ids'
};

let readIds = new Set(loadJsonSet(STORAGE_KEYS.read));
let bookmarkIds = new Set(loadJsonSet(STORAGE_KEYS.bookmarks));

const SUB_FILTERS = {
  all: [
    { cat: 'all', label: 'すべて' },
    { cat: '朝', label: '朝（08:00）' },
    { cat: '昼', label: '昼（12:00）' },
    { cat: '夕', label: '夕（19:00）' },
    { cat: '夜', label: '夜（00:00）' },
    { cat: '速報', label: '速報' },
    { cat: '週次', label: '週次まとめ' },
    { cat: 'ダイジェスト', label: 'クリプト見解ダイジェスト', digest: true }
  ],
  briefing: [
    { cat: 'all', label: 'すべて' },
    { cat: '朝', label: '朝（08:00）' },
    { cat: '昼', label: '昼（12:00）' },
    { cat: '夕', label: '夕（19:00）' },
    { cat: '夜', label: '夜（00:00）' },
    { cat: '速報', label: '速報' },
    { cat: '週次', label: '週次まとめ' }
  ],
  digest: [
    { cat: 'all', label: 'すべて', digest: true },
    { cat: 'ダイジェスト', label: '日次ダイジェスト', digest: true },
    { cat: '過去アーカイブ', label: '過去アーカイブ', digest: true }
  ]
};

const AUTO_TAG_KEYWORDS = [
  'BTC', 'ETH', '日経平均', 'ドル円', 'FOMC', '耐量子', 'NVDA', 'ETF', 'DeFi', '原油', '金', 'KOSPI', 'FRB', 'AI'
];

function loadJsonSet(key) {
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

function saveSet(key, set) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch (_) {}
}

function updateHeaderHeightVar() {
  const header = document.getElementById('site-header');
  if (header) {
    document.documentElement.style.setProperty('--header-h', `${header.offsetHeight}px`);
  }
}

function normalizeArticle(a) {
  const title = String(a.title || '');
  const isDigest =
    a.section === 'digest' ||
    title.includes('ダイジェスト') ||
    title.includes('見解') ||
    a.category === 'ダイジェスト' ||
    a.category === '過去アーカイブ';

  const section = isDigest ? 'digest' : 'briefing';
  let category = a.category;
  if (!category) {
    if (isDigest) {
      category = title.includes('アーカイブ') ? '過去アーカイブ' : 'ダイジェスト';
    } else if (title.includes('週次')) category = '週次';
    else if (title.includes('速報')) category = '速報';
    else if (title.includes('朝')) category = '朝';
    else if (title.includes('昼')) category = '昼';
    else if (title.includes('夕')) category = '夕';
    else if (title.includes('夜')) category = '夜';
    else category = '市況';
  }

  const dateMatch = title.match(/(\d{4}-\d{2}-\d{2})/);
  const date = a.date || (dateMatch ? dateMatch[1] : (a.updated || '').slice(0, 10) || '日付不明');
  const summary = String(a.summary || '').trim();
  const plainText = String(a.plainText || '');
  let tags = Array.isArray(a.tags) ? a.tags.map(t => String(t).trim()).filter(Boolean) : [];

  // 旧Googleドキュメント記事などでtagsが空の場合は本文から主要キーワードを自動抽出
  if (!tags.length) {
    const hay = `${title} ${plainText}`;
    tags = AUTO_TAG_KEYWORDS.filter(kw => hay.includes(kw)).slice(0, 5);
  }

  const readMin = Math.max(1, Math.round((plainText.length || 500) / 500));

  return { ...a, section, category, date, summary, tags, plainText, readMin };
}

function formatDisplayTitle(title) {
  const m = title.match(/^\d{4}-\d{2}-\d{2}_(\d{2})(\d{2})_(.+)$/);
  if (m) return `${m[1]}:${m[2]} ${m[3]}`;
  return title.replace(/^\d{4}-\d{2}-\d{2}_/, '');
}

// 将来の月別JSON分割（posts/index.json）にも透過対応しつつ、現行 posts/articles.json を読み込み
async function fetchArticlesData() {
  const bust = '?v=' + Date.now();
  try {
    const idxRes = await fetch('posts/index.json' + bust);
    if (idxRes.ok) {
      const idx = await idxRes.json();
      if (idx && Array.isArray(idx.months) && idx.months.length) {
        const chunks = await Promise.all(
          idx.months.slice(0, 3).map(m =>
            fetch(`posts/${m}.json${bust}`).then(r => (r.ok ? r.json() : [])).catch(() => [])
          )
        );
        const merged = chunks.flat();
        if (merged.length) return merged;
      }
    }
  } catch (_) {}

  const res = await fetch('posts/articles.json' + bust);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.json();
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(STORAGE_KEYS.theme, theme);
  localStorage.setItem('theme', theme);
  document.getElementById('theme-toggle').textContent = theme === 'dark' ? '☀️' : '🌙';
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#0b1120' : '#ffffff');
}

function applyFontSize(size) {
  const valid = ['sm', 'md', 'lg'].includes(size) ? size : 'md';
  document.documentElement.setAttribute('data-font', valid);
  localStorage.setItem(STORAGE_KEYS.font, valid);
  document.querySelectorAll('.font-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.font === valid);
  });
}

async function init() {
  const savedTheme = localStorage.getItem(STORAGE_KEYS.theme) || localStorage.getItem('theme') || 'light';
  applyTheme(savedTheme);
  applyFontSize(localStorage.getItem(STORAGE_KEYS.font) || 'md');
  updateHeaderHeightVar();

  try {
    const raw = await fetchArticlesData();
    allArticles = (Array.isArray(raw) ? raw : []).map(normalizeArticle);
    allArticles.sort((a, b) => b.title.localeCompare(a.title));

    renderTickerBar();
    updateCounts();
    renderSubFilters();
    renderTrendBar();
    renderList();

    const params = new URLSearchParams(location.hash.slice(1));
    const hashDaily = params.get('daily');
    const hashId = params.get('id');

    if (hashDaily) {
      selectDailyView(hashDaily, { updateHash: false, scroll: false });
    } else {
      const target = allArticles.find(a => a.id === hashId) || allArticles[0];
      if (target) selectArticle(target.id, { updateHash: false, scroll: false });
    }
  } catch (e) {
    document.getElementById('article-list').innerHTML =
      '<p class="empty-msg">記事データの読み込みに失敗しました。</p>';
  }
}

// ============================================================
// 最新マーケット指標バー（最新ブリーフィングの表から自動抽出）
// ============================================================
function extractLatestMarketTickers() {
  const targets = [
    { key: 'nikkei', label: '日経平均', re: /日経平均/ },
    { key: 'sp500',  label: 'S&P 500',  re: /S&P\s*500/i },
    { key: 'usdjpy', label: 'USD/JPY',  re: /(USD\/JPY|ドル円)/i },
    { key: 'us10y',  label: '米10年債', re: /米10年/ },
    { key: 'btc',    label: 'BTC',      re: /(Bitcoin|ビットコイン|\bBTC\b)/i },
    { key: 'eth',    label: 'ETH',      re: /(Ethereum|イーサリアム|\bETH\b)/i }
  ];
  const found = {};

  const briefings = allArticles.filter(a => a.section === 'briefing').slice(0, 10);
  for (const article of briefings) {
    const tmp = document.createElement('template');
    tmp.innerHTML = article.html || '';
    const rows = tmp.content.querySelectorAll('tr');
    for (const row of rows) {
      const cells = Array.from(row.querySelectorAll('td')).map(td => td.textContent.trim());
      if (cells.length < 2) continue;
      for (const t of targets) {
        if (found[t.key]) continue;
        if (t.re.test(cells[0])) {
          const val = cells[1].split('/')[0].trim();
          const chg = (cells[2] || '').split('/')[0].trim();
          if (val && val !== '—') {
            found[t.key] = { label: t.label, val, chg, articleId: article.id };
          }
        }
      }
    }
    if (Object.keys(found).length >= targets.length) break;
  }

  return targets.map(t => found[t.key]).filter(Boolean);
}

function renderTickerBar() {
  const bar = document.getElementById('ticker-bar');
  const tickers = extractLatestMarketTickers();
  if (!tickers.length) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  bar.innerHTML = tickers.map(t => {
    let dirClass = '';
    if (/[+＋]/.test(t.chg)) dirClass = 'up';
    else if (/[-−▲▼]/.test(t.chg)) dirClass = 'down';
    const chgHtml = t.chg ? `<span class="ticker-chg ${dirClass}">${escapeHtml(t.chg)}</span>` : '';
    return `
      <button type="button" class="ticker-chip" data-article-id="${escapeHtml(t.articleId)}" title="出典ブリーフィングを開く">
        <span class="ticker-label">${escapeHtml(t.label)}</span>
        <span class="ticker-val">${escapeHtml(t.val)}</span>
        ${chgHtml}
      </button>
    `;
  }).join('');
  updateHeaderHeightVar();
}

// ============================================================
// トレンドタグバー（直近記事の頻出タグを自動集計）
// ============================================================
function renderTrendBar() {
  const bar = document.getElementById('trend-bar');
  const freq = {};
  allArticles.slice(0, 30).forEach(a => {
    a.tags.forEach(t => {
      if (t === '速報') return;
      freq[t] = (freq[t] || 0) + 1;
    });
  });
  const topTags = Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([tag]) => tag);

  if (!topTags.length) {
    bar.hidden = true;
    return;
  }

  const activeQuery = document.getElementById('search').value.trim().toLowerCase();
  bar.hidden = false;
  bar.innerHTML =
    '<span class="trend-label">注目タグ:</span>' +
    topTags.map(tag => {
      const isActive = activeQuery === tag.toLowerCase() ? 'active' : '';
      return `<button type="button" class="trend-chip ${isActive}" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`;
    }).join('');
  updateHeaderHeightVar();
}

function updateCounts() {
  const briefingCount = allArticles.filter(a => a.section === 'briefing').length;
  const digestCount = allArticles.filter(a => a.section === 'digest').length;
  const unreadCount = allArticles.filter(a => !readIds.has(a.id)).length;
  const bmCount = allArticles.filter(a => bookmarkIds.has(a.id)).length;

  document.getElementById('count-all').textContent = allArticles.length;
  document.getElementById('count-briefing').textContent = briefingCount;
  document.getElementById('count-digest').textContent = digestCount;
  document.getElementById('unread-count').textContent = unreadCount;
  document.getElementById('bookmark-count').textContent = bmCount;
}

function renderSubFilters() {
  const container = document.getElementById('sub-filters');
  const defs = SUB_FILTERS[currentSection] || [];
  container.innerHTML = defs.map(d => {
    const activeClass = currentCategory === d.cat ? 'active' : '';
    const digestClass = d.digest ? 'digest-pill' : '';
    return `<button type="button" class="filter-btn ${digestClass} ${activeClass}" data-cat="${escapeHtml(d.cat)}">${escapeHtml(d.label)}</button>`;
  }).join('');
  updateHeaderHeightVar();
}

function getFiltered() {
  const q = document.getElementById('search').value.trim().toLowerCase();
  return allArticles.filter(a => {
    const secOk = currentSection === 'all' || a.section === currentSection;
    const catOk =
      currentCategory === 'all' ||
      (currentCategory === 'ダイジェスト'
        ? a.section === 'digest' && (currentSection === 'all' || a.category === 'ダイジェスト')
        : a.category === currentCategory);
    const unreadOk = !filterUnreadOnly || !readIds.has(a.id);
    const bmOk = !filterBookmarkedOnly || bookmarkIds.has(a.id);
    const qOk =
      !q ||
      a.title.toLowerCase().includes(q) ||
      (a.summary || '').toLowerCase().includes(q) ||
      (a.plainText || '').toLowerCase().includes(q) ||
      (a.category || '').toLowerCase().includes(q) ||
      a.tags.some(t => t.toLowerCase().includes(q));
    return secOk && catOk && unreadOk && bmOk && qOk;
  });
}

function getBadgeClass(a) {
  if (a.section === 'digest') return 'cat-badge cat-digest';
  if (a.category === '速報') return 'cat-badge cat-alert';
  return 'cat-badge';
}

function renderList() {
  const items = getFiltered();
  document.getElementById('count').textContent = items.length;
  const container = document.getElementById('article-list');
  if (!items.length) {
    container.innerHTML = '<p class="empty-msg">該当する記事がありません。</p>';
    return;
  }

  let html = '';
  let lastDate = null;
  for (const a of items) {
    if (a.date !== lastDate) {
      const isDailyActive = currentDailyDate === a.date ? 'active' : '';
      html += `
        <div class="date-group-row">
          <span class="date-group-label">${escapeHtml(a.date)}</span>
          <button type="button" class="daily-view-btn ${isDailyActive}" data-daily="${escapeHtml(a.date)}">1日まとめ</button>
        </div>
      `;
      lastDate = a.date;
    }

    const isRead = readIds.has(a.id);
    const isBookmarked = bookmarkIds.has(a.id);
    const classes = ['article-item'];
    if (!currentDailyDate && a.id === currentId) classes.push('active');
    if (isRead) classes.push('is-read');
    if (a.section === 'digest') classes.push('is-digest');
    if (a.category === '速報') classes.push('is-alert');

    const summaryHtml = a.summary ? `<div class="item-summary">${escapeHtml(a.summary)}</div>` : '';
    const tagsHtml = a.tags.length
      ? `<div class="item-tags">${a.tags.slice(0, 4).map(t => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join('')}</div>`
      : '';

    html += `
      <button type="button" class="${classes.join(' ')}" data-id="${escapeHtml(a.id)}">
        <div class="item-title-row">
          ${isRead ? '' : '<span class="unread-dot" aria-label="未読"></span>'}
          <span class="item-title">${escapeHtml(formatDisplayTitle(a.title))}</span>
          ${isBookmarked ? '<span class="item-star" aria-label="保存済み">★</span>' : ''}
        </div>
        ${summaryHtml}
        <div class="item-meta">
          <span class="${getBadgeClass(a)}">${escapeHtml(a.category)}</span>
          <span>${escapeHtml(a.updated || '')}</span>
          <span>約${a.readMin}分</span>
        </div>
        ${tagsHtml}
      </button>
    `;
  }
  container.innerHTML = html;
}

function sanitizeHtml(dirtyHtml) {
  const template = document.createElement('template');
  template.innerHTML = dirtyHtml || '';

  const blocked = template.content.querySelectorAll('script, iframe, object, embed, style, link, meta');
  blocked.forEach(el => el.remove());

  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_ELEMENT);
  let node;
  while ((node = walker.nextNode())) {
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();
      if (name.startsWith('on')) {
        node.removeAttribute(attr.name);
      } else if ((name === 'href' || name === 'src') && !/^https?:\/\//i.test(val) && !val.startsWith('#')) {
        node.removeAttribute(attr.name);
      }
    }
    if (node.tagName === 'A' && node.getAttribute('href')) {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  }

  return template.innerHTML;
}

// テキストノードのみを安全に検索ハイライト
function highlightSearchTerms(rootEl, query) {
  const badge = document.getElementById('search-hit-badge');
  const q = (query || '').trim();
  if (!q) {
    badge.hidden = true;
    return;
  }

  const escapedRe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escapedRe, 'gi');
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let n;
  while ((n = walker.nextNode())) {
    if (!n.parentElement || n.parentElement.closest('script, style, .article-meta-bar, .article-tags-bar')) continue;
    if (re.test(n.nodeValue)) {
      textNodes.push(n);
    }
    re.lastIndex = 0;
  }

  let hitCount = 0;
  for (const textNode of textNodes) {
    const text = textNode.nodeValue;
    const frag = document.createDocumentFragment();
    let lastIdx = 0;
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null) {
      if (m.index > lastIdx) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx, m.index)));
      }
      const mark = document.createElement('mark');
      mark.className = 'search-hl';
      mark.textContent = m[0];
      frag.appendChild(mark);
      hitCount++;
      lastIdx = m.index + m[0].length;
    }
    if (lastIdx < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIdx)));
    }
    textNode.parentNode.replaceChild(frag, textNode);
  }

  if (hitCount > 0) {
    badge.textContent = `本文 ${hitCount}件`;
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
}

function buildToc(articleEl) {
  const headings = Array.from(articleEl.querySelectorAll('h2'));
  if (headings.length < 3) return;

  const toc = document.createElement('nav');
  toc.className = 'article-toc';
  toc.setAttribute('aria-label', '記事内の目次');

  const title = document.createElement('div');
  title.className = 'article-toc-title';
  title.textContent = 'このページの目次';
  toc.appendChild(title);

  const ul = document.createElement('ul');
  headings.forEach((h, idx) => {
    const id = `sec-${idx + 1}`;
    h.id = id;
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `#${id}`;
    a.textContent = h.textContent;
    a.addEventListener('click', e => {
      e.preventDefault();
      h.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    li.appendChild(a);
    ul.appendChild(li);
  });
  toc.appendChild(ul);

  const insertAfter = articleEl.querySelector('.article-tags-bar') || articleEl.querySelector('.article-meta-bar');
  if (insertAfter && insertAfter.nextSibling) {
    articleEl.insertBefore(toc, insertAfter.nextSibling);
  }
}

function renderPager() {
  const pager = document.getElementById('article-pager');
  if (currentDailyDate || !currentId) {
    pager.hidden = true;
    return;
  }
  const list = getFiltered();
  const idx = list.findIndex(a => a.id === currentId);
  if (idx === -1 || list.length <= 1) {
    pager.hidden = true;
    return;
  }

  const newer = idx > 0 ? list[idx - 1] : null;
  const older = idx < list.length - 1 ? list[idx + 1] : null;

  pager.hidden = false;
  pager.innerHTML = `
    ${newer ? `
      <button type="button" class="pager-btn prev" data-id="${escapeHtml(newer.id)}">
        <span class="pager-dir">← 新しい記事</span>
        <span class="pager-title">${escapeHtml(formatDisplayTitle(newer.title))}</span>
      </button>
    ` : '<div></div>'}
    ${older ? `
      <button type="button" class="pager-btn next" data-id="${escapeHtml(older.id)}">
        <span class="pager-dir">前の記事 →</span>
        <span class="pager-title">${escapeHtml(formatDisplayTitle(older.title))}</span>
      </button>
    ` : '<div></div>'}
  `;
}

function markAsRead(id) {
  if (!readIds.has(id)) {
    readIds.add(id);
    saveSet(STORAGE_KEYS.read, readIds);
    updateCounts();
  }
}

function selectArticle(id, opts = { updateHash: true, scroll: true }) {
  const article = allArticles.find(a => a.id === id);
  if (!article) return;

  currentDailyDate = null;
  currentId = id;
  markAsRead(id);

  if (opts.updateHash !== false) {
    const nextHash = '#id=' + encodeURIComponent(id);
    if (location.hash !== nextHash) location.hash = nextHash;
  }

  renderList();

  const sectionLabel = article.section === 'digest' ? 'クリプト見解ダイジェスト' : 'マーケットブリーフィング';
  const isSaved = bookmarkIds.has(article.id);
  const tagsBarHtml = article.tags.length
    ? `<div class="article-tags-bar">${article.tags.map(t => `<button type="button" class="tag-chip tag-btn" data-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`).join('')}</div>`
    : '';

  const bodyEl = document.getElementById('article-body');
  bodyEl.innerHTML = `
    <div class="article-meta-bar">
      <div class="meta-left">
        <span class="${getBadgeClass(article)}">${escapeHtml(article.category)}</span>
        <span>${escapeHtml(sectionLabel)}</span>
        <span>更新: ${escapeHtml(article.updated || '')}</span>
        <span>読了目安: 約${article.readMin}分</span>
      </div>
      <button type="button" class="bookmark-toggle-btn ${isSaved ? 'saved' : ''}" data-bookmark-id="${escapeHtml(article.id)}">
        ${isSaved ? '★ 保存済み' : '☆ 保存する'}
      </button>
    </div>
    ${tagsBarHtml}
    ${sanitizeHtml(article.html)}
  `;

  buildToc(bodyEl);
  highlightSearchTerms(bodyEl, document.getElementById('search').value);
  renderPager();

  if (opts.scroll !== false) {
    if (window.innerWidth <= 840) {
      document.getElementById('reader').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }
}

// ============================================================
// 1日まとめ（デイリービュー）モード
// ============================================================
function selectDailyView(dateStr, opts = { updateHash: true, scroll: true }) {
  const dayArticles = allArticles
    .filter(a => a.date === dateStr)
    .sort((a, b) => a.title.localeCompare(b.title)); // 時系列（朝 -> 昼 -> 夕 -> 夜）

  if (!dayArticles.length) return;

  currentDailyDate = dateStr;
  currentId = null;
  dayArticles.forEach(a => markAsRead(a.id));

  if (opts.updateHash !== false) {
    const nextHash = '#daily=' + encodeURIComponent(dateStr);
    if (location.hash !== nextHash) location.hash = nextHash;
  }

  renderList();
  renderPager();

  const totalMin = dayArticles.reduce((sum, a) => sum + a.readMin, 0);
  const tocItems = dayArticles.map((a, idx) =>
    `<li><a href="#day-item-${idx + 1}">${escapeHtml(formatDisplayTitle(a.title))}（${escapeHtml(a.category)}）</a></li>`
  ).join('');

  const sectionsHtml = dayArticles.map((a, idx) => `
    <section class="daily-section-card" id="day-item-${idx + 1}">
      <div class="article-meta-bar">
        <div class="meta-left">
          <span class="${getBadgeClass(a)}">${escapeHtml(a.category)}</span>
          <span>${escapeHtml(formatDisplayTitle(a.title))}</span>
          <span>更新: ${escapeHtml(a.updated || '')}</span>
        </div>
      </div>
      ${sanitizeHtml(a.html)}
    </section>
  `).join('');

  const bodyEl = document.getElementById('article-body');
  bodyEl.innerHTML = `
    <div class="article-meta-bar">
      <div class="meta-left">
        <span class="cat-badge">1日まとめ</span>
        <span>${escapeHtml(dateStr)}（全${dayArticles.length}件・読了目安 約${totalMin}分）</span>
      </div>
    </div>
    <nav class="article-toc" aria-label="この日の記事一覧">
      <div class="article-toc-title">${escapeHtml(dateStr)} のタイムライン</div>
      <ul>${tocItems}</ul>
    </nav>
    ${sectionsHtml}
  `;

  bodyEl.querySelectorAll('.article-toc a').forEach(a => {
    a.addEventListener('click', e => {
      e.preventDefault();
      const target = document.getElementById(a.getAttribute('href').slice(1));
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  highlightSearchTerms(bodyEl, document.getElementById('search').value);

  if (opts.scroll !== false) {
    if (window.innerWidth <= 840) {
      document.getElementById('reader').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ============================================================
// イベントリスナー
// ============================================================
document.getElementById('search').addEventListener('input', () => {
  renderList();
  renderTrendBar();
  if (currentDailyDate) {
    selectDailyView(currentDailyDate, { updateHash: false, scroll: false });
  } else if (currentId) {
    selectArticle(currentId, { updateHash: false, scroll: false });
  }
});

document.getElementById('ticker-bar').addEventListener('click', e => {
  const chip = e.target.closest('.ticker-chip');
  if (chip && chip.dataset.articleId) {
    selectArticle(chip.dataset.articleId);
  }
});

document.getElementById('trend-bar').addEventListener('click', e => {
  const chip = e.target.closest('.trend-chip');
  if (!chip || !chip.dataset.tag) return;
  const searchEl = document.getElementById('search');
  const isSame = searchEl.value.trim().toLowerCase() === chip.dataset.tag.toLowerCase();
  searchEl.value = isSame ? '' : chip.dataset.tag;
  searchEl.dispatchEvent(new Event('input'));
});

document.getElementById('article-list').addEventListener('click', e => {
  const dailyBtn = e.target.closest('.daily-view-btn');
  if (dailyBtn && dailyBtn.dataset.daily) {
    selectDailyView(dailyBtn.dataset.daily);
    return;
  }
  const btn = e.target.closest('.article-item');
  if (btn && btn.dataset.id) {
    selectArticle(btn.dataset.id);
  }
});

document.getElementById('article-body').addEventListener('click', e => {
  const bmBtn = e.target.closest('.bookmark-toggle-btn');
  if (bmBtn && bmBtn.dataset.bookmarkId) {
    const id = bmBtn.dataset.bookmarkId;
    if (bookmarkIds.has(id)) bookmarkIds.delete(id);
    else bookmarkIds.add(id);
    saveSet(STORAGE_KEYS.bookmarks, bookmarkIds);
    updateCounts();
    renderList();
    const saved = bookmarkIds.has(id);
    bmBtn.classList.toggle('saved', saved);
    bmBtn.textContent = saved ? '★ 保存済み' : '☆ 保存する';
    return;
  }

  const tagBtn = e.target.closest('.tag-btn');
  if (tagBtn && tagBtn.dataset.tag) {
    const searchEl = document.getElementById('search');
    searchEl.value = tagBtn.dataset.tag;
    searchEl.dispatchEvent(new Event('input'));
  }
});

document.getElementById('article-pager').addEventListener('click', e => {
  const btn = e.target.closest('.pager-btn');
  if (btn && btn.dataset.id) {
    selectArticle(btn.dataset.id);
  }
});

document.querySelectorAll('.section-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.section-tab').forEach(t => {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    });
    tab.classList.add('active');
    tab.setAttribute('aria-selected', 'true');
    currentSection = tab.dataset.section;
    currentCategory = 'all';
    renderSubFilters();
    renderList();

    const filtered = getFiltered();
    if (filtered.length && !filtered.some(a => a.id === currentId)) {
      selectArticle(filtered[0].id, { updateHash: true, scroll: false });
    }
  });
});

document.getElementById('sub-filters').addEventListener('click', e => {
  const btn = e.target.closest('.filter-btn');
  if (!btn) return;
  document.querySelectorAll('#sub-filters .filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  currentCategory = btn.dataset.cat;
  renderList();
  renderPager();
});

document.getElementById('filter-unread').addEventListener('click', e => {
  filterUnreadOnly = !filterUnreadOnly;
  e.currentTarget.classList.toggle('active', filterUnreadOnly);
  e.currentTarget.setAttribute('aria-pressed', String(filterUnreadOnly));
  renderList();
  renderPager();
});

document.getElementById('filter-bookmark').addEventListener('click', e => {
  filterBookmarkedOnly = !filterBookmarkedOnly;
  e.currentTarget.classList.toggle('active', filterBookmarkedOnly);
  e.currentTarget.setAttribute('aria-pressed', String(filterBookmarkedOnly));
  renderList();
  renderPager();
});

document.getElementById('mark-all-read').addEventListener('click', () => {
  getFiltered().forEach(a => readIds.add(a.id));
  saveSet(STORAGE_KEYS.read, readIds);
  updateCounts();
  renderList();
});

document.querySelectorAll('.font-btn').forEach(btn => {
  btn.addEventListener('click', () => applyFontSize(btn.dataset.font));
});

document.getElementById('theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  applyTheme(next);
});

window.addEventListener('hashchange', () => {
  const params = new URLSearchParams(location.hash.slice(1));
  const daily = params.get('daily');
  const id = params.get('id');
  if (daily && daily !== currentDailyDate) {
    selectDailyView(daily, { updateHash: false, scroll: true });
  } else if (id && id !== currentId) {
    selectArticle(id, { updateHash: false, scroll: true });
  }
});

window.addEventListener('resize', updateHeaderHeightVar);

init();
