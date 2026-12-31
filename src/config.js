// `pricing` is the list price in USD per million tokens (input, output), checked
// on 2026-12-31. It is used only for the listed model, and only when the
// provider does not report the cost itself. The report marks it as an estimate.
const PROVIDERS = {
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-v4.1-flash',
    apiType: 'chat_completions',
    maxOutputTokensLimit: 32768,
    pricing: { 'deepseek/deepseek-v4.1-flash': [0.05, 0.24], 'deepseek/deepseek-v4-flash': [0.09, 0.18] }
  },
  featherless: {
    id: 'featherless',
    name: 'Featherless',
    defaultBaseUrl: 'https://api.featherless.ai/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V4.1-Flash',
    apiType: 'chat_completions',
    maxOutputTokensLimit: 32768,
    pricing: { 'deepseek-ai/DeepSeek-V4.1-Flash': [0.3, 1.2] }
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6-luna',
    apiType: 'chat_completions',
    temperature: null,
    outputLimitField: 'max_completion_tokens',
    maxOutputTokensLimit: 65536,
    pricing: { 'gpt-6-luna': [0.1, 0.5] }
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-5-6',
    apiType: 'anthropic_messages',
    maxOutputTokensLimit: 65536,
    pricing: { 'claude-sonnet-5-6': [2, 10] }
  },
  xai: {
    id: 'xai',
    name: 'xAI',
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-4.3',
    apiType: 'chat_completions',
    outputLimitField: 'max_completion_tokens',
    maxOutputTokensLimit: 65536,
    pricing: { 'grok-4.3': [1.25, 2.5] }
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-3.5-flash-lite',
    apiType: 'chat_completions',
    temperature: null,
    maxOutputTokensLimit: 65536,
    pricing: { 'gemini-3.5-flash-lite': [0.3, 2.5] }
  }
};

const DEFAULT_PROVIDER = 'openrouter';
const DEFAULT_LANGUAGE = 'en';
const DEFAULT_MAX_CONTEXT_FILES = 6;
const DEFAULT_MAX_CONTEXT_BYTES = 49152; // 48 KB
const DEFAULT_MAX_OUTPUT_TOKENS = 32768;

