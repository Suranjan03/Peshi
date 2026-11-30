'use strict';
// Peshi server. Plain Node.js, no npm packages, so `docker compose up` needs no install step.
const http = require('http');
const fs = require('fs');
const path = require('path');
const nlu = require('./lib/nlu');

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
const AI_ON = API_KEY.length > 0 && !API_KEY.startsWith('your-');
const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'cases.json'), 'utf8'));
const GAZ = new nlu.Gazetteer(CASES);
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

// 15100 is NALSA's toll-free national legal aid helpline: free legal advice from panel lawyers,
// help getting a legal aid lawyer through the District Legal Services Authority, and legal aid application status.
const HELPLINE = 'राष्ट्रीय कानूनी सहायता हेल्पलाइन 15100';

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function spokenDate(iso) {
  const d = new Date(iso + 'T00:00:00');
  return `${d.getDate()} ${nlu.MONTH_NAMES_HI[d.getMonth()]}`;
}
function dateEn(iso) {
  const d = new Date(iso + 'T00:00:00');
  return `${d.getDate()} ${MONTHS_EN[d.getMonth()]}`;
}
// Every message has a Hindi version (spoken) and an English version (shown when the reader picks English).
const pair = (hi, en) => ({ hi, en });

// ---------- Matching ----------
function matchCases(f) {
  if (!f.prisoner) return { status: 'need', missing: 'prisoner' };
  let found = CASES.filter(c => c.prisonerName.hi === f.prisoner);
  if (f.father) found = found.filter(c => c.fatherName.hi === f.father);
  if (f.station) found = found.filter(c => c.policeStation.hi === f.station);
  if (f.month) found = found.filter(c => c.arrestMonth === f.month);
  if (f.jail) found = found.filter(c => c.jail.hi === f.jail);

  if (found.length === 0) return { status: 'none' };
  if (found.length > 1) {
    // Ask a question that separates the cases without revealing anyone else's details.
    const ask = !f.month ? 'month' : !f.station ? 'station' : 'father';
    return { status: 'many', count: found.length, ask };
  }
  const c = found[0];
  const enough = Boolean(f.father || f.station || f.month);
  if (!enough) return { status: 'need', missing: 'father' };
  return {
    status: 'one',
    caseId: c.id,
    readback: `${c.prisonerName.hi}, पिता ${c.fatherName.hi}, ${c.policeStation.hi} थाना, ${c.jail.hi}।`,
    readbackEn: `${c.prisonerName.en}, son of ${c.fatherName.en}, ${c.policeStation.en} police station, ${c.jail.en}.`
  };
}

// ---------- Spoken update (only after the family confirms the case) ----------
function composeUpdate(c) {
  const lines = [
    `अगली तारीख ${spokenDate(c.nextHearingDate)} को है।`,
    c.lastHearingSummary,
    c.nextAction
  ];
  if (c.familyMustAttend) lines.push('इस तारीख पर घर से किसी का कोर्ट आना ज़रूरी है।');
  lines.push(`यह जानकारी ${spokenDate(c.lastUpdatedAt)} तक की है।`);
  const linesEn = [`The next hearing is on ${dateEn(c.nextHearingDate)}.`, c.lastHearingSummaryEn, c.nextActionEn];
  if (c.familyMustAttend) linesEn.push('Someone from the family must attend court on this date.');
  linesEn.push(`This information is as of ${dateEn(c.lastUpdatedAt)}.`);
  return {
    lines, linesEn,
    card: {
      prisoner: c.prisonerName.hi, father: c.fatherName.hi, station: c.policeStation.hi,
      jail: c.jail.hi, court: c.court, nextDate: spokenDate(c.nextHearingDate),
      bail: { granted: 'ज़मानत मिल गई', pending: 'ज़मानत पर फ़ैसला बाकी', rejected: 'ज़मानत नहीं मिली' }[c.bailStatus],
      surety: c.suretyWords, mustAttend: c.familyMustAttend, updated: spokenDate(c.lastUpdatedAt),
      en: {
        prisoner: c.prisonerName.en, father: c.fatherName.en, court: c.courtEn, nextDate: dateEn(c.nextHearingDate),
        bail: { granted: 'Bail granted', pending: 'Bail decision pending', rejected: 'Bail refused' }[c.bailStatus],
        surety: c.suretyEn, updated: dateEn(c.lastUpdatedAt)
      }
    }
  };
}

