const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const TAGS = 'p|div|span|script|style|a|pre|code|h[1-6]|ul|ol|li|strong|em|b|i|table|thead|tbody|tr|td|th|section|article|blockquote|figure|figcaption|svg|iframe';
const ELEMENT = new RegExp(`<(${TAGS})\\b[^>]*>([\\s\\S]*?)<\\/\\1\\s*>`, 'gi');
const LINE_BREAK = /<br\s*\/?>/gi;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
  ));
}

function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    const name = entity.toLowerCase();
    if (name.startsWith('#')) {
      const code = name.startsWith('#x') ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[name] ?? match;
  });
}

/** Unwraps elements the model wrote as formatting. A lone tag is the subject, not markup. */
function unwrapMarkup(text) {
  let current = text.replace(LINE_BREAK, '\n');
  for (let depth = 0; depth < 8; depth += 1) {
    const next = current.replace(ELEMENT, (match, tag, inner) => {
      const name = tag.toLowerCase();
      if (name === 'script' || name === 'style') return ' ';
      return name === 'code' ? `\`${inner}\`` : inner;
    });
    if (next === current) break;
    current = next;
  }
  return current === text ? text : decodeEntities(current);
}

/**
 * Reduces a model value to plain text. The renderer escapes everything anyway;
 * this keeps stray markup from showing up as visible tags. Anything between
 * backticks is code and stays exactly as written.
 */
function toPlainText(value) {
  if (value === null || value === undefined || typeof value === 'object') return '';
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .split(/(`[^`\n]+`)/)
    .map((part, index) => (index % 2 === 1 ? part : unwrapMarkup(part).replace(/(^|[\s(])\*\*(?=\S)([^*\n]*[^\s*])\*\*(?=$|[\s).,:;!?])/g, '$1$2')))
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function stripMarkdownFences(text) {
  return String(text || '').trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
}

/**
 * Parses the model response. The only repair is a missing opening brace, which
 * some OpenAI-compatible endpoints drop in JSON mode. A truncated response is
 * never patched up, because half an explanation reads like a whole one.
 */
function parseModelContent(rawContent) {
  const text = stripMarkdownFences(rawContent);
  try {
    return JSON.parse(text);
  } catch (error) {
    if (text.startsWith('"') && text.endsWith('}')) {
      try {
        return JSON.parse(`{${text}`);
      } catch {
        // Fall through to the original error.
      }
    }
    throw new Error(`The model did not return valid JSON (${error.message}).`);
  }
}

module.exports = { escapeHtml, parseModelContent, toPlainText };
