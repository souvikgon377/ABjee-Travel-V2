export const RICH_TEXT_DISPLAY_CLASS =
  'prose prose-sm max-w-none dark:prose-invert text-muted-foreground leading-relaxed prose-p:my-2 prose-ul:my-2 prose-ul:list-disc prose-ul:pl-5 prose-ol:my-2 prose-ol:list-decimal prose-ol:pl-5 prose-li:my-1 prose-headings:text-foreground prose-h1:text-2xl prose-h2:text-xl prose-h3:text-lg';

// eslint-disable-next-line no-misleading-character-class
const ZW_CHARS = /[\u200B\u200C\u200D\uFEFF]/g;

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'span',
  'div',
  'blockquote',
  'hr',
]);

const VOID_TAGS = new Set(['br', 'hr']);

const ALLOWED_STYLE_PROPS = new Set([
  'color',
  'background-color',
  'font-size',
  'font-weight',
  'font-style',
  'text-decoration',
]);

// Allow only safe CSS values (colors, sizes, weights, keywords); reject url(), expression(), etc.
const SAFE_CSS_VALUE_RE = /^[a-zA-Z0-9#(),.\s%-]+$/;
const DANGEROUS_CSS_RE = /(url|expression|import|javascript|behavior|binding|@|\/\*|\\)/i;

const sanitizeStyleValue = (prop: string, rawValue: string): string => {
  const value = rawValue.trim();
  if (!value || !ALLOWED_STYLE_PROPS.has(prop)) return '';
  if (DANGEROUS_CSS_RE.test(value) || !SAFE_CSS_VALUE_RE.test(value)) return '';
  return value;
};

const sanitizeStyleAttribute = (styleAttr: string): string => {
  const safeStyle: string[] = [];
  styleAttr
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((declaration) => {
      const colonIdx = declaration.indexOf(':');
      if (colonIdx <= 0) return;
      const prop = declaration.slice(0, colonIdx).trim().toLowerCase();
      const value = sanitizeStyleValue(prop, declaration.slice(colonIdx + 1));
      if (!value) return;
      safeStyle.push(`${prop}: ${value}`);
    });
  return safeStyle.join('; ');
};

const escapeTextForHtml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Pure allowlist sanitizer used during SSR (when DOMParser is unavailable).
 * Strips script/style blocks completely, drops all disallowed tags and attributes,
 * and escapes all text nodes so raw HTML can never execute on SSR response.
 */
const sanitizeHtmlForSsr = (input: string): string => {
  const stripped = input
    .replace(ZW_CHARS, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|svg|math|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  const tokens = stripped.split(/(<[^>]*>)/g);
  const out: string[] = [];
  const openStack: string[] = [];

  for (const token of tokens) {
    if (!token) continue;
    if (!token.startsWith('<') || !token.endsWith('>')) {
      out.push(escapeTextForHtml(token));
      continue;
    }

    const match = token.match(/^<\s*(\/?)\s*([a-zA-Z0-9-]+)([\s\S]*?)>$/);
    if (!match) continue;
    const isClosing = match[1] === '/';
    const tag = match[2].toLowerCase();
    const rawAttrs = match[3] || '';

    if (!ALLOWED_TAGS.has(tag)) continue;

    if (isClosing) {
      if (VOID_TAGS.has(tag)) continue;
      const stackIdx = openStack.lastIndexOf(tag);
      if (stackIdx === -1) continue;
      while (openStack.length > stackIdx) {
        const closed = openStack.pop()!;
        out.push(`</${closed}>`);
      }
      continue;
    }

    if (VOID_TAGS.has(tag)) {
      out.push(`<${tag}>`);
      continue;
    }

    let safeStyleAttr = '';
    const styleMatch = rawAttrs.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (styleMatch) {
      const cleanedStyle = sanitizeStyleAttribute(styleMatch[1] ?? styleMatch[2] ?? '');
      if (cleanedStyle) {
        safeStyleAttr = ` style="${escapeTextForHtml(cleanedStyle)}"`;
      }
    }

    openStack.push(tag);
    out.push(`<${tag}${safeStyleAttr}>`);
  }

  while (openStack.length > 0) {
    out.push(`</${openStack.pop()!}>`);
  }

  return out.join('');
};

export const hasRichTextHtml = (value: string) =>
  /<(p|div|br|ul|ol|li|h[1-6]|strong|b|em|i|u|span|blockquote|hr)\b/i.test(value);

export const htmlToPlainText = (value: string) => {
  if (!value) return '';
  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(value, 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  }
  return value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
};

export const sanitizeRichTextHtmlForDisplay = (input: string): string => {
  if (!input) return '';
  if (typeof DOMParser === 'undefined') return sanitizeHtmlForSsr(input);

  const parser = new DOMParser();
  const doc = parser.parseFromString(input, 'text/html');
  const blockedSubtrees = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'NOSCRIPT', 'TEMPLATE']);

  const cleanNode = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || '';
      const cleaned = text.replace(ZW_CHARS, '');
      return cleaned ? doc.createTextNode(cleaned) : null;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return null;

    const element = node as HTMLElement;
    const tagUpper = element.tagName.toUpperCase();
    const tagLower = tagUpper.toLowerCase();

    if (blockedSubtrees.has(tagUpper)) {
      return null;
    }

    if (!ALLOWED_TAGS.has(tagLower)) {
      const fragment = doc.createDocumentFragment();
      element.childNodes.forEach((child) => {
        const cleaned = cleanNode(child);
        if (cleaned) fragment.appendChild(cleaned);
      });
      return fragment;
    }

    const safe = doc.createElement(tagLower);

    if (element.hasAttribute('style')) {
      const cleanedStyle = sanitizeStyleAttribute(element.getAttribute('style') || '');
      if (cleanedStyle) {
        safe.setAttribute('style', cleanedStyle);
      }
    }

    element.childNodes.forEach((child) => {
      const cleaned = cleanNode(child);
      if (cleaned) safe.appendChild(cleaned);
    });

    return safe;
  };

  const root = doc.createElement('div');
  doc.body.childNodes.forEach((child) => {
    const cleaned = cleanNode(child);
    if (cleaned) root.appendChild(cleaned);
  });

  return root.innerHTML.replace(ZW_CHARS, '');
};
