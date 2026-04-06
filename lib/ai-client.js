/**
 * Focus Lens — AI Client (v2 — Full Content, Dynamic Rate Limits)
 * Sends full page content + URL for richer analysis
 * Rate limits detected from API response headers, not hardcoded
 */

const AI_CONFIG_KEY = 'focuslens_ai_config';
const AI_USAGE_KEY = 'focuslens_ai_usage';
const AI_CACHE_KEY_PREFIX = 'focuslens_ai_cache_';
const AI_CACHE_TTL = 2 * 60 * 60 * 1000; // 2 hours (reduced for freshness)
const AI_LIMITS_KEY = 'focuslens_ai_limits'; // Stores learned rate limits

const PROVIDERS = {
  gemini: {
    name: 'Google Gemini',
    model: 'gemini-2.0-flash-lite',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-lite:generateContent',
    keyPrefix: 'AIza',
    keyPlaceholder: 'AIza...',
    testEndpoint: (key) =>
      `https://generativelanguage.googleapis.com/v1beta/models?key=${key}`
  },
  nvidia: {
    name: 'NVIDIA NIM',
    model: 'meta/llama-3.1-8b-instruct',
    endpoint: 'https://integrate.api.nvidia.com/v1/chat/completions',
    keyPrefix: 'nvapi-',
    keyPlaceholder: 'nvapi-...',
    testEndpoint: () =>
      'https://integrate.api.nvidia.com/v1/models'
  }
};

// Default limits — will be updated dynamically from API responses
const DEFAULT_LIMITS = {
  gemini: { rpmLimit: 30, dailyLimit: 1500 },
  nvidia: { rpmLimit: 5, dailyLimit: 100 }
};

// ─── Config Management ──────────────────────────────────────

async function getAIConfig() {
  return new Promise(resolve => {
    chrome.storage.local.get([AI_CONFIG_KEY], result => {
      resolve(result[AI_CONFIG_KEY] || { provider: null, apiKey: null, enabled: false });
    });
  });
}

async function saveAIConfig(config) {
  return new Promise(resolve => {
    chrome.storage.local.set({ [AI_CONFIG_KEY]: config }, resolve);
  });
}

async function deleteAIConfig() {
  return new Promise(resolve => {
    chrome.storage.local.remove([AI_CONFIG_KEY, AI_LIMITS_KEY], resolve);
  });
}

// ─── Dynamic Rate Limit Learning ────────────────────────────

async function getLearnedLimits(provider) {
  return new Promise(resolve => {
    chrome.storage.local.get([AI_LIMITS_KEY], result => {
      const limits = result[AI_LIMITS_KEY] || {};
      const providerLimits = limits[provider] || DEFAULT_LIMITS[provider] || { rpmLimit: 10, dailyLimit: 500 };
      resolve(providerLimits);
    });
  });
}

async function updateLearnedLimits(provider, headers) {
  // Parse rate limit headers from the API response
  const newLimits = {};

  // Gemini uses: x-ratelimit-limit-requests, x-ratelimit-remaining-requests
  // NVIDIA uses: x-ratelimit-limit-requests, x-ratelimit-remaining-requests
  // OpenAI-style: x-ratelimit-limit-requests, x-ratelimit-limit-tokens
  const limitReqs = headers.get('x-ratelimit-limit-requests');
  const remainReqs = headers.get('x-ratelimit-remaining-requests');
  const limitRPM = headers.get('x-ratelimit-limit-rpm');
  const limitDaily = headers.get('x-ratelimit-limit-daily') ||
                     headers.get('x-ratelimit-limit-requests-per-day');
  const retryAfter = headers.get('retry-after');
  const resetRequests = headers.get('x-ratelimit-reset-requests');

  if (limitReqs) newLimits.rpmLimit = parseInt(limitReqs, 10);
  if (limitRPM) newLimits.rpmLimit = parseInt(limitRPM, 10);
  if (limitDaily) newLimits.dailyLimit = parseInt(limitDaily, 10);

  // If we got meaningful data, save it
  if (Object.keys(newLimits).length > 0) {
    return new Promise(resolve => {
      chrome.storage.local.get([AI_LIMITS_KEY], result => {
        const limits = result[AI_LIMITS_KEY] || {};
        limits[provider] = { ...DEFAULT_LIMITS[provider], ...limits[provider], ...newLimits };
        chrome.storage.local.set({ [AI_LIMITS_KEY]: limits }, resolve);
      });
    });
  }

  // Also learn from 429 retry-after
  if (retryAfter) {
    return { retryAfterSec: parseInt(retryAfter, 10) || 60 };
  }
}

