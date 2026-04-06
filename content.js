/**
 * Focus Lens — Content Script (v2 — Performance Overhaul)
 * Fast extraction, tab-switch detection, viewport-aware updates
 */

(function () {
  'use strict';

  if (window.__focusLensInjected) {
    // Already injected — but force re-analysis if asked
    window.__focusLensForceAnalyze = true;
    return;
  }
  window.__focusLensInjected = true;

  let lastSentUrl = '';
  let scrollUpdateTimer = null;
  let mutationTimer = null;

  // ─── Extract text from visible viewport + main content ──

  function extractPageText() {
    const selectors = [
      'article', 'main', '[role="main"]',
      '.post-content', '.article-body', '.entry-content',
      '.content', '#content', '#main-content',
      // Site-specific selectors
      '[class*="hero"]', '[class*="plot"]', '[class*="storyline"]',
      '[class*="description"]', '[class*="synopsis"]', '[class*="summary"]',
      '[class*="review"]', '[class*="overview"]'
    ];

    let contentEl = null;
    for (const sel of selectors) {
      contentEl = document.querySelector(sel);
      if (contentEl && contentEl.textContent.trim().length > 100) break;
      contentEl = null;
    }
    if (!contentEl) contentEl = document.body;

    const clone = contentEl.cloneNode(true);
    const noiseSelectors = [
      'script', 'style', 'noscript', 'nav', 'header', 'footer',
      '.sidebar', '.advertisement', '.ad', '.ads', '[class*="advert"]',
      '.social-share', '.cookie-banner', '.popup', '.modal',
      'iframe', '.nav', '.menu', '.toolbar', '.breadcrumb',
      '#comments', '.comments', '.comment-section',
      '.related-posts', '.recommended', '[class*="footer"]',
      '[class*="cookie"]', '[class*="banner"]', '[class*="promo"]',
      '[class*="signup"]', '[class*="newsletter"]'
    ];
    for (const sel of noiseSelectors) {
      clone.querySelectorAll(sel).forEach(el => el.remove());
    }
    return clone.innerText || clone.textContent || '';
  }

  // ─── Extract structured data (JSON-LD, meta tags, OG) ───

  function extractStructuredData() {
    const data = { type: null, name: null, description: null, keywords: [], genre: null, rating: null };

    // JSON-LD (used by IMDB, recipe sites, news, etc.)
    document.querySelectorAll('script[type="application/ld+json"]').forEach(script => {
      try {
        const json = JSON.parse(script.textContent);
        const items = Array.isArray(json) ? json : [json];
        for (const item of items) {
          if (item['@type']) data.type = item['@type'];
          if (item.name) data.name = item.name;
          if (item.description) data.description = item.description;
          if (item.genre) {
            const g = Array.isArray(item.genre) ? item.genre : [item.genre];
            data.genre = g.join(', ');
            data.keywords.push(...g);
          }
          if (item.director?.name) data.keywords.push(item.director.name);
          if (item.actor) {
            const actors = Array.isArray(item.actor) ? item.actor : [item.actor];
            actors.slice(0, 5).forEach(a => { if (a.name) data.keywords.push(a.name); });
          }
          if (item.author?.name) data.keywords.push(item.author.name);
          if (item.aggregateRating?.ratingValue) data.rating = item.aggregateRating.ratingValue;
          if (item.keywords) {
            const kw = typeof item.keywords === 'string' ? item.keywords.split(',') : 
                        Array.isArray(item.keywords) ? item.keywords : [];
            data.keywords.push(...kw.map(k => k.trim()));
          }
        }
      } catch (e) { /* malformed JSON-LD */ }
    });

    // Meta tags
    const metaDesc = document.querySelector('meta[name="description"]')?.content;
    if (metaDesc && !data.description) data.description = metaDesc;

    const metaKw = document.querySelector('meta[name="keywords"]')?.content;
    if (metaKw) data.keywords.push(...metaKw.split(',').map(k => k.trim()));

    // Open Graph
    const ogTitle = document.querySelector('meta[property="og:title"]')?.content;
    if (ogTitle && !data.name) data.name = ogTitle;

    const ogDesc = document.querySelector('meta[property="og:description"]')?.content;
    if (ogDesc && !data.description) data.description = ogDesc;

    const ogType = document.querySelector('meta[property="og:type"]')?.content;
    if (ogType) data.type = data.type || ogType;

    // Deduplicate keywords
    data.keywords = [...new Set(data.keywords.filter(k => k && k.length > 1))];

    return data;
  }

  function extractHeadings() {
    const headings = [];
    document.querySelectorAll('h1, h2, h3').forEach(h => {
      const text = h.textContent.trim();
      if (text && text.length > 2 && text.length < 200) headings.push(text);
    });
    return headings.join(' ');
  }

  function analyzePageMetrics() {
    const body = document.body;
    const allLinks = body.querySelectorAll('a[href]');
    const domain = window.location.hostname;
    let internalLinks = 0, externalLinks = 0;

    allLinks.forEach(link => {
      try {
        const linkHost = new URL(link.href, window.location.origin).hostname;
        if (linkHost === domain || linkHost.endsWith('.' + domain)) internalLinks++;
        else externalLinks++;
      } catch (e) { }
    });

    const images = body.querySelectorAll('img').length;
    const videos = body.querySelectorAll('video, iframe[src*="youtube"], iframe[src*="vimeo"], iframe[src*="twitch"]').length;
    const hasInfiniteScroll =
      !!document.querySelector('[data-infinite-scroll], .infinite-scroll, .infinite-loader') ||
      !!document.querySelector('[class*="infinite"], [class*="load-more"]') ||
      body.scrollHeight > window.innerHeight * 5;
    const hasComments = !!(
      document.querySelector('#comments, .comments, .comment-section, [class*="comment"]') ||
      document.querySelector('#disqus_thread, .disqus, [id*="discourse"]')
    );
    const hasAutoplay = !!(
      document.querySelector('video[autoplay], audio[autoplay]') ||
      document.querySelector('[data-autoplay="true"]')
    );

    const text = extractPageText();
    const wordCount = text.split(/\s+/).filter(w => w.length > 0).length;

    return { wordCount, linkCount: allLinks.length, internalLinkCount: internalLinks,
      externalLinkCount: externalLinks, imageCount: images, videoCount: videos,
      hasInfiniteScroll, hasComments, hasAutoplay, domain,
      scriptCount: document.querySelectorAll('script').length };
  }

  function showToast(message, duration = 2500) {
    const existing = document.getElementById('focuslens-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.id = 'focuslens-toast';
    toast.textContent = message;
    Object.assign(toast.style, {
      position: 'fixed', bottom: '24px', right: '24px', padding: '12px 24px',
      background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)', color: '#fff',
      borderRadius: '12px', fontSize: '14px',
      fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
      fontWeight: '500', boxShadow: '0 8px 32px rgba(99, 102, 241, 0.4)',
      zIndex: '2147483647', opacity: '0', transform: 'translateY(20px)',
      transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
      backdropFilter: 'blur(10px)', border: '1px solid rgba(255, 255, 255, 0.15)'
    });
    document.body.appendChild(toast);
    requestAnimationFrame(() => { toast.style.opacity = '1'; toast.style.transform = 'translateY(0)'; });
    setTimeout(() => {
      toast.style.opacity = '0'; toast.style.transform = 'translateY(20px)';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  // ─── Main Analysis — ALWAYS re-sends on URL change ──────

  let lastAIUpdateScrollY = window.scrollY;
  let domChangeTimer = null;

  function analyzePage(force = false, autoTriggerAI = false) {
    const currentUrl = window.location.href;

    if (currentUrl.startsWith('chrome://') || currentUrl.startsWith('chrome-extension://') ||
        currentUrl.startsWith('about:') || currentUrl === 'about:blank') return;

    if (!force && currentUrl === lastSentUrl) return;
    lastSentUrl = currentUrl;

    const fullText = extractPageText();
    const viewportText = getViewportText();
    const headings = extractHeadings();
    const metrics = analyzePageMetrics();
    const structured = extractStructuredData();

    chrome.runtime.sendMessage({
      type: 'PAGE_ANALYZED',
      data: {
        url: currentUrl,
        title: document.title,
        text: viewportText.length > 50 ? viewportText : fullText, // Prefer viewport for keywords
        fullText: fullText, // Full text for AI context
        headings,
        metrics,
        structured,
        autoTriggerAI
      }
    }).catch(() => {});
  }

  // ─── Scroll-based dynamic updates ───

  function onScroll() {
    clearTimeout(scrollUpdateTimer);
    scrollUpdateTimer = setTimeout(() => {
      const scrollDiff = Math.abs(window.scrollY - lastAIUpdateScrollY);
      const shouldAutoTriggerAI = scrollDiff > window.innerHeight * 0.5;
      
      if (shouldAutoTriggerAI) {
        lastAIUpdateScrollY = window.scrollY;
      }
      // Re-analyze entirely based on new viewport position
      analyzePage(true, shouldAutoTriggerAI);
    }, 1000); // 1s Debounce
  }

  function getViewportText() {
    // Specifically target semantic elements likely to contain readable text
    const tags = document.querySelectorAll('p, h1, h2, h3, h4, li, blockquote, figure, article');
    const texts = [];
    const vh = window.innerHeight;
    
    // Look for text in the current viewport (+/- half screen for buffer)
    for (const el of tags) {
      const rect = el.getBoundingClientRect();
      // Expanded viewport bound to capture text cleanly
      if (rect.top >= -vh * 0.5 && rect.bottom <= vh * 1.5) {
        const t = (el.innerText || el.textContent || '').trim();
        if (t.length > 20) {
          texts.push(t);
        }
      }
    }
    // Deduplicate array content since nested elements might duplicate text
    return [...new Set(texts)].join('\n');
  }

  window.addEventListener('scroll', onScroll, { passive: true });

  // ─── Auto DOM Update Tracking ────────────────────────────
  
  const observer = new MutationObserver(() => {
    clearTimeout(domChangeTimer);
    domChangeTimer = setTimeout(() => {
      analyzePage(true, false);
    }, 2000); // Wait for DOM to settle
  });
  
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });

  // ─── Message Listener ───────────────────────────────────

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'SHOW_TOAST') {
      showToast(message.text, message.duration);
      sendResponse({ ok: true });
    }
    if (message.type === 'RE_ANALYZE') {
      lastSentUrl = '';
      analyzePage(true);
      sendResponse({ ok: true });
    }
    if (message.type === 'GET_SELECTION') {
      sendResponse({ selection: window.getSelection().toString() });
    }
    if (message.type === 'PING') {
      sendResponse({ ok: true, url: window.location.href });
    }
    return true;
  });

  // ─── Page Load + Navigation + Tab Focus Detection ───────

  // Analyze ASAP — don't wait 500ms
  function quickAnalyze() {
    if (document.body && document.body.textContent.trim().length > 50) {
      analyzePage(true);
    } else {
      setTimeout(() => analyzePage(true), 300);
    }
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    quickAnalyze();
  } else {
    document.addEventListener('DOMContentLoaded', quickAnalyze);
  }

  // SPA navigation detection
  let lastUrl = window.location.href;

  const urlObserver = new MutationObserver(() => {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      lastSentUrl = '';
      clearTimeout(mutationTimer);
      mutationTimer = setTimeout(() => analyzePage(true), 200);
    }
  });
  if (document.body) {
    urlObserver.observe(document.body, { childList: true, subtree: true });
  }

  // Popstate (back/forward)
  window.addEventListener('popstate', () => { lastSentUrl = ''; analyzePage(true); });

  // Hashchange
  window.addEventListener('hashchange', () => { lastSentUrl = ''; analyzePage(true); });

  // Tab visibility — re-analyze when tab becomes visible
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      // Force re-analyze when user switches back to this tab
      lastSentUrl = '';
      setTimeout(() => analyzePage(true), 100);
    }
  });

})();
