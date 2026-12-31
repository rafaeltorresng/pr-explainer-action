const FETCH_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 2000;
const MAX_RETRY_AFTER_MS = 60000;
// Providers often say "in 1 second" while a request of ours is still running.
const RATE_LIMIT_DELAY_MS = 10000;

// Some models reject these. The request still works without them.
const OPTIONAL_FIELDS = ['temperature', 'response_format', 'max_completion_tokens', 'max_tokens'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sanitizeLogMessage(message) {
  return String(message)
    .replace(/Bearer\s+[A-Za-z0-9_\-.]{10,}/gi, 'Bearer [REDACTED]')
    .replace(/(x-api-key[:=]\s*)[A-Za-z0-9_\-.]{10,}/gi, '$1[REDACTED]')
    .replace(/(api[_-]?key[:=]\s*)[A-Za-z0-9_\-.]{10,}/gi, '$1[REDACTED]')
    .replace(/\b(sk|rc|xai|AIza)[-_A-Za-z0-9]{16,}/g, '[REDACTED]');
}

/** Bad request, bad key, no access, no such model: trying again changes nothing. */
function isPermanentError(status) {
  return status >= 400 && status < 429 && status !== 408;
}

function parseRetryAfter(response) {
  const header = response.headers.get('retry-after');
  if (!header) return null;
  const seconds = Number(header);
  const ms = Number.isNaN(seconds) ? Date.parse(header) - Date.now() : seconds * 1000;
  return ms > 0 ? Math.min(ms, MAX_RETRY_AFTER_MS) : null;
}

function calculateDelay(attempt, retryAfterMs) {
  if (retryAfterMs > 0) return retryAfterMs;
  return RETRY_BASE_DELAY_MS * 2 ** (attempt - 2) + Math.floor(Math.random() * 500);
}

/** The timeout covers the body too, not only the headers. */
async function fetchText(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    return { status: response.status, ok: response.ok, headers: response.headers, text: await response.text() };
  } catch (error) {
    if (error.name === 'AbortError') throw new Error(`Request timed out after ${timeoutMs / 1000}s.`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function postJson({ label, url, headers, payload, required = [], read, timeoutMs, maxRetries }) {
  const body = { ...payload };
  let lastError;
  let retryAfterMs = null;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    if (attempt > 1) {
      const delay = calculateDelay(attempt, retryAfterMs);
      retryAfterMs = null;
      console.warn(`[${label}] Attempt ${attempt}/${maxRetries + 1} after ${delay}ms...`);
      await sleep(delay);
    }

    try {
      const send = () => fetchText(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body)
      }, timeoutMs);

      let response = await send();
      for (let fix = repairRequest(response, body, required); fix; fix = repairRequest(response, body, required)) {
        console.warn(`[${label}] ${fix}`);
        response = await send();
      }

      if (!response.ok) {
        const error = new Error(`${label} API error: status ${response.status} - ${sanitizeLogMessage(response.text.slice(0, 300))}`);
        error.status = response.status;
        retryAfterMs = parseRetryAfter(response);
        if (response.status === 429) retryAfterMs = Math.max(retryAfterMs || 0, RATE_LIMIT_DELAY_MS * attempt);
        throw error;
      }

      let data;
      try {
        data = JSON.parse(response.text);
      } catch {
        throw new Error(`${label} returned a non-JSON response: ${sanitizeLogMessage(response.text.slice(0, 200))}`);
      }
      return { ...read(data), attempt };
    } catch (error) {
      lastError = error;
      console.warn(`[${label}] Attempt ${attempt} failed: ${sanitizeLogMessage(error.message)}`);
      if (error.permanent || isPermanentError(error.status)) break;
    }
  }

  throw lastError;
}

/**
 * Adjusts the request when a 400 says which setting the model refuses: a token
 * limit comes down to the one the message names, anything optional is dropped.
 * Returns what was changed, or null when there is nothing left to adjust.
 */
