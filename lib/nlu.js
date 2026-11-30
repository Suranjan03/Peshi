'use strict';
// Peshi's built-in language understanding. Works with no API key.
// Handles Devanagari and romanised Hindi, Awadhi/Bhojpuri dialect words and Hinglish.

// Dialect lexicon: regional word -> standard Hindi word used by the rules below.
const DIALECT = [
  [/\b(hamaar|hamar|humra|hamra)\b/g, 'mera'],
  [/(हमार|हमरा|हमर|हमनी के)/g, 'मेरा'],
  [/\b(bitwa|betwa|laika|laikwa|lalla)\b/g, 'beta'],
  [/(बिटवा|बेटवा|लइका|लईका|लड़िका|ललवा)/g, 'बेटा'],
  [/\b(thanna|thane)\b/g, 'thana'],
  [/(थन्ना|थनवा)/g, 'थाना'],
  [/\b(bel|bail|jamaanat|jamanat|zamanat)\b/g, 'jamanat'],
  [/(बेल|जमानत|ज़मानत|जमानत)/g, 'ज़मानत'],
  [/\b(tarikh|tareekh|tarik|peshi)\b/g, 'tarikh'],
  [/(तारिख|तारीख़|तरीख|पेशी)/g, 'तारीख'],
  [/(ले गइल|ले गए|ले गये|उठा ले गए|पकड़ ले गए|पकड़ के ले गए)/g, 'ले गए'],
  [/(कहाँ बा|कहां बा)/g, 'कहाँ है']
];

const MONTHS = [
  ['जनवरी', 'january', 'jan'], ['फरवरी', 'फ़रवरी', 'february', 'feb'], ['मार्च', 'march', 'mar'],
  ['अप्रैल', 'april', 'apr'], ['मई', 'may'], ['जून', 'june', 'jun'], ['जुलाई', 'july', 'jul'],
  ['अगस्त', 'august', 'aug'], ['सितंबर', 'सितम्बर', 'september', 'sep'], ['अक्टूबर', 'अक्तूबर', 'october', 'oct'],
  ['नवंबर', 'नवम्बर', 'november', 'nov'], ['दिसंबर', 'दिसम्बर', 'december', 'dec']
];
const MONTH_NAMES_HI = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];

function normaliseDialect(text) {
  let t = ' ' + String(text || '').toLowerCase() + ' ';
  for (const [re, rep] of DIALECT) t = t.replace(re, rep);
  return t.replace(/\s+/g, ' ').trim();
}

// Collapse spelling variation so "Ramesh", "Rames", "रमेश" and "रमेस" land close together.
function fold(word) {
  let w = String(word || '').toLowerCase().trim();
  if (/[\u0900-\u097F]/.test(w)) {
    return w.replace(/\u093C/g, '')          // nukta
      .replace(/\u0901/g, '\u0902')            // chandrabindu -> anusvara
      .replace(/\u0940/g, '\u093F')            // ii -> i
      .replace(/\u0942/g, '\u0941')            // uu -> u
      .replace(/ई/g, 'इ').replace(/ऊ/g, 'उ')
      .replace(/श|ष/g, 'स')
      .replace(/[।,.?!]/g, '');
  }
  w = w.replace(/[^a-z ]/g, '')
    .replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u')
    .replace(/sh/g, 's').replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j');
  if (w.length > 4 && w.endsWith('a')) w = w.slice(0, -1);
  return w;
}

