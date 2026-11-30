'use strict';
// Peshi voice flow. Browser speech recognition (hi-IN) + speech synthesis, no keys needed.
(() => {
  const $ = (id) => document.getElementById(id);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const CONFIDENCE_FLOOR = 0.6;
  const HARD_FLOOR = 0.35;
  const BARGE_GAP_MS = 400;   // wait after cutting Peshi off, so the mic does not catch its echo
  const SILENCE_MS = 6000;

  // Every line is a pair: [Hindi, spoken and shown in Hindi mode; English, shown in English mode].
  const SAY = {
    greet: ['नमस्ते, मैं पेशी हूँ। जिनके केस के बारे में जानना है, उनका नाम, पिता का नाम और थाना बताइए।', 'Hello, I am Peshi. Tell me the name of the person whose case you want to know about, their father\'s name and the police station.'],
    unclear: ['आवाज़ साफ़ नहीं आई। फ़ोन थोड़ा पास लाकर दोबारा बोलिए।', 'I couldn\'t hear that clearly. Bring the phone a little closer and say it again.'],
    listening: ['मैं सुन रही हूँ, बोलिए।', 'I\'m listening, go ahead.'],
    goodbye: ['जब चाहें, माइक दबाकर फिर बोलिए।', 'Whenever you\'re ready, press the button and speak again.'],
    calm: ['घबराइए मत, मैं धीरे-धीरे बताऊँगी।', 'Don\'t worry, I\'ll explain slowly.'],
    confirmAgain: ['हाँ या नहीं बोलिए। क्या यही केस है?', 'Please say yes or no. Is this the case?'],
    whatWrong: ['क्या गलत है: नाम, पिता का नाम, या थाना?', 'What is wrong: the name, the father\'s name, or the police station?'],
    notFound: ['यह केस नहीं मिला। मुफ़्त कानूनी सहायता के लिए हेल्पलाइन 15100 पर कॉल करें। क्या दोबारा खोजें?', 'I couldn\'t find this case. For free legal aid, call the helpline 15100. Shall we search again?'],
    askMore: ['और कुछ पूछना हो तो बोलिए। जैसे, अगली तारीख कब है?', 'Ask anything else you want to know. For example, when is the next date?'],
    needCase: ['कॉल पाने के लिए पहले अपना केस ढूंढ़िए और पक्का कीजिए।', 'To get a call, first find and confirm your case.'],
    noMic: ['माइक की अनुमति नहीं मिली। ब्राउज़र में माइक की अनुमति दीजिए, या नीचे लिखकर बताइए।', 'Microphone permission was denied. Allow the microphone in the browser, or type below.'],
    noMicFound: ['माइक नहीं मिला। माइक जोड़िए, या नीचे लिखकर बताइए।', 'No microphone found. Connect one, or type below.'],
    noService: ['आवाज़ पहचानने की सेवा अभी नहीं मिल रही। नीचे लिखकर बताइए।', 'The speech service is not available right now. Please type below.'],
    oops: ['कुछ गड़बड़ हो गई। कृपया दोबारा बोलिए।', 'Something went wrong. Please say that again.'],
    callFailed: ['कॉल नहीं हो पाया। दोबारा कोशिश कीजिए।', 'The call could not go through. Please try again.'],
    retryAsk: ['हाँ या नहीं बोलिए। क्या दोबारा खोजें?', 'Please say yes or no. Shall we search again?'],
    byeHelp: ['ठीक है। मुफ़्त कानूनी सहायता के लिए 15100 पर कॉल करें।', 'All right. For free legal aid, call 15100.'],
    newCase: ['ठीक है, नया केस देखते हैं।', 'All right, let\'s look up the new case.'],
    hearAgain: ['दोबारा सुनना है? हाँ बोलिए।', 'Want to hear it again? Say yes.'],
    anyQuestion: ['ठीक है। कोई सवाल हो तो बोलिए।', 'All right. Ask if you have any questions.'],
    voiceTest: ['नमस्ते, मैं पेशी हूँ। क्या मेरी आवाज़ साफ़ सुनाई दे रही है?', 'Hello, I am Peshi. Can you hear my voice clearly?'],
    intro: ['नीचे “बोलिए” दबाइए और अपनी बात कहिए। जिनका केस है, उनका नाम, पिता का नाम और थाना बताइए।', 'Press “Speak” below and tell Peshi, in Hindi, the name of the person whose case it is, their father\'s name and the police station.']
  };
  const ASK = {
    prisoner: ['जिनका केस है, उनका नाम क्या है?', 'What is the name of the person whose case it is?'],
    father: ['उनके पिता का नाम क्या है?', 'What is their father\'s name?'],
    station: ['किस थाने की पुलिस ले गई थी?', 'Which police station took them?'],
    month: ['उन्हें किस महीने पुलिस ले गई थी?', 'In which month did the police take them?'],
    jail: ['वे किस जेल में हैं?', 'Which jail are they in?']
  };
  const join2 = (a, b, sep = ' ') => [a[0] + sep + b[0], a[1] + sep + b[1]];
  const ORDER = ['prisoner', 'father', 'station', 'month'];
  const COUNT = { 2: 'दो', 3: 'तीन', 4: 'चार' };
  const COUNT_EN = { 2: 'two', 3: 'three', 4: 'four' };

  const SAMPLES = [
    ['मेरा बेटा राजू, रमेश का लड़का, कोतवाली वाले मार्च में ले गए, लखनऊ जेल में है', 'Full description: my son Raju, Ramesh’s son, taken by Kotwali police in March'],
    ['मेरा बेटा राजू', 'Name only: Peshi finds two Rajus and asks a separating question'],
    ['मार्च', 'Answer to “which month?”'],
    ['हमार लइका सुनील, अमीनाबाद थाना', 'Awadhi: my boy Sunil, Aminabad police station'],
    ['हाँ जी', 'Yes, confirm the case'],
    ['नहीं, थाना गलत है', 'No, the police station is wrong'],
    ['चार्ज शीट का मतलब क्या है?', 'What does charge sheet mean?'],
    ['bail mil gayi kya?', 'Hinglish: has bail been granted?'],
    ['कब छूटेगा?', 'When will he be released? (Peshi will not predict)'],
    ['कुछ समझ नहीं आ रहा', 'I can’t understand anything (distress: Peshi slows down)']
  ];

  const S = {
    active: false, phase: 'idle', fields: {}, asking: null, caseId: null, update: null,
    lowConf: 0, silence: 0, misses: 0, rate: 0.9, rec: null, listening: false, timer: null, lastHeard: ''
  };

  // ---------- reading language ----------
  // Peshi always speaks Hindi. The reader can choose to read the screen in Hindi or English.
  const UI = {
    tagline: ['अदालत की ख़बर, आपकी बोली में', 'Court updates, in your own words'],
    kicker: ['पेशी कहती है', 'Peshi says'],
    spokenHi: ['', 'Spoken in Hindi'],
    caseTitle: ['केस का हाल', 'Case status'],
    caseEmpty: ['केस मिलने और पक्का होने के बाद उसकी जानकारी यहाँ दिखेगी।', 'Case details appear here once the case is found and confirmed.'],
    nextLabel: ['अगली तारीख', 'Next hearing'],
    name: ['नाम', 'Name'], court: ['अदालत', 'Court'], bail: ['ज़मानत', 'Bail'],
    surety: ['श्योरिटी', 'Surety'], attend: ['परिवार का आना', 'Family to attend'],
    samples: ['क्या बोलें?', 'What to say'], samplesSub: ['Sample phrases for testers', 'Tap one to try it'],
    type: ['बोल नहीं पा रहे? लिखकर बताइए', 'Can\'t speak? Type instead'],
    send: ['भेजें', 'Send'], placeholder: ['जैसे: मेरा बेटा राजू, रमेश का लड़का', 'In Hindi, e.g. मेरा बेटा राजू'],
    helpline: ['कानूनी सहायता हेल्पलाइन (नालसा): 15100', 'NALSA legal aid helpline: 15100'],
    newCase: ['नया केस', 'New case'], call: ['सुनवाई का कॉल', 'Hearing call'],
    step0: ['बताइए', 'Describe'], step1: ['पक्का कीजिए', 'Confirm'], step2: ['सुनिए', 'Hear update'], step3: ['पूछिए', 'Ask'],
    heard: ['आपने कहा', 'You said'], chose: ['आपने चुना', 'You chose'], typed: ['आपने लिखा', 'You typed'],
    listening: ['सुन रही हूँ…', 'Listening…'], speaking: ['बोल रही हूँ…', 'Speaking…'], idle: ['बोलिए', 'Speak'],
    calling: ['कॉल आ रहा है…', 'Incoming call…'], typeInstead: ['लिखकर बताइए', 'Type instead'], useChrome: ['Chrome खोलिए', 'Open in Chrome'],
    attendYes: ['ज़रूरी है', 'Required'], attendNo: ['ज़रूरी नहीं', 'Not required'],
    updated: ['जानकारी {d} तक की', 'Information as of {d}']
  };
  let LANG = 'hi';
  try { LANG = localStorage.getItem('peshiLang') === 'en' ? 'en' : 'hi'; } catch { /* storage blocked */ }
  const tr = (p) => (Array.isArray(p) ? (LANG === 'en' && p[1] ? p[1] : p[0]) : p);
  const ui = (key) => tr(UI[key]);

  // ---------- helpers ----------
  async function api(path, body) {
    const res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    if (!res.ok) throw new Error(`Server error ${res.status} on ${path}`);
    return res.json();
  }

  function setMic(state) {
    const mic = $('micBtn');
    mic.classList.toggle('listening', state === 'listening');
    mic.classList.toggle('speaking', state === 'speaking');
    S.micState = state;
    $('micState').textContent = ui(state);
  }

  // kind: 'heard' | 'chose' | 'typed' | null (raw text such as an in-progress transcript)
  function showHeard(text, kind) {
    S.heardLine = [text, kind || null];
    const h = $('heard'); h.hidden = false;
    h.textContent = kind ? `${ui(kind)}: ${text}` : text;
  }

  // Chips carry a Hindi value (what Peshi understands) and an English label for English readers.
  const CHIP = {
    yes: { v: 'हाँ', en: 'Yes' }, no: { v: 'नहीं', en: 'No' },
    name: { v: 'नाम', en: 'Name' }, father: { v: 'पिता का नाम', en: 'Father\'s name' }, station: { v: 'थाना', en: 'Police station' },
    qDate: { v: 'अगली तारीख कब है?', en: 'When is the next date?' }, qBail: { v: 'ज़मानत का क्या हुआ?', en: 'What happened with bail?' },
    qTodo: { v: 'अब क्या करना है?', en: 'What do we do now?' }
  };
  const chipLabel = (o) => (LANG === 'en' && o.en ? o.en : o.v);
  function showChips(options) {
    S.chips = options.map(o => (typeof o === 'string' ? { v: o } : o));
    const box = $('chips');
    box.innerHTML = '';
    for (const opt of S.chips) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = chipLabel(opt);
      b.addEventListener('click', () => { hideChips(); showHeard(chipLabel(opt), 'chose'); handle(opt.v, 1); });
      box.appendChild(b);
    }
    box.hidden = S.chips.length === 0;
  }
  function hideChips() { S.chips = []; $('chips').hidden = true; $('chips').innerHTML = ''; }

  function setStep(n) {
    S.step = n;
    document.querySelectorAll('.steps li').forEach((li, i) => {
      li.classList.toggle('done', i < n);
      li.classList.toggle('now', i === n);
    });
  }

  function renderSpoken() {
    const [hi, en] = S.said || SAY.intro;
    $('spoken').textContent = LANG === 'en' && en ? en : hi;
    $('spokenAltWrap').hidden = !(LANG === 'en' && en);
    $('spokenAlt').textContent = hi;
  }

  // ---------- speaking ----------
  let voice = null, ownCancel = false, sayTurn = 0;
  const live = [];            // Chrome drops utterances that get garbage-collected mid-speech
  // Best Hindi voices first. Google's Hindi voice in Chrome is the most reliable; some local
  // voices (e.g. Lekha when not fully installed) skip Devanagari and read only the numbers.
  const PREFERRED = [/google/i, /swara/i, /madhur/i, /kalpana/i, /hemant/i, /lekha/i];
  let hindiVoices = [];
  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    const all = speechSynthesis.getVoices();
    hindiVoices = all.filter(v => /^hi([-_]|$)/i.test(v.lang));
    hindiVoices.sort((a, b) => rank(a) - rank(b));
    let saved = null;
    try { saved = localStorage.getItem('peshiVoice'); } catch { /* storage blocked */ }
    voice = hindiVoices.find(v => v.name === saved) || hindiVoices[0] || null;
    showVoice(all.length);
  }
  function rank(v) {
    const i = PREFERRED.findIndex(re => re.test(v.name));
    return i === -1 ? PREFERRED.length : i;
  }
  function showVoice(loaded) {
    const note = $('voiceStatus');
    if (!note || !loaded) return;
    if (!voice) { note.textContent = 'No Hindi voice found on this device'; return; }
    note.textContent = hindiVoices.length > 1 ? `Voice: ${voice.name} (change)` : `Voice: ${voice.name}`;
  }
  // Tap the voice name to try the next Hindi voice; the choice is remembered on this device.
  function nextVoice() {
    if (hindiVoices.length < 2) return;
    voice = hindiVoices[(hindiVoices.indexOf(voice) + 1) % hindiVoices.length];
    try { localStorage.setItem('peshiVoice', voice.name); } catch { /* ignore */ }
    showVoice(true);
    say(SAY.voiceTest).catch(quiet);
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    speechSynthesis.addEventListener('voiceschanged', pickVoice);
  }

  // Voices load late in Chrome; wait up to 1.5 s the first time.
  let voicesWaited = false;
  function voicesReady() {
    return new Promise((resolve) => {
      if (voicesWaited || speechSynthesis.getVoices().length) return resolve();
      voicesWaited = true;
      const t = setTimeout(resolve, 1500);
      speechSynthesis.addEventListener('voiceschanged', () => { clearTimeout(t); resolve(); }, { once: true });
    });
  }

  // Some voices read punctuation aloud ("question mark", "comma"). Speak clean sentences instead:
  // split at sentence ends (the split gives the pause), strip every other symbol, and read the
  // helpline digit by digit the way people say phone numbers.
  function speakable(text) {
    return String(text)
      .replace(/15100/g, '1 5 1 0 0')
      .split(/[।|?!\n]+/)
      .map(chunk => chunk.replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  }

  class Superseded extends Error {}
  const quiet = (e) => { if (!(e instanceof Superseded)) console.error(e); };

  async function say(msg, en) {
    const pairMsg = Array.isArray(msg) ? msg : [msg, en || null];
    const text = pairMsg[0];
    S.said = pairMsg; renderSpoken();
    if (S.skipSay) return;       // user tapped to talk: show this line, but do not speak over them
    stopListening();
    if (!('speechSynthesis' in window)) return;
    await voicesReady();
    if (!voice) pickVoice();
    // Claim the turn first: the reply being spoken stops at once and its chain ends.
    const myTurn = ++sayTurn;
    // Chrome drops speech queued right after cancel(), so wait a moment after cancelling.
    if (speechSynthesis.speaking || speechSynthesis.pending) {
      ownCancel = true;
      speechSynthesis.cancel();
      await new Promise(r => setTimeout(r, 250));
    }
    if (myTurn !== sayTurn) throw new Superseded();   // an even newer reply arrived while waiting
    ownCancel = false;
    S.speaking = true;
    speechSynthesis.resume();  // Chrome can get stuck in a paused state
    const parts = speakable(text);
    setMic('speaking');
    await new Promise((resolve, reject) => {
      let i = 0;
      const next = () => {
        if (myTurn !== sayTurn) return reject(new Superseded());   // a newer reply took over
        if (i >= parts.length) { live.length = 0; S.speaking = false; setMic('idle'); return resolve(); }
        const part = parts[i++];
        speakPart(part, 0);
      };
      const speakPart = (part, attempt) => {
        const u = new SpeechSynthesisUtterance(part);
        live.push(u);
        u.lang = voice ? voice.lang : 'hi-IN'; u.rate = S.rate; u.volume = 1;
        if (voice) u.voice = voice;
        let done = false;
        const finish = () => { if (!done) { done = true; clearTimeout(guard); next(); } };
        // Some browsers never fire onend; never let the flow hang on that.
        const guard = setTimeout(finish, 2500 + part.length * 110 / S.rate);
        u.onend = finish;
        u.onerror = (e) => {
          // "interrupted" that we did not cause: say the same sentence once more instead of skipping it.
          if ((e.error === 'interrupted' || e.error === 'canceled') && !ownCancel && attempt < 1 && myTurn === sayTurn) {
            done = true; clearTimeout(guard);
            setTimeout(() => speakPart(part, attempt + 1), 150);
            return;
          }
          if (e.error !== 'interrupted' && e.error !== 'canceled') console.warn('Speech error:', e.error);
          finish();
        };
        speechSynthesis.speak(u);
      };
      next();
    });
  }

  // ---------- listening ----------
  function stopListening() {
    clearTimeout(S.timer);
    S.listening = false;
    if (S.rec) { try { S.rec.abort(); } catch { /* already stopped */ } S.rec = null; }
  }

  function listen() {
    if (!S.active) return;
    if (S.speaking) return;            // never open the mic while Peshi is talking (it would hear itself)
    const wait = (S.bargeAt || 0) + BARGE_GAP_MS - Date.now();
    if (wait > 0) { clearTimeout(S.gapTimer); S.gapTimer = setTimeout(listen, wait); return; }
    S.skipSay = false;
    if (!SR) {
      setMic('idle');
      $('micState').textContent = ui('typeInstead');
      document.querySelector('details.type').open = true;
      return;
    }
    stopListening();
    const rec = new SR();
    rec.lang = 'hi-IN'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    let gotFinal = false, heardSomething = false;

    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          gotFinal = true; S.listening = false; clearTimeout(S.timer);
          showHeard(r[0].transcript, 'heard');
          handle(r[0].transcript, r[0].confidence);
        } else interim += r[0].transcript;
      }
      if (interim) { heardSomething = true; S.lastHeard = interim; clearTimeout(S.timer); showHeard(interim + '…'); }
    };
    rec.onerror = (e) => recError(e).catch(quiet);
    const recError = async (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { S.listening = false; await say(SAY.noMic); document.querySelector('details.type').open = true; }
      else if (e.error === 'audio-capture') { S.listening = false; await say(SAY.noMicFound); document.querySelector('details.type').open = true; }
      else if (e.error === 'network') { S.listening = false; await say(SAY.noService); document.querySelector('details.type').open = true; }
    };
    rec.onend = () => {
      const wasListening = S.listening;
      S.listening = false; S.rec = null; clearTimeout(S.timer);
      if (!wasListening || gotFinal) return;
      if (heardSomething) handle(S.lastHeard, 0.5); else onSilence().catch(quiet);
    };

    S.timer = setTimeout(() => { try { rec.stop(); } catch { /* ignore */ } }, SILENCE_MS);
    try { rec.start(); S.rec = rec; S.listening = true; setMic('listening'); }
    catch { setMic('idle'); }
  }

  // ---------- what went wrong ----------
  async function onSilence() {
    if (!S.active) return;
    S.silence++;
    if (S.silence < 3) { await say(SAY.listening); return listen(); }
    S.silence = 0; S.active = false;
    await say(SAY.goodbye);
    setMic('idle');
  }

  async function onLowConfidence(text) {
    if (S.grace) { S.grace = false; S.lowConf = 0; showHeard('…'); return listen(); }
    S.lowConf++;
    if (S.lowConf < 2) { await say(SAY.unclear); return listen(); }
    S.lowConf = 0;
    const options = await choicesFor(text);
    if (options.length) {
      showChips(options);
      await say(`आवाज़ फिर साफ़ नहीं आई। नीचे बटन दबा सकती हैं: ${options.map(o => o.v).join(', ')}। या फिर से बोलिए।`,
        `I still couldn't hear clearly. You can tap a button below: ${options.map(o => o.en || o.v).join(', ')}. Or say it again.`);
    } else {
      await say(S.asking ? join2(SAY.unclear, ASK[S.asking]) : SAY.unclear);
    }
    listen();
  }

  async function choicesFor(text) {
    if (['confirm', 'retry', 'call'].includes(S.phase)) return [CHIP.yes, CHIP.no];
    if (S.phase === 'correct') return [CHIP.name, CHIP.father, CHIP.station];
    if (S.phase === 'qa') return [CHIP.qDate, CHIP.qBail, CHIP.qTodo];
    if (['prisoner', 'father', 'station'].includes(S.asking)) {
      const u = await api('/api/understand', { text: text || '', suggestFor: S.asking });
      return (u.suggestions || []).map(x => ({ v: x.canonical, en: x.en }));
    }
    return [];
  }

  // ---------- main dispatcher ----------
  // Errors (server down, network blip) must never leave the family in silence.
  async function handle(text, confidence = 1) {
    S.skipSay = false;               // a deliberate input always gets a spoken reply
    try { return await handleTurn(text, confidence); }
    catch (err) {
      if (err instanceof Superseded) return;   // a newer input took over; stay quiet
      console.error(err);
      await say(SAY.oops);
      return listen();
    }
  }

  // Did this utterance give a usable answer for the current step?
  function understood(u) {
    if (['confirm', 'retry', 'call'].includes(S.phase)) return Boolean(u.yesNo);
    if (S.phase === 'correct') return Boolean(u.fieldChoice);
    if (S.phase === 'qa') return Boolean(u.intent);
    return Object.keys(u.fields || {}).length > 0;
  }

  async function handleTurn(text, confidence = 1) {
    const flow = S.flow = (S.flow || 0) + 1;
    text = String(text || '').trim();
    if (!S.active) { S.active = true; if (S.phase === 'idle') { S.phase = 'collect'; S.asking = 'prisoner'; } }
    if (!text) return onSilence();
    S.silence = 0; S.lastHeard = text;
    // Chrome reports 0 when it has no score. A very low score is always treated as unclear.
    // Between that and 0.6 Peshi still never guesses: it accepts the words only if they are an
    // exact expected answer (a known name or month, a yes/no), and the read-back confirms the case.
    if (confidence > 0 && confidence < HARD_FLOOR) return onLowConfidence(text);   // errors handled by handle()

    const suggestFor = S.phase === 'collect' && ['prisoner', 'father', 'station'].includes(S.asking) ? S.asking : null;
    const u = await api('/api/understand', { text, suggestFor });
    if (flow !== S.flow) throw new Superseded();    // the user already moved on
    if (confidence > 0 && confidence < CONFIDENCE_FLOOR && !understood(u)) return onLowConfidence(text);
    S.lowConf = 0; S.grace = false; hideChips();

    if (u.distress) {
      S.rate = 0.8; await say(SAY.calm);
      // "कुछ समझ नहीं आ रहा" contains "नहीं" but is not an answer to a yes/no question.
      u.yesNo = null; u.fieldChoice = null;
    }

    switch (S.phase) {
      case 'confirm': return onConfirm(u);
      case 'correct': return onCorrect(u);
      case 'retry': return onRetry(u);
      case 'qa': return onQuestion(u, text);
      case 'call': return onCallReply(u);
      default: return onCollect(u, text);
    }
  }

  async function onCollect(u) {
    const found = Object.keys(u.fields || {});
    if (found.length === 0) {
      S.misses++;
      const field = S.asking || 'prisoner';
      if (S.misses >= 2 && u.suggestions && u.suggestions.length) {
        const names = u.suggestions.map(x => ({ v: x.canonical, en: x.en }));
        showChips(names);
        await say(`क्या आपका मतलब ${names.map(n => n.v).join(' या ')} है? बटन दबाइए या फिर से बोलिए।`,
          `Did you mean ${names.map(n => n.en).join(' or ')}? Tap a button or say it again.`);
        return listen();
      }
      await say(u.distress ? ASK[field] : join2(['मुझे समझ नहीं आया।', 'I didn\'t catch that.'], ASK[field]));
      return listen();
    }
    S.misses = 0;
    Object.assign(S.fields, u.fields);
    return nextStep();
  }

  async function nextStep() {
    const m = await api('/api/match', { fields: S.fields });
    if (m.status === 'one') {
      S.caseId = m.caseId; S.phase = 'confirm'; setStep(1);
      showChips([CHIP.yes, CHIP.no]);
      await say(`${m.readback} क्या यही केस है?`, `${m.readbackEn} Is this the case?`);
      return listen();
    }
    if (m.status === 'many') {
      S.phase = 'collect'; S.asking = m.ask;
      await say(join2([`इस नाम से ${COUNT[m.count] || m.count} केस मिल रहे हैं।`, `I found ${COUNT_EN[m.count] || m.count} cases with this name.`], ASK[m.ask]));
      return listen();
    }
    if (m.status === 'need') {
      S.phase = 'collect';
      S.asking = ORDER.find(f => !S.fields[f]) || m.missing;
      await say(ASK[S.asking]);
      return listen();
    }
    S.phase = 'retry';
    showChips([CHIP.yes, CHIP.no]);
    await say(SAY.notFound);
    return listen();
  }

  async function onConfirm(u) {
    if (u.yesNo === 'yes') {
      hideChips();
      S.phase = 'qa'; setStep(2);
      const upd = await api('/api/case', { caseId: S.caseId, confirmed: true });
      S.update = upd;
      renderCase(upd.card);
      await say(upd.lines.join(' '), upd.linesEn.join(' '));
      setStep(3);
      await say(SAY.askMore);
      return listen();
    }
    if (u.yesNo === 'no') {
      S.phase = 'correct';
      showChips([CHIP.name, CHIP.father, CHIP.station]);
      // "नहीं, थाना गलत है" already says which part is wrong.
      if (u.fieldChoice) return onCorrect(u);
      await say(SAY.whatWrong);
      return listen();
    }
    showChips([CHIP.yes, CHIP.no]);
    await say(SAY.confirmAgain);
    return listen();
  }

  async function onCorrect(u) {
    const field = u.fieldChoice;
    if (!field) { await say(SAY.whatWrong); return listen(); }
    hideChips();
    S.caseId = null;
    delete S.fields[field];
    if (u.fields && u.fields[field]) { S.fields[field] = u.fields[field]; return nextStep(); }
    S.phase = 'collect'; S.asking = field; setStep(0);
    await say(join2(['ठीक है।', 'All right.'], ASK[field]));
    return listen();
  }

  async function onRetry(u) {
    hideChips();
    if (u.yesNo === 'yes') { resetState(true); S.active = true; S.phase = 'collect'; S.asking = 'prisoner'; await say(SAY.greet); return listen(); }
    if (u.yesNo === 'no') { S.active = false; await say(SAY.byeHelp); return setMic('idle'); }
    await say(SAY.retryAsk);
    return listen();
  }

  async function onQuestion(u, text) {
    if (u.intent === 'repeat' && S.update) { await say(S.update.lines.join(' '), S.update.linesEn.join(' ')); return listen(); }
    const other = u.fields && u.fields.prisoner && S.update && u.fields.prisoner !== S.update.card.prisoner;
    if (!u.intent && other) {
      const fields = u.fields;
      resetState(true);
      S.active = true; S.phase = 'collect'; S.fields = { ...fields };
      await say(SAY.newCase);
      return nextStep();
    }
    const a = await api('/api/ask', { caseId: S.caseId, text });
    await say(a.answer, a.answerEn);
    return listen();
  }

  // ---------- simulated hearing-update call ----------
  function ring(times = 2) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return Promise.resolve();
    const ctx = new Ctx();
    for (let i = 0; i < times; i++) {
      const t0 = ctx.currentTime + i * 2;
      for (const f of [440, 480]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f; g.gain.value = 0.08;
        o.connect(g).connect(ctx.destination);
        o.start(t0); o.stop(t0 + 1);
      }
    }
    return new Promise(r => setTimeout(() => { ctx.close(); r(); }, times * 2000));
  }

  async function simulateCall() {
    S.active = true;
    if (!S.caseId || !S.update) { await say(SAY.needCase); return listen(); }
    stopListening(); hideChips();
    $('micState').textContent = ui('calling');
    await ring(2);
    const upd = await api('/api/case', { caseId: S.caseId, confirmed: true });
    S.update = upd; renderCase(upd.card);
    await say(`नमस्ते, यह पेशी से कॉल है। ${upd.card.prisoner} के केस की खबर। ${upd.lines.join(' ')}`,
      `Hello, this is a call from Peshi with an update on ${upd.card.en.prisoner}'s case. ${upd.linesEn.join(' ')}`);
    S.phase = 'call';
    showChips([CHIP.yes, CHIP.no]);
    await say(SAY.hearAgain);
    return listen();
  }

  async function onCallReply(u) {
    if (u.yesNo === 'yes') { await say(S.update.lines.join(' '), S.update.linesEn.join(' ')); await say(SAY.hearAgain); return listen(); }
    hideChips();
    S.phase = 'qa';
    await say(u.yesNo === 'no' ? SAY.anyQuestion : SAY.askMore);
    return listen();
  }

  // ---------- screen ----------
  function renderCase(card) {
    S.card = card;
    $('caseCard').hidden = false;
    $('caseEmpty').hidden = true;
    document.body.classList.add('has-case');
    const e = LANG === 'en' ? card.en : null;
    $('cDate').textContent = e ? e.nextDate : card.nextDate;
    $('cName').textContent = e ? `${e.prisoner}, son of ${e.father}` : `${card.prisoner}, पिता ${card.father}`;
    $('cCourt').textContent = e ? e.court : card.court;
    $('cBail').textContent = e ? e.bail : card.bail;
    $('cSuretyRow').hidden = !card.surety;
    $('cSurety').textContent = (e ? e.surety : card.surety) || '';
    $('cAttend').textContent = ui(card.mustAttend ? 'attendYes' : 'attendNo');
    $('cUpdated').textContent = ui('updated').replace('{d}', e ? e.updated : card.updated);
  }

  // Re-draw everything on screen in the chosen reading language.
  function renderLanguage() {
    document.documentElement.lang = LANG;
    document.querySelectorAll('[data-ui]').forEach(el => { el.textContent = ui(el.dataset.ui); });
    $('typeInput').placeholder = ui('placeholder');
    document.querySelectorAll('.langswitch button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === LANG)));
    renderSpoken();
    if (S.heardLine && !$('heard').hidden) showHeard(S.heardLine[0], S.heardLine[1]);
    if (S.chips && S.chips.length) showChips(S.chips);
    if (S.card) renderCase(S.card);
    setMic(S.micState || 'idle');
    try {
      $('dateline').textContent = new Date().toLocaleDateString(LANG === 'en' ? 'en-IN' : 'hi-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    } catch { /* older browsers */ }
  }

  function resetState(keepVoice) {
    stopListening();
    if (!keepVoice && 'speechSynthesis' in window) { ownCancel = true; sayTurn++; speechSynthesis.cancel(); S.speaking = false; }
    Object.assign(S, { active: false, phase: 'idle', fields: {}, asking: null, caseId: null, update: null, lowConf: 0, silence: 0, misses: 0, rate: 0.9, skipSay: false, grace: false, bargeAt: 0 });
    hideChips();
    S.card = null; S.said = null; S.heardLine = null;
    $('caseCard').hidden = true;
    $('caseEmpty').hidden = false;
    document.body.classList.remove('has-case');
    $('heard').hidden = true;
    renderSpoken();
    setStep(0);
    setMic('idle');
  }

  async function start() {
    S.active = true; S.phase = 'collect'; S.asking = 'prisoner'; setStep(0);
    try { await say(SAY.greet); listen(); } catch (e) { quiet(e); }
  }

  // ---------- wiring ----------
  $('micBtn').addEventListener('click', () => {
    if (S.speaking) {
      S.skipSay = true;          // the rest of this reply is skipped, straight to listening
      S.grace = true;            // the first unclear result after a tap is the tail of Peshi's own voice
      S.bargeAt = Date.now();
      ownCancel = true; sayTurn++; speechSynthesis.cancel(); S.speaking = false;
      S.active = true; S.silence = 0; S.lowConf = 0;
      setMic('idle');
      return setTimeout(() => { if (!S.listening && !S.speaking) listen(); S.skipSay = false; }, BARGE_GAP_MS + 50);
    }
    if (S.listening) { stopListening(); setMic('idle'); return; }
    if (S.phase === 'idle') return start();
    S.active = true; S.silence = 0;
    listen();
  });
  $('resetBtn').addEventListener('click', () => resetState(false));
  $('voiceStatus').addEventListener('click', nextVoice);
  $('callBtn').addEventListener('click', () => simulateCall().catch(async (err) => {
    if (err instanceof Superseded) return;
    console.error(err); await say(SAY.callFailed).catch(quiet);
  }));
  $('typeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('typeInput').value.trim();
    if (!v) return;
    $('typeInput').value = '';
    showHeard(v, 'typed');
    handle(v, 1);
  });

  const list = $('samples');
  for (const [hi, en] of SAMPLES) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = hi;
    b.addEventListener('click', () => { showHeard(hi, 'heard'); handle(hi, 1); });
    const small = document.createElement('small'); small.textContent = en;
    li.append(b, small); list.appendChild(li);
  }

  api('/api/status').then((s) => {
    $('aiStatus').textContent = s.ai ? 'AI answers on' : 'AI key not set: built-in rules on';
  }).catch(() => { $('aiStatus').textContent = 'Server not reachable'; });

  if (!SR) $('micState').textContent = ui('useChrome');

  document.querySelectorAll('.langswitch button').forEach(b => b.addEventListener('click', () => {
    LANG = b.dataset.lang === 'en' ? 'en' : 'hi';
    try { localStorage.setItem('peshiLang', LANG); } catch { /* ignore */ }
    renderLanguage();
  }));
  setStep(0);
  renderLanguage();
})();
