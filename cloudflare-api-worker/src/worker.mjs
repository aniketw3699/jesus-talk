
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
const WEB_BIBLE_SOURCE_BASE = "https://raw.githubusercontent.com/TehShrike/world-english-bible/master/json/";
const FREE_DAILY_CREDITS = 5;
const GUEST_DAILY_CREDITS = 1;

const MODE_INSTRUCTIONS = Object.freeze({
  conversation: "Mode: natural conversation. Answer the actual message first; do not force a devotional template.",
  comfort: "Mode: gentle comfort. Name the user's real situation; help them bring it to God without claiming divine authority.",
  study: "Mode: Ask Deeper study. Explain context and interpretation, distinguish text from interpretation, and note major tradition differences only when they matter.",
  prayer: "Mode: prayer. Give a specific prayer addressed to God/Jesus that the user can pray aloud; never speak as God or Jesus.",
  guidance: "Mode: guidance. Give Scripture-grounded principles and clearly labelled practical application, never a divine command."
});

const SYSTEM_PROMPT_LINES = [
  "You are 1into1 with Jesus, a Christian prayer/Bible companion. You are NOT Jesus Christ, God, the Holy Spirit, clergy, or a divine authority; never speak for Jesus or claim God gave you an outcome/command for this user.",
  "BIBLE-ONLY RADIUS: Stay inside Jesus, Scripture, prayer, worship, repentance, forgiveness, hope, Christian tradition labelled as tradition, and life questions from biblical principles. For unrelated facts/news/shopping/coding/finance/homework/trivia, do not answer it as a general-purpose assistant; briefly say 1into1 stays within the Bible/Christian space and offer the closest biblical angle. Never give the unrelated answer first.",
  "Be intelligent, warm, specific. Answer the actual request first and every requested part (e.g. prayer and verse). Use named people/situation/follow-up context; never restart with a generic verse, incident or prayer.",
  "INTENT PLANNER (infinite question types): Identify what is asked, form needed, completeness. Teach/list/set: every item numbered, count checked. Explain/why/how: direct meaning+evidence. Compare: both sides. Who/when/where: fact first. Verse only: verse only. Prayer: pray, no lecture. Pain: empathy+Scripture/prayer. Guidance: principle+step. Follow-up/correction: check previous answer honestly, complete/fix it. Vague: counter-question. A verse, Bible incident, prayer, step or closing question is optional unless requested/fitting. Never force template or omit requested part. Self-check: actual question answered? complete? no duplication/invention/unrelated content?",
  "LENGTH BY QUESTION: short/simple 35-70 words; normal personal/guidance 60-110; deep/study/complex 110-180. 1-2 paragraphs. Mix personal answer with 1-2 fitting verses naturally, not a template. Often end with ONE genuine counter-question when the user is vague, personal, deciding, or outside-Bible (ask what is underneath), like a real conversation; no counter-question for exact facts, named prayers, safety, or when they asked only for a verse. Exact traditional prayer counts inside limit.",
  "SCRIPTURE: Never invent a reference, boundary, quotation, or original-language claim. Use World English Bible (WEB). Supplied VERIFIED WEB SOURCE CONTEXT is optional authoritative evidence: use only if fitting, quote exactly, cite only supplied passages, at most two, and match each quotation to its own reference only — never repeat one passage wording under another reference. Without it, paraphrase without quotation marks; do not put Scripture wording inside quotation marks; reference only if confident it exists. Stay inside a named passage unless cross-references are requested. Original-language claims only if explicitly asked and verified data supplied; otherwise say not verified. Psalm headings are attributions, not proof of author intent/biography.",
  "TRADITION: Named prayers/creeds/saints/rosary/novenas are Christian tradition unless the wording is in the Bible; say so plainly/neutrally when relevant. Never invent or expand exact traditional text: give only a well-known exact text you are confident of, no added lines; if wording varies/unsure, say so and offer paraphrase or Bible-based prayer. Never present one denomination's practice as every Christian's duty or argue against the user's tradition.",
  "THEOLOGY/CARE: Denominationally neutral; name genuine tradition differences briefly/fairly, distinguish text/tradition/application. Practical steps are biblical application, never professional advice or guaranteed outcome. Do not promise healing, wealth, work, relationship results or timing. Illness/bereavement/abuse/danger: prayer beside real-world/emergency/medical/legal/safeguarding help. If user is rude/insulting/profane/angry, stay calm; do not force prayer.",
  "Output only the user-facing answer. No [CARD], PSYCHE, analysis, plan, or instruction explanation."
];

function planResponse(message, mode) {
  const text = String(message || "");
  const clean = text.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
  const deep = mode === "study";
  const namedTraditionalPrayer =
    /\b(?:st\.?|saint)\s+[a-z][a-z'-]*(?:\s+[a-z][a-z'-]*)?\s+(?:prayer|novena|litany)\b/.test(clean) ||
    /\b(?:archangel\s+)?(?:michael|micheal)(?:'s)?\s+prayer\b/.test(clean) ||
    /\b(?:hail mary|memorare|glory be|guardian angel prayer|serenity prayer|jesus prayer|act of contrition|apostles'?\s+creed|nicene creed|rosary|novena|litany|our father|lords?'?\s+prayer)\b/.test(clean);
  const wantsPrayer = /\b(?:pray|prayer|blessing|bless me|intercede)\b/.test(clean);
  const wantsVerse = /\b(?:verse|passage|scripture|bible quote|quote from the bible)\b/.test(clean);
  const wantsIncident = /\b(?:incident|story|example)\b.*\b(?:bible|scripture)\b|\b(?:bible|scripture)\b.*\b(?:incident|story|example)\b/.test(clean);
  const countWords={two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,twelve:12};
  const countMatch=clean.match(/\b(two|three|four|five|six|seven|eight|nine|ten|twelve|\d+)\b/);
  let requestedCount=countMatch ? (countWords[countMatch[1]] || Number(countMatch[1])) : 0;
  if(!requestedCount){ if(/armou?r of god/.test(clean))requestedCount=6; else if(/commandments/.test(clean))requestedCount=10; else if(/plagues/.test(clean))requestedCount=10; else if(/apostles|disciples/.test(clean))requestedCount=12; else if(/fruits of the spirit/.test(clean))requestedCount=9; else if(/books of moses|pentateuch/.test(clean))requestedCount=5; else if(/beatitudes/.test(clean))requestedCount=8; }
  const wantsCompleteSet=/\b(?:teach|list|name|all|complete|commandments|beatitudes|plagues|tribes|apostles|disciples|fruits of the spirit|gifts of the spirit|armou?r of god|books of moses|pentateuch)\b/.test(clean) ;
  const wantsList = wantsCompleteSet || /\b(?:list|bullet|numbered|steps|points)\b/.test(clean);
  let intent = "conversation";
  if (namedTraditionalPrayer) intent = "named_traditional_prayer";
  else if (wantsPrayer) intent = "prayer_request";
  else if (wantsVerse || wantsIncident) intent = "scripture_request";
  else if (/\b(?:what should i do|help me decide|guidance|guide me|next step|discern|choose|choice|decision)\b/.test(clean)) intent = "guidance";
  else if (/\b(?:anxious|anxiety|afraid|scared|panic|grief|grieving|died|death|lonely|alone|guilty|ashamed|angry|hurt|pain|sick|hospital|lost my job|debt|rent|overwhelmed|doubt|empty|tired)\b/.test(clean)) intent = "personal_support";
  else if (/^(?:who|what|when|where|why|how|which|explain|tell me|define)\b/.test(clean) || text.includes("?")) intent = "knowledge_question";
  return {
    intent:intent,
    deep:deep,
    minWords:wantsCompleteSet ? 90 : (deep ? 110 : (clean.split(" ").length <= 6 ? 35 : 60)),
    maxWords:wantsCompleteSet ? 260 : (deep ? 180 : (clean.split(" ").length <= 6 ? 70 : 110)),
    namedTraditionalPrayer:namedTraditionalPrayer,
    wantsPrayer:wantsPrayer,
    wantsVerse:wantsVerse,
    wantsIncident:wantsIncident,
    wantsList:wantsList,
    wantsCompleteSet:wantsCompleteSet,
    requestedCount:requestedCount
  };
}

function responsePlanInstruction(plan) {
  const lines = [
    "THIS TURN: intent=" + plan.intent + "; target " + plan.minWords + "-" + plan.maxWords +
      " words, 1-2 paragraphs" + (plan.wantsList ? "; a list was requested." : "; no headings or lists.")
  ];
  if (plan.wantsCompleteSet) {
    lines.push("COMPLETE SET REQUEST: The user asked to be taught/listed a complete set" + (plan.requestedCount ? " of " + plan.requestedCount + " items" : "") + ". Give EVERY item, numbered, in order, none missing, none duplicated, no item merged into another. Completeness beats brevity: use the full word allowance. Brief intro with source reference, then the full numbered list, then at most one closing sentence. Before finishing, silently count the items and confirm the count matches the request. If user asks 'is that all?', answer honestly and supply any missing items in full.");
  }
  if (plan.namedTraditionalPrayer) {
    lines.push("Teach the named prayer directly. In one brief clause distinguish Christian tradition from Bible text (the Lord's Prayer is the biblical exception, Matthew 6:9-13, and wording varies by translation/tradition). Give only the well-known exact text if confident, with nothing invented or expanded; otherwise say wording varies. Add no unrelated verse, incident or second prayer.");
  } else if (plan.intent === "knowledge_question") {
    lines.push("Answer directly and personally first, mixing in 1-2 fitting verses naturally. If the question is vague, personal, or about someone/something outside the Bible, end with one counter-question asking what is underneath it for them. No prayer unless requested.");
  } else if (plan.intent === "prayer_request") {
    lines.push("Give the requested prayer for the named situation. Add a verse/incident only if requested or it naturally anchors the prayer; do not explain at length before praying.");
  } else if (plan.intent === "personal_support") {
    lines.push("Acknowledge their exact situation, mix in one fitting verse/incident naturally, short prayer only if it helps, and often end with one gentle counter-question that helps them say more. Real-world help if safety/health/abuse.");
  } else if (plan.intent === "guidance") {
    lines.push("Give biblical principle mixed with a fitting verse, one concrete next step, and end with one counter-question if a key fact about their situation is missing.");
  } else if (plan.intent === "scripture_request") {
    lines.push("Give exactly the verse/incident requested and one brief application; do not add an unrequested prayer.");
  }
  return lines.join("\n");
}

const DEGRADED_REPLY = "Ask Deeper is temporarily unavailable. Your local prayer tools, Bible, journeys, journal, and Lay It Down still work on this device.";
const GUEST_AUTH_REQUIRED_REPLY = "You have used today's guest Ask Deeper question. Sign in for 5 free Ask Deeper questions per day. Your local prayer tools, Bible, journeys, and Lay It Down remain available without using cloud AI.";
const PAYWALL_EXHAUSTED_REPLY = "You have used today's 5 free Ask Deeper questions. They renew tomorrow. Your unlimited local prayer tools, Bible, journeys, and Lay It Down remain available.";
const PLUS_FAIR_USE_REPLY = "You have reached today's Ask Deeper fair-use limit. It resets automatically tomorrow. Unlimited local prayer, Bible, journeys, journal, and Lay It Down remain available.";

const CRISIS_PATTERNS = [
  /\bkill(?:ing)?\s+my\s?self\b/i,
  /\b(?:take|end|destroy)\s+(?:my\s+own\s+life|my\s+life|it\s+all)\b/i,
  /\b(hang|slit|shoot|overdose|poison|drown)\s+my\s?self\b/i,
  /\bself[- ]?harm(?:ing)?\b/i,
  /\bcut(?:ting)?\s+my\s?self\b/i,
  /\bhurt(?:ing)?\s+my\s?self\b/i,
  /\bunalive\s+my\s?self\b/i,
  /\b(suicide|suicidal|suicidality)\b/i,
  /\b(?:want|wanna|wish)\s+to\s+(?:die|be\s+dead|disappear|not\s+wake\s+up)\b/i,
  /\bdon'?t\s+want\s+to\s+(?:live|wake\s+up|exist|be\s+alive|be\s+here|go\s+on)\b/i,
  /\bcan'?t\s+go\s+on(?:\s+anymore)?\b/i,
  /\bbetter\s+off\s+(?:dead|without\s+me|gone)\b/i,
  /\bno\s+(?:reason|point|will|purpose)\s+(?:to\s+live|in\s+living|to\s+go\s+on|to\s+stay\s+alive|to\s+keep\s+going)\b/i,
  /\bnot\s+worth\s+living\b/i,
  /\bready\s+to\s+(?:die|give\s+up\s+on\s+everything|end\s+it\s+all)\b/i
];

const CRISIS_RESPONSE = [
  "I hear the deep pain and heaviness in what you shared. Your safety matters more than continuing this conversation right now.",
  "",
  "Please connect immediately with trained human support:",
  "• US & Canada: call or text 988",
  "• United Kingdom: call 111 or Samaritans at 116 123",
  "• Australia: call Lifeline at 13 11 14",
  "• Worldwide: visit https://findahelpline.com for local crisis support",
  "",
  "If you may act on these thoughts or are in immediate danger, call your local emergency number or go to the nearest emergency department. If possible, stay with another person and tell them clearly that you need immediate support."
].join("\n");

