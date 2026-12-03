let allArticles = [];
let currentCategory = 'all';
let currentId = null;

async function init() {
  const savedTheme = localStorage.getItem('theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);
  document.getElementById('theme-toggle').textContent = savedTheme === 'dark' ? '☀️' : '🌙';

  try {
    const res = await fetch('posts/articles.json?v=' + Date.now());
    allArticles = await res.json();
    allArticles.sort((a, b) => b.title.localeCompare(a.title));

    const hashId = new URLSearchParams(location.hash.slice(1)).get('id');
    const target = allArticles.find(a => a.id === hashId) || allArticles[0];
    renderList();
    if (target) selectArticle(target.id);
  } catch (e) {
    document.getElementById('article-list').innerHTML = '<p class="empty-msg">記事データの読み込みに失敗しました。</p>';
  }
}

function getFiltered() {
  const q = document.getElementById('search').value.trim().toLowerCase();
  return allArticles.filter(a => {
    const catOk = currentCategory === 'all' || a.category === currentCategory || a.title.includes(currentCategory);
    const qOk = !q || a.title.toLowerCase().includes(q) || (a.plainText || '').toLowerCase().includes(q);
    return catOk && qOk;
  });
}

function renderList() {
  const items = getFiltered();
  document.getElementById('count').textContent = items.length;
  const container = document.getElementById('article-list');
  if (!items.length) {
    container.innerHTML = '<p class="empty-msg">該当する記事がありません。</p>';
    return;
  }
  container.innerHTML = items.map(a => `
    <div class="article-item ${a.id === currentId ? 'active' : ''}" onclick="selectArticle('${a.id}')">
      <div class="item-title">${escapeHtml(a.title)}</div>
      <div class="item-meta"><span>${escapeHtml(a.category || '市況')}</span><span>${escapeHtml(a.updated || '')}</span></div>
    </div>
  `).join('');
}

function selectArticle(id) {
  const article = allArticles.find(a => a.id === id);
  if (!article) return;
  currentId = id;
  location.hash = 'id=' + encodeURIComponent(id);
  renderList();
  document.getElementById('article-body').innerHTML = `
    <div class="article-meta-bar">
      <span>カテゴリ: <strong>${escapeHtml(article.category || '市況')}</strong></span>
      <span>更新: ${escapeHtml(article.updated || '')}</span>
    </div>
    ${article.html}
  `;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function escapeHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

document.getElementById('search').addEventListener('input', renderList);
document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentCategory = btn.dataset.cat;
    renderList();
  });
});
document.getElementById('theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('theme', next);
  document.getElementById('theme-toggle').textContent = next === 'dark' ? '☀️' : '🌙';
});

init();
