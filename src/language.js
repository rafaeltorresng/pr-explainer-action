const { DEFAULT_LANGUAGE } = require('./config');

const LANGUAGES = {
  en: ['en', 'en-us', 'en_us', 'english'],
  'pt-BR': ['pt', 'pt-br', 'pt_br', 'portuguese']
};

function normalizeLanguage(input) {
  if (!input) return DEFAULT_LANGUAGE;
  const value = String(input).trim().toLowerCase();
  const match = Object.keys(LANGUAGES).find((language) => LANGUAGES[language].includes(value));
  if (match) return match;
  throw new Error(`Unsupported language "${input}". Supported values: ${Object.keys(LANGUAGES).join(', ')}`);
}

module.exports = { normalizeLanguage };