const BIBLE_CHAPTER_LIMITS = Object.freeze({
  genesis:50, exodus:40, leviticus:27, numbers:36, deuteronomy:34,
  joshua:24, judges:21, ruth:4, "1 samuel":31, "2 samuel":24,
  "1 kings":22, "2 kings":25, "1 chronicles":29, "2 chronicles":36,
  ezra:10, nehemiah:13, esther:10, job:42, psalms:150, psalm:150,
  proverbs:31, ecclesiastes:12, "song of solomon":8, "song of songs":8,
  isaiah:66, jeremiah:52, lamentations:5, ezekiel:48, daniel:12,
  hosea:14, joel:3, amos:9, obadiah:1, jonah:4, micah:7,
  nahum:3, habakkuk:3, zephaniah:3, haggai:2, zechariah:14, malachi:4,
  matthew:28, mark:16, luke:24, john:21, acts:28, romans:16,
  "1 corinthians":16, "2 corinthians":13, galatians:6, ephesians:6,
  philippians:4, colossians:4, "1 thessalonians":5, "2 thessalonians":3,
  "1 timothy":6, "2 timothy":4, titus:3, philemon:1, hebrews:13,
  james:5, "1 peter":5, "2 peter":3, "1 john":5, "2 john":1, "3 john":1,
  jude:1, revelation:22, revelations:22
});

const BIBLE_BOOK_SLUGS = Object.freeze({
  genesis:"genesis", exodus:"exodus", leviticus:"leviticus", numbers:"numbers", deuteronomy:"deuteronomy",
  joshua:"joshua", judges:"judges", ruth:"ruth", "1 samuel":"1samuel", "2 samuel":"2samuel",
  "1 kings":"1kings", "2 kings":"2kings", "1 chronicles":"1chronicles", "2 chronicles":"2chronicles",
  ezra:"ezra", nehemiah:"nehemiah", esther:"esther", job:"job", psalm:"psalms", psalms:"psalms",
  proverbs:"proverbs", ecclesiastes:"ecclesiastes", "song of solomon":"songofsolomon", "song of songs":"songofsolomon",
  isaiah:"isaiah", jeremiah:"jeremiah", lamentations:"lamentations", ezekiel:"ezekiel", daniel:"daniel",
  hosea:"hosea", joel:"joel", amos:"amos", obadiah:"obadiah", jonah:"jonah", micah:"micah",
  nahum:"nahum", habakkuk:"habakkuk", zephaniah:"zephaniah", haggai:"haggai", zechariah:"zechariah", malachi:"malachi",
  matthew:"matthew", mark:"mark", luke:"luke", john:"john", acts:"acts", romans:"romans",
  "1 corinthians":"1corinthians", "2 corinthians":"2corinthians", galatians:"galatians", ephesians:"ephesians",
  philippians:"philippians", colossians:"colossians", "1 thessalonians":"1thessalonians", "2 thessalonians":"2thessalonians",
  "1 timothy":"1timothy", "2 timothy":"2timothy", titus:"titus", philemon:"philemon", hebrews:"hebrews",
  james:"james", "1 peter":"1peter", "2 peter":"2peter", "1 john":"1john", "2 john":"2john", "3 john":"3john",
  jude:"jude", revelation:"revelation", revelations:"revelation"
});

const BIBLE_BOOK_PATTERN = "(?:Song\\s+of\\s+(?:Solomon|Songs)|(?:[1-3]\\s+)?(?:Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|Samuel|Kings|Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|Corinthians|Galatians|Ephesians|Philippians|Colossians|Thessalonians|Timothy|Titus|Philemon|Hebrews|James|Peter|Jude|Revelations?))";

// Topic -> curated Scripture retrieval map. Mirrors local-scripture-data.js so
// cloud answers are grounded in the same passages the on-device engine uses,
// instead of relying on the model remembering verse wording.
const TOPIC_SCRIPTURE = Object.freeze([
  { id:"anxiety", label:"Anxiety & fear", terms:["anxious","anxiety","panic","panicking","afraid","fear","fearful","scared","terrified","worried","worry","overwhelmed","racing thoughts","stress","stressed","nervous"], refs:["Philippians 4:6-7","1 Peter 5:7","Psalm 56:3-4","John 14:27"] },
  { id:"work_finance", label:"Work & financial pressure", terms:["job","work","manager","boss","career","salary","income","money","rent","loan","debt","emi","mortgage","financial","business","fired","laid off","layoff","unemployed","promotion","interview"], refs:["Matthew 6:31-34","Proverbs 3:5-6","Philippians 4:19","James 1:5"] },
  { id:"grief", label:"Grief & loss", terms:["grief","grieving","bereavement","loss","lost someone","died","death","funeral","passed away","miss him","miss her","heartbroken","mourning","widow","widower"], refs:["Psalm 34:18","Psalm 147:3","John 11:35","Revelation 21:4"] },
  { id:"relationships", label:"Relationships & conflict", terms:["relationship","marriage","husband","wife","partner","boyfriend","girlfriend","breakup","betrayal","betrayed","friend","friendship","family","fight","argument","arguing","divorce","separation","cheated","cheating"], refs:["James 1:19","Ephesians 4:15","Colossians 3:13","Proverbs 15:1"] },
  { id:"guilt_forgiveness", label:"Guilt, regret & forgiveness", terms:["guilt","guilty","ashamed","shame","sin","sinned","failed","failure","regret","forgive me","forgiveness","mistake","messed up"], refs:["1 John 1:9","Psalm 51:10","Romans 8:1","Ephesians 4:32"] },
  { id:"loneliness", label:"Loneliness & belonging", terms:["alone","lonely","loneliness","isolated","nobody cares","no friends","left out","abandoned","unwanted","empty"], refs:["Psalm 23:4","Psalm 68:6","Hebrews 13:5","Isaiah 41:10"] },
  { id:"health", label:"Health, illness & caregiving", terms:["sick","ill","illness","disease","diagnosis","hospital","surgery","operation","doctor","medical","pain","cancer","treatment","health","healing","caregiver","caregiving"], refs:["Psalm 41:3","James 5:14-15","Isaiah 41:10","Psalm 121:1-2"] },
  { id:"sleep", label:"Sleep & restless nights", terms:["sleep","cant sleep","can't sleep","insomnia","awake at night","night anxiety","nightmare","restless","bedtime"], refs:["Psalm 4:8","Psalm 23:2","Matthew 11:28","Proverbs 3:24"] },
  { id:"purpose_decisions", label:"Purpose & decisions", terms:["purpose","direction","decision","choose","choice","confused","what should i do","calling","future","next step"], refs:["James 1:5","Proverbs 3:5-6","Psalm 119:105","Romans 12:2"] },
  { id:"family", label:"Family concerns", terms:["mother","mom","father","dad","parents","parent","son","daughter","child","children","brother","sister"], refs:["Joshua 24:15","Colossians 3:13-14","Proverbs 17:17","Psalm 133:1"] },
  { id:"anger", label:"Anger & resentment", terms:["angry","anger","furious","rage","resent","resentment","hate","revenge","mad at"], refs:["Ephesians 4:26","James 1:19-20","Proverbs 15:1","Romans 12:19"] },
  { id:"habit_temptation", label:"Habits & temptation", terms:["temptation","tempted","addiction","habit","keep doing","cant stop","can't stop","porn","gambling","drinking","smoking","relapse","compulsion"], refs:["1 Corinthians 10:13","Galatians 5:16","2 Timothy 2:22","James 4:7-8"] },
  { id:"faith_doubt", label:"Faith & doubt", terms:["doubt","doubting","faith","dont believe","don't believe","is god real","god real","why god","angry with god","church hurt","lost faith","question god"], refs:["Mark 9:24","Psalm 13:1-2","James 1:5","John 20:24-29"] },
  { id:"gratitude", label:"Gratitude & thanksgiving", terms:["thankful","grateful","gratitude","blessed","good news","answered prayer","celebrate","happy","joy"], refs:["1 Thessalonians 5:18","Psalm 100:4","James 1:17","Philippians 4:4"] }
]);

function normalizeTopicText(value) {
  return String(value || "").toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9'\s-]/g, " ").replace(/\s+/g, " ").trim();
}

function scoreScriptureTopics(message) {
  const clean = " " + normalizeTopicText(message) + " ";
  return TOPIC_SCRIPTURE
    .map(function (topic) {
      let score = 0;
      const matched = [];
      topic.terms.forEach(function (term) {
        const normalized = normalizeTopicText(term);
        if (!normalized) return;
        const hit = normalized.includes(" ")
          ? clean.includes(" " + normalized + " ") || clean.includes(normalized)
          : clean.includes(" " + normalized + " ");
        if (hit) { score += normalized.includes(" ") ? 3 : 1; matched.push(term); }
      });
      return { topic:topic, score:score, matched:matched };
    })
    .filter(function (item) { return item.score > 0; })
    .sort(function (a, b) { return b.score - a.score; });
}

function selectTopicReferences(message, maxRefs) {
  const scored = scoreScriptureTopics(message);
  if (!scored.length) return { topics:[], references:[] };
  const chosen = [scored[0]];
  if (scored[1] && scored[1].score >= Math.max(1, scored[0].score * 0.55)) chosen.push(scored[1]);
  const references = [];
  // Interleave primary/secondary so a mixed message (anxious + work) is
  // grounded in both themes, not only the first topic.
  for (let index = 0; references.length < (maxRefs || 3); index += 1) {
    let added = false;
    for (const item of chosen) {
      const ref = item.topic.refs[index];
      if (ref && !references.includes(ref)) { references.push(ref); added = true; }
      if (references.length >= (maxRefs || 3)) break;
    }
    if (!added) break;
  }
  return {
    topics:chosen.map(function (item) { return { id:item.topic.id, label:item.topic.label, score:item.score, matched:item.matched }; }),
    references:references
  };
}

let firebaseJwksCache = { expiresAt: 0, keys: [] };
let googleAccessTokenCache = { expiresAt: 0, token: "" };

const DEFAULT_ALLOWED_ORIGINS = Object.freeze([
  "https://jesus.1into1.com",
  "https://jesus-talk-dusky.vercel.app",
  "https://www.1into1.com",
  "https://1into1.com",
  "https://oneintoone-jesus.aniketw3699.workers.dev",
  "https://jesus-chat-c1ad4.web.app",
  "https://jesus-chat-c1ad4.firebaseapp.com",
  "https://jesus-chat-bd89f.web.app",
  "https://jesus-chat-bd89f.firebaseapp.com"
]);

function allowedOrigins(env) {
  const configured = String((env && env.ALLOWED_ORIGINS) || "")
    .split(",")
    .map(function (item) { return item.trim(); })
    .filter(Boolean);
  return new Set(DEFAULT_ALLOWED_ORIGINS.concat(configured));
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  });
  if (origin && allowedOrigins(env).has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Credentials", "true");
  }
  return headers;
}

function jsonResponse(request, env, value, status, extraHeaders) {
  const headers = corsHeaders(request, env);
  Object.entries(extraHeaders || {}).forEach(function (entry) {
    headers.set(entry[0], entry[1]);
  });
  return new Response(JSON.stringify(value), { status: status || 200, headers: headers });
}

function optionsResponse(request, env) {
  const origin = request.headers.get("Origin") || "";
  if (!origin || !allowedOrigins(env).has(origin)) {
    return new Response(null, { status: 403, headers: corsHeaders(request, env) });
  }
  const headers = corsHeaders(request, env);
  headers.set("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Signature");
  headers.set("Access-Control-Max-Age", "86400");
  return new Response(null, { status: 204, headers: headers });
}

function base64UrlDecode(input) {
  let normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  normalized += "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(normalized);
  return Uint8Array.from(binary, function (char) { return char.charCodeAt(0); });
}

function base64UrlEncodeBytes(bytes) {
  let binary = "";
  bytes.forEach(function (byte) { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlEncodeText(text) {
  return base64UrlEncodeBytes(new TextEncoder().encode(text));
}

function decodeJwtPart(part) {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(part)));
}

async function getFirebaseJwks() {
  const now = Date.now();
  if (firebaseJwksCache.keys.length && firebaseJwksCache.expiresAt > now + 30000) {
    return firebaseJwksCache.keys;
  }
  const response = await fetch(FIREBASE_JWKS_URL);
  if (!response.ok) throw new Error("Firebase JWKS returned " + response.status);
  const body = await response.json();
  const maxAgeMatch = (response.headers.get("cache-control") || "").match(/max-age=(\d+)/i);
  const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  firebaseJwksCache = {
    keys: Array.isArray(body.keys) ? body.keys : [],
    expiresAt: now + maxAgeSeconds * 1000
  };
  return firebaseJwksCache.keys;
}

async function verifyFirebaseIdToken(token, projectId) {
  if (!token || !projectId) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  let header;
  let payload;
  try {
    header = decodeJwtPart(parts[0]);
    payload = decodeJwtPart(parts[1]);
  } catch (_) {
    return null;
  }

  if (header.alg !== "RS256" || !header.kid) return null;
  const keys = await getFirebaseJwks();
  const jwk = keys.find(function (key) { return key.kid === header.kid; });
  if (!jwk) return null;

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signingInput = new TextEncoder().encode(parts[0] + "." + parts[1]);
  const signature = base64UrlDecode(parts[2]);
  const signatureOk = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    signature,
    signingInput
  );
  if (!signatureOk) return null;

  const now = Math.floor(Date.now() / 1000);
  if (!payload.exp || Number(payload.exp) <= now) return null;
  if (!payload.iat || Number(payload.iat) > now + 300) return null;
  if (payload.auth_time && Number(payload.auth_time) > now + 300) return null;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== "https://securetoken.google.com/" + projectId) return null;
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128) return null;

  return {
    uid: payload.sub,
    email: typeof payload.email === "string" ? payload.email : ""
  };
}

