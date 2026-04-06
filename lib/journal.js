/**
 * Focus Lens — Research Journal Manager
 * CRUD operations for saved clips with date grouping, tags, and search
 */

const JOURNAL_STORAGE_KEY = 'focuslens_journal_clips';

/**
 * Generate a UUID v4
 */
function generateId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

/**
 * Format a date for display
 */
function formatDate(isoString) {
  const date = new Date(isoString);
  const options = { month: 'short', day: 'numeric', year: 'numeric' };
  const timeOptions = { hour: 'numeric', minute: '2-digit', hour12: true };
  return {
    date: date.toLocaleDateString('en-US', options),
    time: date.toLocaleTimeString('en-US', timeOptions),
    full: `${date.toLocaleDateString('en-US', options)} — ${date.toLocaleTimeString('en-US', timeOptions)}`
  };
}

/**
 * Get date group label for a clip
 */
function getDateGroup(isoString) {
  const clipDate = new Date(isoString);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const weekAgo = new Date(today);
  weekAgo.setDate(weekAgo.getDate() - 7);
  const monthAgo = new Date(today);
  monthAgo.setMonth(monthAgo.getMonth() - 1);

  if (clipDate >= today) return 'Today';
  if (clipDate >= yesterday) return 'Yesterday';
  if (clipDate >= weekAgo) return 'This Week';
  if (clipDate >= monthAgo) return 'This Month';
  return 'Older';
}

const DATE_GROUP_ORDER = ['Today', 'Yesterday', 'This Week', 'This Month', 'Older'];

/**
 * Get all journal clips from storage
 */
async function getAllClips() {
  return new Promise((resolve) => {
    chrome.storage.local.get([JOURNAL_STORAGE_KEY], (result) => {
      resolve(result[JOURNAL_STORAGE_KEY] || []);
    });
  });
}

/**
 * Save clips to storage
 */
async function saveClips(clips) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [JOURNAL_STORAGE_KEY]: clips }, resolve);
  });
}

/**
 * Add a new clip
 * @param {Object} clipData
 * @param {string} clipData.text - Selected text
 * @param {string} clipData.url - Source URL
 * @param {string} clipData.pageTitle - Page title
 * @param {string[]} [clipData.autoTags] - Auto-suggested tags
 * @param {string[]} [clipData.customTags] - User-defined tags
 * @returns {Object} The created clip
 */
async function addClip(clipData) {
  const clips = await getAllClips();
  const now = new Date();

  const clip = {
    id: generateId(),
    text: clipData.text,
    url: clipData.url,
    pageTitle: clipData.pageTitle || 'Untitled',
    timestamp: now.toISOString(),
    dateFormatted: formatDate(now.toISOString()).full,
    tags: [...new Set([...(clipData.autoTags || []), ...(clipData.customTags || [])])],
    autoTags: clipData.autoTags || [],
    customTags: clipData.customTags || []
  };

  clips.unshift(clip); // Add to beginning (newest first)
  await saveClips(clips);
  return clip;
}

/**
 * Delete a clip by ID
 */
async function deleteClip(clipId) {
  const clips = await getAllClips();
  const filtered = clips.filter(c => c.id !== clipId);
  await saveClips(filtered);
  return filtered;
}

/**
 * Update tags on a clip
 */
async function updateClipTags(clipId, tags) {
  const clips = await getAllClips();
  const clip = clips.find(c => c.id === clipId);
  if (clip) {
    clip.customTags = tags;
    clip.tags = [...new Set([...clip.autoTags, ...tags])];
    await saveClips(clips);
  }
  return clips;
}

/**
 * Search clips by text content
 */
async function searchClips(query) {
  const clips = await getAllClips();
  if (!query || !query.trim()) return clips;

  const lowerQuery = query.toLowerCase().trim();
  return clips.filter(clip =>
    clip.text.toLowerCase().includes(lowerQuery) ||
    clip.pageTitle.toLowerCase().includes(lowerQuery) ||
    clip.url.toLowerCase().includes(lowerQuery) ||
    clip.tags.some(t => t.toLowerCase().includes(lowerQuery))
  );
}

/**
 * Filter clips by tags
 */
async function filterByTags(tags) {
  const clips = await getAllClips();
  if (!tags || tags.length === 0) return clips;

  return clips.filter(clip =>
    tags.every(tag => clip.tags.includes(tag))
  );
}

/**
 * Get clips filtered and grouped by date
 * @param {Object} options
 * @param {string} [options.search] - Search query
 * @param {string[]} [options.tags] - Tags to filter by
 * @returns {Object} Clips grouped by date
 */
async function getGroupedClips(options = {}) {
  let clips = await getAllClips();

  // Apply search filter
  if (options.search && options.search.trim()) {
    const q = options.search.toLowerCase().trim();
    clips = clips.filter(clip =>
      clip.text.toLowerCase().includes(q) ||
      clip.pageTitle.toLowerCase().includes(q) ||
      clip.url.toLowerCase().includes(q) ||
      clip.tags.some(t => t.toLowerCase().includes(q))
    );
  }

  // Apply tag filter
  if (options.tags && options.tags.length > 0) {
    clips = clips.filter(clip =>
      options.tags.every(tag => clip.tags.includes(tag))
    );
  }

  // Group by date
  const groups = {};
  for (const clip of clips) {
    const group = getDateGroup(clip.timestamp);
    if (!groups[group]) groups[group] = [];
    groups[group].push(clip);
  }

  // Sort groups by order
  const orderedGroups = [];
  for (const label of DATE_GROUP_ORDER) {
    if (groups[label]) {
      orderedGroups.push({ label, clips: groups[label] });
    }
  }

  return orderedGroups;
}

/**
 * Get all unique tags across all clips
 */
async function getAllTags() {
  const clips = await getAllClips();
  const tagSet = new Set();
  for (const clip of clips) {
    for (const tag of clip.tags) {
      tagSet.add(tag);
    }
  }
  return Array.from(tagSet).sort();
}

/**
 * Export all clips as JSON
 */
async function exportJournal() {
  const clips = await getAllClips();
  return JSON.stringify({
    exportDate: new Date().toISOString(),
    extensionName: 'Focus Lens',
    clipCount: clips.length,
    clips
  }, null, 2);
}

/**
 * Get clip count
 */
async function getClipCount() {
  const clips = await getAllClips();
  return clips.length;
}

if (typeof globalThis !== 'undefined') {
  globalThis.Journal = {
    addClip, deleteClip, updateClipTags, searchClips,
    filterByTags, getGroupedClips, getAllTags, exportJournal,
    getAllClips, getClipCount, formatDate, getDateGroup
  };
}
