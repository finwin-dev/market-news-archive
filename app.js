let allArticles = [];
let currentSection = 'all';   // 'all' | 'briefing' | 'digest'
let currentCategory = 'all';
let currentId = null;

const SUB_FILTERS = {
  all: [
    { cat: 'all', label: 'すべて' },
    { cat: '朝', label: '朝（08:00）' },
    { cat: '昼', label: '昼（12:00）' },
    { cat: '夕', label: '夕（19:00）' },
    { cat: '夜', label: '夜（00:00）' },
    { cat: '速報', label: '速報' },
    { cat: 'ダイジェスト', label: 'クリプト見解ダイジェスト', digest: true }
  ],
  briefing: [
    { cat: 'all', label: 'すべて' },
    { cat: '朝', label: '朝（08:00）' },
    { cat: '昼', label: '昼（12:00）' },
    { cat: '夕', label: '夕（19:00）' },
    { cat: '夜', label: '夜（00:00）' },
    { cat: '速報', label: '速報' }
  ],
  digest: [
    { cat: 'all', label: 'すべて', digest: true },
    { cat: 'ダイジェスト', label: '日次ダイジェスト', digest: true },
    { cat: '過去アーカイブ', label: '過去アーカイブ', digest: true }
  ]
};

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
    } else if (title.includes('速報')) category = '速報';
    else if (title.includes('朝')) category = '朝';
    else if (title.includes('昼')) category = '昼';
    else if (title.includes('夕')) category = '夕';
    else if (title.includes('夜')) category = '夜';
    else category = '市況';
  }

  const dateMatch = title.match(/(\d{4}-\d{2}-\d{2})/);
  const date = a.date || (dateMatch ? dateMatch[1] : (a.updated || '').slice(0, 10) || '日付不明');
  const summary = String(a.summary || '').trim();
  const tags = Array.isArray(a.tags) ? a.tags.map(t => String(t).trim()).filter(Boolean) : [];

  return { ...a, section, category, date, summary, tags };
}

function formatDisplayTitle(title) {
  const m = title.match(/^\d{4}-\d{2}-\d{2}_(\d{2})(\d{2})_(.+)$/);
  if (m) return `${m[1]}:${m[2]} ${m[3]}`;
  return title.replace(/^\d{4}-\d{2}-\d{2}_/, '');
}

async function init() {
  const savedTheme = localStorage.getItem('theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);
  document.getElementById('theme-toggle').textContent = savedTheme === 'dark' ? '☀️' : '🌙';
  updateHeaderHeightVar();

  try {
    const res = await fetch('posts/articles.json?v=' + Date.now());
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const raw = await res.json();
    allArticles = (Array.isArray(raw) ? raw : []).map(normalizeArticle);
    allArticles.sort((a, b) => b.title.localeCompare(a.title));

    updateSectionCounts();
    renderSubFilters();
    renderList();

    const hashId = new URLSearchParams(location.hash.slice(1)).get('id');
    const target = allArticles.find(a => a.id === hashId) || allArticles[0];
    if (target) selectArticle(target.id, { updateHash: false, scroll: false });
  } catch (e) {
    document.getElementById('article-list').innerHTML =
      '<p class="empty-msg">記事データの読み込みに失敗しました。</p>';
  }
}

function updateSectionCounts() {
  const briefingCount = allArticles.filter(a => a.section === 'briefing').length;
  const digestCount = allArticles.filter(a => a.section === 'digest').length;
  document.getElementById('count-all').textContent = allArticles.length;
  document.getElementById('count-briefing').textContent = briefingCount;
  document.getElementById('count-digest').textContent = digestCount;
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
    const qOk =
      !q ||
      a.title.toLowerCase().includes(q) ||
      (a.summary || '').toLowerCase().includes(q) ||
      (a.plainText || '').toLowerCase().includes(q) ||
      (a.category || '').toLowerCase().includes(q) ||
      a.tags.some(t => t.toLowerCase().includes(q));
    return secOk && catOk && qOk;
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
      html += `<div class="date-group-label">${escapeHtml(a.date)}</div>`;
      lastDate = a.date;
    }
    const classes = ['article-item'];
    if (a.id === currentId) classes.push('active');
    if (a.section === 'digest') classes.push('is-digest');
    if (a.category === '速報') classes.push('is-alert');

    const summaryHtml = a.summary
      ? `<div class="item-summary">${escapeHtml(a.summary)}</div>`
      : '';
    const tagsHtml = a.tags.length
      ? `<div class="item-tags">${a.tags.slice(0, 4).map(t => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join('')}</div>`
      : '';

    html += `
      <button type="button" class="${classes.join(' ')}" data-id="${escapeHtml(a.id)}">
        <div class="item-title">${escapeHtml(formatDisplayTitle(a.title))}</div>
        ${summaryHtml}
        <div class="item-meta">
          <span class="${getBadgeClass(a)}">${escapeHtml(a.category)}</span>
          <span>${escapeHtml(a.updated || '')}</span>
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

function selectArticle(id, opts = { updateHash: true, scroll: true }) {
  const article = allArticles.find(a => a.id === id);
  if (!article) return;
  currentId = id;

  if (opts.updateHash !== false) {
    const nextHash = '#id=' + encodeURIComponent(id);
    if (location.hash !== nextHash) location.hash = nextHash;
  }

  renderList();

  const sectionLabel = article.section === 'digest' ? 'クリプト見解ダイジェスト' : 'マーケットブリーフィング';
  const tagsBarHtml = article.tags.length
    ? `<div class="article-tags-bar">${article.tags.map(t => `<button type="button" class="tag-chip tag-btn" data-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`).join('')}</div>`
    : '';

  const bodyEl = document.getElementById('article-body');
  bodyEl.innerHTML = `
    <div class="article-meta-bar">
      <span class="${getBadgeClass(article)}">${escapeHtml(article.category)}</span>
      <span>${escapeHtml(sectionLabel)}</span>
      <span>更新: ${escapeHtml(article.updated || '')}</span>
    </div>
    ${tagsBarHtml}
    ${sanitizeHtml(article.html)}
  `;

  buildToc(bodyEl);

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

// イベントリスナー
document.getElementById('search').addEventListener('input', renderList);

document.getElementById('article-list').addEventListener('click', e => {
  const btn = e.target.closest('.article-item');
  if (btn && btn.dataset.id) {
    selectArticle(btn.dataset.id);
  }
});

document.getElementById('article-body').addEventListener('click', e => {
  const tagBtn = e.target.closest('.tag-btn');
  if (tagBtn && tagBtn.dataset.tag) {
    const searchEl = document.getElementById('search');
    searchEl.value = tagBtn.dataset.tag;
    renderList();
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
});

document.getElementById('theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('theme', next);
  document.getElementById('theme-toggle').textContent = next === 'dark' ? '☀️' : '🌙';
});

window.addEventListener('hashchange', () => {
  const hashId = new URLSearchParams(location.hash.slice(1)).get('id');
  if (hashId && hashId !== currentId) {
    selectArticle(hashId, { updateHash: false, scroll: true });
  }
});

window.addEventListener('resize', updateHeaderHeightVar);

init();