function editDistance(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function similar(a, b) {
  const fa = fold(a), fb = fold(b);
  if (!fa || !fb) return false;
  if (fa === fb) return true;
  // Devanagari counts vowel signs as characters, so it needs a longer word before allowing a typo.
  const isDeva = /[\u0900-\u097F]/.test(fa + fb);
  const allowed = Math.max(fa.length, fb.length) >= (isDeva ? 6 : 5) ? 1 : 0;
  return editDistance(fa, fb) <= allowed;
}

function tokens(text) {
  return String(text).split(/[\s,।.?!;:"'()“”‘’]+/).filter(Boolean);
}

// All 1- to 3-word windows, so multi-word places like "गांधी मैदान" can match.
function ngrams(toks) {
  const out = [];
  for (let n = 3; n >= 1; n--) {
    for (let i = 0; i + n <= toks.length; i++) out.push(toks.slice(i, i + n).join(' '));
  }
  return out;
}

class Gazetteer {
  constructor(cases) {
    this.entries = { prisoner: [], father: [], station: [], jail: [] };
    const add = (field, obj) => {
      const forms = [obj.hi, obj.en, ...(obj.variants || [])];
      let e = this.entries[field].find(x => x.canonical === obj.hi);
      if (!e) { e = { canonical: obj.hi, en: obj.en, forms: [] }; this.entries[field].push(e); }
      for (const f of forms) if (!e.forms.includes(f)) e.forms.push(f);
    };
    for (const c of cases) {
      add('prisoner', c.prisonerName); add('father', c.fatherName);
      add('station', c.policeStation); add('jail', c.jail);
    }
  }

  find(field, grams) {
    for (const g of grams) {
      for (const e of this.entries[field]) {
        if (e.forms.some(f => similar(f, g))) return e.canonical;
      }
    }
    return null;
  }

  // Closest known spellings, offered as tap buttons after repeated mishearing.
  suggest(field, text, limit = 2) {
    const grams = ngrams(tokens(normaliseDialect(text)));
    const scored = this.entries[field].map(e => {
      let best = 99;
      for (const f of e.forms) for (const g of grams) best = Math.min(best, editDistance(fold(f), fold(g)));
      return { canonical: e.canonical, en: e.en, score: best };
    });
    return scored.sort((a, b) => a.score - b.score).slice(0, limit);
  }

  list(field) { return this.entries[field].map(e => ({ canonical: e.canonical, en: e.en })); }
}

function findMonth(text) {
  const toks = tokens(text).map(t => t.toLowerCase());
  for (let i = 0; i < MONTHS.length; i++) {
    if (MONTHS[i].some(m => toks.includes(m))) return i + 1;
  }
  return null;
}

// "Raju, Ramesh ka ladka" -> the name before "ka/की/के + beta/ladka" is the father, if roles are ambiguous.
function extractFields(text, gaz) {
  const norm = normaliseDialect(text);
  const grams = ngrams(tokens(norm));
  const fields = {
    prisoner: gaz.find('prisoner', grams),
    father: gaz.find('father', grams),
    station: gaz.find('station', grams),
    jail: gaz.find('jail', grams),
    month: findMonth(norm)
  };
  for (const k of Object.keys(fields)) if (fields[k] == null) delete fields[k];
  return { normalised: norm, fields };
}

const YES = ['हाँ', 'हां', 'हा', 'जी', 'सही', 'ठीक', 'बिल्कुल', 'बिलकुल', 'हओ', 'हव', 'haan', 'han', 'ha', 'haa', 'ji', 'sahi', 'yes', 'theek', 'thik', 'ok', 'okay'];
const NO = ['नहीं', 'नही', 'ना', 'गलत', 'ग़लत', 'नाहीं', 'nahi', 'nahin', 'nai', 'na', 'galat', 'no', 'wrong'];

function yesNo(text) {
  const toks = tokens(normaliseDialect(text));
  if (toks.some(t => NO.includes(t))) return 'no';
  if (toks.some(t => YES.includes(t))) return 'yes';
  return null;
}

// Which field does the user say is wrong? Father is checked first because "पिता का नाम" also contains "नाम".
function fieldChoice(text) {
  const t = normaliseDialect(text);
  if (/(पिता|बाप|बापू|पापा|father|pita|baap|papa)/.test(t)) return 'father';
  if (/(थाना|पुलिस|thana|police|station)/.test(t)) return 'station';
  if (/(महीना|महीने|month|mahina)/.test(t)) return 'month';
  if (/(जेल|jail)/.test(t)) return 'jail';
  if (/(नाम|name|naam|बेटा|beta)/.test(t)) return 'prisoner';
  return null;
}

const DISTRESS = /(समझ नहीं|समझ नही|कुछ समझ|घबरा|डर लग|रो रही|रो रहे|क्या करूँ|क्या करूं|samajh nahi|kuch samajh|ghabra|dar lag|kya karu)/;
function isDistressed(text) { return DISTRESS.test(normaliseDialect(text)); }

const INTENTS = [
  ['repeat', /(दोबारा|दुबारा|फिर से|फिरसे|एक बार और|dobara|dubara|phir se|repeat)/],
  ['outcome', /(छूटेगा|छूट जाएगा|छुटेगा|सज़ा होगी|सजा होगी|बरी|कब घर|कब आएगा|chhutega|saza|bari)/],
  ['chargesheet', /(चार्ज|चार्जशीट|आरोप पत्र|charge|chaarj|chargesheet)/],
  ['surety', /(श्योरिटी|श्यूरिटी|शुरिटी|ज़मानतदार|जमानतदार|बॉन्ड|बांड|surety|bond)/],
  ['adjourn', /(स्थगित|टल गई|टल गया|आगे बढ़|adjourn)/],
  ['nextdate', /(तारीख|कब है|कब पेशी|अगली|date|tarikh|kab hai|agli)/],
  ['bail', /(ज़मानत|jamanat)/],
  ['todo', /(क्या करना|क्या करें|क्या करूँ|क्या करूं|करना होगा|kya karna|kya karen)/],
  ['help', /(वकील|मदद|सहायता|lawyer|vakil|madad|help)/]
];

function intent(text) {
  const t = normaliseDialect(text);
  for (const [name, re] of INTENTS) if (re.test(t)) return name;
  return null;
}

module.exports = {
  Gazetteer, extractFields, yesNo, fieldChoice, isDistressed, intent,
  normaliseDialect, fold, editDistance, similar, MONTH_NAMES_HI
};
