/**
 * Focus Lens — API Client (v2 — Faster, Smarter Rate Limiting)
 * Wikipedia + Semantic Scholar with short cache, NO blocking retries
 */

const CACHE_KEY_PREFIX = 'focuslens_cache_';
const CACHE_TTL = {
  wikipedia: 2 * 60 * 60 * 1000, // 2 hours (reduced from 24h for freshness)
  semanticScholar: 4 * 60 * 60 * 1000, // 4 hours (reduced from 12h)
};

const USER_AGENT = 'FocusLensExtension/1.0 (Chrome Extension; Contact: focuslens@extension.dev)';

// ─── Cache Layer ────────────────────────────────────────────

async function getCached(key) {
  return new Promise(resolve => {
    const cacheKey = CACHE_KEY_PREFIX + key;
    chrome.storage.local.get([cacheKey], result => {
      const cached = result[cacheKey];
      if (cached && Date.now() - cached.timestamp < cached.ttl) {
        resolve(cached.data);
      } else {
        resolve(null);
      }
    });
  });
}

async function setCache(key, data, ttl) {
  return new Promise(resolve => {
    const cacheKey = CACHE_KEY_PREFIX + key;
    chrome.storage.local.set({ [cacheKey]: { data, timestamp: Date.now(), ttl } }, resolve);
  });
}

// ─── Rate Limit — Non-blocking ──────────────────────────────

let rateLimitUntil = {
  wikipedia: 0,
  semanticScholar: 0
};

/**
 * Fetch with 1 retry max — don't block for minutes on rate limits
 */
async function fetchSafe(url, options = {}, service = 'wikipedia') {
  // If currently rate-limited, skip immediately
  if (Date.now() < rateLimitUntil[service]) {
    return null;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000); // 5s timeout

    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        ...options.headers,
        'Api-User-Agent': USER_AGENT,
      }
    });
    clearTimeout(timeout);

    if (response.status === 429) {
      const retryAfter = parseInt(response.headers.get('Retry-After') || '30', 10);
      rateLimitUntil[service] = Date.now() + (retryAfter * 1000);
      // Broadcast but DON'T retry — return null and let caller handle gracefully
      try {
        chrome.runtime.sendMessage({
          type: 'RATE_LIMITED',
          service,
          retryAfterMs: retryAfter * 1000
        });
      } catch (e) { }
      return null;
    }

    if (!response.ok) return null;
    return response;
  } catch (error) {
    if (error.name === 'AbortError') {
      console.warn(`Request to ${service} timed out`);
    }
    return null;
  }
}

// ─── Simple sequential delay for Semantic Scholar ───────────

let lastSSRequest = 0;

async function delayedFetch(url, options, service) {
  const now = Date.now();
  const elapsed = now - lastSSRequest;
  if (elapsed < 800) { // 800ms gap between Semantic Scholar requests
    await new Promise(r => setTimeout(r, 800 - elapsed));
  }
  lastSSRequest = Date.now();
  return fetchSafe(url, options, service);
}

// ─── Wikipedia API ──────────────────────────────────────────

async function getWikipediaDefinition(term) {
  const cacheKey = `wiki_def_${term.toLowerCase().replace(/\s+/g, '_')}`;
  const cached = await getCached(cacheKey);
  if (cached) return cached;

  try {
    const encoded = encodeURIComponent(term);
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`;
    const response = await fetchSafe(url, {}, 'wikipedia');
    if (!response) return null;

    const data = await response.json();

    if (data.type === 'standard' || data.type === 'disambiguation') {
      const result = {
        title: data.title,
        extract: data.extract || '',
        extractShort: data.extract
          ? data.extract.split('. ').slice(0, 2).join('. ') + '.'
          : '',
        url: data.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encoded}`,
        thumbnail: data.thumbnail?.source || null
      };
      await setCache(cacheKey, result, CACHE_TTL.wikipedia);
      return result;
    }
    return null;
  } catch (error) {
    console.warn(`Wikipedia lookup failed for "${term}":`, error);
    return null;
  }
}

/**
 * Search Wikipedia for counterarguments — use page title for better results
 */
async function getCounterarguments(topic) {
  const cacheKey = `wiki_counter_${topic.toLowerCase().replace(/\s+/g, '_')}`;
  const cached = await getCached(cacheKey);
  if (cached) return cached;

  // More targeted search queries
  const searchQueries = [
    `Criticism of ${topic}`,
    `${topic} controversy`,
  ];

  const counterarguments = [];

  for (const query of searchQueries) {
    try {
      const encoded = encodeURIComponent(query);
      const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encoded}&srnamespace=0&srlimit=3&format=json&origin=*`;
      const response = await fetchSafe(url, {}, 'wikipedia');
      if (!response) continue;

      const data = await response.json();

      if (data.query?.search) {
        for (const result of data.query.search) {
          const snippet = result.snippet
            .replace(/<[^>]*>/g, '')
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>');

          if (snippet.length > 30) {
            counterarguments.push({
              title: result.title,
              snippet,
              url: `https://en.wikipedia.org/wiki/${encodeURIComponent(result.title)}`,
              source: 'Wikipedia'
            });
          }
        }
      }
    } catch (error) {
      console.warn(`Counter-argument search failed for "${query}":`, error);
    }
  }

  const unique = [];
  const seen = new Set();
  for (const item of counterarguments) {
    if (!seen.has(item.title)) {
      seen.add(item.title);
      unique.push(item);
    }
  }

  const result = unique.slice(0, 4);
  await setCache(cacheKey, result, CACHE_TTL.wikipedia);
  return result;
}

// ─── Semantic Scholar API ───────────────────────────────────

async function getRelatedPapers(query, limit = 5) {
  const cacheKey = `ss_papers_${query.toLowerCase().replace(/\s+/g, '_').slice(0, 50)}`;
  const cached = await getCached(cacheKey);
  if (cached) return cached;

  try {
    const encoded = encodeURIComponent(query);
    const fields = 'title,authors,year,url,abstract,citationCount,externalIds';
    const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encoded}&limit=${limit}&fields=${fields}`;

    const response = await delayedFetch(url, {}, 'semanticScholar');
    if (!response) return [];

    const data = await response.json();

    if (data.data) {
      const papers = data.data.map(paper => ({
        title: paper.title,
        authors: (paper.authors || []).map(a => a.name).slice(0, 3).join(', '),
        year: paper.year,
        url: paper.url || (paper.externalIds?.DOI
          ? `https://doi.org/${paper.externalIds.DOI}`
          : `https://www.semanticscholar.org/paper/${paper.paperId}`),
        abstract: paper.abstract
          ? paper.abstract.slice(0, 200) + (paper.abstract.length > 200 ? '...' : '')
          : null,
        citationCount: paper.citationCount || 0
      }));

      await setCache(cacheKey, papers, CACHE_TTL.semanticScholar);
      return papers;
    }
    return [];
  } catch (error) {
    console.warn('Semantic Scholar search failed:', error);
    return [];
  }
}

if (typeof globalThis !== 'undefined') {
  globalThis.API = {
    getWikipediaDefinition,
    getCounterarguments,
    getRelatedPapers
  };
}
