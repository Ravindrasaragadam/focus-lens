const fs = require('fs');
eval(fs.readFileSync('lib/tfidf.js', 'utf8'));

fetch('https://www.espncricinfo.com/story/ipl-2026-sameer-rizvi-top-of-orange-cap-table-and-ravi-bishnoi-leader-on-purple-cap-list-1530732')
  .then(res => res.text())
  .then(text => {
    // Basic text extraction without HTML
    const cleanText = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const kw = TFIDF.extractKeywords(cleanText, 8);
    console.log(kw);
  });
