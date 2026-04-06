/**
 * Focus Lens — Background Service Worker (v2 — Progressive Loading)
 * Streams results as they arrive, proper tab switch handling
 */

importScripts('lib/tfidf.js', 'lib/rabbithole.js', 'lib/api.js', 'lib/ai-client.js', 'lib/journal.js');

// ─── State ──────────────────────────────────────────────────

let currentPageData = null;
let analysisResults = null;
let isAnalyzing = false;
let currentAnalysisId = 0;  // Incremented on each new analysis to cancel stale ones
let lastAnalyzedUrl = '';

// ─── Context Menu Setup ─────────────────────────────────────

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'focuslens-save-clip',
    title: '📌 Save to Focus Lens Journal',
    contexts: ['selection']
  });
  chrome.contextMenus.create({
    id: 'focuslens-ai-research',
    title: '🔍 Analyze with Focus Lens AI',
    contexts: ['selection']
  });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
});

// ─── Context Menu Handler ───────────────────────────────────

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'focuslens-save-clip' && info.selectionText) {
    try {
      let autoTags = [];
      if (analysisResults?.keywords) {
        autoTags = analysisResults.keywords
          .slice(0, 3)
          .map(k => k.term.toLowerCase().replace(/\s+/g, '-'));
      }
      const clip = await Journal.addClip({
        text: info.selectionText,
        url: info.pageUrl || tab.url,
        pageTitle: tab.title || 'Untitled',
        autoTags,
        customTags: []
      });
      try { await chrome.tabs.sendMessage(tab.id, { type: 'SHOW_TOAST', text: '📌 Clip saved to Focus Lens Journal!' }); } catch (e) { }
      try { chrome.runtime.sendMessage({ type: 'CLIP_SAVED', clip }); } catch (e) { }
    } catch (error) {
      console.error('Failed to save clip:', error);
    }
  }

  if (info.menuItemId === 'focuslens-ai-research' && info.selectionText) {
    try {
      // 1. Open Side panel explicitly (Chrome allows this exclusively from a user action like context menu)
      try {
        await chrome.sidePanel.open({ windowId: tab.windowId });
      } catch(e) {}
      
      // 2. Clear old state and prompt loading
      safeSend({ type: 'AI_SUMMARY_LOADING', forSnippet: true, text: info.selectionText });
      
      // 3. Request snippet analysis
      const result = await AIClient.getSnippetAnalysis(info.selectionText, tab.url);
      
      // 4. Send Custom results back to panel
      safeSend({ type: 'AI_SUMMARY_UPDATE', results: result, forSnippet: true, snippet: info.selectionText });
    } catch (e) {
      safeSend({ type: 'AI_SUMMARY_UPDATE', results: { error: e.message } });
    }
  }
});

// ─── Message Handler ────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse).catch(err => {
    sendResponse({ error: err.message });
  });
  return true;
});

async function handleMessage(message, sender) {
  switch (message.type) {
    case 'PAGE_ANALYZED':
      return handlePageAnalyzed(message.data);

    case 'GET_RESULTS':
      return {
        results: analysisResults,
        pageData: currentPageData ? { url: currentPageData.url, title: currentPageData.title } : null,
        isAnalyzing
      };

    case 'GET_AI_SUMMARY':
      return handleAISummary();
    case 'AI_TEST_CONNECTION':
      return AIClient.testConnection(message.provider, message.apiKey);
    case 'AI_SAVE_CONFIG':
      await AIClient.saveAIConfig(message.config);
      return { ok: true };
    case 'AI_DELETE_CONFIG':
      await AIClient.deleteAIConfig();
      return { ok: true };
    case 'AI_GET_CONFIG':
      return AIClient.getAIConfig();
    case 'AI_GET_USAGE':
      return AIClient.getUsageDisplay();
    case 'JOURNAL_GET_GROUPED':
      return Journal.getGroupedClips(message.options || {});
    case 'JOURNAL_GET_TAGS':
      return Journal.getAllTags();
    case 'JOURNAL_DELETE_CLIP':
      return Journal.deleteClip(message.clipId);
    case 'JOURNAL_UPDATE_TAGS':
      return Journal.updateClipTags(message.clipId, message.tags);
    case 'JOURNAL_EXPORT':
      return Journal.exportJournal();
    case 'JOURNAL_GET_COUNT':
      return Journal.getClipCount();
    case 'OPEN_SIDE_PANEL':
      if (sender.tab) await chrome.sidePanel.open({ tabId: sender.tab.id });
      return { ok: true };
    default:
      return { error: 'Unknown message type' };
  }
}

