/**
 * Focus Lens — TF-IDF Keyword Extraction Engine (v2 — Quality Overhaul)
 * Better filtering, structured data boost, proper noun detection
 */

const STOP_WORDS = new Set([
  'a','about','above','after','again','against','all','am','an','and','any','are',
  "aren't",'as','at','be','because','been','before','being','below','between','both',
  'but','by','can','cannot',"can't",'could',"couldn't",'did',"didn't",'do','does',
  "doesn't",'doing',"don't",'down','during','each','few','for','from','further','get',
  'got','had',"hadn't",'has',"hasn't",'have',"haven't",'having','he',"he'd","he'll",
  "he's",'her','here',"here's",'hers','herself','him','himself','his','how',"how's",
  'i',"i'd","i'll","i'm","i've",'if','in','into','is',"isn't",'it',"it's",'its',
  'itself',"let's",'me','more','most',"mustn't",'my','myself','no','nor','not','of',
  'off','on','once','only','or','other','ought','our','ours','ourselves','out','over',
  'own','same',"shan't",'she',"she'd","she'll","she's",'should',"shouldn't",'so',
  'some','such','than','that',"that's",'the','their','theirs','them','themselves',
  'then','there',"there's",'these','they',"they'd","they'll","they're","they've",
  'this','those','through','to','too','under','until','up','very','was',"wasn't",'we',
  "we'd","we'll","we're","we've",'were',"weren't",'what',"what's",'when',"when's",
  'where',"where's",'which','while','who',"who's",'whom','why',"why's",'will','with',
  "won't",'would',"wouldn't",'you',"you'd","you'll","you're","you've",'your','yours',
  'yourself','yourselves'
]);

// Generic web/UI terms to ALWAYS filter out
const WEB_NOISE = new Set([
  'also','just','like','one','two','three','four','five','six','seven','eight','nine','ten',
  'use','used','using','well','new','way','may','many','much','even','back','make','made',
  'still','find','know','take','come','see','think','look','want','give','first','last',
  'long','great','little','right','old','big','high','different','small','large','next',
  'early','young','important','public','bad','good','best','better','sure','thing','things',
  'need','every','left','part','time','year','place','number','people','work','point','say',
  'said','says','going','went','really','already','since','around','without','however',
  'another','world','help','keep','end','might','must','let','put','tell','set','try',
  'ask','run','call','kind','hand','show','head','begin','began','begun','turn','real',
  'seem','move','live','found','day','came','state','never','become','always','often','done',
  // Web-specific noise
  'www','http','https','com','org','net','html','page','article','click','site','website',
  'menu','search','home','link','links','share','read','post','please','copyright','reserved',
  'contact','privacy','policy','terms','service','sign','login','register','account',
  'follow','subscribe','comment','comments','reply','loading','error','content','close',
  'open','view','img','src','alt','div','span','class','style','data','list','video',
  'watch','add','top','see','user','users','create','update','delete','edit','save',
  'cancel','submit','btn','button','form','input','select','option','text','title',
  'name','type','value','item','items','group','info','details','section','panel',
  'container','wrapper','row','col','column','grid','flex','block','inline','none',
  'display','hidden','visible','show','hide','toggle','active','disabled','enabled',
  'primary','secondary','default','custom','general','main','sub','total','count',
  'full','empty','true','false','null','undefined','function','object','array',
  'get','set','has','map','filter','reduce','sort','push','pop','shift','length',
  'index','key','id','url','api','json','xml','css','html','javascript','script',
  'based','related','information','available','provide','including','within',
  'currently','recently','popular','trending','featured','suggested','recommended',
  'previous','next','start','end','ago','today','yesterday','tomorrow','week','month',
  'january','february','march','april','june','july','august','september','october',
  'november','december','monday','tuesday','wednesday','thursday','friday','saturday','sunday',
  'photo','photos','image','images','picture','pictures','gallery',
  'log','sign','join','free','premium','upgrade','download','upload',
  'official','original','season','episode','episodes','series','watch','trailer',
  'million','billion','percent','rate','rates','average','score','scores',
  'review','reviews','rating','ratings','star','stars','vote','votes',
  'min','max','hour','hours','minute','minutes','second','seconds',
  // Common general English words safely ignored 
  'make','know','way','things','does','going','think','see','saw','come','came',
  'take','took','put','look','looked','find','found','give','gave','tell','told',
  'work','worked','call','called','try','tried','ask','asked','need','needed',
  'feel','felt','become','leave','put','mean','keep','let','begin','show','hear',
  'play','run','move','live','believe','bring','happen','write','provide','sit',
  'stand','lose','pay','meet','include','continue','set','learn','change','lead',
  'understand','watch','follow','stop','create','speak','read','allow','add',
  'spend','grow','open','walk','win','offer','remember','love','consider','appear',
  'buy','wait','serve','die','send','expect','build','stay','fall','cut','reach',
  'kill','remain','suggest','raise','pass','sell','require','report','decide','pull',
  // News/Story specific noise
  'story','leader','list','table','tracker','updates','latest','live','news','read','more',
  'related','topics','follow','share','copy','link','back','top','home','sign','join',
  'subscribe','membership','account','profile','settings','help','support','contact'
]);

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter(word =>
      word.length > 2 && word.length < 30 &&
      !STOP_WORDS.has(word) && !WEB_NOISE.has(word) &&
      !/^\d+$/.test(word) && !/^['-]+$/.test(word)
    );
}

