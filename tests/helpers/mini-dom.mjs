/**
 * @fileoverview Minimal, dependency-free DOM + forgiving HTML parser for Node tests.
 *
 * The project is "zero dependency" (no jsdom), so this stand-in provides just enough of the
 * DOM surface used by js/sanitize.js: createElement / createTextNode / createDocumentFragment,
 * <template>.innerHTML -> .content, appendChild (with DocumentFragment splicing), childNodes,
 * getAttribute / setAttribute and innerHTML serialization.
 *
 * LIMITATION: this is NOT the browser's HTML parser. It deliberately keeps parsing simple
 * (no implied end tags, no foreign-content or mXSS namespace-confusion quirks), so it verifies
 * the sanitizer's own allowlist logic, not browser parser differentials.
 */

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes']);

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, body) => {
    if (body[0] === '#') {
      const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    const v = NAMED_ENTITIES[body.toLowerCase()];
    return v === undefined ? m : v;
  });
}

const escText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

class MiniNode {
  constructor(nodeType) {
    this.nodeType = nodeType;
    this.parentNode = null;
    this.childNodes = [];
  }

  appendChild(child) {
    if (child.nodeType === 11) {
      for (const c of Array.from(child.childNodes)) this.appendChild(c);
      return child;
    }
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  removeChild(child) {
    const i = this.childNodes.indexOf(child);
    if (i >= 0) this.childNodes.splice(i, 1);
    child.parentNode = null;
    return child;
  }

  get textContent() {
    return this.childNodes.map(c => (c.nodeType === 3 ? c.nodeValue : c.nodeType === 8 ? '' : c.textContent)).join('');
  }
}

class MiniText extends MiniNode {
  constructor(value) {
    super(3);
    this.nodeValue = value;
  }
}

class MiniComment extends MiniNode {
  constructor(value) {
    super(8);
    this.nodeValue = value;
  }
}

class MiniFragment extends MiniNode {
  constructor() {
    super(11);
  }
}

class MiniElement extends MiniNode {
  constructor(tag) {
    super(1);
    this.localName = String(tag).toLowerCase();
    this.tagName = this.localName.toUpperCase();
    this.attributes = new Map();
    this.content = this.localName === 'template' ? new MiniFragment() : null;
  }

  getAttribute(name) {
    const v = this.attributes.get(String(name).toLowerCase());
    return v === undefined ? null : v;
  }

  setAttribute(name, value) {
    this.attributes.set(String(name).toLowerCase(), String(value));
  }

  set innerHTML(html) {
    const target = this.content || this;
    for (const c of Array.from(target.childNodes)) target.removeChild(c);
    parseInto(String(html), target);
  }

  get innerHTML() {
    return serializeChildren(this.content || this);
  }
}

function serializeNode(node) {
  if (node.nodeType === 3) return escText(node.nodeValue);
  if (node.nodeType === 8) return '<!--' + node.nodeValue + '-->';
  if (node.nodeType === 11) return serializeChildren(node);
  let attrs = '';
  for (const [k, v] of node.attributes) attrs += ' ' + k + '="' + escAttr(v) + '"';
  if (VOID_TAGS.has(node.localName)) return '<' + node.localName + attrs + '>';
  return '<' + node.localName + attrs + '>' + serializeChildren(node.content || node) + '</' + node.localName + '>';
}

function serializeChildren(node) {
  return node.childNodes.map(serializeNode).join('');
}

/** Parses attributes from a start-tag body such as: href="x" onclick=y disabled */
function parseAttributes(src, el) {
  const re = /[\s/]*([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;
  let pos = 0;
  while (pos < src.length) {
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m) break;
    pos = re.lastIndex;
    const name = m[1].toLowerCase();
    const raw = m[2] ?? m[3] ?? m[4] ?? '';
    if (!el.attributes.has(name)) el.setAttribute(name, decodeEntities(raw));
  }
}

function parseInto(html, root) {
  // Each entry is { name, target }: target receives children (template.content for <template>).
  const stack = [{ name: '', target: root }];
  const top = () => stack[stack.length - 1].target;
  let i = 0;
  let textBuf = '';
  const flushText = () => {
    if (textBuf) top().appendChild(new MiniText(decodeEntities(textBuf)));
    textBuf = '';
  };

  while (i < html.length) {
    const ch = html[i];
    if (ch !== '<') {
      textBuf += ch;
      i += 1;
      continue;
    }
    if (html.startsWith('<!--', i)) {
      flushText();
      const end = html.indexOf('-->', i + 4);
      const stop = end < 0 ? html.length : end;
      top().appendChild(new MiniComment(html.slice(i + 4, stop)));
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html[i + 1] === '!' || html[i + 1] === '?') {
      flushText();
      const end = html.indexOf('>', i);
      top().appendChild(new MiniComment(html.slice(i + 2, end < 0 ? html.length : end)));
      i = end < 0 ? html.length : end + 1;
      continue;
    }
    const endTag = /^<\/([A-Za-z][^\s/>]*)[^>]*>/.exec(html.slice(i));
    if (endTag) {
      flushText();
      const name = endTag[1].toLowerCase();
      for (let s = stack.length - 1; s > 0; s -= 1) {
        if (stack[s].name === name) {
          stack.length = s;
          break;
        }
      }
      i += endTag[0].length;
      continue;
    }
    const startTag = /^<([A-Za-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/.exec(html.slice(i));
    if (startTag) {
      flushText();
      const el = new MiniElement(startTag[1]);
      parseAttributes(startTag[2], el);
      top().appendChild(el);
      i += startTag[0].length;
      if (VOID_TAGS.has(el.localName)) continue;
      if (RAW_TEXT_TAGS.has(el.localName)) {
        const close = new RegExp('</' + el.localName + '[\\s/>]', 'i').exec(html.slice(i));
        const stop = close ? i + close.index : html.length;
        if (stop > i) el.appendChild(new MiniText(html.slice(i, stop)));
        const gt = html.indexOf('>', stop);
        i = close ? (gt < 0 ? html.length : gt + 1) : html.length;
        continue;
      }
      stack.push({ name: el.localName, target: el.content || el });
      continue;
    }
    textBuf += ch;
    i += 1;
  }
  flushText();
}

/** Creates a document-like object accepted by sanitizeToFragment(html, doc). */
export function createMiniDocument() {
  return {
    createElement: tag => new MiniElement(tag),
    createTextNode: text => new MiniText(String(text)),
    createDocumentFragment: () => new MiniFragment()
  };
}

/** Depth-first walk over a node tree (elements and text). */
export function walk(node, visit) {
  for (const child of node.childNodes) {
    visit(child);
    walk(child, visit);
  }
}
