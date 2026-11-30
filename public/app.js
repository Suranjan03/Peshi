'use strict';
// Peshi voice flow. Browser speech recognition (hi-IN) + speech synthesis, no keys needed.
(() => {
  const $ = (id) => document.getElementById(id);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const CONFIDENCE_FLOOR = 0.6;
  const HARD_FLOOR = 0.35;
  const SILENCE_MS = 6000;

  const SAY = {
    greet: 'नमस्ते, मैं पेशी हूँ। जिनके केस के बारे में जानना है, उनका नाम, पिता का नाम और थाना बताइए।',
    unclear: 'आवाज़ साफ़ नहीं आई। फ़ोन थोड़ा पास लाकर दोबारा बोलिए।',
    listening: 'मैं सुन रही हूँ, बोलिए।',
    goodbye: 'जब चाहें, माइक दबाकर फिर बोलिए।',
    calm: 'घबराइए मत, मैं धीरे-धीरे बताऊँगी।',
    confirmAgain: 'हाँ या नहीं बोलिए। क्या यही केस है?',
    whatWrong: 'क्या गलत है: नाम, पिता का नाम, या थाना?',
    notFound: 'यह केस नहीं मिला। मुफ़्त कानूनी मदद के लिए 15100 पर कॉल करें। क्या दोबारा खोजें?',
    askMore: 'और कुछ पूछना हो तो बोलिए। जैसे, अगली तारीख कब है?',
    needCase: 'कॉल पाने के लिए पहले अपना केस ढूंढ़िए और पक्का कीजिए।',
    noMic: 'माइक की अनुमति नहीं मिली। ब्राउज़र में माइक की अनुमति दीजिए, या नीचे लिखकर बताइए।',
    noService: 'आवाज़ पहचानने की सेवा अभी नहीं मिल रही। नीचे लिखकर बताइए।'
  };
  const ASK = {
    prisoner: 'जिनका केस है, उनका नाम क्या है?',
    father: 'उनके पिता का नाम क्या है?',
    station: 'किस थाने की पुलिस ले गई थी?',
    month: 'उन्हें किस महीने पुलिस ले गई थी?',
    jail: 'वे किस जेल में हैं?'
  };
  const ORDER = ['prisoner', 'father', 'station', 'month'];
  const COUNT = { 2: 'दो', 3: 'तीन', 4: 'चार' };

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
    $('micState').textContent = { listening: 'सुन रही हूँ…', speaking: 'बोल रही हूँ…', idle: 'बोलिए' }[state];
  }

  function showHeard(text) { const h = $('heard'); h.hidden = false; h.textContent = text; }

  function showChips(options) {
    const box = $('chips');
    box.innerHTML = '';
    for (const opt of options) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = opt;
      b.addEventListener('click', () => { hideChips(); showHeard(`आपने चुना: ${opt}`); handle(opt, 1); });
      box.appendChild(b);
    }
    box.hidden = options.length === 0;
  }
  function hideChips() { $('chips').hidden = true; $('chips').innerHTML = ''; }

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
    say('नमस्ते, मैं पेशी हूँ। क्या मेरी आवाज़ साफ़ सुनाई दे रही है?');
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

  async function say(text) {
    $('spoken').textContent = text;
    stopListening();
    if (!('speechSynthesis' in window)) return;
    await voicesReady();
    if (!voice) pickVoice();
    // Calling cancel() right before speak() makes Chrome drop the new speech, so only cancel when busy, then pause briefly.
    if (speechSynthesis.speaking || speechSynthesis.pending) {
      ownCancel = true;
      speechSynthesis.cancel();
      await new Promise(r => setTimeout(r, 120));
    }
    ownCancel = false;
    const myTurn = ++sayTurn;
    S.speaking = true;
    speechSynthesis.resume();  // Chrome can get stuck in a paused state
    const parts = speakable(text);
    setMic('speaking');
    await new Promise((resolve) => {
      let i = 0;
      const next = () => {
        if (myTurn !== sayTurn) return resolve();          // a newer reply took over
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
    if (!SR) {
      setMic('idle');
      $('micState').textContent = 'लिखकर बताइए';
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
          showHeard(`आपने कहा: ${r[0].transcript}`);
          handle(r[0].transcript, r[0].confidence);
        } else interim += r[0].transcript;
      }
      if (interim) { heardSomething = true; S.lastHeard = interim; clearTimeout(S.timer); showHeard(interim + '…'); }
    };
    rec.onerror = async (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { S.listening = false; await say(SAY.noMic); document.querySelector('details.type').open = true; }
      else if (e.error === 'audio-capture') { S.listening = false; await say('माइक नहीं मिला। माइक जोड़िए, या नीचे लिखकर बताइए।'); document.querySelector('details.type').open = true; }
      else if (e.error === 'network') { S.listening = false; await say(SAY.noService); document.querySelector('details.type').open = true; }
    };
    rec.onend = () => {
      const wasListening = S.listening;
      S.listening = false; S.rec = null; clearTimeout(S.timer);
      if (!wasListening || gotFinal) return;
      if (heardSomething) onLowConfidence(S.lastHeard); else onSilence();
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
    S.lowConf++;
    if (S.lowConf < 2) { await say(SAY.unclear); return listen(); }
    S.lowConf = 0;
    const options = await choicesFor(text);
    if (options.length) {
      showChips(options);
      await say(`आवाज़ फिर साफ़ नहीं आई। नीचे बटन दबा सकती हैं: ${options.join(', ')}। या फिर से बोलिए।`);
    } else {
      await say(SAY.unclear + ' ' + (ASK[S.asking] || ''));
    }
    listen();
  }

  async function choicesFor(text) {
    if (['confirm', 'retry', 'call'].includes(S.phase)) return ['हाँ', 'नहीं'];
    if (S.phase === 'correct') return ['नाम', 'पिता का नाम', 'थाना'];
    if (S.phase === 'qa') return ['अगली तारीख कब है?', 'ज़मानत का क्या हुआ?', 'अब क्या करना है?'];
    if (['prisoner', 'father', 'station'].includes(S.asking)) {
      const u = await api('/api/understand', { text: text || '', suggestFor: S.asking });
      return (u.suggestions || []).map(s => s.canonical);
    }
    return [];
  }

  // ---------- main dispatcher ----------
  // Errors (server down, network blip) must never leave the family in silence.
  async function handle(text, confidence = 1) {
    try { return await handleTurn(text, confidence); }
    catch (err) {
      console.error(err);
      await say('कुछ गड़बड़ हो गई। कृपया दोबारा बोलिए।');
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
    text = String(text || '').trim();
    if (!S.active) { S.active = true; if (S.phase === 'idle') { S.phase = 'collect'; S.asking = 'prisoner'; } }
    if (!text) return onSilence();
    S.silence = 0; S.lastHeard = text;
    // Chrome reports 0 when it has no score. A very low score is always treated as unclear.
    // Between that and 0.6 Peshi still never guesses: it accepts the words only if they are an
    // exact expected answer (a known name or month, a yes/no), and the read-back confirms the case.
    if (confidence > 0 && confidence < HARD_FLOOR) return onLowConfidence(text);

    const suggestFor = S.phase === 'collect' && ['prisoner', 'father', 'station'].includes(S.asking) ? S.asking : null;
    const u = await api('/api/understand', { text, suggestFor });
    if (confidence > 0 && confidence < CONFIDENCE_FLOOR && !understood(u)) return onLowConfidence(text);
    S.lowConf = 0; hideChips();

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
        const names = u.suggestions.map(s => s.canonical);
        showChips(names);
        await say(`क्या आपका मतलब ${names.join(' या ')} है? बटन दबाइए या फिर से बोलिए।`);
        return listen();
      }
      await say(u.distress ? ASK[field] : `मुझे समझ नहीं आया। ${ASK[field]}`);
      return listen();
    }
    S.misses = 0;
    Object.assign(S.fields, u.fields);
    return nextStep();
  }

  async function nextStep() {
    const m = await api('/api/match', { fields: S.fields });
    if (m.status === 'one') {
      S.caseId = m.caseId; S.phase = 'confirm';
      showChips(['हाँ', 'नहीं']);
      await say(`${m.readback} क्या यही केस है?`);
      return listen();
    }
    if (m.status === 'many') {
      S.phase = 'collect'; S.asking = m.ask;
      await say(`इस नाम से ${COUNT[m.count] || m.count} केस मिल रहे हैं। ${ASK[m.ask]}`);
      return listen();
    }
    if (m.status === 'need') {
      S.phase = 'collect';
      S.asking = ORDER.find(f => !S.fields[f]) || m.missing;
      await say(ASK[S.asking]);
      return listen();
    }
    S.phase = 'retry';
    showChips(['हाँ', 'नहीं']);
    await say(SAY.notFound);
    return listen();
  }

  async function onConfirm(u) {
    if (u.yesNo === 'yes') {
      hideChips();
      S.phase = 'qa';
      const upd = await api('/api/case', { caseId: S.caseId, confirmed: true });
      S.update = upd;
      renderCase(upd.card);
      await say(upd.lines.join(' '));
      await say(SAY.askMore);
      return listen();
    }
    if (u.yesNo === 'no') {
      S.phase = 'correct';
      showChips(['नाम', 'पिता का नाम', 'थाना']);
      // "नहीं, थाना गलत है" already says which part is wrong.
      if (u.fieldChoice) return onCorrect(u);
      await say(SAY.whatWrong);
      return listen();
    }
    showChips(['हाँ', 'नहीं']);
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
    S.phase = 'collect'; S.asking = field;
    await say(`ठीक है। ${ASK[field]}`);
    return listen();
  }

  async function onRetry(u) {
    hideChips();
    if (u.yesNo === 'yes') { resetState(true); S.active = true; S.phase = 'collect'; S.asking = 'prisoner'; await say(SAY.greet); return listen(); }
    if (u.yesNo === 'no') { S.active = false; await say('ठीक है। मदद के लिए 15100 पर कॉल करें।'); return setMic('idle'); }
    await say('हाँ या नहीं बोलिए। क्या दोबारा खोजें?');
    return listen();
  }

  async function onQuestion(u, text) {
    if (u.intent === 'repeat' && S.update) { await say(S.update.lines.join(' ')); return listen(); }
    const other = u.fields && u.fields.prisoner && S.update && u.fields.prisoner !== S.update.card.prisoner;
    if (!u.intent && other) {
      const fields = u.fields;
      resetState(true);
      S.active = true; S.phase = 'collect'; S.fields = { ...fields };
      await say('ठीक है, नया केस देखते हैं।');
      return nextStep();
    }
    const a = await api('/api/ask', { caseId: S.caseId, text });
    await say(a.answer);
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
    $('micState').textContent = 'कॉल आ रहा है…';
    await ring(2);
    const upd = await api('/api/case', { caseId: S.caseId, confirmed: true });
    S.update = upd; renderCase(upd.card);
    await say(`नमस्ते, यह पेशी से कॉल है। ${upd.card.prisoner} के केस की खबर। ${upd.lines.join(' ')}`);
    S.phase = 'call';
    showChips(['हाँ', 'नहीं']);
    await say('दोबारा सुनना है? हाँ बोलिए।');
    return listen();
  }

  async function onCallReply(u) {
    if (u.yesNo === 'yes') { await say(S.update.lines.join(' ')); await say('दोबारा सुनना है? हाँ बोलिए।'); return listen(); }
    hideChips();
    S.phase = 'qa';
    await say(u.yesNo === 'no' ? 'ठीक है। कोई सवाल हो तो बोलिए।' : SAY.askMore);
    return listen();
  }

  // ---------- screen ----------
  function renderCase(card) {
    $('caseCard').hidden = false;
    $('cDate').textContent = card.nextDate;
    $('cName').textContent = `${card.prisoner}, पिता ${card.father}`;
    $('cCourt').textContent = card.court;
    $('cBail').textContent = card.bail;
    $('cSuretyRow').hidden = !card.surety;
    $('cSurety').textContent = card.surety || '';
    $('cAttend').textContent = card.mustAttend ? 'ज़रूरी है' : 'ज़रूरी नहीं';
    $('cUpdated').textContent = `जानकारी ${card.updated} तक की`;
  }

  function resetState(keepVoice) {
    stopListening();
    if (!keepVoice && 'speechSynthesis' in window) { ownCancel = true; sayTurn++; speechSynthesis.cancel(); S.speaking = false; }
    Object.assign(S, { active: false, phase: 'idle', fields: {}, asking: null, caseId: null, update: null, lowConf: 0, silence: 0, misses: 0, rate: 0.9 });
    hideChips();
    $('caseCard').hidden = true;
    $('heard').hidden = true;
    $('spoken').textContent = 'नीचे “बोलिए” दबाइए और अपनी बात कहिए। जिनका केस है, उनका नाम, पिता का नाम और थाना बताइए।';
    setMic('idle');
  }

  async function start() {
    S.active = true; S.phase = 'collect'; S.asking = 'prisoner';
    await say(SAY.greet);
    listen();
  }

  // ---------- wiring ----------
  $('micBtn').addEventListener('click', () => {
    if (S.speaking) {
      ownCancel = true; sayTurn++; speechSynthesis.cancel(); S.speaking = false;
      S.active = true; S.silence = 0;
      return setTimeout(listen, 150);
    }
    if (S.listening) { stopListening(); setMic('idle'); return; }
    if (S.phase === 'idle') return start();
    S.active = true; S.silence = 0;
    listen();
  });
  $('resetBtn').addEventListener('click', () => resetState(false));
  $('voiceStatus').addEventListener('click', nextVoice);
  $('callBtn').addEventListener('click', () => simulateCall().catch(async (err) => {
    console.error(err); await say('कॉल नहीं हो पाया। दोबारा कोशिश कीजिए।');
  }));
  $('typeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('typeInput').value.trim();
    if (!v) return;
    $('typeInput').value = '';
    showHeard(`आपने लिखा: ${v}`);
    handle(v, 1);
  });

  const list = $('samples');
  for (const [hi, en] of SAMPLES) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = hi;
    b.addEventListener('click', () => { showHeard(`आपने कहा: ${hi}`); handle(hi, 1); });
    const small = document.createElement('small'); small.textContent = en;
    li.append(b, small); list.appendChild(li);
  }

  api('/api/status').then((s) => {
    $('aiStatus').textContent = s.ai ? 'AI answers on' : 'AI key not set: built-in rules on';
  }).catch(() => { $('aiStatus').textContent = 'Server not reachable'; });

  if (!SR) $('micState').textContent = 'Chrome खोलिए';

  // Dateline in Hindi, like the top of a newspaper page.
  try {
    $('dateline').textContent = new Date().toLocaleDateString('hi-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  } catch { /* older browsers: leave it empty */ }
})();
