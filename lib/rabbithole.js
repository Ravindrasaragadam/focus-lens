/**
 * Focus Lens — Rabbit Hole Score Calculator
 * Analyzes page characteristics to predict time-sink potential
 * Returns a score from 1-10 with severity label and color
 */

const TIME_SINK_DOMAINS = new Set([
  'reddit.com', 'old.reddit.com',
  'twitter.com', 'x.com',
  'youtube.com', 'youtu.be',
  'facebook.com', 'fb.com',
  'instagram.com',
  'tiktok.com',
  'pinterest.com',
  'tumblr.com',
  'buzzfeed.com',
  'quora.com',
  'medium.com',
  'news.ycombinator.com',
  'imgur.com',
  '9gag.com',
  'twitch.tv',
  'discord.com',
  'linkedin.com',
  'threads.net',
  'bsky.app'
]);

const CONTENT_HEAVY_DOMAINS = new Set([
  'wikipedia.org', 'en.wikipedia.org',
  'wikimedia.org',
  'tvtropes.org',
  'fandom.com'
]);

/**
 * Calculate Rabbit Hole Score from page metrics
 * @param {Object} metrics - Page analysis metrics from content script
 * @param {number} metrics.wordCount - Total word count of page
 * @param {number} metrics.linkCount - Number of outbound links
 * @param {number} metrics.internalLinkCount - Number of internal links
 * @param {number} metrics.imageCount - Number of images
 * @param {number} metrics.videoCount - Number of videos/iframes
 * @param {boolean} metrics.hasInfiniteScroll - Whether page has infinite scroll
 * @param {boolean} metrics.hasComments - Whether page has a comment section
 * @param {boolean} metrics.hasAutoplay - Whether page has autoplay media
 * @param {string} metrics.domain - Page domain
 * @param {number} metrics.scriptCount - Number of script tags
 * @returns {Object} Score result
 */
function calculateRabbitHoleScore(metrics) {
  let score = 0;
  const factors = [];

  // 1. Domain reputation (0–3 points)
  const domain = extractBaseDomain(metrics.domain || '');
  if (TIME_SINK_DOMAINS.has(domain)) {
    score += 3;
    factors.push({ label: 'Known time-sink site', impact: 'high' });
  } else if (CONTENT_HEAVY_DOMAINS.has(domain)) {
    score += 2;
    factors.push({ label: 'Content-heavy site with deep linking', impact: 'medium' });
  }

  // 2. Link density (0–2 points)
  const linkDensity = metrics.linkCount / Math.max(metrics.wordCount, 1) * 100;
  if (linkDensity > 5) {
    score += 2;
    factors.push({ label: `High link density (${metrics.linkCount} links)`, impact: 'high' });
  } else if (linkDensity > 2) {
    score += 1;
    factors.push({ label: `Moderate link count (${metrics.linkCount} links)`, impact: 'medium' });
  }

  // 3. Content length (0–1.5 points)
  if (metrics.wordCount > 5000) {
    score += 1.5;
    factors.push({ label: `Very long content (${formatNumber(metrics.wordCount)} words)`, impact: 'medium' });
  } else if (metrics.wordCount > 2000) {
    score += 0.75;
    factors.push({ label: `Long content (${formatNumber(metrics.wordCount)} words)`, impact: 'low' });
  }

  // 4. Media richness (0–1.5 points)
  if (metrics.videoCount > 0) {
    score += 1;
    factors.push({ label: `Contains ${metrics.videoCount} video(s)`, impact: 'medium' });
  }
  if (metrics.imageCount > 10) {
    score += 0.5;
    factors.push({ label: `Image-heavy (${metrics.imageCount} images)`, impact: 'low' });
  }

  // 5. Infinite scroll (0–1.5 points)
  if (metrics.hasInfiniteScroll) {
    score += 1.5;
    factors.push({ label: 'Infinite scroll detected', impact: 'high' });
  }

  // 6. Comments section (0–0.5 points)
  if (metrics.hasComments) {
    score += 0.5;
    factors.push({ label: 'Has comment section', impact: 'low' });
  }

  // 7. Autoplay media (0–0.5 points)
  if (metrics.hasAutoplay) {
    score += 0.5;
    factors.push({ label: 'Autoplay media detected', impact: 'medium' });
  }

  // Clamp to 1-10
  score = Math.max(1, Math.min(10, Math.round(score)));

  return {
    score,
    severity: getSeverity(score),
    color: getColor(score),
    emoji: getEmoji(score),
    description: getDescription(score),
    factors
  };
}

function extractBaseDomain(hostname) {
  // Remove www. and subdomains for matching
  const parts = hostname.replace(/^www\./, '').split('.');
  if (parts.length >= 2) {
    return parts.slice(-2).join('.');
  }
  return hostname;
}

function formatNumber(num) {
  if (num >= 1000) return (num / 1000).toFixed(1) + 'k';
  return num.toString();
}

function getSeverity(score) {
  if (score <= 3) return 'low';
  if (score <= 6) return 'medium';
  return 'high';
}

function getColor(score) {
  if (score <= 3) return '#22c55e'; // Green
  if (score <= 6) return '#f59e0b'; // Amber
  return '#ef4444'; // Red
}

function getEmoji(score) {
  if (score <= 3) return '🟢';
  if (score <= 6) return '🟡';
  return '🔴';
}

function getDescription(score) {
  if (score <= 2) return 'Quick read — minimal distraction risk';
  if (score <= 4) return 'Moderate content — stay focused';
  if (score <= 6) return 'Careful — this page has distracting elements';
  if (score <= 8) return 'High risk — lots of rabbit holes ahead';
  return 'Danger zone — extreme time-sink potential!';
}

if (typeof globalThis !== 'undefined') {
  globalThis.RabbitHole = { calculateRabbitHoleScore };
}