function normalizeProviderName(raw) {
  if (!raw) return DEFAULT_PROVIDER;
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'google' || normalized === 'google-gemini') return 'gemini';
  if (normalized === 'claude') return 'anthropic';
  if (normalized === 'grok') return 'xai';
  if (!PROVIDERS[normalized]) {
    const supported = Object.keys(PROVIDERS).join(', ');
    throw new Error(`Unsupported AI provider "${raw}". Supported providers: ${supported}`);
  }
  return normalized;
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return fallback;
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function resolveConfig(env = process.env, overrides = {}) {
  const rawProvider = overrides.aiProvider || env.INPUT_AI_PROVIDER || env.AI_PROVIDER || DEFAULT_PROVIDER;
  const providerKey = normalizeProviderName(rawProvider);
  const providerMeta = PROVIDERS[providerKey];

  // Resolve API key with clear precedence
  let apiKey = overrides.apiKey || env.INPUT_AI_API_KEY || env.AI_API_KEY;

  if (!apiKey) {
    if (providerKey === 'openrouter') {
      apiKey = overrides.openrouterApiKey || env.INPUT_OPENROUTER_API_KEY || env.OPENROUTER_API_KEY;
    } else if (providerKey === 'featherless') {
      apiKey = env.FEATHERLESS_API_KEY;
    } else if (providerKey === 'openai') {
      apiKey = env.OPENAI_API_KEY;
    } else if (providerKey === 'anthropic') {
      apiKey = env.ANTHROPIC_API_KEY;
    } else if (providerKey === 'xai') {
      apiKey = env.XAI_API_KEY;
    } else if (providerKey === 'gemini') {
      apiKey = env.GEMINI_API_KEY || env.GOOGLE_API_KEY;
    }
  }

  // Model resolution
  let model = overrides.model || env.INPUT_AI_MODEL || env.AI_MODEL;
  if (!model && providerKey === 'openrouter') {
    model = env.INPUT_OPENROUTER_MODEL || env.OPENROUTER_MODEL;
  }
  if (!model) {
    model = providerMeta.defaultModel;
  }

  // Base URL resolution
  let apiBaseUrl = overrides.apiBaseUrl || env.INPUT_AI_BASE_URL || env.AI_BASE_URL;
  if (!apiBaseUrl && providerKey === 'openrouter') {
    apiBaseUrl = env.INPUT_OPENROUTER_API_BASE_URL || env.OPENROUTER_API_BASE_URL;
  }
  if (!apiBaseUrl) {
    apiBaseUrl = providerMeta.defaultBaseUrl;
  }

  // Context retrieval
  const enableContext = parseBoolean(
    overrides.enableContextRetrieval !== undefined
      ? overrides.enableContextRetrieval
      : (env.INPUT_ENABLE_CONTEXT_RETRIEVAL || env.ENABLE_CONTEXT_RETRIEVAL || 'true'),
    true
  );

  const maxContextFiles = positiveNumber(
    overrides.maxContextFiles || env.INPUT_MAX_CONTEXT_FILES || env.MAX_CONTEXT_FILES,
    DEFAULT_MAX_CONTEXT_FILES
  );
  const maxContextBytes = positiveNumber(
    overrides.maxContextBytes || env.INPUT_MAX_CONTEXT_BYTES || env.MAX_CONTEXT_BYTES,
    DEFAULT_MAX_CONTEXT_BYTES
  );
  const maxOutputTokens = positiveNumber(
    overrides.maxOutputTokens || env.INPUT_MAX_OUTPUT_TOKENS || env.MAX_OUTPUT_TOKENS,
    DEFAULT_MAX_OUTPUT_TOKENS
  );
  const maxOutputTokensLimit = positiveNumber(
    providerMeta.maxOutputTokensLimit,
    DEFAULT_MAX_OUTPUT_TOKENS
  );

  const factCheck = parseBoolean(
    overrides.factCheck !== undefined ? overrides.factCheck : (env.INPUT_FACT_CHECK || env.FACT_CHECK || 'true'),
    true
  );

  // Pages publication is opt-in and only prepares a directory. A URL is never
  // inferred; it must be supplied explicitly after a real deployment.
  const publishPages = parseBoolean(
    overrides.publishPages !== undefined
      ? overrides.publishPages
      : (env.INPUT_PUBLISH_PAGES || env.PUBLISH_PAGES || 'false'),
    false
  );

  return {
    provider: providerKey,
    providerMeta,
    apiKey,
    model,
    apiBaseUrl,
    enableContext,
    maxContextFiles: Math.max(1, Math.floor(maxContextFiles)),
    maxContextBytes: Math.max(512, Math.floor(maxContextBytes)),
    maxOutputTokens: Math.max(256, Math.min(Math.floor(maxOutputTokens), Math.floor(maxOutputTokensLimit))),
    factCheck,
    publishPages,
    pagesOutputDir: overrides.pagesOutputDir || env.PAGES_OUTPUT_DIR || 'pages-dist',
    pagesDeploymentUrl: overrides.pagesDeploymentUrl || env.PAGES_DEPLOYMENT_URL || ''
  };
}

/** What the provider reported, else a list-price estimate, else null. */
function resolveCost({ providerMeta, model, usage, nativeCost }) {
  if (nativeCost !== null && nativeCost !== undefined) return { usd: Number(nativeCost), estimated: false };
  const rates = providerMeta.pricing && providerMeta.pricing[model];
  if (!rates || !usage.total_tokens) return null;
  return { usd: (usage.prompt_tokens * rates[0] + usage.completion_tokens * rates[1]) / 1e6, estimated: true };
}

module.exports = {
  PROVIDERS,
  DEFAULT_PROVIDER,
  DEFAULT_LANGUAGE,
  DEFAULT_MAX_CONTEXT_FILES,
  DEFAULT_MAX_CONTEXT_BYTES,
  DEFAULT_MAX_OUTPUT_TOKENS,
  normalizeProviderName,
  resolveConfig,
  resolveCost
};