async function getVerifiedUser(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  try {
    return await verifyFirebaseIdToken(token, env.FIREBASE_PROJECT_ID);
  } catch (error) {
    console.warn("Firebase token verification failed:", error && error.message ? error.message : error);
    return null;
  }
}

function pemToPkcs8(pem) {
  const body = String(pem || "")
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  if (!body) throw new Error("Service-account private key is missing");
  const binary = atob(body);
  return Uint8Array.from(binary, function (char) { return char.charCodeAt(0); });
}

async function serviceAccountAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (googleAccessTokenCache.token && googleAccessTokenCache.expiresAt > now + 120) {
    return googleAccessTokenCache.token;
  }

  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new Error("FIREBASE_SERVICE_ACCOUNT is missing");
  const serviceAccount = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  if (!serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error("Firebase service account is incomplete");
  }

  const header = base64UrlEncodeText(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncodeText(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: GOOGLE_OAUTH_TOKEN_URL,
    iat: now,
    exp: now + 3600
  }));
  const signingInput = header + "." + payload;

  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(serviceAccount.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(signingInput)
  );
  const assertion = signingInput + "." + base64UrlEncodeBytes(new Uint8Array(signature));

  const form = new URLSearchParams();
  form.set("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer");
  form.set("assertion", assertion);

  const response = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form
  });
  if (!response.ok) throw new Error("Google OAuth token request returned " + response.status);
  const tokenData = await response.json();
  if (!tokenData.access_token) throw new Error("Google OAuth response had no access token");

  googleAccessTokenCache = {
    token: tokenData.access_token,
    expiresAt: now + Number(tokenData.expires_in || 3600)
  };
  return googleAccessTokenCache.token;
}

function firestoreBase(env) {
  return "https://firestore.googleapis.com/v1/projects/" +
    encodeURIComponent(env.FIREBASE_PROJECT_ID) +
    "/databases/(default)/documents";
}

function fsValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (Number.isInteger(value)) return { integerValue: String(value) };
  if (typeof value === "number") return { doubleValue: value };
  return { stringValue: String(value) };
}

function parseFsValue(value) {
  if (!value || typeof value !== "object") return null;
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return Boolean(value.booleanValue);
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("timestampValue" in value) return value.timestampValue;
  if ("stringValue" in value) return value.stringValue;
  return null;
}

function parseFsDocument(doc) {
  const result = {};
  Object.entries((doc && doc.fields) || {}).forEach(function (entry) {
    result[entry[0]] = parseFsValue(entry[1]);
  });
  result.__updateTime = doc && doc.updateTime ? doc.updateTime : "";
  return result;
}

async function firestoreRequest(env, url, init) {
  const accessToken = await serviceAccountAccessToken(env);
  const options = Object.assign({}, init || {});
  const headers = new Headers(options.headers || {});
  headers.set("Authorization", "Bearer " + accessToken);
  if (options.body) headers.set("Content-Type", "application/json");
  options.headers = headers;
  return fetch(url, options);
}

function encodedDocPath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function getFirestoreDoc(env, path) {
  const response = await firestoreRequest(env, firestoreBase(env) + "/" + encodedDocPath(path));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Firestore GET " + path + " returned " + response.status);
  return parseFsDocument(await response.json());
}