// ─── PROGRESSIVE Page Analysis ──────────────────────────────

async function handlePageAnalyzed(pageData) {
  // ALWAYS reset on new page data — no stale caching
  const thisAnalysisId = ++currentAnalysisId;
  currentPageData = pageData;
  isAnalyzing = true;
  lastAnalyzedUrl = pageData.url;

  // Clear previous results immediately
  analysisResults = null;

  // Notify side panel: NEW analysis started (clears old data)
  safeSend({ type: 'ANALYSIS_STARTED', url: pageData.url, title: pageData.title });

  try {
    // ── PHASE 1: Instant local results (0ms) ──────────────
    const keywords = TFIDF.extractKeywords(
      pageData.text, 8, pageData.headings, pageData.structured || null
    );
    const rabbitHoleScore = RabbitHole.calculateRabbitHoleScore(pageData.metrics);

    // Build partial result and send immediately
    analysisResults = {
      keywords,
      definitions: [],
      rabbitHoleScore,
      analyzedAt: new Date().toISOString(),
      url: pageData.url
    };

    // Send Phase 1 immediately — user sees score + keywords in < 100ms
    if (thisAnalysisId === currentAnalysisId) {
      safeSend({ type: 'ANALYSIS_PARTIAL', phase: 1, results: { ...analysisResults } });
    }

    // ── PHASE 2: Wikipedia definitions (stream each as it resolves) ──
    const topTerms = keywords.slice(0, 2); // Limit to top 2 for speed
    const defPromises = topTerms.map(k =>
      API.getWikipediaDefinition(k.term)
        .then(def => {
          if (thisAnalysisId !== currentAnalysisId) return; // Stale — skip
          if (def) {
            const defItem = { term: k.term, score: k.score, definition: def };
            analysisResults.definitions.push(defItem);
            safeSend({ type: 'ANALYSIS_PARTIAL', phase: 2, section: 'definition', item: defItem });
          }
        })
        .catch(() => {}) // Don't let one failure block others
    );

    // Wait for definitions with a TIMEOUT — max 5 seconds
    await Promise.race([
      Promise.allSettled(defPromises),
      new Promise(resolve => setTimeout(resolve, 5000))
    ]);

    if (thisAnalysisId === currentAnalysisId) {
      isAnalyzing = false;
      safeSend({ type: 'ANALYSIS_COMPLETE', results: analysisResults });
      
      // Auto-trigger AI if requested by a major viewport change
      if (pageData.autoTriggerAI) {
        AIClient.getAIConfig().then(conf => {
          if (conf && conf.enabled && conf.apiKey) {
            safeSend({ type: 'AI_SUMMARY_LOADING' });
            handleAISummary().then(res => {
              if (thisAnalysisId === currentAnalysisId) {
                safeSend({ type: 'AI_SUMMARY_UPDATE', results: res });
              }
            });
          }
        }).catch(() => {});
      }
    }

    return analysisResults;
  } catch (error) {
    if (thisAnalysisId === currentAnalysisId) {
      isAnalyzing = false;
      safeSend({ type: 'ANALYSIS_ERROR', error: error.message });
    }
    return { error: error.message };
  }
}

// ─── AI Summary Handler ─────────────────────────────────────

async function handleAISummary() {
  if (!currentPageData) return { error: 'No page data available' };
  // Send fullText for AI context
  return AIClient.getAISummary(currentPageData.fullText, currentPageData.url);
}

// ─── Tab Change Listeners ───────────────────────────────────

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (tab.url && !tab.url.startsWith('chrome://') && !tab.url.startsWith('chrome-extension://')) {
      // Force content script to re-analyze
      try {
        await chrome.tabs.sendMessage(activeInfo.tabId, { type: 'RE_ANALYZE' });
      } catch (e) {
        // Content script not injected yet — inject it
        try {
          await chrome.scripting.executeScript({
            target: { tabId: activeInfo.tabId },
            files: ['content.js']
          });
        } catch (e2) { }
      }
    }
  } catch (e) { }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === 'complete') {
    if (tab.active && tab.url && !tab.url.startsWith('chrome://')) {
      // URL changed on the active tab — force re-analyze
      try {
        await chrome.tabs.sendMessage(tabId, { type: 'RE_ANALYZE' });
      } catch (e) {
        if (changeInfo.status === 'complete') {
          try {
            await chrome.scripting.executeScript({
              target: { tabId },
              files: ['content.js']
            });
          } catch (e2) { }
        }
      }
    }
  }
});

// ─── Utility ────────────────────────────────────────────────

function safeSend(message) {
  try { chrome.runtime.sendMessage(message); } catch (e) { }
}