// ─── Usage Tracking ─────────────────────────────────────────

async function getUsage() {
  return new Promise(resolve => {
    chrome.storage.local.get([AI_USAGE_KEY], result => {
      const usage = result[AI_USAGE_KEY] || { requests: [], dailyCount: 0, lastReset: null };
      const today = new Date().toDateString();
      if (usage.lastReset !== today) {
        usage.requests = [];
        usage.dailyCount = 0;
        usage.lastReset = today;
      }
      const oneMinAgo = Date.now() - 60000;
      usage.requests = usage.requests.filter(ts => ts > oneMinAgo);
      resolve(usage);
    });
  });
}

async function trackRequest() {
  const usage = await getUsage();
  usage.requests.push(Date.now());
  usage.dailyCount += 1;
  return new Promise(resolve => {
    chrome.storage.local.set({ [AI_USAGE_KEY]: usage }, () => resolve(usage));
  });
}

async function getUsageDisplay() {
  const config = await getAIConfig();
  if (!config.enabled || !config.provider) return null;

  const usage = await getUsage();
  const limits = await getLearnedLimits(config.provider);
  const currentRPM = usage.requests.length;

  return {
    rpm: currentRPM,
    rpmLimit: limits.rpmLimit,
    daily: usage.dailyCount,
    dailyLimit: limits.dailyLimit,
    canMakeRequest: currentRPM < limits.rpmLimit && usage.dailyCount < limits.dailyLimit,
    warning: limits.dailyLimit && usage.dailyCount > limits.dailyLimit * 0.8
      ? `Approaching daily limit (${usage.dailyCount}/${limits.dailyLimit})`
      : null
  };
}

// ─── Cache ──────────────────────────────────────────────────

async function getAICached(urlHash) {
  return new Promise(resolve => {
    const key = AI_CACHE_KEY_PREFIX + urlHash;
    chrome.storage.local.get([key], result => {
      const cached = result[key];
      if (cached && Date.now() - cached.timestamp < AI_CACHE_TTL) {
        resolve(cached.data);
      } else {
        resolve(null);
      }
    });
  });
}

async function setAICache(urlHash, data) {
  return new Promise(resolve => {
    const key = AI_CACHE_KEY_PREFIX + urlHash;
    chrome.storage.local.set({ [key]: { data, timestamp: Date.now() } }, resolve);
  });
}

// ─── Test Connection ────────────────────────────────────────

async function testConnection(provider, apiKey) {
  try {
    const config = PROVIDERS[provider];
    if (!config) return { success: false, error: 'Unknown provider' };

    let response;
    if (provider === 'gemini') {
      response = await fetch(config.testEndpoint(apiKey));
    } else {
      response = await fetch(config.testEndpoint(), {
        headers: { 'Authorization': `Bearer ${apiKey}` }
      });
    }

    // Learn rate limits from test response
    if (response.headers) {
      await updateLearnedLimits(provider, response.headers);
    }

    if (response.ok) {
      return { success: true, message: `Connected to ${config.name} ✓` };
    } else if (response.status === 401 || response.status === 403) {
      return { success: false, error: 'Invalid API key' };
    } else {
      return { success: false, error: `HTTP ${response.status}: ${response.statusText}` };
    }
  } catch (error) {
    return { success: false, error: error.message };
  }
}

// ─── AI API Calls ───────────────────────────────────────────

/**
 * Prepare full page content for AI — send as much as the model allows.
 * Gemini Flash Lite: ~1M token context window → we can send a LOT
 * NVIDIA Llama 3.1 8B: ~128K context → still plenty
 * Increased max limit to 150,000 chars to prevent truncation of middle sections
 */
function prepareContent(text, pageUrl, maxChars = 150000) {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();

  // For shorter pages, send everything
  if (clean.length <= maxChars) {
    return `URL: ${pageUrl}\n\nFull page content:\n${clean}`;
  }

  // For longer pages: send intro (60%), structured middle (25%), end (15%)
  const introLen = Math.floor(maxChars * 0.6);
  const midLen = Math.floor(maxChars * 0.25);
  const endLen = Math.floor(maxChars * 0.15);

  const intro = clean.slice(0, introLen);
  const midStart = Math.floor(clean.length * 0.35);
  const mid = clean.slice(midStart, midStart + midLen);
  const end = clean.slice(-endLen);

  return `URL: ${pageUrl}\n\nPage content (${clean.length} characters total, key sections shown):\n\n${intro}\n\n[...middle section...]\n\n${mid}\n\n[...end section...]\n\n${end}`;
}

