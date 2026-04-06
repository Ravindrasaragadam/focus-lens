const fs = require('fs');
const path = require('path');

// Mock a global environment for tfidf
const globalThis = {
  TFIDF: {}
};

// Load the tfidf.js file
const tfidfContent = fs.readFileSync(path.join(__dirname, '../lib/tfidf.js'), 'utf8');
eval(tfidfContent);

const sampleText = \`
IPL 2026: Sameer Rizvi top of Orange Cap table and Ravi Bishnoi leader on Purple Cap list. 
Sameer Rizvi has been in sensational form this season for Chennai Super Kings. 
The young batter is currently leading the race for the Orange Cap with 450 runs in just 8 matches. 
Meanwhile, LSG spinner Ravi Bishnoi has taken 15 wickets to lead the Purple Cap standings.
IPL 2026 is seeing many youngsters shine. Sameer Rizvi is the most prominent of them.
The Orange Cap table is updated after every match. Ravi Bishnoi is also performing well.
\`;

const keywords = globalThis.TFIDF.extractKeywords(sampleText, 8, "IPL 2026: Sameer Rizvi and Ravi Bishnoi");
console.log("Current Keywords:", keywords);

const ideal = ["sameer rizvi", "orange cap", "ravi bishnoi", "purple cap", "ipl 2026"];
const found = keywords.map(k => k.term.toLowerCase());
const matches = ideal.filter(i => found.some(f => f.includes(i)));

console.log(\`Matches: \${matches.length} / \${ideal.length}\`);
