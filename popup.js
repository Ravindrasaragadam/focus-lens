/**
 * Focus Lens — Popup Script
 */

(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);

  async function init() {
    // Load stats
    try {
      const clipCount = await chrome.runtime.sendMessage({ type: 'JOURNAL_GET_COUNT' });
      $('#stat-clips').textContent = clipCount || 0;
    } catch (e) {
      $('#stat-clips').textContent = '0';
    }

    // Check AI status
    try {
      const config = await chrome.runtime.sendMessage({ type: 'AI_GET_CONFIG' });
      if (config && config.enabled) {
        $('#stat-ai').textContent = '✓';
        $('#stat-ai').style.color = '#22c55e';
      } else {
        $('#stat-ai').textContent = 'Off';
        $('#stat-ai').style.color = '#5a5a72';
      }
    } catch (e) {
      $('#stat-ai').textContent = '—';
    }

    // Check analysis status
    try {
      const result = await chrome.runtime.sendMessage({ type: 'GET_RESULTS' });
      if (result.results) {
        $('#popup-status-text').textContent = `Analyzed: ${new URL(result.pageData.url).hostname}`;
      } else if (result.isAnalyzing) {
        $('#popup-status-text').textContent = 'Analyzing...';
        $('#popup-status-dot').style.background = '#f59e0b';
      }
    } catch (e) {
      // Default state
    }
  }

  // Open Side Panel
  async function openSidePanel() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) {
        await chrome.sidePanel.open({ tabId: tab.id });
        window.close();
      }
    } catch (e) {
      // Fallback: try without tabId
      try {
        await chrome.sidePanel.open({ windowId: (await chrome.windows.getCurrent()).id });
        window.close();
      } catch (e2) {
        console.error('Could not open side panel:', e2);
      }
    }
  }

  $('#open-panel-btn').addEventListener('click', openSidePanel);

  $('#clips-stat-btn').addEventListener('click', async () => {
    // Save state so side panel opens to journal tab
    chrome.storage.local.set({ '_focuslens_open_tab': 'journal' }, openSidePanel);
  });

  // Re-analyze
  $('#reanalyze-btn').addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) {
        await chrome.tabs.sendMessage(tab.id, { type: 'RE_ANALYZE' });
        $('#popup-status-text').textContent = 'Re-analyzing...';
        $('#popup-status-dot').style.background = '#f59e0b';
        setTimeout(() => window.close(), 500);
      }
    } catch (e) {
      console.error('Re-analyze failed:', e);
    }
  });

  init();
})();