const SUMMARY_PROMPT = `You are an expert analyst researching a requested webpage to provide deep, contextual understanding that goes far beyond a basic summary. Your goal is to offer additional notes, expert commentary, and critical context to help the reader truly grasp the implications of the content.

Provide:
1. Expert Insights (2-3 sentences max): Do not just summarize. Explain what a reader should be thinking about, what the general public consensus is, and the underlying implications of the content.
2. 3-4 Interesting Facts from the content that the reader might otherwise miss.
3. Any Controversies, unaddressed questions, or Counter-Arguments related to this topic.
4. Top 2-3 Recent News or Related Links to explore further.
5. The overall sentiment (Positive/Negative/Neutral/Mixed) with confidence %.

Format your response EXACTLY like this (keep the labels):
SUMMARY: [expert insights and implications]
FACTS:
- [fact 1]
- [fact 2]
COUNTER: [counter arguments/controversies or "None"]
LINKS:
- [news/link 1]
- [news/link 2]
SENTIMENT: [sentiment] ([percentage]%)

Page to analyze:
`;

/**
 * Get AI summary, sentiment, and recent context for page content
 * Sends full page content + URL for maximum context
 */
async function getAISummary(text, pageUrl) {
  const config = await getAIConfig();
  if (!config.enabled || !config.apiKey || !config.provider) {
    return { error: 'AI not configured', needsSetup: true };
  }

  // Check cache — use URL as key
  const urlHash = hashString(pageUrl);
  const cached = await getAICached(urlHash);
  if (cached) return { ...cached, fromCache: true };

  // Check usage limits
  const usageInfo = await getUsageDisplay();
  if (usageInfo && !usageInfo.canMakeRequest) {
    const limits = await getLearnedLimits(config.provider);
    return {
      error: 'Rate limit reached',
      usage: usageInfo,
      retryAfter: usageInfo.rpm >= limits.rpmLimit ? 60 : null
    };
  }

  // Prepare FULL content with URL
  const fullContent = prepareContent(text, pageUrl);
  const prompt = SUMMARY_PROMPT + fullContent;

  try {
    let responseText;
    let responseHeaders = null;

    if (config.provider === 'gemini') {
      const result = await callGemini(config.apiKey, prompt);
      responseText = result.text;
      responseHeaders = result.headers;
    } else if (config.provider === 'nvidia') {
      const result = await callNvidia(config.apiKey, prompt);
      responseText = result.text;
      responseHeaders = result.headers;
    }

    // Learn rate limits from response headers
    if (responseHeaders) {
      await updateLearnedLimits(config.provider, responseHeaders);
    }

    // Track usage
    const usage = await trackRequest();
    const limits = await getLearnedLimits(config.provider);

    // Parse response
    const parsed = parseAIResponse(responseText);
    parsed.usage = {
      rpm: usage.requests.length,
      rpmLimit: limits.rpmLimit,
      daily: usage.dailyCount,
      dailyLimit: limits.dailyLimit
    };

    // Cache result
    await setAICache(urlHash, parsed);
    return parsed;
  } catch (error) {
    if (error.status === 429 || error.message?.includes('429') || error.message?.includes('quota') || error.message?.includes('rate')) {
      const retryAfter = error.retryAfterSec || 60;
      return {
        error: `Rate limited — try again in ${retryAfter}s`,
        retryAfter,
        usage: await getUsageDisplay()
      };
    }
    return { error: error.message };
  }
}

