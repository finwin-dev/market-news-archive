/**
 * @fileoverview Allowlist-based HTML sanitizer and HTML character escaper.
 * Dependencies: none.
 */

export const ALLOWED_HTML_TAGS = new Set([
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'P', 'BR', 'HR', 'UL', 'OL', 'LI',
  'STRONG', 'B', 'EM', 'I', 'CODE', 'PRE', 'BLOCKQUOTE',
  'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD',
  'DIV', 'SPAN', 'A', 'MARK'
]);

export const DROP_ENTIRELY_TAGS = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH',
  'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION',
  'LINK', 'META', 'BASE', 'NOSCRIPT', 'TEMPLATE'
]);

/**
 * Escapes HTML special characters for safe interpolation.
 * @param {string} s
 * @return {string}
 */
export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sanitizes article HTML using an explicit tag and attribute allowlist.
 * @param {string} dirtyHtml
 * @return {string}
 */
export function sanitizeHtml(dirtyHtml) {
  const template = document.createElement('template');
  template.innerHTML = dirtyHtml || '';

  const cleanNode = parent => {
    const children = Array.from(parent.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.COMMENT_NODE) {
        child.remove();
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;

      const tag = child.tagName.toUpperCase();
      if (DROP_ENTIRELY_TAGS.has(tag)) {
        child.remove();
        continue;
      }

      cleanNode(child);

      if (!ALLOWED_HTML_TAGS.has(tag)) {
        const frag = document.createDocumentFragment();
        while (child.firstChild) frag.appendChild(child.firstChild);
        child.replaceWith(frag);
        continue;
      }

      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim();
        let keep = false;

        if (tag === 'A' && name === 'href') {
          if (/^https?:\/\//i.test(val) || /^#[a-zA-Z0-9_-]+$/.test(val)) {
            keep = true;
          }
        } else if (tag === 'DIV' && name === 'class' && val === 'table-wrap') {
          keep = true;
        } else if ((tag === 'TD' || tag === 'TH') && (name === 'colspan' || name === 'rowspan') && /^\d+$/.test(val)) {
          keep = true;
        }

        if (!keep) child.removeAttribute(attr.name);
      }

      if (tag === 'A') {
        const href = child.getAttribute('href');
        if (href && /^https?:\/\//i.test(href)) {
          child.setAttribute('target', '_blank');
          child.setAttribute('rel', 'noopener noreferrer');
        }
      }
    }
  };

  cleanNode(template.content);
  return template.innerHTML;
}
