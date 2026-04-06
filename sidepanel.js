/**
 * Focus Lens — Side Panel Logic (v2 — Progressive Rendering)
 * Shows results as they stream in, clears on page change, resets AI
 */

(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  // Tabs
  const tabBtns = $$('.tab-btn');
  const tabContents = $$('.tab-content');

  // Status
  const statusDot = $('#status-dot');
  const statusText = $('#status-text');
  const rateLimitBanner = $('#rate-limit-banner');
  const rlCountdown = $('#rl-countdown');

  // Research sections
  const rabbitHoleContent = $('#rabbit-hole-content');
  const keyTermsBody = $('#key-terms-body');
  const keyTermsCount = $('#key-terms-count');
  const counterBody = $('#counter-body');
  const papersBody = $('#papers-body');
  const papersCount = $('#papers-count');

  // AI
  const aiSetup = $('#ai-setup');
  const aiResults = $('#ai-results');
  const aiTrigger = $('#ai-trigger');
  const aiLoading = $('#ai-loading');
  const aiBadge = $('#ai-badge');
  const aiUsage = $('#ai-usage');

  // Journal
  const journalSearch = $('#journal-search');
  const tagFilterRow = $('#tag-filter-row');
  const journalContent = $('#journal-content');
  const journalEmpty = $('#journal-empty');
  const journalBadge = $('#journal-badge');
  const clipCountEl = $('#clip-count');

  // Settings
  const settingsOverlay = $('#settings-overlay');

  // State
  let activeTags = [];
  let selectedProvider = null;
  let rateLimitTimer = null;
  let currentUrl = '';

  // ─── Theme Toggling ─────────────────────────────────────

  const themeToggle = $('#theme-toggle-btn');
  function initTheme() {
    const saved = localStorage.getItem('focuslens_theme') || 'dark'; // Dark is default
    document.documentElement.dataset.theme = saved;
    if (themeToggle) themeToggle.textContent = saved === 'light' ? '🌙' : '☀️';
  }
  initTheme();

  themeToggle?.addEventListener('click', () => {
    const current = document.documentElement.dataset.theme || 'dark';
    const next = current === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('focuslens_theme', next);
    themeToggle.textContent = next === 'light' ? '🌙' : '☀️';
  });

  // ─── Tab Switching ──────────────────────────────────────

  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      tabBtns.forEach(b => b.classList.remove('active'));
      tabContents.forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      $(`#tab-${tab}`).classList.add('active');
      if (tab === 'journal') loadJournal();
    });
  });

  // ─── Message Listener ──────────────────────────────────

  chrome.runtime.onMessage.addListener((message) => {
    switch (message.type) {
      case 'ANALYSIS_STARTED':
        handleNewPageStarted(message.url, message.title);
        break;
      case 'ANALYSIS_PARTIAL':
        handlePartialResult(message);
        break;
      case 'ANALYSIS_COMPLETE':
        handleAnalysisComplete(message.results);
        break;
      case 'ANALYSIS_ERROR':
        showError(message.error);
        break;
      case 'RATE_LIMITED':
        showRateLimit(message.service, message.retryAfterMs);
        break;
      case 'AI_SUMMARY_LOADING':
        if (message.forSnippet) {
          $('#tab-research-btn')?.click(); // Auto switch tab
          const header = document.querySelector('#ai-header h2');
          if (header) header.innerHTML = `<span class="card-icon">🔍</span> Expert Deep Dive`;
        } else {
          const header = document.querySelector('#ai-header h2');
          if (header) header.innerHTML = `<span class="card-icon">🤖</span> Expert Analysis`;
        }
        aiTrigger.classList.add('hidden');
        aiResults.classList.add('hidden');
        aiLoading.classList.remove('hidden');
        break;
      case 'AI_SUMMARY_UPDATE':
        aiLoading.classList.add('hidden');
        if (message.results && !message.results.error) {
          renderAIResults(message.results);
          
          if (message.forSnippet) {
            const header = document.querySelector('#ai-header h2');
            if (header) header.innerHTML = `<span class="card-icon">🔍</span> Expert Deep Dive`;
            
            // Add quote block at top
            const textRef = document.createElement('div');
            textRef.style = 'font-style: italic; border-left: 2px solid var(--accent-primary); padding-left: 10px; margin-bottom: 12px; color: var(--text-secondary);';
            textRef.textContent = `"${message.snippet || 'Selected snippet'}"`;
            aiResults.insertBefore(textRef, aiResults.firstChild);
          } else {
            const header = document.querySelector('#ai-header h2');
            if (header) header.innerHTML = `<span class="card-icon">🤖</span> Expert Analysis`;
          }
        } else if (message.results && message.results.error) {
          aiTrigger.classList.remove('hidden');
        }
        break;
      case 'CLIP_SAVED':
        updateJournalBadge();
        if ($('#tab-journal').classList.contains('active')) loadJournal();
        break;
    }
  });

  // ─── Initial Load ──────────────────────────────────────

  async function init() {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'GET_RESULTS' });
      if (response.results) {
        currentUrl = response.results.url || '';
        renderFullResults(response.results);
      } else if (response.isAnalyzing) {
        showAnalyzing();
      }
    } catch (e) { }
    await checkAIConfig();
    await updateJournalBadge();
  }
  init();

  // ─── NEW: Handle page change — clear everything ────────

  function handleNewPageStarted(url, title) {
    const isSameUrl = (url === currentUrl);
    currentUrl = url || '';

    // Update status
    statusDot.className = 'status-dot analyzing';
    const host = url ? (() => { try { return new URL(url).hostname; } catch { return url; } })() : '';
    statusText.textContent = `Analyzing: ${host}...`;

    // Always reset Keywords/RabbitHole for fresh scroll/load data
    rabbitHoleContent.innerHTML = `
      <div class="skeleton skeleton-bar"></div>
      <div class="skeleton skeleton-text"></div>
    `;
    keyTermsBody.innerHTML = `
      <div class="skeleton skeleton-text"></div>
      <div class="skeleton skeleton-text short"></div>
      <div class="skeleton skeleton-text"></div>
    `;
    keyTermsCount.textContent = '';

    // ONLY reset AI results if the URL is actually different
    if (!isSameUrl) {
      aiResults.classList.add('hidden');
      aiLoading.classList.add('hidden');
      checkAIConfig(); // Show trigger button if configured
      
      // Reset to original title
      const header = document.querySelector('#ai-header h2');
      if (header) header.innerHTML = `<span class="card-icon">🤖</span> Expert Analysis`;
    }
  }

  // ─── Handle progressive partial results ────────────────

  function handlePartialResult(message) {
    if (message.phase === 1 && message.results) {
      // Phase 1: Instant — rabbit hole score + keywords
      renderRabbitHole(message.results.rabbitHoleScore);
      if (message.results.keywords?.length > 0) {
        renderKeywordsAsPills(message.results.keywords);
      }
      statusDot.className = 'status-dot analyzing';
      statusText.textContent = `Found ${message.results.keywords?.length || 0} keywords — loading definitions...`;
    }

    if (message.phase === 2 && message.section === 'definition' && message.item) {
      // Phase 2: Stream each definition
      appendDefinition(message.item);
    }
  }

  function handleAnalysisComplete(results) {
    statusDot.className = 'status-dot ready';
    statusText.textContent = `✓ Analyzed — ${results.definitions?.length || 0} terms`;

    // Render final state (in case any partial updates were missed)
    renderFullResults(results);
  }

  function renderFullResults(results) {
    statusDot.className = 'status-dot ready';
    statusText.textContent = `✓ Analyzed — ${results.definitions?.length || 0} terms`;

    renderRabbitHole(results.rabbitHoleScore);
    renderKeyTerms(results.definitions, results.keywords);
  }

  function showAnalyzing(url) {
    statusDot.className = 'status-dot analyzing';
    statusText.textContent = url ? `Analyzing: ${new URL(url).hostname}...` : 'Analyzing page...';
  }

  function showError(error) {
    statusDot.className = 'status-dot error';
    statusText.textContent = `Error: ${error}`;
  }

  // ─── Rabbit Hole Score ─────────────────────────────────

  function renderRabbitHole(rh) {
    if (!rh) return;
    const circumference = 2 * Math.PI * 22;
    const offset = circumference - (rh.score / 10) * circumference;

    rabbitHoleContent.innerHTML = `
      <div class="rabbit-hole-display">
        <div class="rh-score-ring">
          <svg viewBox="0 0 56 56">
            <circle class="ring-bg" cx="28" cy="28" r="22"/>
            <circle class="ring-fill" cx="28" cy="28" r="22"
              stroke="${rh.color}"
              stroke-dasharray="${circumference}"
              stroke-dashoffset="${offset}"/>
          </svg>
          <span class="rh-score-number" style="color:${rh.color}">${rh.score}</span>
        </div>
        <div class="rh-info">
          <div class="rh-severity" style="color:${rh.color}">${rh.emoji} ${rh.severity.toUpperCase()} RISK</div>
          <div class="rh-description">${rh.description}</div>
        </div>
      </div>
      ${rh.factors.length ? `
        <div class="rh-factors">
          ${rh.factors.map(f => `<span class="rh-factor" data-impact="${f.impact}">${f.label}</span>`).join('')}
        </div>
      ` : ''}
    `;
  }

  // ─── Key Terms — Pills view (instant, before definitions load) ──

  function renderKeywordsAsPills(keywords) {
    keyTermsCount.textContent = `${keywords.length} terms`;
    keyTermsBody.innerHTML = `
      <div class="keyword-pills">
        ${keywords.map(k => `<span class="keyword-pill">${escapeHtml(k.term)}</span>`).join('')}
      </div>
      <div class="terms-loading-note">Loading definitions...</div>
    `;
  }

  // ─── Key Terms — Full definitions ──────────────────────

  function renderKeyTerms(definitions, keywords) {
    const items = definitions || [];
    // If we have keywords but no definitions yet, show pills
    if (items.length === 0 && keywords && keywords.length > 0) {
      renderKeywordsAsPills(keywords);
      return;
    }
    if (items.length === 0) {
      keyTermsBody.innerHTML = '<div class="empty-message">No key terms identified for this page.</div>';
      keyTermsCount.textContent = '';
      return;
    }

    keyTermsCount.textContent = `${items.length} terms`;
    keyTermsBody.innerHTML = items.map(d => buildTermHTML(d)).join('');
    bindTermToggles();
  }

  function appendDefinition(defItem) {
    // Remove loading note and pills if this is the first definition
    const loadingNote = keyTermsBody.querySelector('.terms-loading-note');
    const pills = keyTermsBody.querySelector('.keyword-pills');
    if (loadingNote) loadingNote.remove();
    if (pills) pills.remove();

    // Remove skeleton
    keyTermsBody.querySelectorAll('.skeleton').forEach(s => s.remove());

    // Append the new definition with animation
    const wrapper = document.createElement('div');
    wrapper.innerHTML = buildTermHTML(defItem);
    const termEl = wrapper.firstElementChild;
    termEl.style.opacity = '0';
    termEl.style.transform = 'translateY(8px)';
    keyTermsBody.appendChild(termEl);

    requestAnimationFrame(() => {
      termEl.style.transition = 'all 0.25s ease';
      termEl.style.opacity = '1';
      termEl.style.transform = 'translateY(0)';
    });

    // Update count
    const count = keyTermsBody.querySelectorAll('.term-item').length;
    keyTermsCount.textContent = `${count} terms`;

    // Bind click
    termEl.querySelector('.term-header')?.addEventListener('click', () => {
      termEl.classList.toggle('expanded');
    });
  }

  function buildTermHTML(d) {
    return `
      <div class="term-item" data-term="${escapeHtml(d.term)}">
        <div class="term-header">
          <span class="term-name">
            <span class="term-arrow">▶</span>
            ${escapeHtml(d.definition?.title || d.term)}
          </span>
        </div>
        <div class="term-definition">
          ${d.definition ? `
            <p class="term-extract">${escapeHtml(d.definition.extractShort || d.definition.extract)}</p>
            <a class="term-link" href="${d.definition.url}" target="_blank" rel="noopener">
              Read on Wikipedia →
            </a>
          ` : `<p class="term-extract" style="color:var(--text-muted)">No Wikipedia entry found.</p>`}
        </div>
      </div>
    `;
  }

  function bindTermToggles() {
    keyTermsBody.querySelectorAll('.term-header').forEach(header => {
      header.addEventListener('click', () => {
        header.parentElement.classList.toggle('expanded');
      });
    });
  }


  // ─── AI Integration ────────────────────────────────────

  async function checkAIConfig() {
    try {
      const config = await chrome.runtime.sendMessage({ type: 'AI_GET_CONFIG' });
      if (config && config.enabled && config.apiKey) {
        aiSetup.classList.add('hidden');
        aiTrigger.classList.remove('hidden');
        aiBadge.textContent = config.provider === 'gemini' ? 'Gemini' : 'NVIDIA';
        aiBadge.style.background = 'rgba(34, 197, 94, 0.15)';
        aiBadge.style.color = '#4ade80';
        showCurrentConfig(config);
      } else {
        aiSetup.classList.remove('hidden');
        aiTrigger.classList.add('hidden');
      }
    } catch (e) { }
  }

  function showCurrentConfig(config) {
    const currentConfig = $('#current-config');
    const apiKeyGroup = $('#api-key-group');
    const configProvider = $('#config-provider');
    const configKey = $('#config-key');
    if (config.enabled && config.apiKey) {
      currentConfig.classList.remove('hidden');
      apiKeyGroup.style.display = 'none';
      configProvider.textContent = `✓ ${config.provider === 'gemini' ? 'Google Gemini' : 'NVIDIA NIM'}`;
      configKey.textContent = '••••••••' + config.apiKey.slice(-4);
      $$('.provider-card').forEach(c => c.classList.remove('active'));
      const activeCard = $(`#provider-${config.provider}`);
      if (activeCard) activeCard.classList.add('active');
    } else {
      currentConfig.classList.add('hidden');
    }
  }


  // AI Analyze button
  $('#ai-analyze-btn')?.addEventListener('click', async () => {
    aiTrigger.classList.add('hidden');
    aiLoading.classList.remove('hidden');
    aiResults.classList.add('hidden');

    try {
      const result = await chrome.runtime.sendMessage({ type: 'GET_AI_SUMMARY' });
      aiLoading.classList.add('hidden');

      if (result.error) {
        if (result.retryAfter) {
          aiTrigger.classList.remove('hidden');
          aiUsage.textContent = `⏳ Rate limited — retry in ${result.retryAfter}s`;
          aiUsage.style.color = '#f59e0b';
          setTimeout(() => updateAIUsage(), result.retryAfter * 1000);
        } else if (result.needsSetup) {
          aiSetup.classList.remove('hidden');
        } else {
          aiTrigger.classList.remove('hidden');
          aiUsage.textContent = `❌ ${result.error}`;
          aiUsage.style.color = '#ef4444';
        }
        return;
      }
      renderAIResults(result);
    } catch (e) {
      aiLoading.classList.add('hidden');
      aiTrigger.classList.remove('hidden');
      aiUsage.textContent = `❌ ${e.message}`;
    }
  });

  function renderAIResults(result) {
    aiResults.classList.remove('hidden');
    aiTrigger.classList.add('hidden');
    let html = '';

    if (result.sentiment) {
      html += `
        <div class="ai-sentiment-row">
          <span class="ai-sentiment-emoji">${result.sentimentEmoji}</span>
          <span class="ai-sentiment-label">${result.sentiment}</span>
          <span class="ai-sentiment-score">${result.sentimentScore}% confidence</span>
        </div>`;
    }
    if (result.summary) {
      html += `
        <div class="ai-summary-block">
          <div class="ai-label">🧠 Expert Insights</div>
          <div class="ai-summary-text">${escapeHtml(result.summary)}</div>
        </div>`;
    }
    if (result.facts && result.facts.length > 0) {
      html += `
        <div class="ai-summary-block">
          <div class="ai-label">💡 Interesting Facts</div>
          <ul class="ai-takeaway-list">
            ${result.facts.map(f => `<li class="ai-takeaway-item">${escapeHtml(f)}</li>`).join('')}
          </ul>
        </div>`;
    }
    if (result.counter && result.counter !== 'None') {
      html += `
        <div class="ai-summary-block ai-recent-block">
          <div class="ai-label">⚡ Controversies & Counter Arguments</div>
          <div class="ai-recent-text">${escapeHtml(result.counter)}</div>
        </div>`;
    }
    if (result.links && result.links.length > 0) {
      html += `
        <div class="ai-summary-block">
          <div class="ai-label">📰 Related Links & News</div>
          <ul class="ai-takeaway-list" style="list-style: none; padding-left: 0;">
            ${result.links.map(l => {
              // Convert text with [url] or markdown links into clickable links
              const cleanText = escapeHtml(l);
              return `<li class="ai-takeaway-item" style="margin-bottom: 6px;">🔗 ${cleanText}</li>`;
            }).join('')}
          </ul>
        </div>`;
    }
    if (result.usage) {
      const usageLabel = result.fromCache ? '📦 Cached result'
        : `${result.usage.rpm || 0}${result.usage.rpmLimit ? '/' + result.usage.rpmLimit : ''} RPM · ${result.usage.daily || 0}${result.usage.dailyLimit ? '/' + result.usage.dailyLimit : ''} today`;
      html += `<div class="ai-cache-note">${usageLabel}</div>`;
    }
    aiResults.innerHTML = html;
  }

  $('#ai-setup-btn')?.addEventListener('click', () => openSettings());

  // ─── Journal ───────────────────────────────────────────

  async function loadJournal() {
    const search = journalSearch.value;
    const options = { search, tags: activeTags };
    try {
      const [groups, allTags, count] = await Promise.all([
        chrome.runtime.sendMessage({ type: 'JOURNAL_GET_GROUPED', options }),
        chrome.runtime.sendMessage({ type: 'JOURNAL_GET_TAGS' }),
        chrome.runtime.sendMessage({ type: 'JOURNAL_GET_COUNT' })
      ]);
      clipCountEl.textContent = `${count} clip${count !== 1 ? 's' : ''}`;
      renderTagFilters(allTags);
      if (!groups || groups.length === 0) {
        journalContent.innerHTML = '';
        journalContent.appendChild(journalEmpty.cloneNode(true));
        journalEmpty.style.display = '';
        return;
      }
      journalEmpty.style.display = 'none';
      renderClips(groups);
    } catch (e) {
      console.error('Failed to load journal:', e);
    }
  }

  function renderTagFilters(allTags) {
    if (!allTags || allTags.length === 0) { tagFilterRow.innerHTML = ''; return; }
    tagFilterRow.innerHTML = allTags.map(tag => `
      <button class="tag-pill ${activeTags.includes(tag) ? 'active' : ''}" data-tag="${escapeHtml(tag)}">
        #${escapeHtml(tag)}
        <span class="tag-x">✕</span>
      </button>
    `).join('');
    tagFilterRow.querySelectorAll('.tag-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        const tag = pill.dataset.tag;
        if (activeTags.includes(tag)) activeTags = activeTags.filter(t => t !== tag);
        else activeTags.push(tag);
        loadJournal();
      });
    });
  }

  function renderClips(groups) {
    journalContent.innerHTML = groups.map(group => `
      <div class="date-group">
        <div class="date-group-label">${group.label}</div>
        ${group.clips.map(clip => renderClipCard(clip)).join('')}
      </div>
    `).join('');
    journalContent.querySelectorAll('.clip-delete-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const clipId = btn.dataset.clipId;
        const card = btn.closest('.clip-card');
        card.style.opacity = '0';
        card.style.transform = 'translateX(20px)';
        card.style.transition = 'all 0.25s ease';
        setTimeout(async () => {
          await chrome.runtime.sendMessage({ type: 'JOURNAL_DELETE_CLIP', clipId });
          loadJournal();
          updateJournalBadge();
        }, 250);
      });
    });
    journalContent.querySelectorAll('.clip-expand-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const card = btn.closest('.clip-card');
        card.classList.toggle('expanded');
        btn.textContent = card.classList.contains('expanded') ? 'Show less' : 'Show more';
      });
    });
    journalContent.querySelectorAll('.clip-text').forEach(textEl => {
      if (textEl.scrollHeight > textEl.clientHeight) {
        textEl.closest('.clip-card').classList.add('truncated');
      }
    });
  }

  function renderClipCard(clip) {
    const time = new Date(clip.timestamp);
    const timeStr = time.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
    const dateStr = time.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    return `
      <div class="clip-card" data-clip-id="${clip.id}">
        <button class="clip-delete-btn" data-clip-id="${clip.id}" title="Delete clip" aria-label="Delete clip">🗑️</button>
        <div class="clip-text">${escapeHtml(clip.text)}</div>
        <button class="clip-expand-btn">Show more</button>
        <div class="clip-meta">
          <a class="clip-source" href="${clip.url}" target="_blank" rel="noopener" title="${escapeHtml(clip.pageTitle)}">
            📎 ${escapeHtml(clip.pageTitle)}
          </a>
          <span class="clip-time">🕐 ${timeStr} · ${dateStr}</span>
        </div>
        ${clip.tags.length ? `
          <div class="clip-tags">
            ${clip.tags.map(t => `<span class="clip-tag">#${escapeHtml(t)}</span>`).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }

  let searchTimeout;
  journalSearch?.addEventListener('input', () => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(loadJournal, 300);
  });

  $('#export-btn')?.addEventListener('click', async () => {
    try {
      const json = await chrome.runtime.sendMessage({ type: 'JOURNAL_EXPORT' });
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `focus-lens-journal-${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) { console.error('Export failed:', e); }
  });

  async function updateJournalBadge() {
    try {
      const count = await chrome.runtime.sendMessage({ type: 'JOURNAL_GET_COUNT' });
      if (count > 0) { journalBadge.style.display = ''; journalBadge.textContent = count; }
      else journalBadge.style.display = 'none';
    } catch (e) { }
  }

  // ─── Settings ──────────────────────────────────────────

  function openSettings() { settingsOverlay.classList.remove('hidden'); loadSettingsState(); }
  function closeSettings() { settingsOverlay.classList.add('hidden'); }

  $('#settings-btn')?.addEventListener('click', openSettings);
  $('#settings-close-btn')?.addEventListener('click', closeSettings);
  settingsOverlay?.addEventListener('click', (e) => { if (e.target === settingsOverlay) closeSettings(); });

  async function loadSettingsState() {
    const config = await chrome.runtime.sendMessage({ type: 'AI_GET_CONFIG' });
    if (config && config.enabled && config.apiKey) {
      showCurrentConfig(config);
    } else {
      $('#current-config').classList.add('hidden');
      $('#api-key-group').style.display = 'none';
      $$('.provider-card').forEach(c => c.classList.remove('active'));
      selectedProvider = null;
    }
  }

  $$('.provider-card').forEach(card => {
    card.addEventListener('click', () => {
      $$('.provider-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
      selectedProvider = card.dataset.provider;
      $('#api-key-group').style.display = '';
      $('#api-key-input').value = '';
      $('#api-key-input').placeholder = selectedProvider === 'gemini' ? 'AIza...' : 'nvapi-...';
      $('#test-result').classList.add('hidden');
      $('#save-key-btn').disabled = true;
    });
  });

  $('#toggle-key-visibility')?.addEventListener('click', () => {
    const input = $('#api-key-input');
    input.type = input.type === 'password' ? 'text' : 'password';
  });

  $('#test-key-btn')?.addEventListener('click', async () => {
    const key = $('#api-key-input').value.trim();
    if (!key || !selectedProvider) return;
    const testBtn = $('#test-key-btn');
    const testResult = $('#test-result');
    testBtn.textContent = '⏳ Testing...';
    testBtn.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({
        type: 'AI_TEST_CONNECTION', provider: selectedProvider, apiKey: key
      });
      testResult.classList.remove('hidden', 'success', 'error');
      if (result.success) {
        testResult.classList.add('success');
        testResult.textContent = result.message;
        $('#save-key-btn').disabled = false;
      } else {
        testResult.classList.add('error');
        testResult.textContent = `❌ ${result.error}`;
        $('#save-key-btn').disabled = true;
      }
    } catch (e) {
      testResult.classList.remove('hidden');
      testResult.classList.add('error');
      testResult.textContent = `❌ ${e.message}`;
    }
    testBtn.textContent = '🔌 Test Connection';
    testBtn.disabled = false;
  });

  $('#save-key-btn')?.addEventListener('click', async () => {
    const key = $('#api-key-input').value.trim();
    if (!key || !selectedProvider) return;
    await chrome.runtime.sendMessage({
      type: 'AI_SAVE_CONFIG',
      config: { provider: selectedProvider, apiKey: key, enabled: true }
    });
    await checkAIConfig();
    await loadSettingsState();
    $('#api-key-input').value = '';
  });

  $('#delete-key-btn')?.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'AI_DELETE_CONFIG' });
    $('#current-config').classList.add('hidden');
    $('#api-key-group').style.display = 'none';
    $$('.provider-card').forEach(c => c.classList.remove('active'));
    selectedProvider = null;
    await checkAIConfig();
  });

  $('#clear-cache-btn')?.addEventListener('click', () => {
    chrome.storage.local.get(null, (items) => {
      const cacheKeys = Object.keys(items).filter(k =>
        k.startsWith('focuslens_cache_') || k.startsWith('focuslens_ai_cache_')
      );
      chrome.storage.local.remove(cacheKeys, () => {
        $('#clear-cache-btn').textContent = '✓ Cache Cleared';
        setTimeout(() => { $('#clear-cache-btn').textContent = '🧹 Clear API Cache'; }, 2000);
      });
    });
  });

  $('#export-settings-btn')?.addEventListener('click', () => { $('#export-btn')?.click(); });

  function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ─── Startup Logic ───────────────────────────────────────
  
  chrome.storage.local.get(['_focuslens_open_tab'], res => {
    if (res._focuslens_open_tab === 'journal') {
      $('#tab-journal-btn')?.click();
      chrome.storage.local.remove('_focuslens_open_tab');
    }
  });

})();