function repairRequest(response, body, required) {
  if (response.status !== 400) return null;

  const limitField = ['max_completion_tokens', 'max_tokens'].find((field) => field in body);
  if (limitField && /max_(?:completion_|output_)?tokens/.test(response.text)) {
    const limit = Math.max(0, ...(response.text.match(/\d+/g) || []).map(Number).filter((number) => number >= 1024 && number < body[limitField]));
    if (limit > 0) {
      body[limitField] = limit;
      return `The model allows ${limit} output tokens. Using that limit.`;
    }
  }

  const field = OPTIONAL_FIELDS.find((name) => name in body && !required.includes(name) && new RegExp(`\\b${name}\\b`).test(response.text));
  if (!field) return null;
  delete body[field];
  return `The model does not accept "${field}". Sending the request without it.`;
}

async function callChatCompletions({
  provider,
  providerMeta = {},
  apiBaseUrl,
  apiKey,
  model,
  systemInstruction,
  userPrompt,
  timeoutMs = FETCH_TIMEOUT_MS,
  maxRetries = MAX_RETRIES,
  maxOutputTokens = null
}) {
  const headers = { Authorization: `Bearer ${apiKey}` };
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/rafaeltorresng/pr-explainer-action';
    headers['X-Title'] = 'PR Explainer';
  }

  const payload = {
    model,
    messages: [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: userPrompt }
    ],
    response_format: { type: 'json_object' }
  };
  if (providerMeta.temperature !== null) payload.temperature = providerMeta.temperature ?? 0.1;
  if (Number(maxOutputTokens) > 0) {
    payload[providerMeta.outputLimitField || 'max_tokens'] = Math.floor(Number(maxOutputTokens));
  }

  return postJson({
    label: provider,
    url: `${apiBaseUrl.replace(/\/+$/, '')}/chat/completions`,
    headers,
    payload,
    timeoutMs,
    maxRetries,
    read(data) {
      const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
      if (!choice || !choice.message) throw new Error(`${provider} returned a response without choices or message.`);
      const usage = data.usage || {};
      return {
        rawContent: choice.message.content || '',
        usage: {
          prompt_tokens: Number(usage.prompt_tokens) || 0,
          completion_tokens: Number(usage.completion_tokens) || 0,
          total_tokens: Number(usage.total_tokens) || 0
        },
        nativeCost: typeof usage.cost === 'number' ? usage.cost : null,
        finishReason: choice.finish_reason || 'stop'
      };
    }
  });
}

async function callAnthropicMessages({
  apiBaseUrl,
  apiKey,
  model,
  systemInstruction,
  userPrompt,
  timeoutMs = FETCH_TIMEOUT_MS,
  maxRetries = MAX_RETRIES,
  maxOutputTokens = 16384
}) {
  return postJson({
    label: 'anthropic',
    url: `${apiBaseUrl.replace(/\/+$/, '')}/messages`,
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    // No sampling fields: current Claude models reject them.
    payload: {
      model,
      system: systemInstruction,
      messages: [{ role: 'user', content: userPrompt }],
      max_tokens: Math.max(1, Math.floor(Number(maxOutputTokens) || 16384))
    },
    required: ['max_tokens'],
    timeoutMs,
    maxRetries,
    read(data) {
      if (data && data.stop_reason === 'refusal') {
        const error = new Error('Anthropic declined to answer this request (stop_reason: refusal).');
        error.permanent = true;
        throw error;
      }
      const blocks = data && Array.isArray(data.content) ? data.content : [];
      const rawContent = blocks.filter((block) => block.type === 'text').map((block) => block.text).join('');
      const usage = (data && data.usage) || {};
      const input = Number(usage.input_tokens) || 0;
      const output = Number(usage.output_tokens) || 0;
      const truncated = data && data.stop_reason === 'max_tokens';
      if (!rawContent && !truncated) throw new Error('Anthropic returned no text.');
      return {
        rawContent,
        usage: { prompt_tokens: input, completion_tokens: output, total_tokens: input + output },
        nativeCost: null,
        finishReason: truncated ? 'length' : (data.stop_reason || 'stop')
      };
    }
  });
}

function callProvider(request) {
  return request.providerMeta && request.providerMeta.apiType === 'anthropic_messages'
    ? callAnthropicMessages(request)
    : callChatCompletions(request);
}

module.exports = {
  FETCH_TIMEOUT_MS,
  MAX_RETRIES,
  callProvider,
  callChatCompletions,
  callAnthropicMessages,
  sanitizeLogMessage,
  isPermanentError,
  parseRetryAfter,
  calculateDelay
};
