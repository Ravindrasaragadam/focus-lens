# Focus Lens — The Open-Source Contextual Researcher

Focus Lens is a powerful Google Chrome extension built as a comprehensive research companion. Whether you’re deep-diving into academic papers, dissecting complex articles, or casually reading a blog, Focus Lens exists to augment your reading experience dynamically. 

By utilizing local Natural Language Processing combined with modern Generative AI, it provides instantaneous context, warns you of potential "Rabbit Holes", and gathers crucial insights all without you ever needing to leave your current tab.

---

## 📺 Walkthrough Video
Watch Focus Lens in action: [Usage & Features Walkthrough](https://youtu.be/FeJR8-0y9v0)

---

## 🚀 Key Features

### 1. Full-Page Contextual Analysis
Focus Lens performs a comprehensive, single-pass scan of the entire webpage as soon as it loads. Unlike other extensions that might present stale data, Focus Lens captures the full breadth of the article—ensuring that **Key Terms**, **Rabbit Hole Scores**, and **Expert Analysis** reflect the complete document context, providing a perfectly stable research experience that doesn't "jump" as you scroll.

### 2. Multi-Word Contextual Keywords
The core TF-IDF engine runs locally within the extension to extract single words, bigrams, and trigrams (e.g., "Sameer Rizvi", "Orange Cap"). Our custom extraction engine prioritizes Proper Nouns and entity phrases, ensuring that functional page labels and key figures naturally bubble to the top of your research panel.

### 3. AI-Powered Expert Companion & Persistent Research
Bring your own Google Gemini or NVIDIA NIM API Key to unlock the full power of Focus Lens. By utilizing the extensive context windows of modern AI models, the extension passes the **entire article context** for deep analysis.
- 🧠 **Expert Insights**: Contextual breakdowns explaining public consensus and underlying implications.
- 💡 **Interesting Facts**: Hidden or complex details pulled directly from the text.
- ⚡ **Controversies & Counter Arguments**: A balanced, objective angle to prevent bias.
- 📰 **Related Links & News**: Recommended exploration hooks and recent news topics. 

**Note**: AI research is triggered explicitly by the user and remains **persistent** for the duration of your reading session on that URL. Scrolling to new sections will update your local keywords, but your Expert Analysis results stay fixed for easy reference.
**🔍 Targeted Expert Deep Dive**
If you don't need a page summary but want to dissect a specific confusing sentence or name:
1. Select the text anywhere on the page.
2. Right-click and select **"🔍 Analyze with Focus Lens AI"**.
3. Focus Lens will blast just that isolated text into the AI along with its native URL context, immediately opening a sidepanel tab with custom facts and contextual definitions explaining exactly what you highlighted.

### 4. Rabbit Hole Score
Before committing 45 minutes to a colossal Wikipedia tangent, glance at the "Rabbit Hole Score". It gauges the exact complexity and depth of the page (link density, word count, endless scroll implementation, embedded videos) and provides a rating to warn you of potential time-sinks.

### 5. Local Journaling & Tagging
Highlight any piece of text on the web, right-click, and hit **📌 Save to Focus Lens Journal**. All your clips are stored locally on your device where they can be searched, filtered by dynamically generated topic tags, and exported later as a JSON payload for your master notes. 

---

## 🛠 Usage & Installation

### Extension Setup
Since Focus Lens is actively in development, you can easily load it into Chrome locally:
1. Open Google Chrome and navigate to `chrome://extensions`.
2. Turn on **Developer mode** via the toggle switch in the top right.
3. Click the **Load unpacked** button.
4. Select the `focus-lens` project directory.
5. The extension is now installed! You can pin it to your browser toolbar for quick access. 

### Activating the AI Companion
1. Click the Focus Lens icon in your extension bar. 
2. Click **📋 Open Side Panel**.
3. In the header of the side panel, click the settings gear (⚙️) icon.
4. Go to **🤖 AI Integration** and paste your API key (Google Gemini or NVIDIA NIM). This is stored locally in your browser's persistent storage. 
5. Test the connection. If successful, your AI functionality is instantly booted up.

---

## 📏 Limitations
- **Local Storage Limitations**: Focus Lens Journals are restricted strictly to Google Chrome's `chrome.storage.local` capacity quotas. Very robust power-users may fill this cap after thousands of heavily tagged quotes.
- **AI Rate Limits**: Depending on the specific free API limits of the provider you chose (Gemini / NVIDIA), you may be heavily throttled (e.g., 15-40 RPM). The extension accounts for this by reading response headers and caching AI queries to reduce load, but you will still hit local rate limits on free plans if you scroll very quickly.
- **Viewport Execution Boundaries**: Cross-origin (`<iframe>`) frames like external YouTube embeds or nested third-party documents are not extracted into the AI or TF-IDF contexts due to strict browser security boundaries (`CORS`).

---

*Focus Lens — Don't fall into the rabbit hole unprepared.*