// ---------- Answers to questions (rules first, Claude only if a key is set) ----------
function ruleAnswer(c, intent) {
  const d = spokenDate(c.nextHearingDate), de = dateEn(c.nextHearingDate);
  switch (intent) {
    case 'nextdate':
      return c.familyMustAttend
        ? pair(`अगली तारीख ${d} को है। उस दिन घर से किसी का आना ज़रूरी है।`, `The next hearing is on ${de}. Someone from the family must attend.`)
        : pair(`अगली तारीख ${d} को है। उस दिन परिवार का आना ज़रूरी नहीं है।`, `The next hearing is on ${de}. The family does not need to attend.`);
    case 'bail':
      if (c.bailStatus === 'granted') return pair(`ज़मानत मिल चुकी है। रिहाई के लिए ${c.suretyWords} की श्योरिटी देनी होगी।`, `Bail has been granted. For release, someone must stand surety for ${c.suretyEn}.`);
      if (c.bailStatus === 'rejected') return pair('इस कोर्ट ने ज़मानत नहीं दी है। ऊपर की अदालत में अर्ज़ी दी जा सकती है। इसके लिए मुफ़्त कानूनी सहायता हेल्पलाइन 15100 पर कॉल करें।', 'This court has refused bail. You can apply to a higher court; call the free legal aid helpline, 15100, for help.');
      return pair('ज़मानत पर अभी फ़ैसला नहीं हुआ है। अगली तारीख पर सुनवाई हो सकती है।', 'There is no decision on bail yet. It may be heard on the next date.');
    case 'surety':
      return pair('श्योरिटी का मतलब है कि कोई व्यक्ति कोर्ट को भरोसा देता है कि आरोपी हर तारीख पर आएगा। अगर वह नहीं आया, तो उस व्यक्ति को तय रकम भरनी पड़ सकती है।',
        'Surety means a person assures the court that the accused will attend every hearing. If he does not, that person may have to pay the set amount.');
    case 'chargesheet':
      return pair('चार्ज शीट मतलब पुलिस ने अपनी जांच की रिपोर्ट कोर्ट को दे दी है। इसके बाद कोर्ट तय करता है कि मुकदमा कैसे आगे चलेगा।',
        'A charge sheet means the police have given the court their investigation report. The court then decides how the trial will proceed.');
    case 'adjourn':
      return pair('तारीख आगे बढ़ने का मतलब है कि उस दिन सुनवाई नहीं हुई और कोर्ट ने नई तारीख दे दी।', 'An adjournment means there was no hearing that day and the court gave a new date.');
    case 'todo':
      return pair(c.nextAction, c.nextActionEn);
    case 'help':
      return pair('15100 राष्ट्रीय विधिक सेवा प्राधिकरण, यानी नालसा की मुफ़्त कानूनी सहायता हेल्पलाइन है। वहाँ मुफ़्त कानूनी सलाह मिलती है, और ज़िला विधिक सेवा प्राधिकरण से मुफ़्त सरकारी वकील दिलाने में मदद मिलती है।',
        '15100 is the free legal aid helpline of the National Legal Services Authority (NALSA). It gives free legal advice and helps you get a free legal aid lawyer through the District Legal Services Authority.');
    case 'outcome':
      return pair('यह जज तय करेंगे, मैं इसका अंदाज़ा नहीं लगा सकती। मुफ़्त कानूनी सलाह के लिए कानूनी सहायता हेल्पलाइन 15100 पर कॉल करें।', 'The judge will decide that; I cannot predict it. For free legal advice, call the legal aid helpline, 15100.');
    default:
      return null;
  }
}

async function claudeAnswer(c, question) {
  const system = [
    'You are Peshi, a calm voice assistant for families of undertrial prisoners in India.',
    'Answer ONLY from the case record given. Reply in simple spoken Hindi in Devanagari, at most two short sentences.',
    'Explain legal terms as everyday actions. Never predict outcomes or give legal advice; for advice, point to NALSA\'s free legal aid helpline 15100, which gives free legal advice and helps get a legal aid lawyer through the District Legal Services Authority.',
    'If the record does not contain the answer, say you do not know and suggest calling the legal aid helpline 15100.'
  ].join(' ');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: MODEL, max_tokens: 300, system,
      messages: [{ role: 'user', content: `Case record: ${JSON.stringify(c)}\n\nFamily's question: ${question}` }]
    }),
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error('AI request failed: ' + res.status);
  const data = await res.json();
  return (data.content || []).map(b => b.text || '').join(' ').trim();
}

// ---------- HTTP plumbing ----------
function send(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = 1e5) {
  return new Promise((resolve) => {
    let raw = '';
    let tooBig = false;
    req.on('data', ch => { if (tooBig) return; raw += ch; if (raw.length > limit) { tooBig = true; raw = ''; } });
    req.on('error', () => resolve({}));
    req.on('end', () => { if (tooBig) return resolve({}); try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); } });
  });
}