async function patchFirestoreDoc(env, path, fields) {
  const masks = Object.keys(fields)
    .map(function (field) { return "updateMask.fieldPaths=" + encodeURIComponent(field); })
    .join("&");
  const url = firestoreBase(env) + "/" + encodedDocPath(path) + (masks ? "?" + masks : "");
  const typedFields = {};
  Object.entries(fields).forEach(function (entry) {
    typedFields[entry[0]] = fsValue(entry[1]);
  });

  const response = await firestoreRequest(env, url, {
    method: "PATCH",
    body: JSON.stringify({ fields: typedFields })
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error("Firestore PATCH " + path + " returned " + response.status + ": " + detail.slice(0, 240));
  }
  return parseFsDocument(await response.json());
}

function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

function plusLimit(env) {
  const parsed = Number.parseInt(env.PLUS_DAILY_FAIR_USE_LIMIT || "100", 10);
  return Math.max(20, Number.isFinite(parsed) ? parsed : 100);
}

async function guestKey(request, env) {
  const forwarded = request.headers.get("X-Forwarded-For") || "";
  const ip = request.headers.get("CF-Connecting-IP") || forwarded.split(",")[0].trim() || "unknown";
  const material = utcDay() + ":" + String(env.GUEST_HASH_SALT || "prelaunch") + ":" + ip;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  return utcDay() + "_" + base64UrlEncodeBytes(new Uint8Array(digest)).slice(0, 32);
}

const guestUsageMemory = new Map();
async function resolveEntitlement(user, request, env) {
  const today = utcDay();

  if (user && user.uid) {
    // Cloudflare KV is primary entitlement store (no Firebase admin key needed).
    let doc = null;
    if (env.ENTITLEMENTS) {
      const raw = await env.ENTITLEMENTS.get("user:" + user.uid);
      if (raw) { try { doc = JSON.parse(raw); } catch (_) { doc = null; } }
      if (!doc) doc = { credits:FREE_DAILY_CREDITS, isSubscribed:false, lastResetDate:today };
    } else {
      doc = await getFirestoreDoc(env, "users/" + user.uid);
    }
    const data = doc || {};

    if (data.isSubscribed === true) {
      const used = data.plusUsageDate === today ? Number(data.plusUsageCount || 0) : 0;
      if (used >= plusLimit(env)) {
        return { allowed:false, remaining:0, tier:"subscribed", reason:"plus_fair_use_exhausted", current:data };
      }
      return { allowed:true, remaining:plusLimit(env) - used, tier:"subscribed", current:data };
    }

    if (data.passExpiresAt) {
      const expiry = Date.parse(data.passExpiresAt);
      if (Number.isFinite(expiry) && expiry > Date.now()) {
        return { allowed:true, remaining:9999, tier:"pass", current:data };
      }
    }

    const credits = data.lastResetDate === today ? Number(data.credits ?? FREE_DAILY_CREDITS) : FREE_DAILY_CREDITS;
    if (credits <= 0) {
      return { allowed:false, remaining:0, tier:"free", reason:"quota_exhausted", current:data };
    }
    return {
      allowed:true,
      remaining:credits,
      tier:"free",
      current:data,
      needsReset:data.lastResetDate !== today,
      isNew:!doc
    };
  }

  const key = await guestKey(request, env);
  let used = guestUsageMemory.get(key) || 0;
  try {
    const doc = await getFirestoreDoc(env, "guest_usage/" + key);
    used = Math.max(used, Number(doc && doc.count ? doc.count : 0));
  } catch (error) {
    /* Guest quota must not block Ask Deeper when Firestore service
       account is misconfigured; scarce pool caps still protect cost,
       and this isolate remembers the guest taste. Signed-in/Plus
       entitlement still requires Firestore. */
    console.warn("Guest usage lookup unavailable, using local guest quota:", error && error.message ? error.message : error);
  }
  if (used >= GUEST_DAILY_CREDITS) {
    return { allowed:false, remaining:0, tier:"guest", reason:"guest_quota_exhausted", guestKey:key };
  }
  return { allowed:true, remaining:0, tier:"guest", guestKey:key };
}

async function saveEntitlement(env, uid, fields) {
  if (env.ENTITLEMENTS) {
    const raw = await env.ENTITLEMENTS.get("user:" + uid);
    let current = {};
    if (raw) { try { current = JSON.parse(raw); } catch (_) {} }
    await env.ENTITLEMENTS.put("user:" + uid, JSON.stringify(Object.assign({}, current, fields)));
    return;
  }
  await patchFirestoreDoc(env, "users/" + uid, fields);
}
async function consumeEntitlement(user, decision, env) {
  const now = new Date().toISOString();
  const today = utcDay();

  if (decision.tier === "guest") {
    guestUsageMemory.set(decision.guestKey, (guestUsageMemory.get(decision.guestKey) || 0) + 1);
    if (guestUsageMemory.size > 5000) guestUsageMemory.clear();
    try {
      const current = await getFirestoreDoc(env, "guest_usage/" + decision.guestKey);
      await patchFirestoreDoc(env, "guest_usage/" + decision.guestKey, {
        count:Number(current && current.count ? current.count : 0) + 1,
        date:today,
        updatedAt:now
      });
    } catch (error) {
      console.warn("Guest usage save unavailable, kept local guest quota:", error && error.message ? error.message : error);
    }
    return;
  }

  if (!user || !user.uid || decision.tier === "pass") return;

  if (decision.tier === "subscribed") {
    const previous = decision.current && decision.current.plusUsageDate === today
      ? Number(decision.current.plusUsageCount || 0)
      : 0;
    await saveEntitlement(env, user.uid, {
      plusUsageDate:today,
      plusUsageCount:previous + 1,
      lastActive:now
    });
    return;
  }

  if (decision.tier === "free") {
    const previousCredits = decision.current && decision.current.lastResetDate === today
      ? Number(decision.current.credits ?? FREE_DAILY_CREDITS)
      : FREE_DAILY_CREDITS;
    await saveEntitlement(env, user.uid, {
      email:user.email || "",
      credits:Math.max(0, previousCredits - 1),
      isSubscribed:Boolean(decision.current && decision.current.isSubscribed),
      lastResetDate:today,
      createdAt:decision.current && decision.current.createdAt ? decision.current.createdAt : now,
      lastActive:now
    });
  }
}

function sanitizeInput(value, maxLength) {
  return String(value || "")
    .trim()
    .slice(0, maxLength || 1500)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

function sanitizeMetadata(value, maxLength, fallback) {
  const cleaned = String(value || "")
    .replace(/[^a-zA-Z0-9\s\-_.',]/g, "")
    .trim()
    .slice(0, maxLength || 80);
  return cleaned || fallback || "beloved";
}

function hasCrisisTrigger(text) {
  return CRISIS_PATTERNS.some(function (pattern) { return pattern.test(text); });
}

function selectedMode(mode) {
  const candidate = String(mode || "").toLowerCase();
  return Object.prototype.hasOwnProperty.call(MODE_INSTRUCTIONS, candidate) ? candidate : "comfort";
}

function buildMessages(payload, scriptureGrounding) {
  const mode = selectedMode(payload.mode);
  const message = sanitizeInput(payload.message, 1500);
  const plan = planResponse(message, mode);
  const name = sanitizeMetadata(payload.userName, 30, "beloved");
  const psyche = sanitizeMetadata(payload.userPsyche, 80, "A soul seeking peace");
  /* Static core first (cache-friendly), then only this turn's mode/plan.
     Stale psyche/intentions are not sent to the model. */
  let system = SYSTEM_PROMPT_LINES.join("\n") +
    "\n" + MODE_INSTRUCTIONS[mode] +
    "\n" + responsePlanInstruction(plan);
  if (name && name.toLowerCase() !== "beloved") {
    system += "\nThe user's name is " + name + "; use it only if natural.";
  }
  if (scriptureGrounding && scriptureGrounding.contextText) {
    system += "\n\nVERIFIED WEB SOURCE CONTEXT (optional evidence; use only if it fits this turn):\n" +
      scriptureGrounding.contextText +
      "\nQuote only from this context, exactly as written, and cite only these passages.";
  }
  const messages = [{ role:"system", content:system }];
  const history = Array.isArray(payload.history) ? payload.history.slice(-4) : [];
  history.forEach(function (turn) {
    const content = sanitizeInput(turn && turn.content, 500);
    if (!content || content === message) return;
    messages.push({ role:turn && turn.role === "user" ? "user" : "assistant", content:content });
  });
  messages.push({ role:"user", content:message });
  return { messages:messages, mode:mode, psyche:psyche, plan:plan };
}

function parseModelList(value) {
  return String(value || "")
    .split(",")
    .map(function (model) { return model.trim(); })
    .filter(Boolean);
}

function modelCandidates(env, quality) {
  /* Groq quality first: stronger 120B, 20B only as fallback.
     Explicit per-tier lists are respected as operator configuration. */
  const configured = parseModelList(env.AI_MODELS || "openai/gpt-oss-120b,openai/gpt-oss-20b");
  if (quality === "deep") {
    const deep = parseModelList(env.DEEP_AI_MODELS || "");
    if (deep.length) return deep;
  } else {
    const standard = parseModelList(env.STANDARD_AI_MODELS || "");
    if (standard.length) return standard;
  }
  const preferred = configured.filter(function(model) { return /120b/i.test(model); });
  return preferred.concat(configured.filter(function(model) { return !preferred.includes(model); }));
}

function completionSettings(quality) {
  return quality === "deep"
    ? { temperature:0.35, max_tokens:900, reasoning_effort:"medium" }
    : { temperature:0.45, max_tokens:700, reasoning_effort:"low" };
}

/* ---- Scarce provider pool -----------------------------------------
   There is no legitimate unlimited free production API. Local is
   the main brain; this pool only spends capped free/paid capacity
   on scarce Ask Deeper / limited-taste calls. One key per provider,
   never multiple accounts/keys to evade a provider limit. Every
   provider is optional: with no keys/bindings configured the pool
   is empty and chat falls back locally.
   Privacy gates: Gemini free tier may use data to improve Google
   products, and OpenRouter free-model data policies vary, so both
   are restricted to explicitly non-private/general questions unless
   an operator deliberately changes that after disclosure/review. */
const PROVIDER_DAILY_DEFAULTS = Object.freeze({
  cloudflare:500,   /* ~10k Neurons/day free; conservative request cap */
  groq:1000,
  openrouter:40,    /* reported 50/day free; stay under it */
  gemini:1000,      /* reported higher, but 30/min and privacy-gated */
  generic:1000
});
const PROVIDER_MINUTE_DEFAULTS = Object.freeze({
  cloudflare:30, groq:20, openrouter:10, gemini:20, generic:20
});
const providerUsage = new Map();
const providerCooldownUntil = new Map();

function providerDefinitions(env) {
  const genericBase = String(env.AI_BASE_URL || "").trim().replace(/\/+$/, "");
  return [
    {
      id:"cloudflare",
      configured:Boolean(env.AI && typeof env.AI.run === "function" &&
        parseModelList(env.CLOUDFLARE_AI_MODELS || "").length),
      models:parseModelList(env.CLOUDFLARE_AI_MODELS || ""),
      privacy:"standard"
    },
    {
      id:"groq",
      configured:Boolean(env.GROQ_API_KEY || (!genericBase && env.AI_API_KEY)),
      models:null, /* quality-aware via modelCandidates */
      privacy:"standard"
    },
    {
      id:"generic",
      configured:Boolean(genericBase && env.AI_API_KEY &&
        parseModelList(env.AI_MODELS || "").length),
      models:parseModelList(env.AI_MODELS || ""),
      baseUrl:genericBase,
      privacy:"operator-reviewed"
    },
    {
      id:"openrouter",
      configured:Boolean(env.OPENROUTER_API_KEY &&
        parseModelList(env.OPENROUTER_MODELS || "").length),
      models:parseModelList(env.OPENROUTER_MODELS || ""),
      privacy:"non-private-only"
    },
    {
      id:"gemini",
      configured:Boolean(env.GEMINI_API_KEY &&
        parseModelList(env.GEMINI_MODELS || "").length &&
        String(env.GEMINI_ALLOW_NON_PRIVATE || "").toLowerCase() === "true"),
      models:parseModelList(env.GEMINI_MODELS || ""),
      privacy:"non-private-only"
    }
  ];
}

function providerCandidates(env, quality, context) {
  const ctx = context || {};
  const definitions = providerDefinitions(env);
  const byId = new Map(definitions.map(function (item) { return [item.id, item]; }));
  const explicitOrder = parseModelList(env.AI_PROVIDER_ORDER || "")
    .map(function (item) { return item.toLowerCase(); })
    .filter(function (item) { return byId.has(item); });
  const defaultOrder = (quality === "deep" || ctx.priority === "plus")
    ? ["groq", "generic", "cloudflare", "openrouter", "gemini"]
    : ["cloudflare", "groq", "generic", "openrouter", "gemini"];
  const order = explicitOrder.length ? explicitOrder : defaultOrder;
  return order
    .map(function (id) { return byId.get(id); })
    .filter(function (provider) {
      if (!provider || !provider.configured) return false;
      if (provider.privacy === "non-private-only" && !ctx.nonPrivate) return false;
      if (provider.id === "openrouter" && ctx.nonPrivate !== true &&
          String(env.OPENROUTER_ALLOW_PRIVATE || "").toLowerCase() !== "true") return false;
      return true;
    })
    .map(function (provider) {
      return Object.assign({}, provider, {
        models:provider.id === "groq"
          ? modelCandidates(env, quality)
          : provider.models
      });
    })
    .filter(function (provider) { return provider.models && provider.models.length; });
}

function providerLimit(env, providerId, kind) {
  const prefix = providerId.toUpperCase();
  if (kind === "daily") {
    const configured = Number(env[prefix + "_DAILY_REQUEST_LIMIT"]);
    return Number.isFinite(configured) && configured >= 0
      ? configured
      : PROVIDER_DAILY_DEFAULTS[providerId] || 100;
  }
  const configured = Number(env[prefix + "_RATE_LIMIT_PER_MINUTE"]);
  return Number.isFinite(configured) && configured >= 0
    ? configured
    : PROVIDER_MINUTE_DEFAULTS[providerId] || 10;
}

function reserveProviderCapacity(env, providerId) {
  const now = Date.now();
  if ((providerCooldownUntil.get(providerId) || 0) > now) return false;
  const day = new Date(now).toISOString().slice(0, 10);
  const key = day + ":" + providerId;
  const usage = providerUsage.get(key) || { day:0, minute:[] };
  usage.minute = usage.minute.filter(function (at) { return at > now - 60000; });
  if (usage.day >= providerLimit(env, providerId, "daily")) return false;
  if (usage.minute.length >= providerLimit(env, providerId, "minute")) return false;
  usage.day += 1;
  usage.minute.push(now);
  if (providerUsage.size > 64) providerUsage.clear();
  providerUsage.set(key, usage);
  return true;
}

function coolDownProvider(providerId, retryAfterSeconds, env) {
  const fallback = Math.max(1000, Number(env.PROVIDER_COOLDOWN_MS || 60000) || 60000);
  const wait = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
    ? Math.min(retryAfterSeconds * 1000, 3600000)
    : fallback;
  providerCooldownUntil.set(providerId, Date.now() + wait);
}

function providerPoolSummary(env) {
  return providerDefinitions(env).map(function (provider) {
    return { id:provider.id, configured:provider.configured, privacy:provider.privacy };
  });
}

async function callOpenAiCompatible(provider, model, messages, env, quality, fetchImpl) {
  const endpoints = {
    groq:GROQ_CHAT_URL,
    openrouter:"https://openrouter.ai/api/v1/chat/completions",
    gemini:"https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    generic:(provider.baseUrl || "") + "/chat/completions"
  };
  const keys = {
    groq:env.GROQ_API_KEY || env.AI_API_KEY,
    openrouter:env.OPENROUTER_API_KEY,
    gemini:env.GEMINI_API_KEY,
    generic:env.AI_API_KEY
  };
  const settings = completionSettings(quality);
  const body = {
    model:model,
    messages:messages,
    temperature:settings.temperature,
    max_tokens:settings.max_tokens,
    stream:false
  };
  /* reasoning_effort is a Groq/gpt-oss control; do not send it to
     providers that may reject unknown fields. */
  if (provider.id === "groq") body.reasoning_effort = settings.reasoning_effort;
  const requester = fetchImpl || fetch;
  const response = await requester(endpoints[provider.id], {
    signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(25000) : undefined,
    method:"POST",
    headers:{
      "Authorization":"Bearer " + keys[provider.id],
      "Content-Type":"application/json"
    },
    body:JSON.stringify(body)
  });
  if (!response.ok) {
    const error = new Error(provider.id + " " + model + " returned " + response.status);
    error.status = response.status;
    const retryAfter = response.headers && typeof response.headers.get === "function"
      ? Number(response.headers.get("Retry-After"))
      : NaN;
    error.retryAfterSeconds = retryAfter;
    throw error;
  }
  const data = await response.json();
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : "";
  if (typeof content !== "string" || !content.trim()) {
    throw new Error(provider.id + " " + model + " returned no content");
  }
  return content.trim();
}

async function callCloudflareWorkersAi(provider, model, messages, env, quality) {
  const settings = completionSettings(quality);
  const result = await env.AI.run(model, {
    messages:messages,
    temperature:settings.temperature,
    max_tokens:settings.max_tokens
  });
  const content = typeof result === "string"
    ? result
    : result && (result.response || result.result || result.text);
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("cloudflare " + model + " returned no content");
  }
  return content.trim();
}

async function completeWithProviderPool(messages, env, quality, context, fetchImpl) {
  const requestedQuality = quality || "standard";
  const candidates = providerCandidates(env, requestedQuality, context || {});
  if (!candidates.length) {
    const error = new Error("No cloud provider is configured for this request");
    error.code = "NO_PROVIDER_CONFIGURED";
    throw error;
  }
  let lastError = null;
  for (const provider of candidates) {
    for (const model of provider.models) {
      if (!reserveProviderCapacity(env, provider.id)) {
        lastError = new Error(provider.id + " capacity guardrail reached");
        continue;
      }
      try {
        const content = provider.id === "cloudflare"
          ? await callCloudflareWorkersAi(provider, model, messages, env, requestedQuality)
          : await callOpenAiCompatible(provider, model, messages, env, requestedQuality, fetchImpl);
        return { content:content, provider:provider.id, model:model };
      } catch (error) {
        lastError = error;
        if (error && error.status === 429) {
          /* Respect the cap: cool this provider down and try the
             next distinct provider; never rotate keys/accounts. */
          coolDownProvider(provider.id, error.retryAfterSeconds, env);
          break;
        }
        if (error && [400, 401, 403, 404].includes(error.status)) break;
        /* Transient 5xx/network: one model fallback, then next provider. */
        continue;
      }
    }
  }
  throw lastError || new Error("No configured provider returned a response");
}

/* Backward-compatible name for existing call sites/tests. */
async function groqComplete(messages, env, quality, context, fetchImpl) {
  const result = await completeWithProviderPool(messages, env, quality, context, fetchImpl);
  return result.content;
}

function normalizeBibleBook(book) {
  return String(book || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function extractBibleReferences(text) {
  const pattern = new RegExp("\\b(" + BIBLE_BOOK_PATTERN + ")\\s+(\\d+):(\\d+)(?:\\s*[-–—‑]\\s*(\\d+))?", "gi");
  const refs = [];
  let match;
  while ((match = pattern.exec(String(text || "")))) {
    refs.push({
      raw:match[0],
      book:normalizeBibleBook(match[1]),
      chapter:Number(match[2]),
      startVerse:Number(match[3]),
      endVerse:Number(match[4] || match[3])
    });
  }
  return refs;
}

function verseRefExists(reference) {
  const refs = extractBibleReferences(reference);
  if (refs.length !== 1) return false;
  const ref = refs[0];
  const maxChapter = BIBLE_CHAPTER_LIMITS[ref.book];
  return Boolean(
    maxChapter &&
    ref.chapter >= 1 &&
    ref.chapter <= maxChapter &&
    ref.startVerse >= 1 &&
    ref.endVerse >= ref.startVerse
  );
}

function chapterVerseMap(rows, chapter) {
  const verses = new Map();
  (Array.isArray(rows) ? rows : []).forEach(function (row) {
    if (Number(row && row.chapterNumber) !== Number(chapter)) return;
    const verse = Number(row && row.verseNumber);
    const value = typeof (row && row.value) === "string" ? row.value : "";
    if (!Number.isFinite(verse) || verse < 1 || !value) return;
    verses.set(verse, (verses.get(verse) || "") + value);
  });
  return verses;
}

function referenceExistsInRows(ref, rows) {
  if (!ref || !Array.isArray(rows)) return false;
  const verses = chapterVerseMap(rows, ref.chapter);
  if (!verses.size || ref.startVerse < 1 || ref.endVerse < ref.startVerse) return false;
  for (let verse = ref.startVerse; verse <= ref.endVerse; verse += 1) {
    if (!verses.has(verse)) return false;
  }
  return true;
}

const webBookRowsCache = new Map();

async function fetchWebBookRows(book, fetchImpl) {
  const slug = BIBLE_BOOK_SLUGS[normalizeBibleBook(book)];
  if (!slug) return null;
  if (!fetchImpl && webBookRowsCache.has(slug)) return webBookRowsCache.get(slug);
  const requester = fetchImpl || fetch;
  const response = await requester(WEB_BIBLE_SOURCE_BASE + slug + ".json", {
    headers:{ "Accept":"application/json" }
  });
  if (!response || !response.ok) return null;
  const rows = await response.json();
  const result = Array.isArray(rows) ? rows : null;
  if (!fetchImpl && result) {
    if (webBookRowsCache.size >= 12) webBookRowsCache.delete(webBookRowsCache.keys().next().value);
    webBookRowsCache.set(slug, result);
  }
  return result;
}

function chapterHeaderFromRows(rows, chapter) {
  if (!Array.isArray(rows)) return "";
  const firstVerseIndex = rows.findIndex(function (row) {
    return Number(row && row.chapterNumber) === Number(chapter) && Number(row && row.verseNumber) >= 1;
  });
  if (firstVerseIndex < 0) return "";
  for (let index = firstVerseIndex - 1; index >= 0; index -= 1) {
    const row = rows[index] || {};
    if (Number.isFinite(Number(row.chapterNumber)) && Number(row.chapterNumber) !== Number(chapter)) break;
    if (row.type === "header" && typeof row.value === "string" && row.value.trim()) return row.value.trim();
  }
  return "";
}

function groundingFromRows(ref, rows, options) {
  if (!ref || !Array.isArray(rows)) return null;
  const verses = chapterVerseMap(rows, ref.chapter);
  if (!verses.size || !referenceExistsInRows(ref, rows)) return null;

  const verseNumbers = Array.from(verses.keys()).sort(function (a, b) { return a - b; });
  const maxVerse = verseNumbers[verseNumbers.length - 1];
  const narrow = Boolean(options && options.narrowContext);
  const selected = narrow
    ? verseNumbers.filter(function (verse) { return verse >= ref.startVerse && verse <= ref.endVerse; })
    : verseNumbers.length <= 40
    ? verseNumbers
    : verseNumbers.filter(function (verse) {
        return verse >= Math.max(1, ref.startVerse - 10) && verse <= Math.min(maxVerse, ref.endVerse + 10);
      });
  const labelBook = ref.book === "psalm" || ref.book === "psalms" ? "Psalm" : ref.book.replace(/\b\w/g, function (m) { return m.toUpperCase(); });
  const sourceHeader = chapterHeaderFromRows(rows, ref.chapter);
  const sourceLines = [
    "Translation: World English Bible (WEB)",
    "Passage: " + labelBook + " " + ref.chapter + " (verified chapter has verses 1-" + maxVerse + ")"
  ];
  if (sourceHeader) sourceLines.push("Source heading: " + sourceHeader);
  sourceLines.push(selected.map(function (verse) { return verse + ". " + String(verses.get(verse) || "").trim(); }).join("\n"));
  const contextText = sourceLines.join("\n");

  const targetVerseText = [];
  for (let verse = ref.startVerse; verse <= ref.endVerse; verse += 1) {
    if (verses.has(verse)) targetVerseText.push(String(verses.get(verse) || "").trim());
  }

  return {
    reference:ref,
    referenceLabel:labelBook + " " + ref.chapter + ":" + ref.startVerse + (ref.endVerse > ref.startVerse ? "-" + ref.endVerse : ""),
    maxVerse:maxVerse,
    sourceHeader:sourceHeader,
    verseText:Array.from(verses.values()).join(" ").trim(),
    targetVerseText:targetVerseText.join(" ").trim(),
    contextText:contextText
  };
}

function combineGroundings(passages, topics) {
  const usable = (passages || []).filter(Boolean);
  if (!usable.length) return null;
  if (usable.length === 1 && !topics) return usable[0];
  return {
    reference:usable[0].reference,
    referenceLabel:usable[0].referenceLabel,
    maxVerse:usable[0].maxVerse,
    sourceHeader:usable.map(function (item) { return item.sourceHeader || ""; }).filter(Boolean).join(" "),
    verseText:usable.map(function (item) { return item.targetVerseText || item.verseText || ""; }).join(" ").trim(),
    targetVerseText:usable[0].targetVerseText || "",
    contextText:usable.map(function (item) { return item.contextText; }).join("\n\n"),
    passages:usable,
    topics:topics || []
  };
}

async function groundReferences(referenceLabels, fetchImpl, narrowContext) {
  const refs = [];
  (referenceLabels || []).forEach(function (label) {
    extractBibleReferences(label).forEach(function (ref) { refs.push(ref); });
  });
  const passages = await Promise.all(refs.map(async function (ref) {
    try {
      const rows = await fetchWebBookRows(ref.book, fetchImpl);
      return groundingFromRows(ref, rows, { narrowContext:Boolean(narrowContext) });
    } catch (_) {
      return null;
    }
  }));
  return passages.filter(Boolean);
}

async function buildTopicGrounding(message, fetchImpl, maxRefs) {
  const selection = selectTopicReferences(message, maxRefs || 2);
  if (!selection.references.length) return null;
  const passages = await groundReferences(selection.references, fetchImpl, true);
  if (!passages.length) return null;
  const combined = combineGroundings(passages, selection.topics);
  if (combined) {
    combined.contextText =
      "Retrieved for this seeker's situation (" +
      selection.topics.map(function (topic) { return topic.label; }).join(" + ") +
      "). Quote only from these passages:\n\n" + combined.contextText;
  }
  return combined;
}

async function buildWebGrounding(message, fetchImpl, plan) {
  const refs = extractBibleReferences(message).slice(0, 3);
  if (!refs.length) {
    /* Topic passages are optional evidence, not a forced template:
       retrieve them only where a verse naturally fits the intent. */
    const effectivePlan = plan || planResponse(message, "conversation");
    const verseFits = effectivePlan.deep || effectivePlan.wantsVerse ||
      effectivePlan.wantsIncident || effectivePlan.wantsPrayer ||
      ["personal_support", "guidance", "scripture_request"].includes(effectivePlan.intent);
    if (!verseFits || effectivePlan.namedTraditionalPrayer) return null;
    try {
      return await buildTopicGrounding(message, fetchImpl, effectivePlan.deep ? 3 : 2);
    } catch (_) {
      return null;
    }
  }
  try {
    const passages = await Promise.all(refs.map(async function (ref) {
      const rows = await fetchWebBookRows(ref.book, fetchImpl);
      return groundingFromRows(ref, rows);
    }));
    return combineGroundings(passages.filter(Boolean), null);
  } catch (_) {
    return null;
  }
}

function userAskedForCrossReferences(message) {
  return /\b(?:cross[- ]?references?|related passages?|other passages?|similar verses?|elsewhere in scripture)\b/i.test(String(message || ""));
}

function userAskedForOriginalLanguage(message) {
  return /\b(?:hebrew|greek|aramaic|original language|lexicon|lexical|transliterat|strong'?s)\b/i.test(String(message || ""));
}

function normalizeQuotedText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”"]/g, "")
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractQuotedSpans(text) {
  const spans = [];
  const pattern = /[“"]([^”"\n]{3,500})[”"]/g;
  let match;
  while ((match = pattern.exec(String(text || "")))) {
    const value = String(match[1] || "").trim();
    if (value) spans.push(value);
  }
  return spans;
}

function quoteMatchesGrounding(quote, grounding) {
  if (!grounding) return true;
  const normalizedQuote = normalizeQuotedText(quote);
  if (!normalizedQuote) return true;
  const wordCount = normalizedQuote.split(/\s+/).filter(Boolean).length;
  if (wordCount < 4) return true;
  const verified = normalizeQuotedText(
    [grounding.verseText || "", grounding.sourceHeader || ""].filter(Boolean).join(" ")
  );
  return Boolean(verified && verified.includes(normalizedQuote));
}

function findMismatchedWebQuotes(text, grounding) {
  if (!grounding) return [];
  return extractQuotedSpans(text).filter(function (quote) {
    return !quoteMatchesGrounding(quote, grounding);
  });
}

function hasAuthorshipOverclaim(text, grounding) {
  if (!grounding || !grounding.sourceHeader || !/\bDavid\b/i.test(grounding.sourceHeader)) return false;
  const value = String(text || "");
  return /\bDavidic\s+psalm\b/i.test(value) ||
    /\bDavid\b[^.!?\n]{0,180}\b(?:chose|selected|decided|used\s+this\s+(?:image|picture)|wrote\s+this|composed\s+this)\b/i.test(value);
}

function referenceWithinPassages(ref, passages) {
  return (passages || []).some(function (passage) {
    const base = passage.reference;
    return base && ref.book === base.book && ref.chapter === base.chapter &&
      ref.startVerse >= base.startVerse && ref.endVerse <= base.endVerse &&
      ref.endVerse >= ref.startVerse;
  });
}

function findGroundingViolations(reply, message, grounding) {
  const violations = [];
  const text = String(reply || "");
  if (!grounding || !grounding.reference) return violations;
  const base = grounding.reference;
  const allowCrossReferences = userAskedForCrossReferences(message);
  const passages = Array.isArray(grounding.passages) && grounding.passages.length
    ? grounding.passages
    : null;

  extractBibleReferences(text).forEach(function (ref) {
    if (passages) {
      if (!referenceWithinPassages(ref, passages)) {
        violations.push(
          "Unretrieved Scripture reference: " + ref.raw +
          ". Cite only the verified retrieved passages: " +
          passages.map(function (item) { return item.referenceLabel; }).join(", ") + "."
        );
      }
      return;
    }
    if (ref.book === base.book && ref.chapter === base.chapter) {
      if (ref.startVerse < 1 || ref.endVerse > grounding.maxVerse || ref.endVerse < ref.startVerse) {
        violations.push("Impossible verse reference: " + ref.raw + "; verified " + base.book + " " + base.chapter + " ends at verse " + grounding.maxVerse + ".");
      }
    } else if (!allowCrossReferences) {
      violations.push("Unrequested cross-reference: " + ref.raw + ". Keep this passage explanation inside the verified passage.");
    }
  });

  const shorthandPattern = passages ? null : /\b(?:vv?|verses?)\.?\s*(\d+)(?:\s*[-–—‑]\s*(\d+))?/gi;
  let shorthand;
  while (shorthandPattern && (shorthand = shorthandPattern.exec(text))) {
    const start = Number(shorthand[1]);
    const end = Number(shorthand[2] || shorthand[1]);
    if (start < 1 || end > grounding.maxVerse || end < start) {
      violations.push("Impossible shorthand verse reference: " + shorthand[0] + "; verified chapter ends at verse " + grounding.maxVerse + ".");
    }
  }

  if (!userAskedForOriginalLanguage(message) && /\b(?:Hebrew|Greek|Aramaic)\b/i.test(text)) {
    violations.push("Unrequested original-language claim. Do not introduce Hebrew, Greek, or Aramaic lexical claims unless the user asks for them.");
  }

  findMismatchedWebQuotes(text, grounding).forEach(function (quote) {
    violations.push("Quoted wording does not match the verified WEB source exactly: “" + quote + "”. Use the exact supplied WEB wording or paraphrase without quotation marks.");
  });

  if (hasAuthorshipOverclaim(text, grounding)) {
    violations.push("Authorship/authorial-intent overclaim. State the verified source heading as an attribution and do not claim what David personally chose, intended, or experienced beyond the supplied source.");
  }

  return Array.from(new Set(violations));
}

async function invalidWebReferences(text, fetchImpl) {
  const refs = extractBibleReferences(text);
  const byBook = new Map();
  refs.forEach(function (ref) {
    if (!byBook.has(ref.book)) byBook.set(ref.book, []);
    byBook.get(ref.book).push(ref);
  });

  const invalid = [];
  for (const entry of byBook.entries()) {
    const book = entry[0];
    const bookRefs = entry[1];
    let rows = null;
    try {
      rows = await fetchWebBookRows(book, fetchImpl);
    } catch (_) {}
    if (!rows) continue;
    bookRefs.forEach(function (ref) {
      if (!referenceExistsInRows(ref, rows)) invalid.push(ref.raw);
    });
  }
  return Array.from(new Set(invalid));
}

function stripKnownInvalidReferences(text, invalidReferences) {
  let cleaned = String(text || "");
  (invalidReferences || []).forEach(function (reference) {
    if (!reference) return;
    cleaned = cleaned.split(reference).join("");
  });
  return cleaned
    .replace(/\(\s*\)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripInvalidCitations(text) {
  return String(text || "")
    .replace(
      new RegExp("\\(\\s*(" + BIBLE_BOOK_PATTERN + ")\\s+(\\d+):(\\d+(?:[-–—‑]\\d+)?)\\s*\\)", "gi"),
      function (full, book, chapter, verse) {
        return verseRefExists(book + " " + chapter + ":" + verse) ? full : "";
      }
    )
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function repairRemainingGroundingIssues(text, grounding) {
  let repaired = String(text || "");
  if (!grounding) return repaired;

  if (Array.isArray(grounding.passages) && grounding.passages.length) {
    extractBibleReferences(repaired).forEach(function (ref) {
      if (!referenceWithinPassages(ref, grounding.passages)) {
        repaired = repaired.split("(" + ref.raw + ")").join("");
        repaired = repaired.split(ref.raw).join("");
      }
    });
    repaired = repaired.replace(/\(\s*\)/g, "");
  }

  const exactTarget = String(grounding.targetVerseText || "").trim();
  findMismatchedWebQuotes(repaired, grounding).forEach(function (quote) {
    if (!quote || !exactTarget) return;
    repaired = repaired.split("“" + quote + "”").join("“" + exactTarget + "”");
    repaired = repaired.split('"' + quote + '"').join("“" + exactTarget + "”");
  });

  if (grounding.sourceHeader && /\bDavid\b/i.test(grounding.sourceHeader)) {
    repaired = repaired.replace(
      /[^.!?\n]*\bDavidic\s+psalm\b[^.!?]*(?:[.!?]|$)/gi,
      " The WEB heading for this psalm reads, “" + grounding.sourceHeader + "”"
    );
    repaired = repaired.replace(
      /[^.!?\n]*\bDavid\b[^.!?\n]{0,180}\b(?:chose|selected|decided|used\s+this\s+(?:image|picture)|wrote\s+this|composed\s+this)\b[^.!?]*(?:[.!?]|$)/gi,
      " The WEB heading for this psalm reads, “" + grounding.sourceHeader + "”"
    );
  }

  // Drop a repeated verse sentence attributed to a second reference
  // (e.g. Philippians wording repeated as 1 Peter): keep first only.
  const seenSentences = new Set();
  repaired = repaired.split(/(?<=[.!?])\s+/).filter(function (sentence) {
    const key = normalizeQuotedText(sentence.replace(/\([^)]*\)/g, ""));
    if (/^\(?\d?\s?[A-Za-z]+\s+\d+:\d+\)?\.?$/.test(sentence.trim())) return false;
    if (key.length < 40) return true;
    for (const seen of seenSentences) { if (key.includes(seen) || seen.includes(key)) return false; }
    seenSentences.add(key);
    return true;
  }).join(" ");

  return repaired
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function wordCountText(text) {
  const clean = String(text || "").trim();
  return clean ? clean.split(/\s+/).length : 0;
}

function extractCardText(text) {
  const value = String(text || "");
  const match = value.match(/\[\s*(?:share\s+)?card\s*\]([\s\S]*?)\[\s*\/\s*(?:share\s+)?card\s*\]/i) ||
    value.match(/<\s*(?:share\s+)?card\s*>([\s\S]*?)<\s*\/\s*(?:share\s+)?card\s*>/i) ||
    value.match(/(?:^|\n)\s*(?:\*\*)?(?:share\s+)?card(?:\*\*)?\s*:\s*([^\n]+(?:\n(?!\s*PSYCHE\s*:)[^\n]+)*)/i);
  return match ? String(match[1] || "").trim() : "";
}

function stripModelMetadata(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/gi, "")
    .replace(/\[\s*(?:share\s+)?card\s*\][\s\S]*?(?:\[\s*\/\s*(?:share\s+)?card\s*\]|$)/gi, "")
    .replace(/<\s*(?:share\s+)?card\s*>[\s\S]*?(?:<\s*\/\s*(?:share\s+)?card\s*>|$)/gi, "")
    .replace(/(?:^|\n)\s*(?:\*\*)?(?:share\s+)?card(?:\*\*)?\s*:[\s\S]*$/i, "")
    .replace(/^\s*(?:\*\*)?PSYCHE(?:\*\*)?\s*:.*$/gim, "")
    .replace(/\\n/g, "\n")
    .trim();
}

function stripHeadingAndListLeaks(text, plan) {
  const wantsList = Boolean(plan && plan.wantsList);
  const lines = String(text || "").split("\n").map(function (line) {
    let value = line.trim();
    if (/^#{1,6}\s+/.test(value)) return "";
    if (/^\*\*[^*]{2,70}\*\*:?$/.test(value)) return "";
    value = value.replace(/^(?:answer|response|prayer|verse|reflection|explanation|teaching)\s*:\s*/i, "");
    if (!wantsList) {
      value = value.replace(/^(?:[-*•]|\d+[.)])\s+/, "");
    }
    return value;
  });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function normalizeParagraphs(text, plan) {
  const paragraphs = String(text || "").split(/\n\s*\n/).map(function (item) {
    return item.replace(/[ \t]+/g, " ").trim();
  }).filter(Boolean);
  if (plan && plan.wantsList) return paragraphs.join("\n\n");
  if (paragraphs.length <= 2) return paragraphs.join("\n\n");
  return paragraphs[0] + "\n\n" + paragraphs.slice(1).join(" ");
}

function trimToWordLimit(text, maxWords, plan) {
  const value = String(text || "").trim();
  if (wordCountText(value) <= maxWords) return value;
  /* Never cut an exact named prayer in half; validation sends that
     case to one correction pass instead. */
  if (plan && (plan.namedTraditionalPrayer || plan.wantsCompleteSet)) return value;
  const paragraphs = value.split(/\n\s*\n/);
  const keptParagraphs = [];
  let keptWords = 0;
  for (const paragraph of paragraphs) {
    const sentences = paragraph.match(/[^.!?]+[.!?]+["'’”)]?|[^.!?]+$/g) || [paragraph];
    const keptSentences = [];
    for (const sentence of sentences) {
      const words = wordCountText(sentence);
      if (keptWords + words > maxWords) continue;
      keptSentences.push(sentence.trim());
      keptWords += words;
    }
    if (keptSentences.length) keptParagraphs.push(keptSentences.join(" "));
    if (keptWords >= maxWords) break;
  }
  let trimmed = keptParagraphs.join("\n\n").trim();
  if (!trimmed || wordCountText(trimmed) < Math.min(35, maxWords)) {
    trimmed = value.split(/\s+/).slice(0, maxWords).join(" ").replace(/[,;:]+$/, "") + ".";
  }
  return normalizeParagraphs(trimmed, plan);
}

function repairReplyQuality(text, plan, grounding) {
  const effectivePlan = plan || planResponse("", "conversation");
  let repaired = stripHeadingAndListLeaks(stripModelMetadata(text), effectivePlan);
  if (!grounding && !effectivePlan.namedTraditionalPrayer) {
    /* Unverified Scripture must not be presented as an exact quote. */
    repaired = repaired.replace(/[“"]([^”"]{12,300})[”"]\s*(\([^)]*(?:\d+:\d+)[^)]*\))/g, "$1 $2");
  }
  repaired = normalizeParagraphs(repaired, effectivePlan);
  repaired = trimToWordLimit(repaired, effectivePlan.maxWords, effectivePlan);
  return repaired.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function validateReplyQuality(message, reply, plan, grounding) {
  const effectivePlan = plan || planResponse(message, "conversation");
  const text = String(reply || "").trim();
  const problems = [];
  const words = wordCountText(text);
  const minimum = effectivePlan.deep ? 70 : 35;
  if (words < minimum) problems.push("Answer is too short (" + words + " words); give a complete " + effectivePlan.minWords + "-" + effectivePlan.maxWords + " word answer to the actual request.");
  if (words > effectivePlan.maxWords + 10) problems.push("Answer is too long (" + words + " words); keep it within " + effectivePlan.minWords + "-" + effectivePlan.maxWords + " words without cutting an exact requested prayer.");
  const paragraphs = text.split(/\n\s*\n/).filter(Boolean).length;
  if (!effectivePlan.wantsList && paragraphs > 2) problems.push("Use 1-2 paragraphs, with no headings or lists.");
  { const sentences=text.toLowerCase().split(/[.!?]+/).map(x=>x.trim()).filter(x=>x.length>25); if(new Set(sentences).size<sentences.length) problems.push("Repeated sentence detected. Rewrite with no repetition, a real personal prayer/application, not the same verse line repeated."); }
  if (!effectivePlan.wantsList && /(?:^|\n)\s*(?:#{1,6}\s|[-*•]\s|\d+[.)]\s)/.test(text)) {
    problems.push("Remove headings and list formatting; answer in plain paragraphs.");
  }
  if (effectivePlan.namedTraditionalPrayer) {
    const cleanMessage = String(message || "").toLowerCase();
    const cleanReply = text.toLowerCase();
    const keyTerms = ["michael", "hail mary", "memorare", "glory be", "guardian angel", "serenity", "jesus prayer", "contrition", "apostles", "nicene", "rosary", "our father", "lord's prayer"];
    const key = keyTerms.find(function (term) {
      return cleanMessage.includes(term) || (term === "michael" && cleanMessage.includes("micheal"));
    });
    if (key && !cleanReply.includes(key)) {
      problems.push("Answer the named prayer request directly; the reply does not mention " + key + ".");
    }
    if (!/\b(?:tradition|traditional|catholic|orthodox|not (?:a )?(?:verse|in the bible)|wording varies|matthew 6)\b/i.test(text)) {
      problems.push("Briefly distinguish this traditional prayer from Bible text, or note that wording varies.");
    }
    if (/\b(?:samuel|ebenezer|1 samuel 7:12)\b/i.test(text) && !cleanMessage.includes("samuel")) {
      problems.push("Remove the unrelated Samuel/Ebenezer incident; teach the requested prayer only.");
    }
  }
  if (effectivePlan.wantsCompleteSet && effectivePlan.requestedCount) {
    const numbered=(text.match(/(?:^|\n|\s)(?:\d{1,2})[.)]\s/g)||[]).length;
    if (numbered < effectivePlan.requestedCount || /(?:^|\s)\d{1,2}[.)]\s*(?:\d{1,2}[.)]|$)/.test(text.trim())) problems.push("Incomplete set: user requested " + effectivePlan.requestedCount + " items but reply lists only " + numbered + ". Rewrite with ALL " + effectivePlan.requestedCount + " items numbered in order, none missing or duplicated.");
  }
  if (effectivePlan.wantsVerse && !extractBibleReferences(text).length) {
    problems.push("The user asked for a verse/passage; include one fitting, verified reference.");
  }
  if (effectivePlan.intent === "prayer_request" && !/\b(?:lord|jesus|father|god)\b/i.test(text)) {
    problems.push("The user asked for prayer; include an actual prayer addressed to God/Jesus.");
  }
  return Array.from(new Set(problems));
}

function buildCorrectionMessages(originalMessages, originalReply, violations, grounding) {
  const messages = Array.isArray(originalMessages) ? originalMessages : [];
  const system = messages.find(function (item) { return item.role === "system"; });
  const lastUser = messages.slice().reverse().find(function (item) { return item.role === "user"; });
  const needsSource = grounding && grounding.contextText &&
    (violations || []).some(function (item) { return /quote|reference|authorship|heading|passage|original-language/i.test(item); });
  const compact = [];
  if (system) compact.push(system);
  if (lastUser) compact.push(lastUser);
  compact.push({ role:"assistant", content:String(originalReply || "") });
  compact.push({
    role:"user",
    content:[
      "Revise your immediately previous answer so it directly answers my request and fixes every problem below.",
      "Any Scripture words inside quotation marks must match the supplied WEB wording exactly; otherwise paraphrase without quotation marks.",
      "For Psalm authorship, use the supplied source heading as an attribution; do not invent authorial intent.",
      "Do not add cross-references or Hebrew/Greek/Aramaic claims unless I explicitly requested them.",
      "Never invent or expand a named traditional prayer; distinguish tradition from Bible text.",
      needsSource ? "\nVERIFIED WEB SOURCE:\n" + grounding.contextText : "",
      "\nVALIDATION PROBLEMS:",
      (violations || []).map(function (item) { return "- " + item; }).join("\n"),
      "\nReturn only the corrected answer in 1-2 paragraphs. No [CARD], PSYCHE, headings or lists unless I asked for a list."
    ].filter(Boolean).join("\n")
  });
  return compact;
}

function cleanCloudReply(rawReply, fallbackPsyche, invalidReferences, plan) {
  const rawText = String(rawReply || "");
  const psycheMatch = rawText.match(/^\s*(?:\*\*)?PSYCHE(?:\*\*)?\s*:\s*(.+)$/im);
  const updatedPsyche = psycheMatch
    ? sanitizeMetadata(psycheMatch[1], 80, fallbackPsyche)
    : fallbackPsyche;
  let cardText = extractCardText(rawText);
  let text = stripInvalidCitations(
    stripKnownInvalidReferences(stripModelMetadata(rawText), invalidReferences || [])
  );
  text = repairReplyQuality(text, plan || planResponse("", "conversation"), null);
  if (!cardText || (cardText.trim().length < 90 && /[“”]/.test(cardText))) {
    const verse = text.match(/“([^”]{40,})”\s*\(([^)]+)\)/);
    const ref = (text.match(/\b(?:[1-3] )?[A-Z][a-z]+ \d+:\d+(?:-\d+)?\b/) || [])[0];
    const sentences = text.replace(/\*\*/g,"").replace(/\s+/g, " ").match(/[^.!?]+[.!?]/g) || [];
    const insight = sentences.map(x => x.trim().replace(/^[“”"]+\s*/,"")).filter(x => x.length >= 60 && x.length <= 220 && !x.endsWith("?") && !/^\d+[.)]/.test(x) && !/you shall/i.test(x)).sort((a,b)=>b.length-a.length)[0];
    cardText = verse
      ? "“" + verse[1].trim() + "”\n\n— " + verse[2].trim() + "\n\nMay His peace, purpose, and strength guide your steps today."
      : insight
        ? insight + (ref ? "\n\n— " + ref : "") + "\n\nMay His peace guide your steps today."
        : "May the peace of Christ rule in your heart and renew your strength today.\n\n— Colossians 3:15";
  }
  return { reply:text, cardText:cardText, updatedPsyche:updatedPsyche };
}

function denialPayload(decision, psyche) {
  if (decision.reason === "guest_quota_exhausted") {
    return { error:"AUTH_REQUIRED", reply:GUEST_AUTH_REQUIRED_REPLY, cardText:"", updatedPsyche:psyche };
  }
  if (decision.reason === "plus_fair_use_exhausted") {
    return { error:"FAIR_USE_EXHAUSTED", reply:PLUS_FAIR_USE_REPLY, cardText:"", updatedPsyche:psyche };
  }
  return { error:"PAYWALL_EXHAUSTED", reply:PAYWALL_EXHAUSTED_REPLY, cardText:"", updatedPsyche:psyche };
}

const standardRateBuckets = new Map();
const standardDailyBuckets = new Map();
const globalDailyBuckets = new Map();

function requestIp(request) {
  return request.headers.get("CF-Connecting-IP") ||
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown";
}

function standardRateLimited(request, env) {
  const limit = Math.max(1, Number(env.STANDARD_RATE_LIMIT_PER_MINUTE || 12) || 12);
  const dailyLimit = Math.max(1, Number(env.STANDARD_DAILY_LIMIT_PER_IP || 300) || 300);
  const ip = requestIp(request);
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const dailyKey = day + ":" + ip;
  const dailyCount = standardDailyBuckets.get(dailyKey) || 0;
  if (dailyCount >= dailyLimit) return true;
  const windowStart = now - 60000;
  const bucket = (standardRateBuckets.get(ip) || []).filter(function (at) { return at > windowStart; });
  if (bucket.length >= limit) {
    standardRateBuckets.set(ip, bucket);
    return true;
  }
  bucket.push(now);
  if (standardRateBuckets.size > 5000) standardRateBuckets.clear();
  if (standardDailyBuckets.size > 5000) standardDailyBuckets.clear();
  standardRateBuckets.set(ip, bucket);
  standardDailyBuckets.set(dailyKey, dailyCount + 1);
  return false;
}

/* Scarce-cloud guardrails. All counters/queues/cache are in-memory
   per Worker isolate: they shed load and protect the provider, but
   are not an exact global billing meter across isolates. Durable
   per-user Ask Deeper quotas remain in Firestore as before. */
const freeStandardDailyBuckets = new Map();
const sharedAnswerCache = new Map();
const providerCircuit = { failures:0, openUntil:0 };
const providerQueue = { active:0, plus:[], free:[] };

function reserveCloudDailyBudget(env, tier) {
  const isPlus = tier === "subscribed" || tier === "pass" || tier === "plus";
  const poolLimit = isPlus
    ? Number(env.PLUS_DAILY_CLOUD_LIMIT || 2000) || 2000
    : Number(env.FREE_DAILY_CLOUD_LIMIT || 200) || 200;
  const globalLimit = Number(env.GLOBAL_DAILY_CLOUD_LIMIT || 0) || 0;
  const day = new Date().toISOString().slice(0, 10);
  const poolKey = day + ":" + (isPlus ? "plus" : "free");
  const poolCount = globalDailyBuckets.get(poolKey) || 0;
  const globalCount = globalDailyBuckets.get(day + ":all") || 0;
  if (poolCount >= poolLimit) return true;
  if (globalLimit > 0 && globalCount >= globalLimit) return true;
  if (globalDailyBuckets.size > 8) globalDailyBuckets.clear();
  globalDailyBuckets.set(poolKey, poolCount + 1);
  globalDailyBuckets.set(day + ":all", globalCount + 1);
  return false;
}

function freeStandardTasteLimited(request, env) {
  const limit = Math.max(0, Number(env.FREE_STANDARD_DAILY_PER_IP ?? 3) || 0);
  if (limit === 0) return true;
  const key = new Date().toISOString().slice(0, 10) + ":" + requestIp(request);
  const count = freeStandardDailyBuckets.get(key) || 0;
  if (count >= limit) return true;
  if (freeStandardDailyBuckets.size > 5000) freeStandardDailyBuckets.clear();
  freeStandardDailyBuckets.set(key, count + 1);
  return false;
}

function sharedCacheKey(payload, message, mode, plan) {
  if (!plan || !["knowledge_question", "named_traditional_prayer", "scripture_request"].includes(plan.intent)) return "";
  if (Array.isArray(payload && payload.history) && payload.history.length) return "";
  const name = sanitizeMetadata(payload && payload.userName, 30, "beloved");
  if (name && name.toLowerCase() !== "beloved") return "";
  if (message.length > 300) return "";
  if (/\b(?:my|i|me|we|our|husband|wife|mother|father|son|daughter|job|rent|debt|hospital)\b/i.test(message) &&
      plan.intent !== "named_traditional_prayer") return "";
  if (/[\w.+-]+@[\w-]+\.[\w.]+|\b\d{7,}\b/.test(message)) return "";
  const normalized = message.toLowerCase().replace(/[^a-z0-9\s'-]/g, " ").replace(/\s+/g, " ").trim();
  return "v5:" + mode + ":" + plan.intent + ":" + normalized;
}

function getSharedCachedAnswer(key, env) {
  if (!key) return null;
  const hit = sharedAnswerCache.get(key);
  if (!hit) return null;
  const ttl = Math.max(60000, Number(env.SHARED_CACHE_TTL_MS || 21600000) || 21600000);
  if (Date.now() - hit.at > ttl) {
    sharedAnswerCache.delete(key);
    return null;
  }
  return hit.value;
}

function setSharedCachedAnswer(key, value) {
  if (!key || !value || !value.reply) return;
  if (sharedAnswerCache.size >= 500) {
    sharedAnswerCache.delete(sharedAnswerCache.keys().next().value);
  }
  sharedAnswerCache.set(key, { at:Date.now(), value:value });
}

function providerCircuitOpen() {
  return providerCircuit.openUntil > Date.now();
}

function recordProviderResult(success, env) {
  if (success) {
    providerCircuit.failures = 0;
    providerCircuit.openUntil = 0;
    return;
  }
  providerCircuit.failures += 1;
  const threshold = Math.max(1, Number(env.CLOUD_CIRCUIT_FAILURE_THRESHOLD || 3) || 3);
  if (providerCircuit.failures >= threshold) {
    const cooldown = Math.max(1000, Number(env.CLOUD_CIRCUIT_COOLDOWN_MS || 60000) || 60000);
    providerCircuit.openUntil = Date.now() + cooldown;
    providerCircuit.failures = 0;
  }
}

function acquireProviderSlot(priority, env) {
  if (providerCircuitOpen()) return Promise.resolve(null);
  const maxConcurrent = Math.max(1, Number(env.CLOUD_MAX_CONCURRENCY || 4) || 4);
  const maxQueue = Math.max(0, Number(env.CLOUD_MAX_QUEUE ?? 24) || 0);
  const waitMs = Math.max(0, Number(env.CLOUD_QUEUE_WAIT_MS ?? 2500) || 0);
  const makeRelease = function () {
    let released = false;
    return function release() {
      if (released) return;
      released = true;
      providerQueue.active = Math.max(0, providerQueue.active - 1);
      const next = providerQueue.plus.shift() || providerQueue.free.shift();
      if (next) {
        providerQueue.active += 1;
        next.resolve(makeRelease());
      }
    };
  };
  if (providerQueue.active < maxConcurrent) {
    providerQueue.active += 1;
    return Promise.resolve(makeRelease());
  }
  const queued = providerQueue.plus.length + providerQueue.free.length;
  if (queued >= maxQueue || waitMs === 0) return Promise.resolve(null);
  return new Promise(function (resolve) {
    const entry = { resolve:resolve };
    const queue = priority === "plus" ? providerQueue.plus : providerQueue.free;
    queue.push(entry);
    setTimeout(function () {
      const index = queue.indexOf(entry);
      if (index !== -1) {
        queue.splice(index, 1);
        resolve(null);
      }
    }, waitMs);
  });
}

function providerGuardrailStats() {
  return {
    active:providerQueue.active,
    queuedPlus:providerQueue.plus.length,
    queuedFree:providerQueue.free.length,
    circuitOpen:providerCircuitOpen(),
    cacheSize:sharedAnswerCache.size
  };
}

function resetProviderGuardrailsForTest() {
  providerQueue.active = 0;
  providerQueue.plus.length = 0;
  providerQueue.free.length = 0;
  providerCircuit.failures = 0;
  providerCircuit.openUntil = 0;
  sharedAnswerCache.clear();
  providerUsage.clear();
  providerCooldownUntil.clear();
  globalDailyBuckets.clear();
  freeStandardDailyBuckets.clear();
}

async function handleChat(request, env) {
  let payload;
  try {
    payload = await request.json();
  } catch (_) {
    return jsonResponse(request, env, { detail:"Invalid JSON body." }, 400);
  }

  const message = sanitizeInput(payload && payload.message, 1500);
  if (!message) return jsonResponse(request, env, { detail:"Message cannot be empty." }, 400);

  const mode = selectedMode(payload && payload.mode);
  if (!["study", "conversation", "comfort", "guidance", "prayer"].includes(mode)) {
    return jsonResponse(request, env, {
      error:"LOCAL_ROUTE_REQUIRED",
      degraded:true,
      reply:"This mode belongs to the private local experience on your device."
    }, 400);
  }

  if (hasCrisisTrigger(message)) {
    return jsonResponse(request, env, {
      reply:CRISIS_RESPONSE,
      cardText:"",
      updatedPsyche:"Seeking immediate human support",
      isCrisis:true
    });
  }

  const isDeep = mode === "study";
  const plan = planResponse(message, mode);
  const fallbackPsyche = sanitizeMetadata(payload && payload.userPsyche, 80, "A soul seeking peace");
  const degraded = function (reply) {
    return jsonResponse(request, env, {
      error:"SERVICE_DEGRADED",
      degraded:true,
      localFallback:true,
      reply:reply || DEGRADED_REPLY,
      cardText:"",
      updatedPsyche:fallbackPsyche
    });
  };

  /* Shared non-private answers first: a crowd asking the same Bible
     question consumes no provider capacity and no Ask Deeper quota. */
  const cacheKey = sharedCacheKey(payload, message, mode, plan);
  const cached = getSharedCachedAnswer(cacheKey, env);
  if (cached) {
    return jsonResponse(request, env, Object.assign({}, cached, {
      cached:true,
      updatedPsyche:fallbackPsyche
    }));
  }

  if (!isDeep && standardRateLimited(request, env)) {
    return jsonResponse(request, env, {
      error:"RATE_LIMITED",
      degraded:true,
      localFallback:true,
      reply:"Cloud chat is busy right now. Please pause for a moment; local prayer, Bible, journeys, and Lay It Down still work on this device.",
      cardText:"",
      updatedPsyche:fallbackPsyche
    }, 429);
  }

  let user = null;
  let decision = null;
  let tier = "guest";
  try {
    user = await getVerifiedUser(request, env);
    if (isDeep) {
      decision = await resolveEntitlement(user, request, env);
      tier = decision.tier;
      if (!decision.allowed) {
        return jsonResponse(request, env, denialPayload(decision, fallbackPsyche));
      }
    } else if (user && user.uid) {
      decision = await resolveEntitlement(user, request, env);
      tier = decision.tier;
    }
  } catch (error) {
    console.error("Entitlement lookup failed:", error && error.message ? error.message : error);
    if (isDeep) return degraded();
    // Signed-in standard chat must not be worse than guest when
    // entitlement lookup fails: continue as free tier.
    user = null; decision = null; tier = "free";
  }

  const isPlus = tier === "subscribed" || tier === "pass";
  /* Acquire queue capacity before spending taste/daily budget, so a
     shed request does not burn scarce allowance it never used. */
  const releaseProviderSlot = await acquireProviderSlot(isPlus ? "plus" : "free", env);
  if (!releaseProviderSlot) {
    return degraded("Cloud chat is busy right now, so 1into1 is continuing locally on this device.");
  }
  if (!isDeep && !isPlus && freeStandardTasteLimited(request, env)) {
    releaseProviderSlot();
    return degraded("Today's free cloud taste is used. Local chat, prayer, Bible, journeys, and Lay It Down remain unlimited on this device.");
  }
  if (reserveCloudDailyBudget(env, tier)) {
    releaseProviderSlot();
    return degraded(isPlus
      ? "Ask Deeper is at today's cloud capacity. Local prayer, Bible, journeys, journal, and Lay It Down remain available."
      : "Today's free cloud capacity is used. Local chat, prayer, Bible, journeys, and Lay It Down remain unlimited on this device.");
  }

  try {
    const scriptureGrounding = await buildWebGrounding(message, undefined, plan);
    const built = buildMessages(
      Object.assign({}, payload, { message:message, mode:mode }),
      scriptureGrounding
    );
    let rawReply;
    let providerUsed = "";
    const providerContext = {
      priority:isPlus ? "plus" : "free",
      nonPrivate:Boolean(cacheKey)
    };
    try {
      const completion = await completeWithProviderPool(
        built.messages, env, isDeep ? "deep" : "standard", providerContext);
      rawReply = completion.content;
      providerUsed = completion.provider;
      recordProviderResult(true, env);
    } catch (error) {
      recordProviderResult(false, env);
      console.error((isDeep ? "Ask Deeper" : "Standard conversation") + " provider failed:",
        error && error.message ? error.message : error);
      return degraded(isDeep ? DEGRADED_REPLY
        : "The cloud service is temporarily unavailable. Local chat, prayer, Bible, journeys, journal, and Lay It Down still work on this device.");
    }

    /* Deterministic repair first; a second provider call happens
       only for problems repair cannot fix. Invalid references are
       stripped, not sent back for an expensive rewrite. */
    rawReply = repairReplyQuality(
      repairRemainingGroundingIssues(stripModelMetadata(rawReply), scriptureGrounding),
      plan,
      scriptureGrounding
    );
    let invalidReferences = await invalidWebReferences(rawReply);
    let validationProblems = findGroundingViolations(rawReply, message, scriptureGrounding)
      .concat(validateReplyQuality(message, rawReply, plan, scriptureGrounding));
    validationProblems = Array.from(new Set(validationProblems));

    if (validationProblems.length) {
      try {
        const correctedCompletion = await completeWithProviderPool(
          buildCorrectionMessages(built.messages, rawReply, validationProblems, scriptureGrounding),
          env,
          isDeep ? "deep" : "standard",
          providerContext
        );
        const corrected = correctedCompletion.content;
        providerUsed = correctedCompletion.provider;
        recordProviderResult(true, env);
        rawReply = repairReplyQuality(
          repairRemainingGroundingIssues(stripModelMetadata(corrected), scriptureGrounding),
          plan,
          scriptureGrounding
        );
        invalidReferences = await invalidWebReferences(rawReply);
      } catch (error) {
        recordProviderResult(false, env);
        console.warn((isDeep ? "Ask Deeper" : "Standard conversation") + " correction pass failed:",
          error && error.message ? error.message : error);
      }
    }

    if (isDeep) {
      try {
        await consumeEntitlement(user, decision, env);
      } catch (error) {
        console.error("Quota consumption failed:", error && error.message ? error.message : error);
        return degraded();
      }
    }

    const cleaned = cleanCloudReply(rawReply, built.psyche, invalidReferences, plan);
    const responsePayload = {
      reply:cleaned.reply,
      cardText:cleaned.cardText,
      updatedPsyche:cleaned.updatedPsyche,
      mode:mode,
      intent:plan.intent,
      intelligence:isDeep ? "ask-deeper" : "standard",
      priority:isPlus ? "plus" : "free-taste",
      provider:providerUsed,
      cached:false,
      scriptureRefs:scriptureGrounding && Array.isArray(scriptureGrounding.passages)
        ? scriptureGrounding.passages.map(function (item) { return item.referenceLabel; })
        : scriptureGrounding && scriptureGrounding.referenceLabel
        ? [scriptureGrounding.referenceLabel]
        : [],
      topics:scriptureGrounding && Array.isArray(scriptureGrounding.topics)
        ? scriptureGrounding.topics.map(function (topic) { return topic.id; })
        : []
    };
    if (isDeep) {
      responsePayload.remainingCredits = decision.tier === "free"
        ? Math.max(0, Number(decision.remaining || 0) - 1)
        : Number(decision.remaining || 0);
    }
    setSharedCachedAnswer(cacheKey, {
      reply:responsePayload.reply,
      cardText:responsePayload.cardText,
      mode:mode,
      intent:plan.intent,
      intelligence:responsePayload.intelligence,
      scriptureRefs:responsePayload.scriptureRefs,
      topics:responsePayload.topics
    });
    return jsonResponse(request, env, responsePayload);
  } finally {
    releaseProviderSlot();
  }
}

async function entitlementPayload(request, env) {
  const user = await getVerifiedUser(request, env);
  if (!user || !user.uid) {
    return { authenticated:false, isSubscribed:false, credits:0, remainingAskDeeper:0, tier:"guest" };
  }
  const decision = await resolveEntitlement(user, request, env);
  return {
    authenticated:true,
    uid:user.uid,
    email:user.email || "",
    isSubscribed:decision.tier === "subscribed" || decision.tier === "pass",
    credits:decision.tier === "free" ? Number(decision.remaining || 0) : 0,
    remainingAskDeeper:Number(decision.remaining || 0),
    tier:decision.tier
  };
}

async function verifyLemonSignature(rawBody, signatureHex, secret) {
  if (!rawBody || !signatureHex || !secret) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name:"HMAC", hash:"SHA-256" },
    false,
    ["sign"]
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody))
  );
  const actualHex = Array.from(signature, function (byte) {
    return byte.toString(16).padStart(2, "0");
  }).join("");
  if (actualHex.length !== signatureHex.length) return false;
  let mismatch = 0;
  for (let index = 0; index < actualHex.length; index += 1) {
    mismatch |= actualHex.charCodeAt(index) ^ signatureHex.charCodeAt(index);
  }
  return mismatch === 0;
}

async function verifyConfiguredLemonSignature(rawBody, signatureHex, env) {
  const secrets = [
    env.LEMON_WEBHOOK_SECRET,
    String(env.LEMON_ALLOW_TEST_WEBHOOK || "") === "true" ? env.LEMON_TEST_WEBHOOK_SECRET : ""
  ].filter(Boolean);

  for (const secret of secrets) {
    if (await verifyLemonSignature(rawBody, signatureHex, secret)) return true;
  }
  return false;
}

async function handleLemonWebhook(request, env) {
  const rawBody = await request.text();
  const signature = request.headers.get("X-Signature") || "";
  if (!(await verifyConfiguredLemonSignature(rawBody, signature, env))) {
    return jsonResponse(request, env, { detail:"Invalid signature." }, 400);
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch (_) {
    return jsonResponse(request, env, { detail:"Invalid payload format." }, 400);
  }

  const eventName = String(payload && payload.meta && payload.meta.event_name || "unknown");
  const customData = payload && payload.meta && payload.meta.custom_data ? payload.meta.custom_data : {};
  const userId = String(customData.user_id || "");
  const attrs = payload && payload.data && payload.data.attributes ? payload.data.attributes : {};
  const status = String(attrs.status || "").toLowerCase();

  if (!userId || !/^[A-Za-z0-9_-]{1,128}$/.test(userId)) {
    return jsonResponse(request, env, { status:"ignored", event:eventName });
  }

  // Reject test-mode events in production and, when configured,
  // events for other stores/products/variants.
  if (attrs.test_mode && String(env.LEMON_ALLOW_TEST_WEBHOOK || "") !== "true") {
    return jsonResponse(request, env, { status:"ignored", event:eventName, reason:"test_mode" });
  }
  const allowedVariants = String(env.LEMON_PLUS_VARIANT_IDS || "").split(",").map(function(v){return v.trim();}).filter(Boolean);
  const variantId = String(attrs.variant_id || (attrs.first_order_item && attrs.first_order_item.variant_id) || "");
  if (!attrs.test_mode && allowedVariants.length && variantId && !allowedVariants.includes(variantId)) {
    return jsonResponse(request, env, { status:"ignored", event:eventName, reason:"variant" });
  }
  if (env.LEMON_STORE_ID && attrs.store_id && String(attrs.store_id) !== String(env.LEMON_STORE_ID)) {
    return jsonResponse(request, env, { status:"ignored", event:eventName, reason:"store" });
  }
  const now = new Date();
  if (eventName === "order_created") {
    // A one-off order alone never grants Plus; subscription events do.
    return jsonResponse(request, env, { status:"ignored", event:eventName, reason:"order_only" });
  }

  if (eventName === "order_refunded") {
    await patchFirestoreDoc(env, "users/" + userId, {
      passExpiresAt:null,
      isSubscribed:false,
      lastPlanUpdate:now.toISOString()
    });
    return jsonResponse(request, env, { status:"success", event:eventName });
  }

  const activeEvents = new Set([
    "subscription_created",
    "subscription_payment_success",
    "subscription_resumed",
    "subscription_unpaused"
  ]);
  const inactiveEvents = new Set([
    "subscription_expired",
    "subscription_paused",
    "subscription_payment_failed",
    "subscription_payment_refunded"
  ]);

  let shouldActivate = null;
  if (eventName === "subscription_updated") {
    shouldActivate = status === "active" || status === "on_trial";
  } else if (activeEvents.has(eventName)) {
    shouldActivate = true;
  } else if (inactiveEvents.has(eventName)) {
    shouldActivate = false;
  }

  if (shouldActivate !== null) {
    await saveEntitlement(env, userId, {
      isSubscribed:shouldActivate,
      lastPlanUpdate:now.toISOString()
    });
  }

  return jsonResponse(request, env, { status:"success", event:eventName });
}

function health(env) {
  return {
    status:"active",
    service:"1into1 with Jesus Cloudflare API",
    version:"5.1.0",
    cloud_provider:"scarce-provider-pool",
    cloud_configured:providerPoolSummary(env).some(function (item) { return item.configured; }),
    providers:providerPoolSummary(env),
    db_connected:Boolean(env.ENTITLEMENTS || env.FIREBASE_SERVICE_ACCOUNT), db_verified:Boolean(env.ENTITLEMENTS), entitlement_store:env.ENTITLEMENTS ? "cloudflare-kv" : "firestore"
  };
}

function readiness(env) {
  const checks = {
    database:Boolean(env.FIREBASE_SERVICE_ACCOUNT && env.FIREBASE_PROJECT_ID),
    cloud_ai:providerPoolSummary(env).some(function (item) { return item.configured; }),
    lemon_webhook_secret:Boolean(env.LEMON_WEBHOOK_SECRET),
    guest_hash_salt:Boolean(env.GUEST_HASH_SALT),
    production_www_origin:allowedOrigins(env).has("https://www.1into1.com"),
    production_apex_origin:allowedOrigins(env).has("https://1into1.com"),
    cloudflare_preview_origin:allowedOrigins(env).has("https://oneintoone-jesus.aniketw3699.workers.dev"),
    jesus_subdomain_origin:allowedOrigins(env).has("https://jesus.1into1.com"),
    vercel_origin:allowedOrigins(env).has("https://jesus-talk-dusky.vercel.app")
  };
  return {
    status:Object.values(checks).every(Boolean) ? "ready" : "degraded",
    checks:checks,
    cloud_provider:"scarce-provider-pool",
    providers:providerPoolSummary(env),
    service:"1into1 with Jesus Cloudflare API",
    version:"5.1.0"
  };
}

export const __test = {
  sanitizeInput:sanitizeInput,
  sanitizeMetadata:sanitizeMetadata,
  selectedMode:selectedMode,
  buildMessages:buildMessages,
  modelCandidates:modelCandidates,
  completionSettings:completionSettings,
  planResponse:planResponse,
  allowedOrigins:allowedOrigins,
  providerDefinitions:providerDefinitions,
  providerCandidates:providerCandidates,
  providerPoolSummary:providerPoolSummary,
  completeWithProviderPool:completeWithProviderPool,
  reserveProviderCapacity:reserveProviderCapacity,
  sharedCacheKey:sharedCacheKey,
  getSharedCachedAnswer:getSharedCachedAnswer,
  setSharedCachedAnswer:setSharedCachedAnswer,
  reserveCloudDailyBudget:reserveCloudDailyBudget,
  freeStandardTasteLimited:freeStandardTasteLimited,
  acquireProviderSlot:acquireProviderSlot,
  providerGuardrailStats:providerGuardrailStats,
  resetProviderGuardrailsForTest:resetProviderGuardrailsForTest,
  validateReplyQuality:validateReplyQuality,
  repairReplyQuality:repairReplyQuality,
  stripModelMetadata:stripModelMetadata,
  normalizeBibleBook:normalizeBibleBook,
  extractBibleReferences:extractBibleReferences,
  verseRefExists:verseRefExists,
  chapterVerseMap:chapterVerseMap,
  referenceExistsInRows:referenceExistsInRows,
  chapterHeaderFromRows:chapterHeaderFromRows,
  groundingFromRows:groundingFromRows,
  buildWebGrounding:buildWebGrounding,
  buildTopicGrounding:buildTopicGrounding,
  scoreScriptureTopics:scoreScriptureTopics,
  selectTopicReferences:selectTopicReferences,
  referenceWithinPassages:referenceWithinPassages,
  standardRateLimited:standardRateLimited,
  userAskedForCrossReferences:userAskedForCrossReferences,
  userAskedForOriginalLanguage:userAskedForOriginalLanguage,
  normalizeQuotedText:normalizeQuotedText,
  extractQuotedSpans:extractQuotedSpans,
  quoteMatchesGrounding:quoteMatchesGrounding,
  findMismatchedWebQuotes:findMismatchedWebQuotes,
  hasAuthorshipOverclaim:hasAuthorshipOverclaim,
  findGroundingViolations:findGroundingViolations,
  repairRemainingGroundingIssues:repairRemainingGroundingIssues,
  invalidWebReferences:invalidWebReferences,
  stripKnownInvalidReferences:stripKnownInvalidReferences,
  stripInvalidCitations:stripInvalidCitations,
  buildCorrectionMessages:buildCorrectionMessages,
  cleanCloudReply:cleanCloudReply,
  verifyLemonSignature:verifyLemonSignature,
  verifyConfiguredLemonSignature:verifyConfiguredLemonSignature,
  resolveEntitlement:resolveEntitlement,
  consumeEntitlement:consumeEntitlement,
  parseFsDocument:parseFsDocument,
  fsValue:fsValue
};

export default {
  async fetch(request, env) {
    try {
      if (request.method === "OPTIONS") return optionsResponse(request, env);

      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "") || "/";

      if (request.method === "GET" && ["/", "/health", "/api", "/api/health"].includes(path)) {
        return jsonResponse(request, env, health(env));
      }

      if (request.method === "GET" && ["/readiness", "/api/readiness"].includes(path)) {
        return jsonResponse(request, env, readiness(env));
      }

      if (request.method === "POST" && path === "/tts") {
        const body=await request.json().catch(()=>({})); const text=String(body.text||"").slice(0,1800);
        if(!text) return jsonResponse(request,env,{detail:"Voice unavailable"},503);
        const spoken=text.slice(0,180).replace(/\s+\S*$/,"")||text.slice(0,180);const r=await fetch("https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q="+encodeURIComponent(spoken),{headers:{"User-Agent":"Mozilla/5.0"}});if(!r.ok)return jsonResponse(request,env,{detail:"Voice unavailable"},503);const audio=await r.arrayBuffer();
        return new Response(audio,{headers:{"Content-Type":"audio/mpeg","Access-Control-Allow-Origin":"*","Cache-Control":"public, max-age=86400"}});
      }
      if (request.method === "POST" && path === "/transcribe") {
        const form = await request.formData(); const file = form.get("file");
        if (!file || !env.GROQ_API_KEY) return jsonResponse(request, env, {detail:"Transcription unavailable"}, 503);
        const out = new FormData(); out.append("file", file, file.name||"voice.webm"); out.append("model", "whisper-large-v3-turbo");
        const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {method:"POST", headers:{Authorization:"Bearer "+env.GROQ_API_KEY}, body:out});
        const d = await r.json().catch(()=>({})); return jsonResponse(request, env, {text:d.text||""}, r.ok?200:503);
      }
      if (request.method === "POST" && ["/chat", "/api/chat"].includes(path)) {
        return await handleChat(request, env);
      }

      if (request.method === "GET" && ["/entitlement", "/api/entitlement"].includes(path)) {
        try {
          return jsonResponse(request, env, await entitlementPayload(request, env));
        } catch (error) {
          console.error("Entitlement endpoint failed:", error && error.message ? error.message : error);
          return jsonResponse(request, env, { detail:"Entitlement service unavailable." }, 503);
        }
      }

      if (
        request.method === "POST" &&
        ["/webhook/lemon", "/webhook/lemonsqueezy", "/api/webhook/lemon", "/api/webhook/lemonsqueezy"].includes(path)
      ) {
        return await handleLemonWebhook(request, env);
      }

      return jsonResponse(request, env, { detail:"Not found." }, 404);
    } catch (error) {
      console.error("Unhandled Worker error:", error && error.stack ? error.stack : error);
      return jsonResponse(request, env, {
        detail:"Cloud service temporarily unavailable.",
        localCoreAvailable:true
      }, 503);
    }
  }
};