/**
 * Extract proper nouns and named entities from RAW text (before lowercasing)
 * Capitalized words that aren't at sentence starts are likely proper nouns
 */
function extractProperNouns(rawText) {
  const properNouns = {};
  // Match capitalized words not at sentence starts
  const sentences = rawText.split(/[.!?]\s+/);
  for (const sentence of sentences) {
    const words = sentence.trim().split(/\s+/);
    // Skip first word (sentence start)
    for (let i = 1; i < words.length; i++) {
      const word = words[i].replace(/[^a-zA-Z'-]/g, '');
      if (word.length > 2 && /^[A-Z][a-z]/.test(word) && !STOP_WORDS.has(word.toLowerCase())) {
        const lower = word.toLowerCase();
        if (!WEB_NOISE.has(lower)) {
          properNouns[lower] = (properNouns[lower] || 0) + 1;
        }
      }
    }

    // Also capture multi-word proper nouns (2-4 consecutive capitalized words or numbers)
    for (let i = 1; i < words.length - 1; i++) {
      const phraseParts = [];
      for (let j = 0; j < 4 && (i + j) < words.length; j++) {
        const rawW = words[i + j];
        // Dynamic check: word is capitalized OR it's a 4-digit year/number following a capitalized word
        const isCapitalized = /^[A-Z]/.test(rawW);
        const isYear = /^\d{4}$/.test(rawW);
        const cleanW = rawW.replace(/[^a-zA-Z0-9]/g, '');

        if (cleanW.length >= 2 && (isCapitalized || (isYear && phraseParts.length > 0))) {
          phraseParts.push(cleanW);
          if (phraseParts.length > 1) {
            const phrase = phraseParts.join(' ').toLowerCase();
            properNouns[phrase] = (properNouns[phrase] || 0) + (phraseParts.length * 0.8);
          }
        } else {
          break;
        }
      }
    }
  }
  return properNouns;
}

function termFrequency(tokens) {
  const freq = {};
  const total = tokens.length;
  for (const token of tokens) freq[token] = (freq[token] || 0) + 1;
  for (const term in freq) freq[term] = freq[term] / total;
  return freq;
}

function approximateIDF(tf, totalTerms) {
  const idf = {};
  for (const term in tf) {
    const rawCount = tf[term] * totalTerms;
    if (rawCount <= 1) idf[term] = 1.0;
    else if (rawCount <= 3) idf[term] = 3.0;
    else if (rawCount <= 8) idf[term] = 2.5;
    else if (rawCount <= 15) idf[term] = 1.8;
    else idf[term] = 1.0;
  }
  return idf;
}

/**
 * Extract top keywords from text using TF-IDF + structured data + proper nouns
 * @param {string} text - The input text to analyze
 * @param {number} topN - Number of keywords to return (default: 8)
 * @param {string} [headingText] - Optional heading/title text for boosting
 * @param {Object} [structured] - Optional structured data from JSON-LD/meta
 * @returns {Array<{term: string, score: number}>} Sorted keywords
 */
function extractKeywords(text, topN = 8, headingText = '', structured = null) {
  if (!text || text.trim().length < 30) return [];

  // Split by sentences to prevent cross-sentence bigrams
  const sentences = text.split(/[.!?\n]+/);
  const allTokens = [];

  for (const sentence of sentences) {
    const tokens = tokenize(sentence);
    allTokens.push(...tokens);
    // Generate bi-grams
    for (let i = 0; i < tokens.length - 1; i++) {
       if (tokens[i].length > 2 && tokens[i+1].length > 2) {
         allTokens.push(`${tokens[i]} ${tokens[i+1]}`);
       }
    }
    // Generate tri-grams
    for (let i = 0; i < tokens.length - 2; i++) {
       if (tokens[i].length > 2 && tokens[i+1].length > 2 && tokens[i+2].length > 2) {
         allTokens.push(`${tokens[i]} ${tokens[i+1]} ${tokens[i+2]}`);
       }
    }
  }

  if (allTokens.length < 5) return [];

  const tf = termFrequency(allTokens);
  const idf = approximateIDF(tf, allTokens.length);

  // Calculate TF-IDF scores
  const scores = {};
  for (const term in tf) {
    let score = tf[term] * (idf[term] || 1);
    
    // BOOST: N-grams get boosted because they carry more specific semantic meaning
    const wordCount = term.split(' ').length;
    if (wordCount === 2) score *= 3.0; 
    if (wordCount === 3) score *= 4.0;
    if (wordCount === 4) score *= 5.0;
    
    scores[term] = score;
  }

  // BOOST: Proper nouns (named entities) get MASSIVE boost
  const properNouns = extractProperNouns(text);
  for (const [noun, weight] of Object.entries(properNouns)) {
    if (weight >= 0.5) {
      if (scores[noun]) scores[noun] += (weight * 2.5);
      else scores[noun] = (weight * 1.5);
    }
  }

  // BOOST: Terms from headings/title (Extremely high priority)
  if (headingText) {
    const headingTokens = new Set(tokenize(headingText));
    // Also add the whole heading as a phrase if it's not too long
    const cleanHeading = headingText.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
    if (cleanHeading && cleanHeading.split(' ').length <= 5) {
      scores[cleanHeading] = (scores[cleanHeading] || 0) + 15.0;
    }

    for (const term of headingTokens) {
      if (scores[term]) scores[term] *= 8.0;
      else scores[term] = 2.0;
    }
  }

  // BOOST: Structured data keywords (highest priority)
  if (structured) {
    const structuredTerms = [];
    if (structured.name) structuredTerms.push(...tokenize(structured.name));
    if (structured.description) structuredTerms.push(...tokenize(structured.description).slice(0, 10));
    if (structured.keywords) {
      for (const kw of structured.keywords) {
        structuredTerms.push(...tokenize(kw));
        // Also add as-is if multi-word
        if (kw.includes(' ') || /^[A-Z]/.test(kw)) {
          const clean = kw.toLowerCase().trim();
          if (clean.length > 2 && !WEB_NOISE.has(clean)) {
            scores[clean] = (scores[clean] || 0) + 0.5;
          }
        }
      }
    }
    if (structured.genre) {
      for (const g of structured.genre.split(',')) {
        const clean = g.trim().toLowerCase();
        if (clean.length > 2) scores[clean] = (scores[clean] || 0) + 0.4;
      }
    }

    for (const term of structuredTerms) {
      if (scores[term]) scores[term] *= 2.5;
      else scores[term] = 0.25;
    }
  }

  // FILTER: Remove terms that are still too generic
  for (const term in scores) {
    if (WEB_NOISE.has(term) || STOP_WORDS.has(term)) delete scores[term];
    if (term.length <= 2) delete scores[term];
  }

  // Sort and return top N
  return Object.entries(scores)
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN)
    .map(([term, score]) => ({ term, score: Math.round(score * 1000) / 1000 }));
}

if (typeof globalThis !== 'undefined') {
  globalThis.TFIDF = { extractKeywords, tokenize };
}