async function callGemini(apiKey, prompt) {
  const response = await fetch(
    `${PROVIDERS.gemini.endpoint}?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 1000,
          topP: 0.9
        }
      })
    }
  );

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    const error = new Error(err.error?.message || `Gemini API error: ${response.status}`);
    error.status = response.status;
    if (response.status === 429) {
      error.retryAfterSec = parseInt(response.headers.get('retry-after') || '60', 10);
    }
    throw error;
  }

  const data = await response.json();
  return {
    text: data.candidates?.[0]?.content?.parts?.[0]?.text || '',
    headers: response.headers
  };
}

async function callNvidia(apiKey, prompt) {
  const response = await fetch(PROVIDERS.nvidia.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: PROVIDERS.nvidia.model,
      messages: [
        { role: 'system', content: 'You are a thorough research assistant analyzing web content. Provide detailed, specific analysis with recent context when possible.' },
        { role: 'user', content: prompt }
      ],
      temperature: 0.4,
      max_tokens: 1000,
      top_p: 0.9
    })
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    const error = new Error(err.error?.message || `NVIDIA API error: ${response.status}`);
    error.status = response.status;
    if (response.status === 429) {
      error.retryAfterSec = parseInt(response.headers.get('retry-after') || '60', 10);
    }
    throw error;
  }

  const data = await response.json();
  return {
    text: data.choices?.[0]?.message?.content || '',
    headers: response.headers
  };
}

function parseAIResponse(text) {
  const result = {
    summary: '',
    sentiment: 'Neutral',
    sentimentScore: 50,
    facts: [],
    counter: '',
    links: [],
    raw: text
  };

  try {
    // Parse SUMMARY
    const summaryMatch = text.match(/SUMMARY:\s*(.+?)(?=\nFACTS:)/s);
    if (summaryMatch) result.summary = summaryMatch[1].trim();

    // Parse FACTS
    const factsMatch = text.match(/FACTS:\s*([\s\S]+?)(?=\nCOUNTER:)/);
    if (factsMatch) {
      result.facts = factsMatch[1]
        .split('\n')
        .map(l => l.replace(/^[-•*]\s*/, '').trim())
        .filter(l => l.length > 0);
    }

    // Parse COUNTER
    const counterMatch = text.match(/COUNTER:\s*(.+?)(?=\nLINKS:)/s);
    if (counterMatch) result.counter = counterMatch[1].trim();

    // Parse LINKS
    const linksMatch = text.match(/LINKS:\s*([\s\S]+?)(?=\n(?:SENTIMENT):)/);
    if (linksMatch) {
      result.links = linksMatch[1]
        .split('\n')
        .map(l => l.replace(/^[-•*]\s*/, '').trim())
        .filter(l => l.length > 0);
    }

    // Parse SENTIMENT
    const sentimentMatch = text.match(/SENTIMENT:\s*(\w+)[\s:]*\(?(\d+)%?\)?/);
    if (sentimentMatch) {
      result.sentiment = sentimentMatch[1];
      result.sentimentScore = parseInt(sentimentMatch[2], 10);
    }

    // Fallback
    if (!result.summary && text) {
      result.summary = text.slice(0, 500);
    }
  } catch (e) {
    result.summary = text.slice(0, 500);
  }

  // Sentiment emoji
  const s = result.sentiment.toLowerCase();
  result.sentimentEmoji = s.includes('positive') ? '🟢'
    : s.includes('negative') ? '🔴'
    : s.includes('mixed') ? '🟡'
    : '⚪';

  return result;
}

function hashString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return 'h' + Math.abs(hash).toString(36);
}

const SNIPPET_PROMPT = `You are an expert research assistant analyzing an isolated, highlighted snippet of text from a webpage. Your job is to act as a subject matter expert and explain the deeper context behind this snippet to the user.

Provide:
1. Expert Context Check (2-3 sentences max): Do not just rephrase the snippet. Explain why this snippet matters, answer what the user might be actively wondering about it, and explain any underlying meaning or public perception.
2. 3 Interesting Facts deeply related to the ideas or entities in this snippet.
3. Any Controversies or unaddressed arguments related to this specific snippet.
4. Top 2 Recent News or Related Links to expand on this snippet.
5. The overall sentiment of the snippet (Positive/Negative/Neutral/Mixed) with confidence %.

Format your response EXACTLY like this (keep the labels):
SUMMARY: [expert explanation and context]
FACTS:
- [fact 1]
- [fact 2]
- [fact 3]
COUNTER: [controversies or "None"]
LINKS:
- [news/link 1]
- [news/link 2]
SENTIMENT: [sentiment] ([percentage]%)

Snippet to analyze:
`;

async function getSnippetAnalysis(snippet, pageUrl) {
  const config = await getAIConfig();
  if (!config.enabled || !config.apiKey || !config.provider) {
    return { error: 'AI not configured', needsSetup: true };
  }
  
  const prompt = SNIPPET_PROMPT + `"${snippet}"\n\nSource URL: ${pageUrl}`;
  
  try {
    let responseText;
    if (config.provider === 'gemini') {
      const result = await callGemini(config.apiKey, prompt);
      responseText = result.text;
    } else if (config.provider === 'nvidia') {
      const result = await callNvidia(config.apiKey, prompt);
      responseText = result.text;
    }
    
    return parseAIResponse(responseText);
  } catch (error) {
    return { error: error.message };
  }
}

if (typeof globalThis !== 'undefined') {
  globalThis.AIClient = {
    getAIConfig, saveAIConfig, deleteAIConfig,
    testConnection, getAISummary, getSnippetAnalysis, getUsageDisplay,
    PROVIDERS
  };
}
