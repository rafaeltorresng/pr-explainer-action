/**
 * The pull request comment. It is short on purpose: what changed, where to look
 * first, and a link. The explanation itself lives in the report.
 */

const { toPlainText } = require('../content/parser');
const { lineUrl, rangeLabel } = require('./code');

const COMMENT_MARKER = '<!-- pr-explainer-comment -->';
const SKIP_COMMENT_MARKER = '<!-- pr-explainer-skip -->';
const DENIED_COMMENT_MARKER = '<!-- pr-explainer-denied -->';
const EXPLAINER_COMMENT_MARKERS = [COMMENT_MARKER, SKIP_COMMENT_MARKER, DENIED_COMMENT_MARKER];
// Filled in after the upload, when the artifact URL is known.
const REPORT_LINK_PLACEHOLDER = /^<!-- pr-explainer-report-link:(\d+) -->\n*/m;

const words = {
  en: {
    before: 'Before', after: 'After', look: 'Look first at', disagree: 'The description and the code disagree:',
    read: 'Read the explanation', quiz: (count) => (count === 1 ? ' and answer 1 question' : ` and answer ${count} questions`),
    hint: (sha) => `Explains \`${sha}\`. After new commits, comment \`/explain\` to update it.`,
    outdated: (sha) => `This explains an earlier version of the pull request. The latest commit is \`${sha}\`. Comment \`/explain\` to update it.`
  },
  'pt-BR': {
    before: 'Antes', after: 'Depois', look: 'Olhe primeiro', disagree: 'A descrição e o código discordam:',
    read: 'Ler a explicação', quiz: (count) => (count === 1 ? ' e responder 1 pergunta' : ` e responder ${count} perguntas`),
    hint: (sha) => `Explica \`${sha}\`. Depois de novos commits, comente \`/explain\` para atualizar.`,
    outdated: (sha) => `Isto explica uma versão anterior do pull request. O commit mais recente é \`${sha}\`. Comente \`/explain\` para atualizar.`
  }
};

// GitHub decodes "&#64;name" and links it anyway. A zero-width space inside the
// reference is what stops it.
const BREAK = '&#8203;';

/** Model text can hold anything, so nothing in it may act as Markdown, a mention or a link. */
function sanitizeInlineText(value, maxLength = 700) {
  let text = toPlainText(value).replace(/\s+/g, ' ').trim();
  if (text.length > maxLength) text = `${text.slice(0, maxLength - 1)}…`;
  return text
    .replace(/\\/g, '\\\\')
    .replace(/&/g, '&amp;')
    .replace(/([`*_[\]<>|~])/g, '\\$1')
    .replace(/^(\s*)([#>\-+=])/, '$1\\$2')
    .replace(/^(\s*\d+)([.)])/, '$1\\$2')
    // "Fixes #12" in model text must not link to, or close, an issue.
    .replace(/#(?=\d)/g, `#${BREAK}`)
    .replace(/\bGH-(?=\d)/gi, (match) => `${match.slice(0, 2)}${BREAK}-`)
    .replace(/@/g, `@${BREAK}`)
    .replace(/https?:\/\//gi, (match) => match.replace(':', '&#58;'))
    .replace(/www\./gi, 'www&#46;');
}

/** Same as above, but keeps `identifiers` as code, where Markdown is inert. */
function sanitizeProse(value, maxLength) {
  return toPlainText(value).replace(/\s+/g, ' ').split(/(`[^`]+`)/).map((part) => (
    /^`[^`]+`$/.test(part) ? `\`${safeCodeSpan(part)}\`` : inline(part, maxLength)
  )).join('');
}

// Keeps the spaces around a code span, which the sanitizer trims.
function inline(part, maxLength) {
  const [, start, body, end] = part.match(/^(\s*)([\s\S]*?)(\s*)$/);
  return `${start}${sanitizeInlineText(body, maxLength)}${end}`;
}

function safeCodeSpan(value) {
  // A comment marker inside a file name must not look like one of ours.
  return String(value ?? '').replace(/[\r\n`]/g, ' ').replace(/<!--/g, '<!\u200b--').trim().slice(0, 200);
}

function safeHttpsUrl(value) {
  const text = String(value || '').trim();
  return /^https:\/\/[^\s<>"'()]+$/i.test(text) ? text : null;
}

function generateMarkdownComment({ explanation, pull, language = 'en', reportUrl }) {
  const t = words[language] || words.en;
  const { brief, mismatches, quiz } = explanation;
  const sha = /^[0-9a-f]{7,64}$/i.test(pull.commitSha || '') ? pull.commitSha.slice(0, 7) : 'HEAD';

  const lines = [COMMENT_MARKER, sanitizeProse(brief.change), ''];
  if (brief.before && brief.after) {
    lines.push(`**${t.before}:** ${sanitizeProse(brief.before)}  `, `**${t.after}:** ${sanitizeProse(brief.after)}`, '');
  }
  if (mismatches.length > 0) {
    lines.push(`**${t.disagree}** ${sanitizeProse(mismatches[0].reality)}`, '');
  }
  if (brief.lookFirst.length > 0) {
    lines.push(`**${t.look}**`);
    for (const cite of brief.lookFirst) {
      const label = `\`${safeCodeSpan(`${cite.path}:${rangeLabel(cite)}`)}\``;
      const url = safeHttpsUrl(lineUrl(pull, cite));
      lines.push(`- ${url ? `[${label}](${url})` : label}${cite.note ? ` ${sanitizeProse(cite.note, 200)}` : ''}`);
    }
    lines.push('');
  }

  lines.push(reportLink({ url: reportUrl, language, questions: quiz.length }) || `<!-- pr-explainer-report-link:${quiz.length} -->`, '');
  lines.push(`<sub>${t.hint(sha)}</sub>`);
  return lines.join('\n');
}

function reportLink({ url, language = 'en', questions = 0 }) {
  const safe = safeHttpsUrl(url);
  if (!safe) return '';
  const t = words[language] || words.en;
  return `**[${t.read}${questions > 0 ? t.quiz(questions) : ''}](${safe})**`;
}

/** Puts the uploaded report's URL in, or removes the line when there is none. */
function fillReportLink(body, { url, language }) {
  return String(body).replace(REPORT_LINK_PLACEHOLDER, (match, questions) => {
    const link = reportLink({ url, language, questions: Number(questions) });
    return link ? `${link}\n\n` : '';
  });
}

function generateOutdatedComment(previousBody, newHeadSha, language = 'en') {
  const t = words[language] || words.en;
  const body = String(previousBody || '').replace(/^> \[!(?:WARNING|NOTE)\][\s\S]*?\n\n/m, '');
  const sha = safeCodeSpan(newHeadSha ? String(newHeadSha).slice(0, 7) : 'HEAD');
  return `> [!NOTE]\n> ${t.outdated(sha)}\n\n${body}`;
}

module.exports = {
  COMMENT_MARKER,
  SKIP_COMMENT_MARKER,
  DENIED_COMMENT_MARKER,
  EXPLAINER_COMMENT_MARKERS,
  sanitizeInlineText,
  sanitizeProse,
  safeCodeSpan,
  safeHttpsUrl,
  generateMarkdownComment,
  fillReportLink,
  generateOutdatedComment
};