function serveStatic(req, res) {
  let urlPath;
  try { urlPath = decodeURIComponent(req.url.split('?')[0]); }
  catch { return send(res, 400, { error: 'bad path' }); }   // malformed %-encoding must not crash the server
  const file = path.normalize(path.join(PUBLIC, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'forbidden' });
  fs.readFile(file, (err, buf) => {
    if (err) {
      // Unknown paths fall back to the app's main screen.
      return fs.readFile(path.join(PUBLIC, 'index.html'), (e2, html) => {
        res.writeHead(e2 ? 500 : 200, { 'content-type': MIME['.html'] }); res.end(html || 'Peshi failed to load');
      });
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

const routes = {
  'GET /api/status': async () => ({
    ok: true, ai: AI_ON, model: AI_ON ? MODEL : null,
    message: AI_ON ? 'AI key set' : 'AI key not set: using built-in rules'
  }),

  'POST /api/understand': async (b) => {
    const text = String(b.text || '').slice(0, 500);
    const { normalised, fields } = nlu.extractFields(text, GAZ);
    const out = {
      normalised, fields,
      yesNo: nlu.yesNo(text), fieldChoice: nlu.fieldChoice(text),
      distress: nlu.isDistressed(text), intent: nlu.intent(text)
    };
    if (b.suggestFor && GAZ.entries[b.suggestFor]) out.suggestions = GAZ.suggest(b.suggestFor, text);
    return out;
  },

  'POST /api/options': async (b) => ({ options: GAZ.entries[b.field] ? GAZ.list(b.field) : [] }),

  'POST /api/match': async (b) => matchCases(b.fields || {}),

  'POST /api/case': async (b) => {
    const c = CASES.find(x => x.id === b.caseId);
    if (!c || b.confirmed !== true) return { error: 'Case is shared only after the family confirms it.' };
    return composeUpdate(c);
  },

  'POST /api/ask': async (b) => {
    const c = CASES.find(x => x.id === b.caseId);
    if (!c) return { answer: 'पहले केस ढूंढ़ना होगा। नाम, पिता का नाम और थाना बताइए।', answerEn: 'First we need to find the case. Tell me the name, father\'s name and police station.' };
    const question = String(b.text || '').slice(0, 500);
    const it = nlu.intent(question);
    const rule = ruleAnswer(c, it);
    if (rule) return { answer: rule.hi, answerEn: rule.en, intent: it, source: 'rules' };
    if (AI_ON) {
      try { return { answer: await claudeAnswer(c, question), source: 'ai' }; }
      catch (e) { console.error(e.message); }
    }
    return {
      answer: 'यह मैं अभी नहीं बता सकती। आप अगली तारीख, ज़मानत, श्योरिटी या चार्ज शीट के बारे में पूछ सकती हैं। कानूनी सलाह के लिए कानूनी सहायता हेल्पलाइन 15100 पर कॉल करें।',
      answerEn: 'I can\'t answer that yet. You can ask about the next date, bail, surety or the charge sheet. For legal advice, call the legal aid helpline, 15100.',
      source: 'fallback'
    };
  }
};

const server = http.createServer(async (req, res) => {
  const key = `${req.method} ${req.url.split('?')[0]}`;
  if (routes[key]) {
    try {
      const body = req.method === 'POST' ? await readBody(req) : {};
      return send(res, 200, await routes[key](body));
    } catch (e) {
      console.error(e);
      return send(res, 500, { error: 'Something went wrong on the server. Try again.' });
    }
  }
  if (req.method === 'GET') {
    try { return serveStatic(req, res); }
    catch (e) { console.error(e); return send(res, 500, { error: 'Could not load the page.' }); }
  }
  send(res, 404, { error: 'not found' });
});

process.on('unhandledRejection', (e) => console.error('Unhandled:', e));

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Peshi is running on http://localhost:${PORT}`);
    console.log(AI_ON ? `AI answers on (${MODEL})` : 'AI key not set: using built-in rules only');
  });
}

// Vercel runs each file in api/ as a separate function and serves public/ as static files.
// This adapter lets those functions reuse the same routes as the Docker server.
async function vercelHandler(req, res) {
  const key = `${req.method} ${(req.url || '').split('?')[0].replace(/\/$/, '')}`;
  if (!routes[key]) return send(res, 404, { error: 'not found' });
  try {
    let body = {};
    if (req.method === 'POST') {
      const pre = req.body;                     // Vercel usually parses JSON bodies already
      if (pre && typeof pre === 'object' && !Buffer.isBuffer(pre)) body = pre;
      else if (typeof pre === 'string' || Buffer.isBuffer(pre)) { try { body = JSON.parse(String(pre)); } catch { body = {}; } }
      else body = await readBody(req);
    }
    return send(res, 200, await routes[key](body));
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: 'Something went wrong on the server. Try again.' });
  }
}

module.exports = { matchCases, composeUpdate, ruleAnswer, server, vercelHandler };
