# Peshi (पेशी)

Voice-first court case updates for families of undertrial prisoners in India.

A mother says, in her own words, "मेरा बेटा राजू, रमेश का लड़का, कोतवाली वाले मार्च में ले गए". Peshi finds the case, reads it back so she can confirm it, and tells her in plain Hindi the next hearing date, what happened last time, and what the family must do next. She can ask follow-up questions by voice, and Peshi can call her before each hearing.

Today the same information sits on the eCourts portal behind dropdowns, case numbers, a captcha and English legal terms. Peshi replaces that form with one spoken sentence.

Theme: Public infrastructure and civic services.

## Run it

```bash
git clone <this repo>
cd peshi
docker compose up --build
```

Open **http://localhost:3000** in **Google Chrome**, allow the microphone, and press **बोलिए**.

- No API keys and no `.env` file are needed. The full voice flow runs on the browser's built-in Hindi speech recognition and speech synthesis plus Peshi's own rules.
- Speech recognition only works on `localhost` or `https` (a browser rule). On Firefox or Safari, use the "लिखकर बताइए" box or the sample phrases instead.
- Peshi always listens and speaks in Hindi. The **हिन्दी / English** switch in the header changes only the reading language on screen: in English mode every line Peshi says is shown in English with the spoken Hindi underneath, and the case details are shown in English.
- Peshi picks the best Hindi voice on the device (Google हिन्दी in Chrome first). The voice in use is shown at the bottom of the page; tap it to switch to another Hindi voice.
- Without Docker: `node server.js` (Node 18+). No `npm install` is needed; there are no dependencies.
- Tests: `node test/smoke.js`

## Live deployment (Vercel)

The same app also runs on Vercel: `public/` is served as static files and each file in `api/` is a serverless function that reuses the routes in `server.js` (see `vercel.json`). Import the GitHub repo in Vercel with the framework preset **Other** and deploy; no build step or keys are needed. Vercel serves over https, so the microphone works.

## Try this voice flow

| Say | What Peshi does |
|---|---|
| "मेरा बेटा राजू" | Finds two prisoners named Raju and asks which month he was taken, without revealing the other family's details |
| "मार्च" | Reads back "राजू, पिता रमेश, कोतवाली थाना, लखनऊ ज़िला जेल। क्या यही केस है?" |
| "हाँ जी" | Speaks the next date, the last hearing, what to do, and when the data was last updated; shows a large case card |
| "चार्ज शीट का मतलब क्या है?" | Explains it as an everyday action, in two sentences |
| "कब छूटेगा?" | Refuses to predict and gives the legal aid helpline 15100 |
| "दोबारा बताइए" | Repeats the update |
| Press "सुनवाई का कॉल सुनें" | Rings, then delivers the hearing update as a call and asks "दोबारा सुनना है?" |

Testers who don't speak Hindi can open "क्या बोलें?" on the main screen: every sample has an English gloss and can be tapped to run it.

## When things go wrong

- **Noise or low confidence**: Peshi never guesses. Below 0.35 it always asks the user to bring the phone closer and repeat. Between 0.35 and 0.6 it accepts the words only if they are an exact expected answer (a known name or month, a yes or no), and the read-back still confirms the case. After a second failure it shows two or three large buttons with the likely answers and reads them aloud.
- **Silence**: after 6 seconds it says "मैं सुन रही हूँ, बोलिए"; after three silences it stops listening and waits for the mic button.
- **Dialect**: Awadhi and Bhojpuri words are normalised before matching (हमार → मेरा, लइका/बिटवा → बेटा, थन्ना → थाना, बेल → ज़मानत).
- **Hinglish and spelling variants**: "bail mil gayi kya", "Rames", "Hajratganj" and Devanagari forms all match through fuzzy, script-aware comparison.
- **Misheard names**: names are always read back. After two misses, the two closest known spellings are offered as tap buttons.
- **Wrong case**: "नहीं, थाना गलत है" re-asks only the police station.
- **Another person's case**: asking about a different name after a case is open ("मेरा बेटा सुनील") starts a new search instead of answering about the wrong case.
- **Server or network errors**: Peshi says "कुछ गड़बड़ हो गई। कृपया दोबारा बोलिए।" and keeps listening instead of going silent. No microphone: it says so and opens the type-in box.
- **Spoken output**: punctuation is never read aloud, and the helpline is read digit by digit.
- **Legal aid**: 15100 is described accurately as NALSA's free legal aid helpline (free legal advice, and help getting a legal aid lawyer through the District Legal Services Authority). Peshi never presents itself as legal advice.
- **Distress**: "कुछ समझ नहीं आ रहा" makes Peshi say "घबराइए मत, मैं धीरे-धीरे बताऊँगी" and slow its speech.
- **Privacy**: case details are returned by the server only after the family confirms the case.

## Environment variables

Listed in `.env.example`. All are optional.

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | If set, free-form questions that the rules can't answer go to Claude, grounded in the case record. If not set, the app shows "AI key not set" and uses built-in rules. |
| `ANTHROPIC_MODEL` | Claude model for those answers. Default `claude-haiku-5-5`. |

## How it is built

- `server.js`: plain Node.js HTTP server (no dependencies). Matching, spoken update composition, Q&A rules, optional Claude call.
- `lib/nlu.js`: dialect normalisation, script-aware fuzzy matching, yes/no, field and intent detection, distress detection.
- `public/app.js`: the voice flow state machine (listen, speak, confirm, correct, Q&A, silence and noise handling, simulated call).
- `data/cases.json`: six mock cases (two named Raju). The prototype does not connect to live eCourts.

## Dependencies and what happens if they fail

- **Speech recognition**: the browser's Web Speech API, free, in Hindi (in Chrome this uses Google's speech service). If it is unavailable, Peshi says so and offers the type-in box.
- **Speech synthesis**: the device's Hindi voice. If none is installed, the browser default voice is used and every line is also shown on screen.
- **Claude** (optional): only for free-form questions. If the key is missing or the call fails, rules and the 15100 helpline answer instead.
- **Case data**: mock JSON in this prototype; eCourts case-status data in production.
