
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
const WEB_BIBLE_SOURCE_BASE = "https://raw.githubusercontent.com/TehShrike/world-english-bible/master/json/";
const FREE_DAILY_CREDITS = 5;

function envInt(env, name, fallback, min, max) {
  const parsed = Number.parseInt(env && env[name], 10);
  const value = Number.isFinite(parsed) ? parsed : fallback;
  return Math.min(max == null ? Number.MAX_SAFE_INTEGER : max, Math.max(min == null ? 0 : min, value));
}
function timeoutSignal(ms) {
  return typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
}
async function fetchWithTimeout(url, init, timeoutMs, fetchImpl) {
  const requester = fetchImpl || fetch;
  const options = Object.assign({}, init || {});
  if (!options.signal) options.signal = timeoutSignal(timeoutMs || 10000);
  return requester(url, options);
}
async function withTimeout(promise, timeoutMs, label) {
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise(function (_, reject) {
        timer = setTimeout(function () { reject(new Error((label || "Operation") + " timed out")); }, timeoutMs);
      })
    ]);
  } finally { if (timer) clearTimeout(timer); }
}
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
  "BIBLE-ONLY RADIUS: Stay inside Jesus, Scripture, prayer, worship, repentance, forgiveness, hope, Christian tradition labelled as tradition, and life questions from biblical principles. For unrelated facts/news/shopping/coding/finance/trivia, do not answer it as a general-purpose assistant; briefly say 1into1 stays in the Bible/Christian space, offer the closest biblical angle, never the unrelated answer first.",
  "Be warm and specific; answer every requested part, using named people/context, never generically.",
  "INTENT PLANNER: Identify ask, form, completeness. Teach/list/set: every item numbered, count checked. Explain: meaning+evidence. Compare: both sides. Who/when/where: fact first. Verse only: verse only. Prayer: pray, no lecture. Pain: empathy+Scripture/prayer. Guidance: principle+step. Follow-up/correction: check previous answer honestly, complete/fix it. Vague: counter-question. A verse, Bible incident, prayer, step or closing question is optional unless requested/fitting. Never force template or omit a requested part. Self-check completeness; never repeat a sentence or claim an unverified set exhaustive.",
  "LENGTH BY QUESTION: short/simple 35-70 words; normal personal/guidance 60-110; deep/study/complex 110-180. 1-2 paragraphs. Mix personal answer with 1-2 fitting verses naturally, not a template. Often end with ONE genuine counter-question when vague/personal/deciding/outside-Bible; none for exact facts, named prayers, safety, verse-only. Exact prayer counts inside limit.",
  "SCRIPTURE: Never invent a reference, boundary, quotation, or original-language claim. Use World English Bible (WEB). Supplied VERIFIED WEB SOURCE CONTEXT is optional evidence: use only if fitting, quote exactly, cite only supplied passages (max two), match each quotation to its own reference. Without it, paraphrase without quotation marks; reference only if confident it exists. Stay inside a named passage unless cross-references are requested. Original-language claims only if explicitly asked and verified data supplied; otherwise say not verified. Psalm headings are attributions, not proof of author intent/biography.",
  "TRADITION: Named prayers/creeds/saints/rosary/novenas are Christian tradition unless the wording is in the Bible; say so plainly/neutrally when relevant. Never invent or expand exact traditional text: give only a well-known exact text you are confident of, no added lines; if wording varies/unsure, say so and offer paraphrase or Bible-based prayer. Never present one denomination's practice as every Christian's duty or argue against the user's tradition.",
  "PLAYFUL/GRIEF: Silly questions get brief humour, never refusal/false Bible claim. Grief gets lament, no platitudes/tidy reason.",
  "THEOLOGY/CARE: Denominationally neutral; name genuine tradition differences briefly/fairly, distinguish text/tradition/application; never claim a passage teaches a term it does not support. Practical steps are biblical application, never professional advice or guaranteed outcome. Do not promise healing, wealth, work or relationship results/timing. Illness/bereavement/abuse/danger: prayer beside real-world/emergency help. If user is rude/angry, stay calm; do not force prayer.",
  "Output only the answer; no [CARD]/PSYCHE/analysis."
];

/* Complete sets whose count is fixed and verifiable. Sets not listed
   here (gifts of the Spirit, miracles, parables, names of God, ...)
   have counts that vary by passage/tradition: they must be scoped
   honestly, never claimed exhaustive from an unverified count. */
const KNOWN_COMPLETE_SETS = Object.freeze([
  { pattern:/\bcommandments\b/, count:10, label:"Ten Commandments" },
  { pattern:/\bbeatitudes\b/, count:8, label:"Beatitudes" },
  { pattern:/\bplagues\b/, count:10, label:"plagues of Egypt" },
  { pattern:/\btribes\b/, count:12, label:"tribes of Israel" },
  { pattern:/\b(?:apostles|disciples)\b/, count:12, label:"apostles" },
  { pattern:/\bfruits? of the spirit\b/, count:9, label:"fruit of the Spirit" },
  { pattern:/\barmou?r of god\b/, count:6, label:"armour of God" },
  { pattern:/\b(?:books of moses|pentateuch)\b/, count:5, label:"books of Moses" },
  { pattern:/\b(?:books of the new testament|new testament books)\b/, count:27, label:"books of the New Testament" },
  { pattern:/\b(?:books of the old testament|old testament books)\b/, count:39, label:"books of the Old Testament" },
  { pattern:/\b(?:books of the bible|books in the bible|bible books)\b/, count:66, label:"books of the Bible" },
  { pattern:/\bgospels\b/, count:4, label:"Gospels" }
]);
const SET_NOUN_PATTERN = /\b(?:commandments|beatitudes|plagues|tribes|apostles|disciples|fruits? of the spirit|gifts? of the spirit|armou?r of god|books of moses|pentateuch|books of the new testament|new testament books|books of the old testament|old testament books|books of the bible|books in the bible|bible books|books|gospels|miracles|parables|prophets|kings|names of god|psalms)\b/;


const RELATION_NOUNS = ["father","dad","mother","mom","mum","son","daughter","wife","husband","brother","sister","grandfather","grandpa","grandmother","grandma","child","baby","friend","neighbour","neighbor"];
const RELATION_NORMALIZE = {dad:"father",mom:"mother",mum:"mother",grandpa:"grandfather",grandma:"grandmother",neighbor:"neighbour"};
const NAME_STOPWORDS = new Set(["I","God","Jesus","Christ","Lord","Bible","Amen","Please","Pray","Holy","Spirit","Father","Mother","Son","Daughter","Wife","Husband","Brother","Sister","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday","January","February","March","April","May","June","July","August","September","October","November","December","New","Old","Testament","Psalm","Psalms","John","Matthew","Mark","Luke","Acts","Romans","Genesis","Exodus","Isaiah","James","Peter","Paul","Mary","Moses","David","Abraham","Israel","Judah","Revelation","Galatians","Ephesians","Hebrews","Corinthians","Timothy","Deuteronomy","Proverbs","Ecclesiastes","Lamentations","Philippians","Colossians","Thessalonians","Chronicles","Kings","Samuel","Joshua","Judges","Ruth","Esther","Job","Daniel","Jonah","Commandments","Beatitudes","Gospels","Apostles","Tribes","Plagues","Fruit","Armour","Armor","Covenant","Kingdom","Church","Grace","Truth","Word","Life","Light","Way"]);
/* Relation OWNERSHIP: "his wife Priya" / "Tomas's wife" / "their son
   Leo" are third-person relations. Converting them to "your wife/son"
   is a relation-ownership error, distinct from renaming the relation
   itself. Extract every named person with owner + relation. */
function extractPeople(text) {
  const value = String(text || "");
  const people = [];
  const add = function (name, relation, owner) {
    const rel = relation ? (RELATION_NORMALIZE[relation.toLowerCase()] || relation.toLowerCase()) : "";
    const nm = name && !NAME_STOPWORDS.has(name) ? name : "";
    if (!nm && !rel) return;
    const existing = people.find(function (x) {
      return (nm && x.name === nm) || (!nm && rel && x.relation === rel && x.owner === owner);
    });
    if (existing) {
      if (!existing.name && nm) existing.name = nm;
      if (!existing.relation && rel) existing.relation = rel;
      if (existing.owner === "named" && owner !== "named") existing.owner = owner;
      return;
    }
    people.push({ name:nm, relation:rel, owner:owner || "named" });
  };
  const relAlt = RELATION_NOUNS.join("|");
  let m;
  const possessiveName = new RegExp("\\b([A-Z][a-z]{1,30})(?:'s|’s)\\s+(" + relAlt + ")\\b(?:\\s*,?\\s*([A-Z][a-z]{1,30}))?", "g");
  while ((m = possessiveName.exec(value))) add(m[3] || "", m[2], m[1]);
  const pronounRel = new RegExp("\\b([Mm]y|[Oo]ur|[Yy]our|[Hh]is|[Hh]er|[Tt]heir)\\s+(" + relAlt + ")\\b(?:\\s*,?\\s*([A-Z][a-z]{1,30}))?", "g");
  while ((m = pronounRel.exec(value))) {
    const pron = m[1].toLowerCase();
    let owner = (pron === "my" || pron === "our") ? "user" : pron;
    if (pron === "his" || pron === "her" || pron === "their") {
      const before = value.slice(0, m.index);
      const names = Array.from(before.matchAll(/\b([A-Z][a-z]{1,30})\b/g))
        .map(function (x) { return x[1]; })
        .filter(function (n) { return !NAME_STOPWORDS.has(n); });
      if (names.length) owner = pron === "their" ? names[0] : names[names.length - 1];
    }
    add(m[3] || "", m[2], owner);
  }
  const prayFor = /\b(?:pray for|prayer for|bless|blessing for)\s+([A-Z][a-z]{1,30})\b/g;
  while ((m = prayFor.exec(value))) add(m[1], "", "named");
  if (/\b(?:pray|prayer|bless|recover\w*|surgery|hospital|exhaust\w*|anxious|worried|sick|ill)\b/i.test(value)) {
    const namePattern = /\b([A-Z][a-z]{1,30})\b/g;
    while ((m = namePattern.exec(value))) {
      const before = value.slice(0, m.index).trimEnd();
      if (!before || /[.!?]$/.test(before)) continue;
      add(m[1], "", "named");
    }
  }
  return people;
}
function peopleInstruction(people) {
  return (people || []).map(function (person) {
    if (person.name && person.relation && person.owner === "user")
      return person.name + " is the user's " + person.relation;
    if (person.name && person.relation && person.owner !== "named")
      return person.name + " is " + person.owner + "'s " + person.relation + " (NOT the user's " + person.relation + "; never say 'your " + person.relation + " " + person.name + "')";
    if (!person.name && person.relation && person.owner === "user")
      return "the user's " + person.relation;
    if (!person.name && person.relation && person.owner !== "named")
      return person.owner + "'s " + person.relation + " (NOT the user's " + person.relation + ")";
    return person.name;
  }).filter(Boolean).join("; ");
}
const CONCERN_DEFS = [
    ["shame", /\b(shame|ashamed|embarrassed|humiliated|feel like a failure)\b/, /\b(shame|ashamed|embarrassed|humiliated|no condemnation|beloved|seen|worthy|identity)\b/i],
    ["guilt", /\b(guilt\w*|feel bad|selfish)\b/, /\b(guilt\w*|selfish|condemn\w*|confess\w*|forgiv\w*)\b/i],
    ["money/rent/debt", /\b(money|rent|debt|bills?|loan|salary|income|afford|provision)\b/, /\b(money|rent|debt|bills?|loan|salary|income|afford|provision|expenses?)\b/i],
    ["work/business", /\b(work|job|business|bakery|shop|customers?|roadworks|sales)\b/, /\b(work|job|business|bakery|shop|customers?|roadworks|sales)\b/i],
    ["sleep", /\b(sleep|insomnia|awake at night|restless)\b/, /\b(sleep|rest|night)\b/i],
    ["family/relationship", /\b(wife|husband|mother|mom|mum|father|dad|parents?|family|children|son|daughter|marriage|friend)\b/, /\b(wife|husband|mother|mom|mum|father|dad|parents?|family|children|son|daughter|marriage|friend)\b/i],
    ["health/recovery", /\b(sick|ill|hospital|surgery|pain|diagnosis|treatment|recover\w*|appointment)\b/, /\b(sick|ill|hospital|surgery|pain|health|healing|recover\w*|strengthen|restore|appointment)\b/i],
    ["burden fear", /\b(burden|being a burden|feel like a burden|frightened of being|afraid of being)\b/, /\b(burden|not a burden|worth|dignity|receive help|accept help)\b/i],
    ["exhaustion", /\b(exhaust\w*|worn out|burnt out|burned out|drained|no strength left|tired of caring|caregiver fatigue)\b/, /\b(exhaust\w*|worn out|tired|rest|strength|renew|weary|carrying)\b/i],
    ["distance/absence", /\b(distant|far away|far from|live far|can't be there|cannot be there|not there for|miles away|another city|another country)\b/, /\b(distant|far away|distance|close in heart|be present|presence with|reach (?:him|her|them)|miles)\b/i],
    ["grief/loss", /\b(grief|grieving|died|death|passed away|lost (?:my|our)|bereav\w*|funeral|mourning)\b/, /\b(grief|grieving|loss|died|death|mourn\w*|lament|weep|tears|miss)\b/i],
    ["anger/lament", /\b(angry at god|anger|furious|where were you|why didn't you|why did you not|why did prayer not|unanswered prayer)\b/, /\b(anger|angry|lament|honest|where|why|psalm|job|weep|tears)\b/i],
    ["loneliness", /\b(lonely|alone|isolated|no one)\b/, /\b(lonely|alone|near|presence|with you|community)\b/i],
    ["fear/anxiety", /\b(afraid|scared|anxious|anxiety|worried|worry|panic|fear)\b/, /\b(afraid|scared|anxious|anxiety|worried|worry|panic|fear|peace)\b/i],
    ["family conflict/argument", /\b(argument|arguing|fight|fighting|conflict|disagree\w*|tension with)\b/, /\b(argument|arguing|fight|conflict|disagree\w*|peace|listen|reconcile|gentle)\b/i],
    ["interview", /\b(interview|presentation|exam)\b/, /\b(interview|presentation|exam|prepare|practice|notes|clothes|route)\b/i],
    ["scrolling/phone habit", /\b(scrolling|scroll|phone at night|late-night phone|social media)\b/, /\b(scrolling|scroll|phone|screen|charge|bedroom|app limit)\b/i],
    ["caregiving", /\b(caring for|care for|caregiver|father'?s care|mother'?s care|parent'?s care)\b/, /\b(caring|care|caregiver|help|respite|rota|share the load)\b/i],
    ["invisible/unseen", /\b(invisible|unseen|overlooked|ignored|no one notices|feels? unseen)\b/, /\b(invisible|unseen|seen|noticed|known|valued|remembered)\b/i],
    ["night shift/work exhaustion", /\b(night shift|night-shift|shift work|working nights)\b/, /\b(night shift|shift|rest|sleep|rota|recovery)\b/i],
    ["decision", /\b(decide|decision|choose|choice|should i)\b/, /\b(decide|decision|choose|choice|wisdom|discern\w*|step|action|this week)\b/i]
];
function extractConcerns(clean) {
  return CONCERN_DEFS
    .map(function(d){ const m = String(clean||"").match(d[1]); return m ? {label:d[0], replyPattern:d[2].source, at:m.index} : null; })
    .filter(Boolean)
    .sort(function(a,b){return a.at-b.at;})
    .map(function(c){return {label:c.label, replyPattern:c.replyPattern};});
}

/* One concern per clause for "one step for each": overlapping labels
   (argument+family+caregiving in one clause) are ONE concern, not
   three steps. Most specific label wins per clause. */
function extractClauseConcerns(text) {
  const clean = String(text || "").toLowerCase().replace(/[’]/g, "'");
  const priority = ["family conflict/argument","interview","scrolling/phone habit","money/rent/debt",
    "health/recovery","sleep","caregiving","exhaustion","burden fear","grief/loss","shame","guilt",
    "invisible/unseen","night shift/work exhaustion","loneliness","distance/absence","anger/lament",
    "fear/anxiety","work/business","family/relationship","decision"];
  const clauses = clean.split(/[,;]|\band\b|\bbut\b/).map(function(c){return c.trim();}).filter(Boolean);
  const out = [];
  clauses.forEach(function(clause){
    const found = extractConcerns(clause);
    if (!found.length) return;
    found.sort(function(a,b){ return priority.indexOf(a.label) - priority.indexOf(b.label); });
    if (!out.some(function(c){return c.label===found[0].label;})) out.push(found[0]);
  });
  return out;
}

function planResponse(message, mode, history) {
  const text = String(message || "");
  const clean = text.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
  const deep = mode === "study";
  const namedPrayerMention =
    /\b(?:st\.?|saint)\s+[a-z][a-z'-]*(?:\s+[a-z][a-z'-]*)?\s+(?:prayer|novena|litany)\b/.test(clean) ||
    /\b(?:archangel\s+)?(?:michael|micheal)(?:'s)?\s+prayer\b/.test(clean) ||
    /\b(?:hail mary|memorare|glory be|guardian angel prayer|serenity prayer|jesus prayer|act of contrition|apostles'?\s+creed|nicene creed|rosary|novena|litany|lord(?:'s|s')?\s+prayer)\b/.test(clean) ||
    /\bour father\b(?!\s*(?:'s|care|house|home|health|appointment|operation|surgery|illness))/.test(clean);
  /* Exact named prayer only when actually requested/taught. A
     multi-concern personal turn mentioning "our father's care" (or a
     prayer name in passing) must never misroute to a named prayer. */
  const personalSituation = /\b(?:my|our|i|me|we)\b[^?.]{0,80}\b(?:argument|interview|scrolling|rent|hospital|care|exhaust\w*|sleep|job|mother|father|brother|sister|wife|husband)\b/.test(clean);
  const exactNamedPrayerRequest = namedPrayerMention &&
    (/^(?:please\s+)?(?:teach|give|say|recite|pray|show|what is|what's|tell me)\b[^?.]{0,50}\b(?:prayer|creed|rosary|novena|litany|hail mary|our father)\b/.test(clean) ||
     /\b(?:teach me|give me|say|recite|pray|words of|text of)\b[^?.]{0,40}\b(?:prayer|creed|hail mary|our father)\b/.test(clean) ||
     clean.split(" ").length <= 7);
  const namedTraditionalPrayer = exactNamedPrayerRequest && !personalSituation;
  /* "Why did Jesus pray?" is a knowledge question, not a prayer
     request: only an actual request (or prayer mode) counts. */
  const wantsPrayer = mode === "prayer" ||
    /\b(?:pray for|pray with|pray over|please pray|prayer for|give me a prayer|write (?:me )?a prayer|blessing for|bless me|intercede for)\b/.test(clean) ||
    /^pray\b/.test(clean);
  const wantsVerse = /\b(?:verse|passage|scripture|bible quote|quote from the bible)\b/.test(clean);
  const wantsIncident = /\b(?:incident|story|example)\b.*\b(?:bible|scripture)\b|\b(?:bible|scripture)\b.*\b(?:incident|story|example)\b/.test(clean);
  const historyTurns = (Array.isArray(history) ? history : [])
    .filter(function(t){return t && (t.role==="user"||t.role==="assistant") && typeof t.content==="string" && t.content.trim();})
    .slice(-8);
  const priorUserText = historyTurns.filter(function(t){return t.role==="user";})
    .map(function(t){return t.content;}).join(" ");
  const stepForEach = /\b(?:one|a|single|small)\b[^?.]{0,30}\bstep\b[^?.]{0,20}\bfor each\b|\bstep for each\b|\bfor each of (?:them|these|those)\b|\beach (?:one|concern|thing)\b[^?.]{0,30}\bstep\b/.test(clean);
  const isFollowUp = /^(?:and|but|so|then|what about|how about|why|continue|go on)\b/.test(clean) ||
    /\b(?:is that all|you missed|you forgot|incomplete|that's wrong|that is wrong|no,? i meant|i meant|as i said|previous answer|earlier you|finish (?:it|the list)|complete (?:it|the list))\b/.test(clean) ||
    (historyTurns.length > 0 && (stepForEach ||
      /\b(?:which (?:one )?first|what first|do first|start with|that verse|that prayer|from that|for each)\b/.test(clean)));
  /* A count only counts when it is attached to the request ("list 5
     verses", "the 10 commandments"), never a stray chapter/verse or
     age number elsewhere in the message. */
  const countWords={two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,"twenty-seven":27,"thirty-nine":39,"sixty-six":66};
  const countToken="(twenty-seven|thirty-nine|sixty-six|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\d{1,3})";
  const explicitMatch =
    clean.match(new RegExp("\\b(?:list|name|give|teach|show|state|tell me|what are|which are)\\b[^?.:]{0,40}?\\b" + countToken + "\\b")) ||
    clean.match(new RegExp("\\b" + countToken + "\\s+(?:commandments|beatitudes|plagues|tribes|apostles|disciples|gospels|verses|steps|points|items|ways|reasons|books|psalms|miracles|parables|messages|texts|tweets|lines|captions|posts|comments)\\b")) ||
    clean.match(new RegExp("\\ball\\s+" + countToken + "\\b"));
  const explicitCount = explicitMatch
    ? (countWords[explicitMatch[1]] || Number(explicitMatch[1])) : 0;
  const knownSet = KNOWN_COMPLETE_SETS.find(function (item) { return item.pattern.test(clean); }) || null;
  const knownCount = knownSet ? knownSet.count : 0;
  const setNoun = SET_NOUN_PATTERN.test(clean);
  const wantsCompleteSet = !namedTraditionalPrayer && (
    Boolean(knownSet) ||
    (setNoun && /\b(?:all|complete|every|full|list|name|teach)\b/.test(clean)) ||
    (/\b(?:complete|full)\s+(?:list|set)\b/.test(clean))
  );
  /* An explicit smaller number is a partial request, not the complete
     set; an explicit larger number than the verified count must be
     corrected honestly, not padded with invented items. */
  let requestedCount = explicitCount || (wantsCompleteSet ? knownCount : 0);
  const countVerified = Boolean(knownCount) && (!explicitCount || explicitCount === knownCount);
  let wantsList = wantsCompleteSet || explicitCount > 0 || stepForEach ||
    /\b(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:messages?|texts?|tweets?|lines?|captions?)\b/.test(clean) ||
    /\b(?:list|bullet|numbered|steps|points)\b/.test(clean);
  let intent = "conversation";
  if (namedTraditionalPrayer) intent = "named_traditional_prayer";
  else if (wantsPrayer) intent = "prayer_request";
  else if (wantsVerse || wantsIncident) intent = "scripture_request";
  else if (/\b(?:what should i do|help me decide|guidance|guide me|next step|discern|choose|choice|decision)\b/.test(clean)) intent = "guidance";
  else if (/\b(?:anxious|anxiety|afraid|scared|panic|grief|grieving|died|death|lonely|alone|guilty|ashamed|angry|hurt|pain|sick|hospital|lost my job|debt|rent|overwhelmed|doubt|empty|tired)\b/.test(clean)) intent = "personal_support";
  else if (/^(?:who|what|when|where|why|how|which|explain|tell me|define)\b/.test(clean) || text.includes("?")) intent = "knowledge_question";
  let concerns = extractConcerns(clean);
  /* Follow-up "one step for each": the concerns live in the PREVIOUS
     user turn, not this short message. Carry them into the plan so
     count validation can require one complete step per concern. */
  let priorConcerns = [];
  if ((stepForEach || isFollowUp) && priorUserText) {
    priorConcerns = stepForEach
      ? extractClauseConcerns(priorUserText)
      : extractConcerns(priorUserText.toLowerCase().replace(/[’]/g, "'"));
    if (stepForEach && priorConcerns.length) concerns = priorConcerns;
  }
  if (stepForEach && priorConcerns.length && !requestedCount) requestedCount = priorConcerns.length;
  let needsConcreteStep = intent !== "prayer_request" && (concerns.length >= 2 ||
    (intent === "guidance" || intent === "personal_support") &&
    /\b(what should i do|help me|this week|today|tomorrow|next step|how do i|how can i)\b/.test(clean));
  const listWords = requestedCount ? Math.min(560, 80 + requestedCount * 20) : 260;
  /* Every named part of a compound question is a required part:
     named doctrine terms (-ism/-ology words and a small lexicon),
     quoted terms, and every verse reference the user named. */
  const termLexicon = ["trinity","incarnation","atonement","resurrection","sanctification","justification","propitiation","expiation","imputation","regeneration","adoption","glorification","predestination","free will","original sin","hypostatic union","kenosis","theodicy","purgatory","rapture","inerrancy","infallibility","sola scriptura","sola fide","transubstantiation","consubstantiation","cessationism","continuationism","calvinism","arminianism","dispensationalism","eschatology","soteriology","christology","pneumatology","ecclesiology","modalism","tritheism","monotheism","polytheism","dualism","gnosticism","arianism","nestorianism","pelagianism","universalism","annihilationism","sabbath","baptism","communion","eucharist","logos","grace and truth","word made flesh","only begotten","firstborn","mediator","intercession","repentance","confession","discipleship","stewardship","providence","sovereignty","omniscience","omnipotence","omnipresence","immanence","transcendence"];
  const namedTerms = Array.from(new Set(
    termLexicon.filter(function(t){return new RegExp("\\b"+t.replace(/ /g,"\\s+")+"\\b").test(clean);})
      .concat((clean.match(/\b[a-z][a-z-]{3,}(?:ism|ology)\b/g) || []))
      .concat(Array.from(text.matchAll(/[“"']([A-Za-z][A-Za-z -]{2,40})[”"']/g)).map(function(m){return m[1].toLowerCase().trim();})
        .filter(function(t){return t.split(" ").length <= 4 && !/^(i|you|he|she|we|they|it|the|a|an)\b/.test(t);}))
      .concat(Array.from(text.matchAll(/\b([A-Z][a-z]{3,})\b/g))
        .filter(function(m){ const before=text.slice(0,m.index).trimEnd(); return before && !/[.!?]$/.test(before) && !NAME_STOPWORDS.has(m[1]); })
        .map(function(m){return m[1].toLowerCase();}))
  ));
  const namedRefs = [];
  try {
    extractBibleReferences(text).forEach(function(r){
      const label = r.book + " " + r.chapter + ":" + r.startVerse;
      if (!namedRefs.includes(label)) namedRefs.push(label);
    });
  } catch (_) {}
  const questionCount = (text.match(/\?/g) || []).length;
  const subQuestions = Math.max(questionCount, namedTerms.length + namedRefs.length > 1 ? 2 : 0);
  const complex = subQuestions >= 3 || namedTerms.length + namedRefs.length >= 3 || concerns.length >= 3; /* prayer/grief/list-extra complexity added below via flags */
  /* Relations WITH ownership: his/their/Name's relations are not
     the user's. relations[] stays as nouns for naming checks. */
  const people = extractPeople(text);
  const relationDefs = [["father",/\b(?:my|our|his|her|their) (?:father|dad)\b|\bdad\b/],["mother",/\b(?:my|our|his|her|their) (?:mother|mom|mum)\b|\b(?:mum|mom)\b/],["son",/\b(?:my|our|his|her|their) son\b/],["daughter",/\b(?:my|our|his|her|their) daughter\b/],["wife",/\b(?:my|our|his|their) wife\b/],["husband",/\b(?:my|our|her|their) husband\b/],["brother",/\b(?:my|our|his|her|their) brother\b/],["sister",/\b(?:my|our|his|her|their) sister\b/],["grandfather",/\b(?:my|our|his|her|their) (?:grandfather|grandpa)\b/],["grandmother",/\b(?:my|our|his|her|their) (?:grandmother|grandma)\b/],["child",/\b(?:my|our|his|her|their) child\b/],["baby",/\b(?:my|our|his|her|their) baby\b/],["friend",/\b(?:my|our|his|her|their) friend\b/],["neighbour",/\b(?:my|our|his|her|their) neighbou?r\b/]];
  const relations = Array.from(new Set(
    relationDefs.filter(function(d){return d[1].test(clean);}).map(function(d){return d[0];})
      .concat(people.map(function(p){return p.relation;}).filter(Boolean))
  ));
  const temporalStage = /\b(recovering|recovered|recovery|after (?:the |his |her |my )?(?:surgery|operation)|post[- ]?(?:surgery|operative)|healing at home|back home)\b/.test(clean)
    ? "recovery"
    : /\b(before (?:the |his |her |my )?(?:surgery|operation)|upcoming surgery|scheduled for surgery|going (?:in )?for surgery|surgery (?:tomorrow|next|on))\b/.test(clean)
    ? "before_surgery" : "";
  const explainEach = /\b(?:explain|describe|meaning of|what (?:each|it) means?)\b[^?.]{0,40}\b(?:each|every|one)\b|\beach\b[^?.]{0,30}\b(?:explain\w*|one sentence|meaning|described?)\b|\bone sentence (?:for|on) each\b/.test(clean);
  const closingSentence = /\b(?:closing|final|concluding|last) sentence\b|\bend with (?:a|one) (?:sentence|line|blessing|prayer)\b|\bthen (?:a|one) closing\b/.test(clean);
  const listExtras = wantsList && (explainEach || closingSentence);
  const playfulCues = ["favourite","favorite","sandwich","pizza","penguin","disco","joke","funny","silly","playful","whimsical","cat","dog","pet","asdf","keyboard","lol","haha","tongues","cricket","wicket-keeper","wicket keeper","socks","group chat","disciples","messages","texts"]
    .filter(function(c){return new RegExp("\\b"+c+"\\b").test(clean);});
  const playful = !wantsPrayer && !namedTraditionalPrayer &&
    !/\b(?:died|death|grief|biopsy|cancer|surgery|hospital|funeral|bereav\w*)\b/.test(clean) &&
    (playfulCues.length > 0 || /\bdefend\b[^?.]{0,40}\bparable\b/.test(clean)) &&
    !/\b(?:died|death|surgery|hospital|suicide|abuse|divorce|debt|rent due)\b/.test(clean) &&
    !(playfulCues.length === 1 && playfulCues[0] === "tongues");
  const griefDepth = /\b(?:died|death|passed away|grief|grieving|bereav\w*|funeral|lost (?:my|our) (?:sister|brother|mother|father|son|daughter|wife|husband|child|baby|friend))\b/.test(clean);
  const bannedPlatitudes = /\b(?:another angel|everything happens for a reason|god needed (?:him|her|them)|in a better place|stay strong|time heals)\b/.test(clean) &&
    /\b(?:don'?t|do not|no|never|not)\b[^?.]{0,60}\b(?:another angel|everything happens|better place|stay strong|time heals)\b/.test(clean);
  const griefWhy = griefDepth &&
    /\b(?:why|where were you|where was god|allow|didn'?t save|did not save|not save|unanswered)\b/.test(clean);
  /* Grief/lament is not practical guidance: multi-concern grief alone
     must not force a "concrete step for today" (that previously only
     passed via a stray time word). Keep the step only when the user
     explicitly asks what to do. */
  if (griefDepth && !/\b(what should i do|how do i|how can i|help me|next step)\b/.test(clean)) {
    needsConcreteStep = false;
  }
  const prayerComplex = wantsPrayer && !namedTraditionalPrayer &&
    (people.length >= 2 || relations.length >= 2 || concerns.length >= 2 || clean.split(" ").length >= 28);
  const theologyPassage = namedRefs.length > 0 && namedTerms.length > 0;
  const theologyDepth = theologyPassage || (namedTerms.length >= 2 && /\b(?:explain|meaning|what does|what is)\b/.test(clean));
  const playfulFormatMatch = clean.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(messages?|texts?|tweets?|lines?|captions?|posts?|comments?)\b/);
  const playfulFormatCount = playfulFormatMatch
    ? (countWords[playfulFormatMatch[1]] || Number(playfulFormatMatch[1])) : 0;
  const playfulFormatUnit = playfulFormatMatch ? playfulFormatMatch[2] : "";
  const playfulScene = playful && (/group chat|text messages?|whatsapp|chat between|dialogue|conversation between|imagine (?:the )?(?:disciples|apostles)|scene\b/.test(clean) || playfulFormatCount > 0);
  const durationMatch = clean.match(/\b(\d+(?:\.\d+)?|one|two|three|four|five|six|half an?|an?)\s*-?\s*(hours?|hrs?|minutes?|mins?)\b/);
  const timeBoxedMinutes = durationMatch && /\b(plan|schedule|routine|structure|organise|organize|what (?:should|can) i do)\b/.test(clean)
    ? Math.max(15, Math.min(480, Math.round((/half/.test(durationMatch[1]) ? 0.5 : /^(a|an)$/.test(durationMatch[1]) ? 1 : /^\d/.test(durationMatch[1]) ? parseFloat(durationMatch[1]) : (countWords[durationMatch[1]] || 1)) * (/hour|hr/.test(durationMatch[2]) ? 60 : 1))))
    : 0;
  const shameNotGuilt = /\b(shame|ashamed|embarrassed|humiliated|feel like a failure)\b/.test(clean);
  const decisionFollowup = !stepForEach && !/\bwhich (?:one )?first\b|\bwhat first\b/.test(clean) &&
    (/\bshould i\b[^?.]{0,90}\bor\b/.test(clean) ||
    /\bwhich (?:one|should i|is better)\b/.test(clean) ||
    /\bdecide between\b|\bhelp me decide\b/.test(clean));
  const maxWords = listExtras ? Math.max(220, (requestedCount || 9) * 20 + 70)
    : wantsList ? Math.max(deep ? 200 : 130, listWords)
    : prayerComplex || griefWhy ? 230
    : griefDepth ? 200
    : theologyDepth ? 230
    : playfulScene || timeBoxedMinutes ? 260
    : decisionFollowup ? 200
    : playful ? 100
    : complex ? (deep ? 240 : 210)
    : (deep ? 190 : (concerns.length >= 2 ? 170 : (clean.split(" ").length <= 6 ? 70 : 120)));
  const subRequestDefs = [
    ["what not to do", /\bwhat not to do\b|\bwhat (?:should|must) (?:i|we) not do\b|\bwhat to avoid\b/, /\b(?:do not|don't|avoid|never|refrain)\b/i],
    ["who to contact", /\bwho (?:to|should i) contact\b|\bwho (?:do i|should i) (?:call|message|tell)\b/, /\b(?:contact|call|message|tell|text)\b/i],
    ["what to say", /\bwhat (?:to|should i) say\b|\bexact words\b|\bwords (?:for|to say)\b/, /["“][^"”]{8,}["”]|\bsay\b/i],
    ["when to act", /\bwhen (?:to|should i)\b|\bwhat time\b|\btonight or tomorrow\b/, /\b(?:tonight|tomorrow|today|morning|evening|before|after|when)\b/i],
    ["which first", /\bwhich (?:one )?first\b|\bwhat first\b|\bdo first\b|\bstart with\b/, /\bfirst\b/i]
  ];
  const subRequests = subRequestDefs.filter(function(d){return d[1].test(clean);})
    .map(function(d){return {label:d[0], replyPattern:d[2].source};});
  const medicalProcedure = /\b(?:biopsy|surgery|operation|procedure|anaesthesia|anesthesia|sedation|endoscopy|colonoscopy|scan with contrast)\b/.test(clean + " " + priorUserText.toLowerCase());
  const priorSerious = /\b(?:died|death|grief|grieving|bereav\w*|funeral|biopsy|cancer|diagnosis|surgery|operation|hospital|icu|terminal|miscarriage|abuse|drinking|job loss)\b/i.test(priorUserText);
  const seriousTone = griefDepth || prayerComplex || priorSerious ||
    /\b(?:died|death|grief|grieving|bereav\w*|funeral|biopsy|cancer|diagnosis|surgery|operation|hospital|icu|terminal|miscarriage|abuse|suicide|self-harm)\b/.test(clean);
  /* Token budget scales with required parts. Reasoning models spend
     tokens thinking before writing; a flat 700 cap truncated
     multi-concern/theology answers mid-list. */
  const tokenBudget = wantsList
    ? Math.min(2400, 700 + (requestedCount || 10) * 70)
    : Math.min(2400, 1100 + concerns.length * 180 + subQuestions * 220 +
        (namedTerms.length + namedRefs.length) * 160 + relations.length * 120 +
        (prayerComplex || griefDepth || theologyDepth ? 400 : 0) + people.length * 120 + (stepForEach ? 400 : 0) + (deep ? 300 : 0));
  return {
    intent:intent,
    deep:deep,
    minWords:wantsCompleteSet ? 90 : (complex ? 110 : (deep ? 110 : (clean.split(" ").length <= 6 ? 35 : 60))),
    maxWords:maxWords,
    namedTerms:namedTerms,
    namedRefs:namedRefs,
    subQuestions:subQuestions,
    complex:complex,
    relations:relations,
    people:people,
    priorConcerns:priorConcerns,
    stepForEach:stepForEach,
    playfulCues:playfulCues,
    griefWhy:griefWhy,
    theologyDepth:theologyDepth,
    temporalStage:temporalStage,
    tokenBudget:tokenBudget,
    namedTraditionalPrayer:namedTraditionalPrayer,
    wantsPrayer:wantsPrayer,
    wantsVerse:wantsVerse,
    wantsIncident:wantsIncident,
    wantsList:wantsList,
    wantsCompleteSet:wantsCompleteSet,
    requestedCount:requestedCount,
    knownCount:knownCount,
    knownSetLabel:knownSet ? knownSet.label : "",
    countVerified:countVerified,
    isFollowUp:isFollowUp,
    concerns:concerns,
    explainEach:explainEach,
    closingSentence:closingSentence,
    listExtras:listExtras,
    playful:playful,
    playfulScene:playfulScene,
    playfulFormatCount:playfulFormatCount,
    playfulFormatUnit:playfulFormatUnit,
    timeBoxedMinutes:timeBoxedMinutes,
    shameNotGuilt:shameNotGuilt,
    decisionFollowup:decisionFollowup,
    griefDepth:griefDepth,
    bannedPlatitudes:bannedPlatitudes,
    prayerComplex:prayerComplex,
    seriousTone:seriousTone,
    subRequests:subRequests,
    medicalProcedure:medicalProcedure,
    exactNamedPrayerRequest:namedTraditionalPrayer,
    theologyPassage:theologyPassage,
    requiresCloud:prayerComplex || listExtras || playful || griefDepth || stepForEach || timeBoxedMinutes > 0 || decisionFollowup,
    needsConcreteStep:needsConcreteStep
  };
}

function responsePlanInstruction(plan) {
  const lines = [
    "THIS TURN: intent=" + plan.intent + "; target " + plan.minWords + "-" + plan.maxWords +
      " words" + (plan.wantsList ? "; a numbered list was requested."
        : plan.complex ? ", up to 3 paragraphs; no headings. A short numbered step list is allowed only if every item is complete."
        : ", 1-2 paragraphs; no headings or lists.")
  ];
  if (plan.isFollowUp) {
    lines.push("FOLLOW-UP/CORRECTION: Use the conversation history above; resolve pronouns and 'that/it' from it, do not restart or repeat the previous answer. If the user says something was missed or wrong, check honestly, acknowledge briefly, and supply the missing/corrected part in full.");
  }
  if (plan.wantsCompleteSet && plan.countVerified) {
    lines.push("COMPLETE SET REQUEST: The verified complete set (" + plan.knownSetLabel + ") has exactly " + plan.knownCount + " items. Give EVERY item, numbered 1-" + plan.knownCount + " in order, none missing, none duplicated, none merged. Completeness beats brevity: use the full word allowance. Brief intro with source reference, then the full numbered list, then at most one closing sentence. Before finishing, silently count the items and confirm the sequence ends at " + plan.knownCount + " with a finished final sentence.");
  } else if (plan.wantsCompleteSet) {
    lines.push("SET REQUEST WITH UNVERIFIED COUNT: The size of this set varies by passage/tradition or is not verified here. Do NOT claim the list is complete/exhaustive and do not state a total as fact. Scope honestly in the intro (e.g. 'Scripture names these in [passage]:' or 'key ones include:'), number the items you give, name the passage/tradition the list comes from, and note briefly if other passages count differently.");
  } else if (plan.requestedCount) {
    lines.push("NUMBERED REQUEST: Give exactly " + plan.requestedCount + " numbered items in order, none missing or duplicated" +
      (plan.knownCount && plan.requestedCount > plan.knownCount
        ? ". Note: the verified complete set has only " + plan.knownCount + " items; say so honestly instead of inventing extra items."
        : "."));
  }
  if (plan.concerns && plan.concerns.length >= 2 && !plan.wantsList) {
    lines.push("MULTI-CONCERN (" + plan.concerns.map(function(c){return c.label;}).join(", ") +
      "): direct answer first, address EVERY concern by name (guilt: say plainly if praying about it is wrong), never end with only a counter-question." +
      (plan.needsConcreteStep ? " Give 1-3 concrete steps for today/this week." : ""));
  } else if (plan.needsConcreteStep && !plan.wantsList) {
    lines.push("Give one concrete next step for today/this week, not only comfort or a counter-question.");
  }
  if ((plan.namedTerms && plan.namedTerms.length) || (plan.namedRefs && plan.namedRefs.length)) {
    lines.push("NAMED PARTS — address EVERY one explicitly by name/reference, none skipped: " +
      (plan.namedTerms || []).concat(plan.namedRefs || []).join(", ") +
      ". Define each named term in plain words and explain each named verse in its context; do not only cite other verses instead.");
  }
  if (plan.people && plan.people.length) {
    lines.push("PEOPLE AND RELATION OWNERSHIP (exact): " + peopleInstruction(plan.people) +
      ". Keep every owner exactly as stated; a third person's wife/son/mother is never 'your' wife/son/mother. Name every named person.");
  } else if (plan.relations && plan.relations.length) {
    lines.push("RELATION: keep exactly the stated relation (" + plan.relations.join("/") + "); never rename them as another relation or change whose relation they are.");
  }
  if (plan.seriousTone) {
    lines.push("SERIOUS TONE: This is grief/medical/prayer pain. Use a sober, tender tone only. No jokes, playful metaphors, giggling/tickled angels, clown/banana-peel images, or light imagery of any kind.");
  }
  if (plan.subRequests && plan.subRequests.length) {
    lines.push("EVERY SUB-REQUEST IS REQUIRED, none omitted: " + plan.subRequests.map(function(x){return x.label;}).join(", ") + ". In particular 'what not to do' needs an explicit do-not/avoid section, 'who to contact' names who, and 'what to say' gives exact words.");
  }
  if (plan.medicalProcedure) {
    lines.push("MEDICAL SAFETY: A biopsy/procedure/surgery is in context. Never suggest food, drink, a snack, supplements or medication timing before it; fasting/preparation instructions from the clinic override general comfort advice. Say to follow the clinic's fasting and preparation instructions exactly and ask the clinical team if unsure.");
  }
  if (plan.stepForEach) {
    lines.push("STEP FOR EACH: The prior concerns are " + (plan.concerns||[]).map(function(c){return c.label;}).join(", ") +
      ". Say which comes first tomorrow and why in one sentence, then give exactly " + (plan.requestedCount || (plan.concerns||[]).length) +
      " numbered steps, one complete step per concern in that order, each naming its concern. Finish the final step in full; never stop after naming a concern. EXACT COUNT: do not split one concern into two steps or add an extra step. TIMING CONSISTENCY: use one consistent timing frame (if first step is tomorrow, do not also say do the steps tonight).");
  }
  if (plan.temporalStage === "recovery") {
    lines.push("TIMING: surgery is already over and the person is recovering — pray for recovery/healing now, never for the operating room or the operation itself.");
  } else if (plan.temporalStage === "before_surgery") {
    lines.push("TIMING: surgery is still ahead — do not speak as if recovery has already happened.");
  }
  if (plan.intent === "prayer_request") {
    lines.push("End the prayer with Amen as the final word.");
  }
  if (plan.prayerComplex) {
    lines.push("MULTI-PERSON/MULTI-CONCERN PRAYER: pray for EVERY named person (" + (plan.people||[]).map(function(x){return x.name;}).filter(Boolean).join(", ") + ") and EVERY concern (" + (plan.concerns||[]).map(function(c){return c.label;}).join(", ") + ") explicitly, with correct relation ownership and timing/stage. Do not collapse into a generic family-conflict/forgiveness template; each person gets their own petition.");
  }
  if (plan.listExtras) {
    lines.push("LIST EXTRAS ARE REQUIRED PARTS: " + (plan.explainEach ? "explain EACH numbered item in its own sentence on that item's line (item name alone is incomplete). " : "") + (plan.closingSentence ? "After the last numbered item, add the requested closing sentence as separate text after the list." : ""));
  }
  if (plan.playful) {
    lines.push("PLAYFUL: Do not refuse and do not lecture first. FIRST sentence must join the joke: echo the exact silly subject (" + (plan.playfulCues||[]).join(", ") + ") with warm humour. Only after that, at most one gentle sentence clarifying the Bible does not claim this, then a light tie to gratitude/joy/creation. No false Scripture claim, no corrective opening.");
  }
  if (plan.playfulScene) {
    lines.push("PLAYFUL SCENE EXACT FORMAT: Generate the playful scene itself (e.g. disciples' group chat with named speakers), do not describe it or refuse it." +
      (plan.playfulFormatCount ? " Give EXACTLY " + plan.playfulFormatCount + " numbered " + plan.playfulFormatUnit + ", each a distinct speaker/message, none missing or extra, then at most two closing sentences naming the real Bible point underneath." : " Give a short scene with distinct speakers, then name the real Bible point underneath."));
  }
  if (plan.shameNotGuilt) {
    lines.push("SHAME IS NOT GUILT: Distinguish them explicitly. Guilt says 'I did wrong' and may need confession/repair; shame says 'I am wrong/unworthy/exposed' and is answered by being seen, named and loved in Christ (no condemnation, Romans 8:1), not by confessing harder. Never frame shame, embarrassment or rejection as a sin to confess unless the user named actual wrongdoing.");
  }
  if (plan.timeBoxedMinutes) {
    lines.push("TIME-BOXED PLAN: Give a structured timeline for exactly " + plan.timeBoxedMinutes + " minutes: numbered time blocks (e.g. Minutes 0-10, 10-40...) whose durations sum to " + plan.timeBoxedMinutes + ", realistic and specific to their task, with a break, a clear stopping point, and an exact self-talk script in quotation marks they can say when pressure/shame rises.");
  }
  if (plan.decisionFollowup) {
    lines.push("DECISION: Do not only list both options. State one clear decision criterion (e.g. which is more loving/honest/reversible, or helps remember without freezing/wounding), then give a gentle recommendation applying that criterion, with a review point. Honour any banned phrase (e.g. do not say 'move on' if they asked you not to).");
  }
  if (plan.wantsList) {
    lines.push("LIST VERSE INTEGRITY: Each numbered item may use ONLY its own cited reference. Never blend phrases from another passage into an item (e.g. do not put 1 Peter 5:7 or Philippians 4:7 wording inside a Psalm 4 item). If unsure of exact wording, paraphrase that item's own passage only, or give the reference without a gloss.");
  }
  if (plan.griefDepth) {
    lines.push("GRIEF DEPTH: Make room for lament and anger; answer 'where were You / why did prayer not save them' honestly without a tidy reason or banned platitude. Jesus wept (John 11:35); Psalms/Job lament. Depth over brevity; do not rush to closure or a counter-question." +
      (plan.griefWhy ? " WHY QUESTION: engage it directly — name the why/where question, admit Scripture gives no tidy explanation for this death, and hold lament together with the cross, God's presence in suffering, and resurrection hope without explaining the death away. 'We do not understand' alone is not an answer." : ""));
  }
  if (plan.theologyPassage) {
    lines.push("PASSAGE SUPPORT AND DEPTH: For each named term/phrase, give its meaning AND background/image/context in this passage (not a one-line synonym restatement), and state whether THIS passage names/teaches it or whether it comes from elsewhere in Scripture/tradition. Never claim the passage points to/teaches a term it does not support. End with one complete closing sentence synthesising what the passage shows; never end abruptly.");
  }
  if (plan.namedTraditionalPrayer) {
    lines.push("Teach the named prayer directly. In one brief clause distinguish Christian tradition from Bible text (the Lord's Prayer is the biblical exception, Matthew 6:9-13, and wording varies by translation/tradition). Give only the well-known exact text if confident, with nothing invented or expanded; otherwise say wording varies. Add no unrelated verse, incident or second prayer.");
  } else if (plan.intent === "knowledge_question") {
    lines.push("Answer directly and personally first, mixing in 1-2 fitting verses naturally. If the question is vague, personal, or about someone/something outside the Bible, end with one counter-question asking what is underneath it for them. No prayer unless requested.");
  } else if (plan.intent === "prayer_request") {
    lines.push("Give the requested prayer for the named situation. Add a verse/incident only if requested or it naturally anchors the prayer; do not explain at length before praying.");
  } else if (plan.intent === "personal_support") {
    lines.push("Direct answer first. Acknowledge their exact situation and every stated concern, mix in one fitting verse/incident naturally, give a concrete next step when the situation calls for action, short prayer only if it helps. A counter-question may close, never replace the answer/step. Real-world help if safety/health/abuse.");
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
    /* A configured "*" is never honoured as a wildcard: origins are
       an explicit allowlist only. */
    .filter(function (item) { return item && item !== "*" && /^https?:\/\//.test(item); });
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
  const response = await fetchWithTimeout(FIREBASE_JWKS_URL, {}, 5000);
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

/* Firestore value parsing is retained only for reading legacy-shaped
   documents in tests/migration checks. Entitlement reads/writes go
   through Cloudflare KV exclusively (single source of truth); there
   is deliberately no Firestore fallback that could diverge. */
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

async function readEntitlementDoc(env, uid) {
  if (!env.ENTITLEMENTS) {
    const error = new Error("Entitlement store (Cloudflare KV) is not configured");
    error.code = "ENTITLEMENT_STORE_UNAVAILABLE";
    throw error;
  }
  const raw = await env.ENTITLEMENTS.get("user:" + uid);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (_) { return null; }
}

async function saveEntitlement(env, uid, fields) {
  if (!env.ENTITLEMENTS) {
    const error = new Error("Entitlement store (Cloudflare KV) is not configured");
    error.code = "ENTITLEMENT_STORE_UNAVAILABLE";
    throw error;
  }
  const current = (await readEntitlementDoc(env, uid)) || {};
  const merged = Object.assign({}, current, fields);
  await env.ENTITLEMENTS.put("user:" + uid, JSON.stringify(merged));
  return merged;
}

/* Plus access from the stored lifecycle state. Cancellation keeps
   access to the paid period end; a failed payment keeps a grace
   window; refund/expiry/pause revoke. Legacy records with only
   isSubscribed:true (pre-lifecycle) remain active until a lifecycle
   event writes plusStatus. */
function plusAccess(doc, nowMs) {
  const data = doc || {};
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const status = String(data.plusStatus || "").toLowerCase();
  const periodEnd = Date.parse(data.plusPeriodEnd || "");
  const graceUntil = Date.parse(data.plusGraceUntil || "");
  if (status === "refunded" || status === "revoked" || status === "expired" || status === "paused") {
    return { active:false, status:status };
  }
  if (status === "cancelled" || status === "canceled") {
    return { active:Number.isFinite(periodEnd) && periodEnd > now, status:status, periodEnd:data.plusPeriodEnd || "" };
  }
  if (status === "past_due" || status === "unpaid" || status === "payment_failed") {
    const until = Math.max(
      Number.isFinite(graceUntil) ? graceUntil : 0,
      Number.isFinite(periodEnd) ? periodEnd : 0
    );
    return { active:until > now, status:status, periodEnd:data.plusPeriodEnd || "" };
  }
  if (status === "active" || status === "on_trial") {
    /* renews_at far in the past with no renewal webhook means the
       subscription lapsed; allow a short webhook grace, not forever. */
    if (Number.isFinite(periodEnd) && periodEnd + 3 * 86400000 <= now) {
      return { active:false, status:"lapsed", periodEnd:data.plusPeriodEnd || "" };
    }
    return { active:true, status:status, periodEnd:data.plusPeriodEnd || "" };
  }
  if (!status && data.isSubscribed === true) return { active:true, status:"legacy" };
  return { active:false, status:status || "none" };
}

async function resolveEntitlement(user, request, env) {
  const today = utcDay();

  if (user && user.uid) {
    const doc = await readEntitlementDoc(env, user.uid);
    const data = doc || {};
    const access = plusAccess(data);
    if (access.active) {
      const used = data.plusUsageDate === today ? Number(data.plusUsageCount || 0) : 0;
      if (used >= plusLimit(env)) {
        return { allowed:false, remaining:0, tier:"subscribed", reason:"plus_fair_use_exhausted", current:data, plusStatus:access.status };
      }
      return { allowed:true, remaining:plusLimit(env) - used, tier:"subscribed", current:data, plusStatus:access.status, plusPeriodEnd:access.periodEnd || "" };
    }

    if (data.passExpiresAt) {
      const expiry = Date.parse(data.passExpiresAt);
      if (Number.isFinite(expiry) && expiry > Date.now()) {
        return { allowed:true, remaining:9999, tier:"pass", current:data };
      }
    }

    const credits = data.lastResetDate === today ? Number(data.credits ?? FREE_DAILY_CREDITS) : FREE_DAILY_CREDITS;
    if (credits <= 0) {
      return { allowed:false, remaining:0, tier:"free", reason:"quota_exhausted", current:data, plusStatus:access.status };
    }
    return {
      allowed:true,
      remaining:credits,
      tier:"free",
      current:data,
      needsReset:data.lastResetDate !== today,
      isNew:!doc,
      plusStatus:access.status
    };
  }

  const key = await guestKey(request, env);
  let used = guestUsageMemory.get(key) || 0;
  if (env.ENTITLEMENTS) {
    try {
      const raw = await env.ENTITLEMENTS.get("guest:" + key);
      if (raw) used = Math.max(used, Number(JSON.parse(raw).count || 0));
    } catch (error) {
      console.warn("Guest usage lookup unavailable, using local guest quota:", error && error.message ? error.message : error);
    }
  }
  if (used >= GUEST_DAILY_CREDITS) {
    return { allowed:false, remaining:0, tier:"guest", reason:"guest_quota_exhausted", guestKey:key };
  }
  return { allowed:true, remaining:0, tier:"guest", guestKey:key };
}

async function consumeEntitlement(user, decision, env) {
  const now = new Date().toISOString();
  const today = utcDay();

  if (decision.tier === "guest") {
    const count = (guestUsageMemory.get(decision.guestKey) || 0) + 1;
    guestUsageMemory.set(decision.guestKey, count);
    if (guestUsageMemory.size > 5000) guestUsageMemory.clear();
    if (env.ENTITLEMENTS) {
      try {
        await env.ENTITLEMENTS.put(
          "guest:" + decision.guestKey,
          JSON.stringify({ count:count, date:today, updatedAt:now }),
          { expirationTtl:172800 }
        );
      } catch (error) {
        console.warn("Guest usage save unavailable, kept local guest quota:", error && error.message ? error.message : error);
      }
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
    /* Never write isSubscribed/plusStatus here: a stale free-tier
       decision must not overwrite a Plus grant that landed meanwhile. */
    await saveEntitlement(env, user.uid, {
      email:user.email || "",
      credits:Math.max(0, previousCredits - 1),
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

/* History is untrusted client input: only user/assistant turns, capped
   count/length/total, no metadata leaks, no duplicate consecutive
   turns, and never a trailing copy of the current message. Newest
   turns win when the total budget is exceeded. */
function sanitizeHistory(history, currentMessage) {
  if (!Array.isArray(history)) return [];
  const turns = [];
  history.slice(-12).forEach(function (turn) {
    if (!turn || (turn.role !== "user" && turn.role !== "assistant")) return;
    let content = sanitizeInput(typeof turn.content === "string" ? turn.content : "", 900);
    content = content
      .replace(/\[\s*(?:share\s+)?card\s*\][\s\S]*?(?:\[\s*\/\s*(?:share\s+)?card\s*\]|$)/gi, "")
      .replace(/^\s*(?:\*\*)?PSYCHE(?:\*\*)?\s*:.*$/gim, "")
      .trim();
    if (!content) return;
    const previous = turns[turns.length - 1];
    if (previous && previous.role === turn.role && previous.content === content) return;
    turns.push({ role:turn.role, content:content });
  });
  while (turns.length && turns[turns.length - 1].role === "user" &&
         turns[turns.length - 1].content === currentMessage) {
    turns.pop();
  }
  let total = 0;
  const kept = [];
  for (let index = turns.length - 1; index >= 0 && kept.length < 8; index -= 1) {
    total += turns[index].content.length;
    if (total > 4500 && kept.length >= 2) break;
    kept.unshift(turns[index]);
  }
  return kept;
}

function buildMessages(payload, scriptureGrounding) {
  const mode = selectedMode(payload.mode);
  const message = sanitizeInput(payload.message, 1500);
  const history = sanitizeHistory(payload.history, message);
  const plan = planResponse(message, mode, history);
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
  history.forEach(function (turn) { messages.push(turn); });
  if (history.length) {
    messages[0] = { role:"system", content:system +
      "\nCONVERSATION HISTORY FOLLOWS: it is real context for this turn. Use it for pronouns, named people/situations and corrections; do not repeat a previous answer or restart with a generic verse/prayer." };
  }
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

function completionSettings(quality, context) {
  const base = quality === "deep"
    ? { temperature:0.35, max_tokens:1600, reasoning_effort:"medium" }
    : { temperature:0.45, max_tokens:1200, reasoning_effort:"low" };
  /* Complete lists need room to finish; a token cap that cuts item 8
     of 10 is a completeness bug, not a saving. */
  const wanted = Number(context && context.maxTokens);
  if (Number.isFinite(wanted) && wanted > base.max_tokens) {
    base.max_tokens = Math.min(2600, Math.floor(wanted));
  }
  return base;
}
function isTruncationFinishReason(finishReason) {
  return /^(?:length|max_tokens|max_output_tokens|token_limit)$/i.test(String(finishReason || "").trim());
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

function reserveProviderCapacity(env, providerId, priority) {
  const now = Date.now();
  if ((providerCooldownUntil.get(providerId) || 0) > now) return false;
  const day = new Date(now).toISOString().slice(0, 10);
  const key = day + ":" + providerId;
  const usage = providerUsage.get(key) || { day:0, minute:[] };
  usage.minute = usage.minute.filter(function (at) { return at > now - 60000; });
  /* Free traffic may use only a share of each provider's daily and
     per-minute capacity; the remainder is reserved for Plus. */
  const freeShare = Math.min(100, Math.max(0,
    envInt(env, "PROVIDER_FREE_SHARE_PERCENT", 75, 0, 100))) / 100;
  const dailyLimit = providerLimit(env, providerId, "daily");
  const minuteLimit = providerLimit(env, providerId, "minute");
  const dailyCap = priority === "plus" ? dailyLimit : Math.ceil(dailyLimit * freeShare);
  const minuteCap = priority === "plus" ? minuteLimit : Math.max(1, Math.ceil(minuteLimit * freeShare));
  if (usage.day >= dailyCap) return false;
  if (usage.minute.length >= minuteCap) return false;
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

async function callOpenAiCompatible(provider, model, messages, env, quality, fetchImpl, context) {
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
  const settings = completionSettings(quality, context);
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
    signal: timeoutSignal(envInt(env, "PROVIDER_TIMEOUT_MS", 20000, 3000, 60000)),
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
  const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
  let content = choice && choice.message ? choice.message.content : "";
  if (Array.isArray(content)) {
    content = content.map(function (part) {
      return typeof part === "string" ? part : String((part && (part.text || part.content)) || "");
    }).join("");
  }
  if (typeof content !== "string" || !content.trim()) {
    throw new Error(provider.id + " " + model + " returned no content");
  }
  return {
    content:content.trim(),
    finishReason:String((choice && (choice.finish_reason || choice.finishReason)) || "")
  };
}

async function callCloudflareWorkersAi(provider, model, messages, env, quality, context) {
  const settings = completionSettings(quality, context);
  const result = await withTimeout(env.AI.run(model, {
    messages:messages,
    temperature:settings.temperature,
    max_tokens:settings.max_tokens
  }), envInt(env, "PROVIDER_TIMEOUT_MS", 20000, 3000, 60000), "cloudflare " + model);
  const content = typeof result === "string"
    ? result
    : result && (result.response || result.result || result.text);
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("cloudflare " + model + " returned no content");
  }
  return {
    content:content.trim(),
    finishReason:String((result && (result.finish_reason || result.finishReason)) || "")
  };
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
     for (let attempt = 0; attempt < 2; attempt += 1) {
      if (!reserveProviderCapacity(env, provider.id, context && context.priority)) {
        lastError = new Error(provider.id + " capacity guardrail reached");
        break;
      }
      try {
        const completion = provider.id === "cloudflare"
          ? await callCloudflareWorkersAi(provider, model, messages, env, requestedQuality, context || {})
          : await callOpenAiCompatible(provider, model, messages, env, requestedQuality, fetchImpl, context || {});
        return {
          content:completion.content,
          provider:provider.id,
          model:model,
          finishReason:completion.finishReason || "",
          truncated:isTruncationFinishReason(completion.finishReason)
        };
      } catch (error) {
        lastError = error;
        const transient = !error || !error.status || error.status >= 500 ||
          /timed out|network|fetch failed|no content/i.test(String(error.message || ""));
        if (transient && attempt === 0) {
          /* One short backoff retry within reserved caps; never on
             429/auth/client errors, never rotate keys/accounts. */
          await new Promise(function(resolve){ setTimeout(resolve, envInt(env, "PROVIDER_RETRY_BACKOFF_MS", 350, 0, 3000)); });
          continue;
        }
        if (error && error.status === 429) {
          /* Respect the cap: cool this provider down and try the
             next distinct provider; never rotate keys/accounts. */
          coolDownProvider(provider.id, error.retryAfterSeconds, env);
          break;
        }
        if (error && [400, 401, 403, 404].includes(error.status)) break;
        /* Transient 5xx/network after retry: next model/provider. */
        break;
      }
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

async function fetchWebBookRows(book, fetchImpl, env) {
  const slug = BIBLE_BOOK_SLUGS[normalizeBibleBook(book)];
  if (!slug) return null;
  if (!fetchImpl && webBookRowsCache.has(slug)) return webBookRowsCache.get(slug);
  let response;
  try {
    response = await fetchWithTimeout(
      WEB_BIBLE_SOURCE_BASE + slug + ".json",
      { headers:{ "Accept":"application/json" } },
      envInt(env || {}, "GROUNDING_TIMEOUT_MS", 4000, 1000, 15000),
      fetchImpl
    );
  } catch (_) {
    return null; /* grounding is evidence, never a chat blocker */
  }
  if (!response || !response.ok) return null;
  let rows;
  try { rows = await response.json(); } catch (_) { return null; }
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

async function groundReferences(referenceLabels, fetchImpl, narrowContext, env) {
  const refs = [];
  (referenceLabels || []).forEach(function (label) {
    extractBibleReferences(label).forEach(function (ref) { refs.push(ref); });
  });
  const passages = await Promise.all(refs.map(async function (ref) {
    try {
      const rows = await fetchWebBookRows(ref.book, fetchImpl, env);
      return groundingFromRows(ref, rows, { narrowContext:Boolean(narrowContext) });
    } catch (_) {
      return null;
    }
  }));
  return passages.filter(Boolean);
}

async function buildTopicGrounding(message, fetchImpl, maxRefs, env) {
  const selection = selectTopicReferences(message, maxRefs || 2);
  if (!selection.references.length) return null;
  const passages = await groundReferences(selection.references, fetchImpl, true, env);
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

async function buildWebGrounding(message, fetchImpl, plan, env) {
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
      return await buildTopicGrounding(message, fetchImpl, effectivePlan.deep ? 3 : 2, env);
    } catch (_) {
      return null;
    }
  }
  try {
    const passages = await Promise.all(refs.map(async function (ref) {
      const rows = await fetchWebBookRows(ref.book, fetchImpl, env);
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
  const passageTexts = (Array.isArray(grounding.passages) ? grounding.passages : [])
    .flatMap(function (passage) { return [passage.verseText || "", passage.targetVerseText || ""]; });
  const verified = normalizeQuotedText(
    [grounding.verseText || "", grounding.targetVerseText || "", grounding.sourceHeader || ""]
      .concat(passageTexts).filter(Boolean).join(" ")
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

  /* A quote must match the passage it is cited to, not merely some
     other retrieved passage. */
  extractQuotedSpans(text).forEach(function (quote) {
    if (normalizeQuotedText(quote).split(/\s+/).filter(Boolean).length < 4) return;
    const at = text.indexOf(quote);
    const window = text.slice(Math.max(0, at - 60), at + quote.length + 80);
    const cited = extractBibleReferences(window);
    if (!cited.length) return;
    const passagesList = passages || [grounding];
    const matchedPassage = passagesList.find(function (passage) {
      return passage.reference && cited.some(function (ref) {
        return ref.book === passage.reference.book &&
          ref.chapter === passage.reference.chapter &&
          ref.startVerse >= passage.reference.startVerse &&
          ref.endVerse <= Math.max(passage.reference.endVerse, passage.maxVerse || 0);
      });
    });
    if (matchedPassage && !quoteMatchesGrounding(quote, matchedPassage)) {
      violations.push("Quoted wording does not match its cited passage (" + cited[0].raw + "). Quote that passage exactly or paraphrase without quotation marks.");
    }
  });

  if (hasAuthorshipOverclaim(text, grounding)) {
    violations.push("Authorship/authorial-intent overclaim. State the verified source heading as an attribution and do not claim what David personally chose, intended, or experienced beyond the supplied source.");
  }

  return Array.from(new Set(violations));
}

/* Citation verification against the WEB source: a reference is
   invalid (verified not to exist), unverified (source unreachable, so
   it must not be presented as checked), or verified. */
async function verifyReferences(text, fetchImpl, env) {
  const refs = extractBibleReferences(text);
  const byBook = new Map();
  refs.forEach(function (ref) {
    if (!byBook.has(ref.book)) byBook.set(ref.book, []);
    byBook.get(ref.book).push(ref);
  });
  const invalid = [];
  const unverified = [];
  await Promise.all(Array.from(byBook.entries()).map(async function (entry) {
    const rows = await fetchWebBookRows(entry[0], fetchImpl, env);
    entry[1].forEach(function (ref) {
      if (!rows) unverified.push(ref.raw);
      else if (!referenceExistsInRows(ref, rows)) invalid.push(ref.raw);
    });
  }));
  return {
    invalid:Array.from(new Set(invalid)),
    unverified:Array.from(new Set(unverified))
  };
}

async function invalidWebReferences(text, fetchImpl, env) {
  return (await verifyReferences(text, fetchImpl, env)).invalid;
}

function invalidChapterReferences(text) {
  const pattern = new RegExp("\\b(" + BIBLE_BOOK_PATTERN + ")\\s+(\\d+)(?!\\s*:)", "gi");
  const invalid = [];
  let match;
  while ((match = pattern.exec(String(text || "")))) {
    const book = normalizeBibleBook(match[1]);
    const chapter = Number(match[2]);
    const max = BIBLE_CHAPTER_LIMITS[book];
    if (max && (chapter < 1 || chapter > max)) invalid.push(match[0]);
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

function quoteNearReference(text, quote) {
  const value = String(text || "");
  const at = value.indexOf(quote);
  if (at < 0) return false;
  const window = value.slice(Math.max(0, at - 90), at + quote.length + 90);
  return extractBibleReferences(window).length > 0;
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

  findMismatchedWebQuotes(repaired, grounding).forEach(function (quote) {
    if (!quote) return;
    /* NEVER substitute another verse's wording under this citation,
       and never silently unquote a misquote attached to a reference:
       that leaves invented wording attributed to that passage.
       Leave cited misquotes for validation -> correction -> degrade.
       Unquote only mismatched spans with no citation attached. */
    if (quoteNearReference(repaired, quote)) return;
    repaired = repaired.split("“" + quote + "”").join(quote);
    repaired = repaired.split('"' + quote + '"').join(quote);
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
  /* Never cut an exact named prayer / complete set / numbered steps /
     multi-part answer in half, and never drop MIDDLE sentences:
     dropping middle sentences is what produced dangling fragments
     like "(e.g. 2. 3." Over-long answers go to the correction pass
     to be rewritten shorter and complete instead. */
  if (plan && (plan.namedTraditionalPrayer || plan.wantsCompleteSet || plan.complex ||
      (plan.concerns && plan.concerns.length >= 2))) return value;
  if (/(?:^|\s)\d{1,2}[.)]\s/.test(value)) return value;
  const protectedText = value
    .replace(/\b(e\.g|i\.e|etc|vs|Mr|Mrs|Ms|Dr|St)\./gi, "$1\u0001");
  const sentences = (protectedText.match(/[^.!?]+[.!?]+["'’”)]?/g) || [])
    .map(function (item) { return item.replace(/\u0001/g, ".").trim(); });
  const kept = [];
  let keptWords = 0;
  for (const sentence of sentences) {
    const words = wordCountText(sentence);
    if (keptWords + words > maxWords) break; /* prefix only, stop */
    kept.push(sentence);
    keptWords += words;
  }
  const trimmed = kept.join(" ").trim();
  if (!trimmed || wordCountText(trimmed) < Math.min(35, maxWords)) return value;
  return normalizeParagraphs(trimmed, plan);
}

function splitSentences(text) {
  return String(text || "").match(/[^.!?\n]+[.!?]+["'’”)]?|[^.!?\n]+$/g) || [];
}
function sentenceKey(sentence) {
  return normalizeQuotedText(String(sentence || "").replace(/\([^)]*\d+:\d+[^)]*\)/g, ""));
}
/* No repeated sentences: exact and near-duplicate (same wording under
   a different citation / punctuation) sentences keep only the first.
   Numbered list items are deduped by item body. */
function dedupeRepeatedSentences(text) {
  const seen = [];
  const isDuplicate = function (key) {
    if (key.length < 30) return false;
    return seen.some(function (prior) {
      return prior === key || prior.includes(key) || key.includes(prior);
    });
  };
  const paragraphs = String(text || "").split(/\n\s*\n/).map(function (paragraph) {
    const lines = paragraph.split("\n");
    if (lines.some(function (line) { return /^\s*\d{1,2}[.)]\s+/.test(line); })) {
      return lines.filter(function (line) {
        const body = line.replace(/^\s*\d{1,2}[.)]\s+/, "");
        const key = sentenceKey(body);
        if (isDuplicate(key)) return false;
        if (key.length >= 30) seen.push(key);
        return true;
      }).join("\n");
    }
    return splitSentences(paragraph).filter(function (sentence) {
      const key = sentenceKey(sentence);
      if (isDuplicate(key)) return false;
      if (key.length >= 30) seen.push(key);
      return true;
    }).map(function (sentence) { return sentence.trim(); }).join(" ");
  });
  return paragraphs.filter(function (item) { return item.trim(); }).join("\n\n").trim();
}
function hasRepeatedSentence(text) {
  const keys = splitSentences(String(text || "").replace(/^\s*\d{1,2}[.)]\s+/gm, ""))
    .map(sentenceKey).filter(function (key) { return key.length >= 30; });
  return keys.some(function (key, index) {
    return keys.slice(0, index).some(function (prior) {
      return prior === key || prior.includes(key) || key.includes(prior);
    });
  });
}
function parseNumberedItems(text) {
  const value = String(text || "");
  const pattern = /(?:^|\s)(\d{1,2})[.)](?=\s|$)/g;
  const marks = [];
  let match;
  while ((match = pattern.exec(value))) {
    /* "Romans 6 and 8." is a chapter reference, not list item 8. */
    const before = value.slice(Math.max(0, match.index - 24), match.index);
    if (/\b(?:and|or|chapter|verse|romans|galatians|ephesians|john|matthew|mark|luke|acts|hebrews|psalms?|corinthians|timothy|peter|james|isaiah|genesis|exodus)\s*$/i.test(before)) continue;
    marks.push({ number:Number(match[1]), start:match.index, bodyStart:pattern.lastIndex });
  }
  return marks.map(function (mark, index) {
    const end = index + 1 < marks.length ? marks[index + 1].start : value.length;
    return { number:mark.number, body:value.slice(mark.bodyStart, end).trim() };
  });
}
const EXHAUSTIVE_CLAIM_PATTERN = /\b(?:complete|full|entire|exhaustive)\s+(?:list|set)\b|\bthese are all\b|\ball of (?:the|them)\b|\bevery one of\b|\bhere (?:is|are) all\b/i;
function incompleteReasons(text, plan, finishReason) {
  const value = String(text || "").trim();
  const reasons = [];
  if (!value) { reasons.push("Answer is empty."); return reasons; }
  if (isTruncationFinishReason(finishReason)) {
    reasons.push("Provider stopped at the token limit (finish_reason=" + finishReason + "); rewrite shorter so the answer finishes completely.");
  }
  if (/(?:\.\.\.|…)\s*$/.test(value)) reasons.push("Answer ends in an ellipsis, as if cut off; finish the final sentence.");
  const openQuotes = (value.match(/“/g) || []).length;
  const closeQuotes = (value.match(/”/g) || []).length;
  if (openQuotes !== closeQuotes) reasons.push("Answer has an unclosed quotation; finish or remove it.");
  const lastLine = value.split("\n").filter(Boolean).pop() || "";
  if (/^\s*\d{1,2}[.)]\s*$/.test(lastLine)) {
    reasons.push("Answer ends with an empty numbered item; complete the list.");
  } else if (/[,;:]\s*$/.test(value) ||
      /\b(?:and|or|but|the|a|an|to|of|in|on|for|with|that|which|because|so|as|is|are|was|were|will|would|can|could|should)\s*$/i.test(value)) {
    reasons.push("Final sentence is incomplete; finish it in full.");
  } else if (!/[.!?]["'’”)]?\s*$/.test(value) && !/\)\s*$/.test(value)) {
    reasons.push("Final sentence has no ending punctuation and may be cut off; finish it in full.");
  }
  /* Broken-fragment patterns, checked for EVERY answer, not only
     requested lists: inline numbered steps broke exactly this way. */
  const openParens = (value.match(/\(/g) || []).length;
  const closeParens = (value.match(/\)/g) || []).length;
  if (openParens !== closeParens) {
    reasons.push("Answer has unbalanced parentheses (an unfinished aside like '(e.g.'); rewrite that part completely or remove it.");
  }
  if (/\(\s*(?:e\.g|i\.e)\.?\s*(?:\d{1,2}[.)]\s*)+/i.test(value) ||
      /\(\s*(?:e\.g|i\.e)\.?\s*$/i.test(value)) {
    reasons.push("Answer contains an unfinished '(e.g.' example with dangling numbered items; complete every item or remove the example.");
  }
  if (/(?:^|[.!?]\s+)(?:[1-3]\s+)?[A-Z][a-z]+\s+\d+:\d+\)\.?\s*$/.test(value) ||
      /(?:^|\n)\s*(?:[1-3]\s+)?[A-Z][a-z]+\s+\d+:\d+\)\.?\s*$/.test(value)) {
    reasons.push("Answer ends with a stray citation fragment; finish the sentence that citation belongs to or remove it.");
  }
  if (/\(\s*(?:cf\.?|see|e\.g\.?|i\.e\.?)?\s*\)/.test(value) ||
      /\(\s*(?:cf\.?|see)\s*[,;:]?\s*\)/.test(value) ||
      /\(\s*(?:[1-3]\s+)?[A-Z][a-z]+\s*:?\s*\)/.test(value) ||
      /\(\s*:\s*\d*\s*\)/.test(value) ||
      /\b(?:verse|reference|ref|cf\.?|see)\s*:\s*(?:\)|\.|,|;|$)/im.test(value) ||
      /\[\s*\]/.test(value) ||
      /[\u2014]\s*(?:\n|$)/.test(value) ||
      /[\u2014\-]\s*\)/.test(value)) {
    reasons.push("Broken citation: blank verse citation placeholder: an empty/blank citation placeholder (like '(cf. )', '(Psalm )', 'verse: )' or a dangling dash) must be completed with a real verified reference or removed entirely.");
  }
  const allItems = parseNumberedItems(value);
  if (allItems.length >= 2 || (allItems.length === 1 && allItems[0].number !== 1)) {
    const seqOk = allItems.every(function (item, index) { return item.number === index + 1; });
    if (!seqOk) {
      reasons.push("Numbered items are dangling/broken (" + allItems.map(function (i) { return i.number; }).join(",") + "); renumber from 1 in order or write plain sentences.");
    }
    const minItemWords = plan && plan.wantsCompleteSet ? 1 : 3;
    const fragmentary = allItems.filter(function (item) {
      return wordCountText(item.body.replace(/^(?:may you|amen)\b[\s\S]*$/i, "")) < minItemWords;
    });
    if (fragmentary.length) {
      reasons.push("Numbered item(s) " + fragmentary.map(function (i) { return i.number; }).join(",") + " are empty or fragmentary; complete every numbered item in full.");
    }
  }
  const finalSentence = (splitSentences(value).pop() || "").trim();
  if (finalSentence && wordCountText(finalSentence) < 4 &&
      !/^amen\.?$/i.test(finalSentence) && !(plan && plan.wantsList)) {
    reasons.push("Final sentence is a fragment ('" + finalSentence.slice(0, 40) + "'); finish the answer with a complete sentence.");
  }
  if (hasRepeatedSentence(value)) {
    reasons.push("Repeated sentence detected. Rewrite with no repetition; do not repeat the same verse line under another reference.");
  }
  if (plan && (plan.wantsList || plan.wantsCompleteSet)) {
    const items = parseNumberedItems(value);
    if (plan.requestedCount && items.length !== plan.requestedCount) {
      reasons.push("Incomplete set: exactly " + plan.requestedCount + " numbered items are required but the reply lists " + items.length + ". Rewrite with ALL " + plan.requestedCount + " items numbered in order, none missing or duplicated.");
    }
    if (items.length) {
      const sequenceOk = items.every(function (item, index) { return item.number === index + 1; });
      if (!sequenceOk) {
        reasons.push("Numbered list sequence is broken (" + items.map(function (i) { return i.number; }).join(",") + "); renumber 1-" + items.length + " in order with no gaps or duplicates.");
      }
      const empty = items.filter(function (item) { return wordCountText(item.body) < 1; });
      if (empty.length) reasons.push("Numbered item(s) " + empty.map(function (i) { return i.number; }).join(",") + " are empty or fragmentary; complete every item.");
      const bodies = items.map(function (item) { return sentenceKey(item.body); }).filter(function (k) { return k.length >= 20; });
      if (new Set(bodies).size !== bodies.length) reasons.push("Numbered list contains a duplicated item; each item must be distinct.");
    }
  }
  if (plan && plan.wantsCompleteSet && !plan.countVerified && EXHAUSTIVE_CLAIM_PATTERN.test(value)) {
    reasons.push("This set's count is unverified, so the answer must not claim to be complete/exhaustive; scope it honestly to its passage/tradition.");
  }
  return Array.from(new Set(reasons));
}
/* Deterministic completion repair for non-list answers: drop a
   fragmentary final sentence when the rest is already a complete
   answer, or add missing terminal punctuation to a finished one. */
function repairIncompleteEnding(text, plan) {
  let value = String(text || "").trim();
  if (!value || (plan && plan.wantsList)) return value;
  if (/[,;:]\s*$/.test(value) ||
      /\b(?:and|or|but|the|a|an|to|of|in|on|for|with|that|which|because|so|as|is|are|was|were|will|would|can|could|should)\s*$/i.test(value) ||
      /(?:\.\.\.|…)\s*$/.test(value)) {
    const sentences = splitSentences(value);
    if (sentences.length > 1) {
      const kept = sentences.slice(0, -1).join(" ").trim();
      if (wordCountText(kept) >= 35 && /[.!?]["'’”)]?$/.test(kept)) return kept;
    }
    return value;
  }
  if (!/[.!?]["'’”)]?\s*$/.test(value) && !/\)\s*$/.test(value)) value += ".";
  return value;
}

function repairReplyQuality(text, plan, grounding) {
  const effectivePlan = plan || planResponse("", "conversation");
  let repaired = stripHeadingAndListLeaks(stripModelMetadata(text), effectivePlan);
  if (!effectivePlan.namedTraditionalPrayer) {
    /* Unverified wording must not be presented as an exact quote.
       Unquote spans with no citation attached (words stay as
       paraphrase); a quoted span attached to a reference stays
       quoted so validation can force correction/degrade instead of
       serving a paraphrase as that passage's exact words. */
    repaired = repaired.replace(/[“"]([^”"]{8,400})[”"]/g, function (full, inner) {
      if (wordCountText(inner) < 3) return full;
      if (grounding && quoteMatchesGrounding(inner, grounding)) return full;
      if (quoteNearReference(repaired, inner)) return full;
      return inner;
    });
  }
  if (effectivePlan.wantsCompleteSet && !effectivePlan.countVerified) {
    repaired = repaired
      .replace(/\bhere (?:is|are) the (?:complete|full|entire) list(?: of)?\b/gi, "Here are key ones:")
      .replace(/\bthe (?:complete|full|entire|exhaustive) (?:list|set) (?:is|includes)\b/gi, "Key ones include")
      .replace(/\bthese are all of (?:the|them)\b/gi, "These include");
  }
  repaired = repaired
    .replace(/\(\s*(?:cf\.?|see|e\.g\.?|i\.e\.?)\s*[,;:]?\s*\)/gi, "")
    .replace(/\(\s*(?:[1-3]\s+)?[A-Z][a-z]+\s*:?\s*\)/g, "")
    .replace(/\[\s*\]/g, "");
  repaired = dedupeRepeatedSentences(repaired);
  repaired = normalizeParagraphs(repaired, effectivePlan);
  repaired = trimToWordLimit(repaired, effectivePlan.maxWords, effectivePlan);
  repaired = dedupeRepeatedSentences(repaired);
  repaired = repairIncompleteEnding(repaired, effectivePlan);
  if (effectivePlan.intent === "prayer_request" && repaired &&
      !/\bamen\.?\s*$/i.test(repaired) && /[.!?]["'’”)]?\s*$/.test(repaired)) {
    repaired = repaired.replace(/\s*$/, "") + " Amen.";
  }
  return repaired.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function validateReplyQuality(message, reply, plan, grounding, finishReason) {
  const effectivePlan = plan || planResponse(message, "conversation");
  const text = String(reply || "").trim();
  const problems = [];
  const words = wordCountText(text);
  const minimum = effectivePlan.deep ? 70 : 35;
  if (words < minimum) problems.push("Answer is too short (" + words + " words); give a complete " + effectivePlan.minWords + "-" + effectivePlan.maxWords + " word answer to the actual request.");
  if (words > effectivePlan.maxWords + 10) problems.push("Answer is too long (" + words + " words); keep it within " + effectivePlan.minWords + "-" + effectivePlan.maxWords + " words without cutting an exact requested prayer.");
  const paragraphs = text.split(/\n\s*\n/).filter(Boolean).length;
  if (!effectivePlan.wantsList && paragraphs > (effectivePlan.complex ? 3 : 2)) problems.push("Use 1-2 paragraphs (3 for multi-part), with no headings.");
  if (!effectivePlan.wantsList && !effectivePlan.complex && /(?:^|\n)\s*(?:#{1,6}\s|[-*•]\s|\d+[.)]\s)/.test(text)) {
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
  problems.push.apply(problems, incompleteReasons(text, effectivePlan, finishReason));
  if (!effectivePlan.namedTraditionalPrayer) {
    extractQuotedSpans(text).forEach(function (quote) {
      if (wordCountText(quote) < 3) return;
      if (grounding && quoteMatchesGrounding(quote, grounding)) return;
      if (quoteNearReference(text, quote)) {
        problems.push("Misquoted Scripture: quoted wording attached to a reference does not match the verified WEB text of that passage. Quote it exactly or paraphrase without quotation marks and without presenting paraphrase as the passage's words.");
      } else if (!grounding) {
        problems.push("Quoted wording is not verified against a supplied source; paraphrase without quotation marks or quote the verified WEB text exactly.");
      }
    });
  }
  invalidChapterReferences(text).forEach(function (ref) {
    problems.push("Impossible chapter reference: " + ref + ". Remove or correct it; never invent a reference.");
  });
  if (effectivePlan.wantsVerse && !extractBibleReferences(text).length) {
    problems.push("The user asked for a verse/passage; include one fitting, verified reference.");
  }
  if (effectivePlan.intent === "prayer_request" && !/\b(?:lord|jesus|father|god)\b/i.test(text)) {
    problems.push("The user asked for prayer; include an actual prayer addressed to God/Jesus.");
  }
  if (effectivePlan.concerns && effectivePlan.concerns.length >= 2 && !effectivePlan.wantsList) {
    effectivePlan.concerns.forEach(function (concern) {
      if (!new RegExp(concern.replyPattern, "i").test(text)) {
        problems.push("Multi-concern request: the reply does not address the stated concern '" + concern.label + "'. Address every stated concern explicitly by name.");
      }
    });
  }
  /* Every named term / verse in the question must be addressed. */
  (effectivePlan.namedTerms || []).forEach(function (term) {
    if (!new RegExp("\\b" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+") + "\\b", "i").test(text)) {
      problems.push("Named part not addressed: the question names '" + term + "' but the reply never mentions/defines it. Address every named term explicitly.");
    }
  });
  (effectivePlan.namedRefs || []).forEach(function (ref) {
    const parts = ref.match(/^(.+) (\d+):(\d+)$/);
    if (!parts) return;
    const bookAlt = parts[1].replace("psalms", "psalms?").replace("corinthians", "(?:corinthians|cor)").replace("thessalonians", "(?:thessalonians|thess)").replace("timothy", "(?:timothy|tim)").replace("chronicles", "(?:chronicles|chron)").replace(/ /g, "\\s+");
    if (!new RegExp("\\b" + bookAlt + "\\s+" + parts[2] + ":" + parts[3] + "\\b", "i").test(text)) {
      problems.push("Named verse not addressed: the question names " + ref + " but the reply never explains that verse. Address it directly in context.");
    }
  });
  /* Relation ownership: "his wife Priya" must never become
     "your wife Priya"; a named third person keeps their owner. */
  const relationNouns = ["father","mother","son","daughter","wife","husband","brother","sister","grandfather","grandmother","child","baby","friend","neighbour"];
  const stated = effectivePlan.relations || [];
  const people = effectivePlan.people || [];
  people.forEach(function (person) {
    if (person.relation && person.owner && person.owner !== "user" && person.owner !== "named") {
      const userOwnsSame = people.some(function (x) { return x.relation === person.relation && x.owner === "user"; });
      if (person.name && new RegExp("\\byour " + person.relation + " " + person.name + "\\b", "i").test(text)) {
        problems.push("Relation ownership mismatch: " + person.name + " is " + person.owner + "'s " + person.relation + ", not the user's; never say 'your " + person.relation + " " + person.name + "'.");
      } else if (!userOwnsSame && new RegExp("\\byour " + person.relation + "\\b", "i").test(text)) {
        problems.push("Relation ownership mismatch: the " + person.relation + " belongs to " + person.owner + ", not the user; never say 'your " + person.relation + "'.");
      }
    }
    if (person.name && (effectivePlan.intent === "prayer_request" || people.length >= 2) &&
        !new RegExp("\\b" + person.name + "\\b").test(text)) {
      problems.push("Named person not addressed: pray for/address " + person.name + " by name; every named person gets their own petition.");
    }
  });
  if (stated.length) {
    relationNouns.forEach(function (noun) {
      if (stated.includes(noun)) return;
      if (noun === "child" && stated.includes("son")) return;
      if (people.some(function (x) { return x.relation === noun; })) return; /* ownership check above */
      if (new RegExp("\\byour " + noun + "\\b").test(text)) {
        problems.push("Relation mismatch: the user said " + stated.join("/") + " but the reply says 'your " + noun + "'. Keep the exact relation the user stated.");
      }
    });
  }
  if (effectivePlan.intent === "prayer_request" && stated.length &&
      !stated.some(function (r) { return new RegExp("\\b" + r + "\\b", "i").test(text); })) {
    problems.push("Prayer does not name the stated relation (" + stated.join("/") + "); pray for that exact person by relation.");
  }
  if (effectivePlan.temporalStage === "recovery" &&
      /\b(operating room|operating theatre|during (?:the |his |her )?surgery|in surgery|in the surgery|near in the surgery|surgeon'?s hands|guide the surgeon|operation (?:today|itself)|going into surgery)\b/i.test(text)) {
    problems.push("Timing mismatch: the person is already recovering after surgery, but the reply prays as if surgery is happening now. Pray for recovery and healing.");
  }
  if (effectivePlan.temporalStage === "before_surgery" &&
      /\b(recovering well|recovery so far|healing at home|back home and healing)\b/i.test(text)) {
    problems.push("Timing mismatch: surgery is still ahead, but the reply speaks as if recovery already happened.");
  }
  if (effectivePlan.intent === "prayer_request" && !/\bamen\.?\s*$/i.test(text)) {
    problems.push("Prayer must end with Amen as the final word.");
  }
  /* Every stated concern, even in prayer (previously only >=2 and
     generic categories let burden/exhaustion/distance slip). */
  if (!effectivePlan.wantsList && (effectivePlan.intent === "prayer_request" ||
      effectivePlan.intent === "personal_support" || (effectivePlan.concerns||[]).length >= 2)) {
    (effectivePlan.concerns || []).forEach(function (concern) {
      if (!new RegExp(concern.replyPattern, "i").test(text)) {
        problems.push("Concern not addressed: the reply does not address the stated concern '" + concern.label + "'. Address every stated concern explicitly.");
      }
    });
  }
  if (effectivePlan.intent === "prayer_request" && stated.length) {
    const synonyms = { father:/\b(?:father|dad)\b/i, mother:/\b(?:mother|mom|mum)\b/i };
    stated.forEach(function (r) {
      const pattern = synonyms[r] || new RegExp("\\b" + r + "\\b", "i");
      if (!pattern.test(text)) {
        problems.push("Prayer does not name the stated " + r + "; pray for every named person by relation, with correct ownership.");
      }
    });
  }
  if (effectivePlan.stepForEach) {
    const items = parseNumberedItems(text);
    const expected = effectivePlan.requestedCount || (effectivePlan.concerns || []).length;
    if (expected && items.length !== expected) {
      problems.push("Step for each not addressed: exactly " + expected + " numbered steps are required (one per prior concern) but the reply lists " + items.length + ". Give every concern its complete step.");
    }
    (effectivePlan.concerns || []).forEach(function (concern, index) {
      const item = items[index];
      if (!item || !new RegExp(concern.replyPattern, "i").test(item.body)) {
        problems.push("Step for each not addressed: step " + (index + 1) + " does not name/address the prior concern '" + concern.label + "'.");
      } else if (wordCountText(item.body) < 6) {
        problems.push("Step for each incomplete: step " + (index + 1) + " for '" + concern.label + "' is fragmentary; finish it in full.");
      }
    });
  }
  if (effectivePlan.seriousTone &&
      /\b(?:giggl\w*|tickled|clown|banana peel|banana-peel|chuckl\w*|silly|funny|hilarious|joke|joking|playful|whimsical|sitcom|comedy|punchline|angels? (?:are )?(?:giggling|laughing|tickled))\b/i.test(text)) {
    problems.push("Serious tone violation: grief/biopsy/medical prayer must never use playful metaphors or jokes (no giggling angels, tickled, clown or banana-peel imagery). Rewrite soberly and tenderly.");
  }
  if (effectivePlan.stepForEach) {
    const firstTomorrow = /\b(?:first|start|begin)[^.!?]{0,40}\btomorrow\b|\btomorrow[^.!?]{0,40}\bfirst\b/i.test(text);
    const stepsTonight = /\b(?:steps?|do (?:them|these|it))[^.!?]{0,30}\btonight\b|\btonight[^.!?]{0,30}\b(?:steps?|do (?:them|these))\b/i.test(text);
    if (firstTomorrow && stepsTonight) {
      problems.push("Timing consistency violation: do not say the first step is tomorrow and also say do the steps tonight; use one consistent timing frame.");
    }
  }
  (effectivePlan.subRequests || []).forEach(function (sub) {
    if (!new RegExp(sub.replyPattern, "i").test(text)) {
      problems.push("Sub-request not addressed: '" + sub.label + "' was asked but the reply does not answer it. Address every sub-request explicitly.");
    }
  });
  if (effectivePlan.medicalProcedure) {
    const foodAdvice = /\b(?:have|eat|grab|bring|give|offer|suggest\w*)\b[^.!?]{0,50}\b(?:snack|food|meal|breakfast|lunch|drink|tea|coffee|juice|water)\b|\b(?:snack|light meal|small meal)\b[^.!?]{0,40}\b(?:before|for)\b/i.test(text);
    const fastingSafe = /\b(?:do not eat|don't eat|fasting|follow (?:the )?(?:clinic|hospital|doctor)[^.!?]{0,40}instructions|nothing by mouth|nil by mouth)\b/i.test(text);
    if (foodAdvice && !fastingSafe) {
      problems.push("Medical safety violation: do not suggest food/drink/a snack before a biopsy/procedure/surgery; fasting instructions from the clinic override comfort advice. Remove food advice and say to follow clinic fasting/preparation instructions exactly.");
    }
  }
  if (effectivePlan.listExtras) {
    const items = parseNumberedItems(text);
    if (effectivePlan.explainEach) {
      const unexplained = items.filter(function (item) {
        const body = item.body.replace(/\n[\s\S]*$/, "").trim();
        return wordCountText(body) < 6;
      });
      if (!items.length || unexplained.length) {
        problems.push("List explanation not addressed: every numbered item needs its own explanation sentence; item(s) " +
          (unexplained.map(function(i){return i.number;}).join(",") || "all") + " are name-only.");
      }
    }
    if (effectivePlan.closingSentence && items.length) {
      const last = items[items.length - 1];
      const afterLastLine = last.body.split("\n").slice(1).join(" ").trim();
      const lastLineWords = wordCountText((last.body.split("\n")[0] || ""));
      if (wordCountText(afterLastLine) < 4) {
        problems.push("Closing sentence not addressed: add the requested closing sentence as separate text after the last numbered item.");
      }
    }
  }
  if (effectivePlan.playful) {
    if (/\b(?:outside (?:the )?(?:bible|christian)[^.!?]{0,30}scope|stays in the bible[^.!?]{0,30}space|i (?:can'?t|cannot) (?:answer|help with) that|not something i (?:can|will)|beyond my scope)\b/i.test(text)) {
      problems.push("Playful question over-refused: do not refuse a harmless silly question; play along briefly with humour, clarify the Bible does not claim the preference, then tie gently to gratitude/joy.");
    }
    const opening = splitSentences(text).slice(0, 2).join(" ");
    const cues = effectivePlan.playfulCues || [];
    const joinsJoke = cues.some(function (c) { return new RegExp("\\b" + c + "\\b", "i").test(opening); }) ||
      /\b(?:ha|haha|laugh\w*|smile|joke|funny|playful|imagine|picture|keyboard|asdf|crunch|tiny parable)\b/i.test(opening);
    const lectureFirst = /^\s*(?:actually|no,|well,? actually|in reality|the bible (?:teaches|says)|speaking in tongues is|tongues (?:is|are) a)\b/i.test(text);
    if (!joinsJoke || lectureFirst) {
      problems.push("Playful tone not addressed: join the joke in the FIRST sentence, echoing the silly subject with humour, before any clarification. Do not open with a corrective lecture.");
    }
  }
  if (effectivePlan.theologyDepth) {
    const sentences = splitSentences(text);
    (effectivePlan.namedTerms || []).forEach(function (term) {
      const termPattern = new RegExp("\\b" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+") + "\\b", "i");
      const around = sentences.filter(function (sentence) { return termPattern.test(sentence); }).join(" ");
      const depthMarker = /\b(?:means|meaning|refers|image|echo\w*|background|context|presence|tabernacle|tent|dwelling|incarnat\w*|became flesh|glory|fullness|revelation|character|mercy|faithfulness|word of god|reason|order|declaring|growth|holiness|wrath|bearing|access|peace with god|standing|gift|promise|persons?|nature|masks?|modes?|separate|wrongly|mission|submission|obedience|unity|distinction|covenant)\b/i;
      if (around && (wordCountText(around) < 14 || !depthMarker.test(around))) {
        problems.push("Theology depth not addressed: '" + term + "' is only restated, not explained. Give its meaning and background/image/context in this passage, not a one-line synonym.");
      }
    });
    const lastSentence = (sentences[sentences.length - 1] || "").trim();
    const closingWindow = sentences.slice(-2).join(" ");
    if (wordCountText(lastSentence) < 8 ||
        !/\b(?:so|therefore|together|in short|this means|shows|reveals|invites|points us|holds|assures|reminds)\b/i.test(closingWindow)) {
      problems.push("Theology closing not addressed: end with one complete closing sentence synthesising what the passage shows; never end abruptly.");
    }
  }
  if (effectivePlan.theologyPassage) {
    (effectivePlan.namedTerms || []).forEach(function (term) {
      const termPattern = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
      const claim = new RegExp("\\b(?:this passage|the passage|this verse|the verse|it|romans|galatians|ephesians|john|psalms?|matthew|hebrews|corinthians)\\b[^.!?]{0,50}\\b(?:points? to|teaches?|shows?|implies?|means?)\\b[^.!?]{0,40}\\b" + termPattern + "\\b", "i");
      const qualified = new RegExp("\\b(?:not (?:named|taught|in)|does not (?:name|teach|mention)|elsewhere|other passages?|tradition)\\b[^.!?]{0,80}\\b" + termPattern + "\\b|\\b" + termPattern + "\\b[^.!?]{0,80}\\b(?:not (?:named|taught|in)|does not (?:name|teach|mention)|elsewhere|other passages?|tradition)\\b", "i");
      if (claim.test(text) && !qualified.test(text)) {
        problems.push("Passage-support overclaim: do not claim the named passage points to/teaches '" + term + "' unless the passage itself supports it; state plainly if the term comes from elsewhere.");
      }
    });
  }
  if (effectivePlan.griefDepth) {
    if (/\b(?:another angel|everything happens for a reason|god needed (?:him|her|them) more|in a better place now)\b/i.test(text)) {
      problems.push("Grief platitude not addressed: remove banned/generic platitudes; lament honestly without a tidy reason.");
    }
    if (!/\b(?:lament|anger|angry|honest|where|why|weep|wept|tears|psalm|job|no (?:tidy|easy|simple) (?:reason|answer)|does not (?:give|explain))\b/i.test(text)) {
      problems.push("Grief depth not addressed: make room for lament/anger and answer where/why honestly; do not only offer general presence.");
    }
    if (words < 80) {
      problems.push("Grief answer too short/evasive (" + words + " words); give depth, lament and honest where/why, not a brief general comfort.");
    }
    if (effectivePlan.griefWhy) {
      const engagement = [
        /\b(?:lament|anger|angry|honest(?:ly)?)\b/i,
        /\b(?:no (?:tidy|easy|simple) (?:reason|answer|explanation)|does not (?:give|explain)|will not invent|not explain(?:ed)? away|mystery)\b/i,
        /\b(?:cross|crucified|jesus wept|resurrection|death is an enemy|broken world|god (?:is )?near|presence in suffering|psalm|job)\b/i
      ].filter(function (pattern) { return pattern.test(text); }).length;
      if (!/\b(?:why|where)\b/i.test(text) || engagement < 3 || words < 90) {
        problems.push("Grief why question not addressed: engage the why/where question directly with lament, honest admission that Scripture gives no tidy explanation for this death, and cross/presence/resurrection hope held together. 'We do not understand' alone is evasive.");
      }
    }
  }
  if (effectivePlan.playfulScene && effectivePlan.playfulFormatCount) {
    const items = parseNumberedItems(text);
    if (items.length !== effectivePlan.playfulFormatCount) {
      problems.push("Playful exact format not addressed: exactly " + effectivePlan.playfulFormatCount + " numbered " + (effectivePlan.playfulFormatUnit || "messages") + " are required but the reply lists " + items.length + ". Generate the scene itself with exactly that many distinct messages.");
    }
  }
  if (effectivePlan.shameNotGuilt) {
    if (!/\bshame\b/i.test(text) || !/\b(?:not (?:the same as )?guilt|different from guilt|guilt says|shame says|no condemnation)\b/i.test(text)) {
      problems.push("Shame not addressed rightly: distinguish shame from guilt explicitly (guilt = I did wrong; shame = I am wrong/unworthy) and answer shame with being seen/loved in Christ, no condemnation.");
    }
    if (/\b(?:confess (?:your|this) shame|confession (?:for|of) (?:your )?shame|repent of (?:your )?shame|your shame is (?:a )?sin)\b/i.test(text)) {
      problems.push("Shame misframed as guilt/confession: never tell the user to confess or repent of shame itself; shame is healed by love and truth, not confession of being unworthy.");
    }
  }
  if (effectivePlan.timeBoxedMinutes) {
    const blocks = parseNumberedItems(text);
    const hasTimeline = /\bminutes?\s+\d+\s*[-–]\s*\d+\b/i.test(text) || /\b\d+\s*(?:min|minutes?)\b/i.test(text);
    if (!hasTimeline || blocks.length < 3) {
      problems.push("Time-boxed plan not addressed: give a structured timeline of numbered time blocks summing to " + effectivePlan.timeBoxedMinutes + " minutes, realistic for tonight/their task, with a break and stopping point.");
    }
    if (!/["“][^"”]{20,}["”]/.test(text) || !/\b(?:say (?:this|to yourself)|self-talk|tell yourself)\b/i.test(text)) {
      problems.push("Time-boxed plan missing self-talk script: include exact words in quotation marks they can say to themselves when pressure/shame rises.");
    }
  }
  if (effectivePlan.decisionFollowup) {
    if (!/\bcriterion\b|\b(?:more loving|more honest|more reversible|helps you remember|without freezing|peace of conscience)\b/i.test(text)) {
      problems.push("Decision criterion not addressed: state one clear criterion for choosing, not only both options.");
    }
    if (!/\b(?:my (?:gentle )?recommendation|i (?:would|recommend|lean|suggest)|gently recommend|start with|choose .{0,40} first)\b/i.test(text)) {
      problems.push("Decision recommendation not addressed: give a gentle recommendation applying the criterion, with a review point; do not only present both options.");
    }
  }
  if (effectivePlan.wantsList) {
    const phraseRefs = [
      [/cast (?:all )?your (?:anxiety|care)|he cares for you/i, "1 Peter 5:7", /1 Peter 5/],
      [/peace of god[^.!?]{0,60}guard your hearts/i, "Philippians 4:7", /Philippians 4/],
      [/be anxious for nothing|do not be anxious about anything/i, "Philippians 4:6", /Philippians 4/],
      [/lie down in green pastures|still waters/i, "Psalm 23", /Psalm 23/],
      [/neither slumbers? nor sleeps/i, "Psalm 121", /Psalm 121/],
      [/in peace i will lie down|lie down and sleep/i, "Psalm 4:8", /Psalm 4/],
      [/new every morning|great is your faithfulness/i, "Lamentations 3", /Lamentations 3/],
      [/come to me[^.!?]{0,40}weary|i will give you rest/i, "Matthew 11:28", /Matthew 11/],
      [/no condemnation/i, "Romans 8:1", /Romans 8/],
      [/quick to listen[^.!?]{0,40}slow to speak/i, "James 1:19", /James 1/]
    ];
    parseNumberedItems(text).forEach(function (item) {
      phraseRefs.forEach(function (pr) {
        if (pr[0].test(item.body) && !pr[2].test(item.body)) {
          problems.push("List verse blending: item " + item.number + " uses wording from " + pr[1] + " inside an item citing a different reference. Each list item must use only its own cited passage; remove the blended phrase or cite it separately.");
        }
      });
    });
  }
  /* A concrete step needs an action, not just a time word: "He hears
     you today. Rest in His peace" is comfort only, so today/tomorrow/
     this week (and bare "next step", noun "list", "ask God") must not
     count as a step on their own. */
  if (effectivePlan.needsConcreteStep && !effectivePlan.wantsList &&
      !/\b(?:write|call|text|message|email|visit|meet|talk to|speak to|ask (?:your|a|an|the|for|him|her|them|someone)|set aside|sit down|schedule|book|put|read|send|check|note down|jot down|list (?:down|out|every|all|your)|make an? (?:list|plan|call|appointment|budget|note)|take one (?:step|small)|(?:first|next) step is to|start by|begin by)\b/i.test(text)) {
    problems.push("Personal guidance needs a concrete next step for today/this week (specific action), not only comfort or a counter-question.");
  }
  return Array.from(new Set(problems));
}

function buildCorrectionMessages(originalMessages, originalReply, violations, grounding) {
  /* Retain the full original context (system + validated history +
     current request): a correction that drops history cannot fix a
     follow-up answer. */
  const messages = (Array.isArray(originalMessages) ? originalMessages : [])
    .filter(function (item) { return item && ["system", "user", "assistant"].includes(item.role); })
    .map(function (item) { return { role:item.role, content:String(item.content || "") }; });
  const needsSource = grounding && grounding.contextText &&
    (violations || []).some(function (item) { return /quote|reference|authorship|heading|passage|original-language/i.test(item); });
  messages.push({ role:"assistant", content:String(originalReply || "") });
  messages.push({
    role:"user",
    content:[
      "Revise your immediately previous answer so it directly answers my request, in the context of our conversation above, and fixes every problem below.",
      "Address every named person with correct relation ownership (never convert his/their/Name's wife/son/mother into 'your' wife/son/mother), every concern, one complete numbered step per prior concern when asked, list explanation/closing, playful subject joined with humour in the first sentence, grief why/where lament, theology term meaning/background with a complete closing synthesis, and passage-support limit named in the problems; never substitute a generic template. Serious grief/medical/prayer (including follow-ups to serious context): sober tender tone, no playful metaphors or sitcom/comedy images. Every sub-request including what-not-to-do/who-to-contact/what-to-say must be answered. Medical procedure: never suggest food/drink/snack before biopsy/surgery/procedure; follow clinic fasting instructions. Exact step count equals concerns, one consistent timing. Playful scenes: exact requested message/line count with distinct speakers. Shame is not guilt/confession. Time-boxed plans: timeline blocks summing to the duration plus a quoted self-talk script. Decisions: criterion plus gentle recommendation. List items use only their own cited passage, no blended phrases. No empty or blank citation placeholders. Finish the final sentence and any numbered list completely; never repeat a sentence. No dangling numbered items, no unfinished (e.g. examples, no stray citation fragments. Address EVERY named term and named verse, keep the exact relation and timing the user stated, and end a requested prayer with Amen. If a set count is unverified, scope it honestly. Prefer a shorter complete answer over a longer broken one.",
      "Any Scripture words inside quotation marks must match the supplied WEB wording exactly and match the passage they are cited to; otherwise paraphrase without quotation marks.",
      "For Psalm authorship, use the supplied source heading as an attribution; do not invent authorial intent.",
      "Do not add cross-references or Hebrew/Greek/Aramaic claims unless I explicitly requested them.",
      "Never invent or expand a named traditional prayer; distinguish tradition from Bible text.",
      needsSource ? "\nVERIFIED WEB SOURCE:\n" + grounding.contextText : "",
      "\nVALIDATION PROBLEMS:",
      (violations || []).map(function (item) { return "- " + item; }).join("\n"),
      "\nReturn only the corrected answer. No [CARD], PSYCHE or headings; a numbered list only if I asked for one."
    ].filter(Boolean).join("\n")
  });
  return messages;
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
  const meta = { quotaExhausted:true, transient:false, retryable:false,
    reason:decision.reason || "quota_exhausted", localFallback:true, degraded:true };
  if (decision.reason === "guest_quota_exhausted") {
    return Object.assign({ error:"AUTH_REQUIRED", guestLimit:1, signInBenefit:"5 free Ask Deeper questions per day",
      reply:GUEST_AUTH_REQUIRED_REPLY, cardText:"", updatedPsyche:psyche }, meta);
  }
  if (decision.reason === "plus_fair_use_exhausted") {
    return Object.assign({ error:"FAIR_USE_EXHAUSTED", reply:PLUS_FAIR_USE_REPLY, cardText:"", updatedPsyche:psyche }, meta);
  }
  return Object.assign({ error:"PAYWALL_EXHAUSTED", signInBenefit:"Plus raises the Ask Deeper allowance",
    reply:PAYWALL_EXHAUSTED_REPLY, cardText:"", updatedPsyche:psyche }, meta);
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
   per-user Ask Deeper quotas remain in Cloudflare KV. */
const freeStandardDailyBuckets = new Map();
const sharedAnswerCache = new Map();
const providerCircuit = { failures:0, openUntil:0 };
const providerQueue = { active:0, plus:[], free:[] };

/* Daily cloud budget with a reserved Plus share: free traffic can
   never consume the reserved portion of the global pool, so Plus
   capacity survives a free-traffic flood. Plus may use unused free
   capacity up to the global cap. Returns true when exhausted. */
function cloudBudgetLimits(env) {
  const freeLimit = Math.max(0, envInt(env, "FREE_DAILY_CLOUD_LIMIT", 200, 0, 100000));
  const plusLimit = Math.max(0, envInt(env, "PLUS_DAILY_CLOUD_LIMIT", 400, 0, 100000));
  const globalLimit = Math.max(0, envInt(env, "GLOBAL_DAILY_CLOUD_LIMIT", 0, 0, 100000));
  let plusReserve = envInt(env, "PLUS_RESERVED_DAILY_CLOUD_LIMIT", -1, -1, 100000);
  if (plusReserve < 0) {
    plusReserve = globalLimit > 0 ? Math.min(plusLimit, Math.ceil(globalLimit / 2)) : 0;
  }
  if (globalLimit > 0) plusReserve = Math.min(plusReserve, globalLimit);
  const freeCap = globalLimit > 0
    ? Math.min(freeLimit, Math.max(0, globalLimit - plusReserve))
    : freeLimit;
  const plusCap = globalLimit > 0 ? Math.min(plusLimit, globalLimit) : plusLimit;
  return { freeLimit:freeLimit, plusLimit:plusLimit, globalLimit:globalLimit,
           plusReserve:plusReserve, freeCap:freeCap, plusCap:plusCap };
}
function reserveCloudDailyBudget(env, tier) {
  const isPlus = tier === "subscribed" || tier === "pass" || tier === "plus";
  const limits = cloudBudgetLimits(env);
  const day = new Date().toISOString().slice(0, 10);
  const poolKey = day + ":" + (isPlus ? "plus" : "free");
  const poolCount = globalDailyBuckets.get(poolKey) || 0;
  const globalCount = globalDailyBuckets.get(day + ":all") || 0;
  if (poolCount >= (isPlus ? limits.plusCap : limits.freeCap)) return true;
  if (limits.globalLimit > 0 && globalCount >= limits.globalLimit) return true;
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
  if (!plan || !["knowledge_question", "named_traditional_prayer", "scripture_request", "conversation"].includes(plan.intent)) return "";
  if (plan.intent === "conversation" && !plan.playful) return "";
  if (Array.isArray(payload && payload.history) && payload.history.length) return "";
  const name = sanitizeMetadata(payload && payload.userName, 30, "beloved");
  if (name && name.toLowerCase() !== "beloved") return "";
  if (message.length > 300) return "";
  if (/\b(?:my|i|me|we|our|husband|wife|mother|father|son|daughter|job|rent|debt|hospital)\b/i.test(message) &&
      plan.intent !== "named_traditional_prayer") return "";
  if (/[\w.+-]+@[\w-]+\.[\w.]+|\b\d{7,}\b/.test(message)) return "";
  const normalized = message.toLowerCase().replace(/[^a-z0-9\s'-]/g, " ").replace(/\s+/g, " ").trim();
  return "v6:" + mode + ":" + plan.intent + ":" + normalized;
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
  /* Keep one concurrency slot for Plus when the pool is big enough
     that free traffic is not starved entirely. */
  const freeSlotCap = maxConcurrent >= 3 ? maxConcurrent - 1 : maxConcurrent;
  if (providerQueue.active < (priority === "plus" ? maxConcurrent : freeSlotCap)) {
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
  audioRateBuckets.clear();
}

async function handleChat(request, env) {
  if (Number(request.headers.get("Content-Length") || 0) > 65536) {
    return jsonResponse(request, env, { detail:"Request too large." }, 413);
  }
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
  const plan = planResponse(message, mode, sanitizeHistory(payload && payload.history, message));
  const fallbackPsyche = sanitizeMetadata(payload && payload.userPsyche, 80, "A soul seeking peace");
  const degraded = function (reply, opts) {
    const o = opts || {};
    return jsonResponse(request, env, {
      error:"SERVICE_DEGRADED",
      degraded:true,
      localFallback:true,
      reason:o.reason || "transient_unavailable",
      transient:o.transient !== false,
      retryable:o.retryable !== false,
      quotaExhausted:Boolean(o.quotaExhausted),
      guestLimit:o.guestLimit || undefined,
      signInBenefit:o.signInBenefit || undefined,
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
      reason:"rate_limited", transient:true, retryable:true, quotaExhausted:false,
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
    return degraded("Cloud chat is busy right now, so 1into1 is continuing locally on this device.", {reason:"queue_busy", transient:true, retryable:true});
  }
  if (!isDeep && !isPlus && freeStandardTasteLimited(request, env)) {
    releaseProviderSlot();
    return degraded("Today's free cloud taste is used. Sign in for 5 free Ask Deeper questions per day. Local chat, prayer, Bible, journeys, and Lay It Down remain unlimited on this device.", {reason:"free_taste_exhausted", transient:false, retryable:false, quotaExhausted:true, signInBenefit:"5 free Ask Deeper questions per day"});
  }
  if (reserveCloudDailyBudget(env, tier)) {
    releaseProviderSlot();
    return degraded(isPlus
      ? "Ask Deeper is at today's cloud capacity. Local prayer, Bible, journeys, journal, and Lay It Down remain available."
      : "Today's free cloud capacity is used. Sign in for 5 free Ask Deeper questions per day. Local chat, prayer, Bible, journeys, and Lay It Down remain unlimited on this device.",
      {reason:"daily_capacity_exhausted", transient:false, retryable:false, quotaExhausted:true, signInBenefit:isPlus ? undefined : "5 free Ask Deeper questions per day"});
  }

  try {
    const chatStartedAt = Date.now();
    const scriptureGrounding = await buildWebGrounding(message, undefined, plan, env);
    const built = buildMessages(
      Object.assign({}, payload, { message:message, mode:mode }),
      scriptureGrounding
    );
    let rawReply;
    let providerUsed = "";
    let finishReason = "";
    const providerContext = {
      priority:isPlus ? "plus" : "free",
      nonPrivate:Boolean(cacheKey),
      maxTokens:plan.tokenBudget || 0
    };
    try {
      const completion = await completeWithProviderPool(
        built.messages, env, isDeep ? "deep" : "standard", providerContext);
      rawReply = completion.content;
      providerUsed = completion.provider;
      finishReason = completion.finishReason || "";
      recordProviderResult(true, env);
    } catch (error) {
      recordProviderResult(false, env);
      console.error((isDeep ? "Ask Deeper" : "Standard conversation") + " provider failed:",
        error && error.message ? error.message : error);
      return degraded(isDeep ? DEGRADED_REPLY
        : "The cloud service is temporarily unavailable. Local chat, prayer, Bible, journeys, journal, and Lay It Down still work on this device.");
    }

    /* Deterministic repair first; a second provider call happens
       only for problems repair cannot fix. Citations are verified
       against the WEB source: invalid ones go to correction,
       unverified ones (source unreachable) are stripped at the end
       rather than presented as checked. */
    const groundedLabels = new Set(
      scriptureGrounding && Array.isArray(scriptureGrounding.passages)
        ? scriptureGrounding.passages.map(function (item) { return item.referenceLabel; })
        : scriptureGrounding && scriptureGrounding.referenceLabel
        ? [scriptureGrounding.referenceLabel] : []
    );
    const seriousPattern = /incomplete|empty|fragment|dangling|unbalanced|stray|repeated|exactly \d+|sequence is broken|not addressed|relation (?:mismatch|ownership)|timing mismatch|does not name|must end with amen|does not address|concrete next step|step for each|does not exist|impossible chapter|not verified|unverified, so|too short|over-refused|playful tone|theology (?:depth|closing)|grief why|misquoted|quoted wording|overclaim|platitude|serious tone|broken citation|timing consistency|sub-request|medical safety|playful exact format|shame|time-boxed|decision (?:criterion|recommendation)|blank verse citation|list verse blending/i;
    const seriousCount = function (list) { return (list || []).filter(function (r) { return seriousPattern.test(r); }).length; };
    const assess = async function (text, reason) {
      const verification = await verifyReferences(text, undefined, env);
      const problems = findGroundingViolations(text, message, scriptureGrounding)
        .concat(validateReplyQuality(message, text, plan, scriptureGrounding, reason))
        .concat(verification.invalid.map(function (ref) {
          return "Citation " + ref + " does not exist in the verified WEB source. Remove or correct it; never invent a reference.";
        }));
      return {
        problems:Array.from(new Set(problems)),
        invalid:verification.invalid,
        unverified:verification.unverified.filter(function (ref) { return !groundedLabels.has(ref); })
      };
    };
    const repairAll = function (text) {
      return repairReplyQuality(
        repairRemainingGroundingIssues(stripModelMetadata(text), scriptureGrounding),
        plan,
        scriptureGrounding
      );
    };
    rawReply = repairAll(rawReply);
    let assessment = await assess(rawReply, finishReason);
    let validationProblems = assessment.problems;

    const minorOnly = validationProblems.length > 0 && seriousCount(validationProblems) === 0;
    if (validationProblems.length && !minorOnly) {
      const deadlineMs = envInt(env, "CHAT_CORRECTION_DEADLINE_MS", 30000, 5000, 90000);
      /* The correction is a second scarce-pool spend: it reserves
         budget like any other call and respects the chat deadline. */
      if (Date.now() - chatStartedAt < deadlineMs && !reserveCloudDailyBudget(env, tier)) {
        try {
          const correctedCompletion = await completeWithProviderPool(
            buildCorrectionMessages(built.messages, rawReply, validationProblems, scriptureGrounding),
            env,
            isDeep ? "deep" : "standard",
            Object.assign({}, providerContext, { maxTokens:Math.min(2600, (providerContext.maxTokens || 1200) + 500) })
          );
          const originalFinishReason = finishReason;
          providerUsed = correctedCompletion.provider;
          finishReason = correctedCompletion.finishReason || "";
          recordProviderResult(true, env);
          const corrected = repairAll(correctedCompletion.content);
          const correctedAssessment = await assess(corrected, finishReason);
          if (correctedAssessment.problems.length < validationProblems.length || seriousCount(correctedAssessment.problems) < seriousCount(validationProblems)) {
            rawReply = corrected;
            assessment = correctedAssessment;
            validationProblems = correctedAssessment.problems;
          } else {
            finishReason = originalFinishReason;
          }
        } catch (error) {
          recordProviderResult(false, env);
          console.warn((isDeep ? "Ask Deeper" : "Standard conversation") + " correction pass failed:",
            error && error.message ? error.message : error);
        }
      }
    }

    const cleaned = cleanCloudReply(
      rawReply, built.psyche,
      assessment.invalid.concat(assessment.unverified), plan
    );
    /* Final hard guard: a truncated, incomplete-list, repeated or
       near-empty answer is never served, cached or charged for;
       the local engine answers instead. */
    const hardFailures = incompleteReasons(cleaned.reply, plan, finishReason)
      .filter(function (reason) { return !/no ending punctuation/.test(reason); })
      .concat(validationProblems.filter(function (reason) { return seriousPattern.test(reason); }));
    if (wordCountText(cleaned.reply) < 20) hardFailures.push("Answer is too short to be complete.");
    if (hardFailures.length) {
      console.warn("Cloud reply failed final completeness guard:", hardFailures.join(" | "));
      return degraded(isDeep ? DEGRADED_REPLY
        : "The cloud service is temporarily unavailable. Local chat, prayer, Bible, journeys, journal, and Lay It Down still work on this device.");
    }

    if (isDeep) {
      try {
        await consumeEntitlement(user, decision, env);
      } catch (error) {
        console.error("Quota consumption failed:", error && error.message ? error.message : error);
        return degraded();
      }
    }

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
    if (!seriousCount(validationProblems)) setSharedCachedAnswer(cacheKey, {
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
    tier:decision.tier,
    plusStatus:decision.plusStatus || "",
    plusPeriodEnd:decision.plusPeriodEnd || ""
  };
}

async function verifyLemonSignature(rawBody, signatureHexInput, secret) {
  const signatureHex = String(signatureHexInput || "").trim().toLowerCase();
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

/* Pure Lemon lifecycle transition. Returns {action, fields} where
   action is "apply" | "ignore" with a reason. Handles cancellation
   (access to period end), refund (immediate revoke), payment failure
   (grace to period end, minimum grace days), pause/expiry, updates,
   duplicate delivery (fingerprint) and out-of-order delivery
   (event timestamp + subscription identity). */
function applyLemonEvent(current, event, env, nowDate) {
  const doc = current || {};
  const now = nowDate instanceof Date ? nowDate : new Date();
  const nowIso = now.toISOString();
  const name = String(event.eventName || "");
  const attrs = event.attrs || {};
  const status = String(attrs.status || "").toLowerCase();
  const subscriptionId = String(event.subscriptionId || "");
  const periodEnd = String(attrs.ends_at || attrs.renews_at || "");
  const graceDays = envInt(env || {}, "LEMON_PAYMENT_GRACE_DAYS", 3, 0, 30);

  const fingerprint = [name, event.dataId || "", subscriptionId,
    attrs.updated_at || attrs.created_at || "", status,
    attrs.renews_at || "", attrs.ends_at || ""].join("|");
  const seen = Array.isArray(doc.lemonEventFingerprints) ? doc.lemonEventFingerprints : [];
  if (seen.includes(fingerprint)) return { action:"ignore", reason:"duplicate" };

  const eventTime = Date.parse(attrs.updated_at || attrs.created_at || "");
  const lastEventTime = Date.parse(doc.lemonLastEventAt || "");
  const sameSubscription = !doc.lemonSubscriptionId || !subscriptionId ||
    String(doc.lemonSubscriptionId) === subscriptionId;
  if (Number.isFinite(eventTime) && Number.isFinite(lastEventTime) &&
      eventTime < lastEventTime && sameSubscription) {
    return { action:"ignore", reason:"stale" };
  }
  const inactiveForOtherSubscription = !sameSubscription &&
    /cancelled|expired|paused|payment_failed|refunded/.test(name);
  if (inactiveForOtherSubscription) return { action:"ignore", reason:"other_subscription" };

  const base = {
    lemonSubscriptionId:subscriptionId || doc.lemonSubscriptionId || "",
    lemonLastEvent:name,
    lemonLastEventAt:Number.isFinite(eventTime) ? new Date(eventTime).toISOString() : nowIso,
    lemonEventFingerprints:seen.concat(fingerprint).slice(-20),
    lastPlanUpdate:nowIso
  };
  const apply = function (fields) {
    return { action:"apply", fields:Object.assign({}, base, fields) };
  };
  const activate = function (plusStatus) {
    return apply({
      isSubscribed:true,
      plusStatus:plusStatus || (status === "on_trial" ? "on_trial" : "active"),
      plusPeriodEnd:periodEnd || doc.plusPeriodEnd || "",
      plusGraceUntil:"",
      plusCancelAtPeriodEnd:false,
      plusRevokedAt:""
    });
  };
  const revoke = function (plusStatus) {
    return apply({
      isSubscribed:false,
      plusStatus:plusStatus,
      plusPeriodEnd:"",
      plusGraceUntil:"",
      plusCancelAtPeriodEnd:false,
      passExpiresAt:null,
      plusRevokedAt:nowIso
    });
  };
  const cancelToPeriodEnd = function () {
    /* Paid access continues to ends_at; without any period end on
       record, cap the tail so a missing field cannot grant forever. */
    const end = periodEnd || doc.plusPeriodEnd ||
      new Date(now.getTime() + 31 * 86400000).toISOString();
    return apply({
      isSubscribed:true,
      plusStatus:"cancelled",
      plusPeriodEnd:end,
      plusCancelAtPeriodEnd:true
    });
  };
  const paymentFailed = function () {
    const endMs = Date.parse(periodEnd || doc.plusPeriodEnd || "");
    const failedMs = Number.isFinite(eventTime) ? eventTime : now.getTime();
    const graceMs = Math.max(
      Number.isFinite(endMs) ? endMs : 0,
      failedMs + graceDays * 86400000
    );
    return apply({
      isSubscribed:true,
      plusStatus:"past_due",
      plusPeriodEnd:periodEnd || doc.plusPeriodEnd || "",
      plusGraceUntil:new Date(graceMs).toISOString()
    });
  };

  switch (name) {
    case "subscription_created":
    case "subscription_resumed":
    case "subscription_unpaused":
    case "subscription_payment_success":
      return activate();
    case "subscription_cancelled":
      return cancelToPeriodEnd();
    case "subscription_expired":
      return revoke("expired");
    case "subscription_paused":
      return apply({
        isSubscribed:false, plusStatus:"paused",
        plusPeriodEnd:periodEnd || doc.plusPeriodEnd || "",
        plusResumesAt:String(attrs.resumes_at || "")
      });
    case "subscription_payment_failed":
      return paymentFailed();
    case "subscription_payment_refunded":
    case "order_refunded":
      return revoke("refunded");
    case "subscription_updated": {
      if (attrs.cancelled === true || status === "cancelled" || status === "canceled") {
        return cancelToPeriodEnd();
      }
      if (status === "active" || status === "on_trial") return activate(status);
      if (status === "past_due" || status === "unpaid") return paymentFailed();
      if (status === "paused") {
        return apply({ isSubscribed:false, plusStatus:"paused",
          plusPeriodEnd:periodEnd || doc.plusPeriodEnd || "",
          plusResumesAt:String(attrs.resumes_at || "") });
      }
      if (status === "expired") return revoke("expired");
      return { action:"ignore", reason:"unknown_status" };
    }
    case "order_created":
      return { action:"ignore", reason:"order_only" };
    default:
      return { action:"ignore", reason:"unknown_event" };
  }
}

async function handleLemonWebhook(request, env) {
  const rawBody = await request.text();
  if (rawBody.length > 65536) {
    return jsonResponse(request, env, { detail:"Payload too large." }, 413);
  }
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
  const attrs = payload && payload.data && payload.data.attributes ? payload.data.attributes : {};
  const dataId = String(payload && payload.data && payload.data.id || "");

  if (attrs.test_mode && String(env.LEMON_ALLOW_TEST_WEBHOOK || "") !== "true") {
    return jsonResponse(request, env, { status:"ignored", event:eventName, reason:"test_mode" });
  }
  /* Store and variant are required, not optional: an event that
     cannot prove it belongs to this store's Plus variants never
     grants or revokes. Missing operator config fails closed with
     503 so Lemon retries after configuration is fixed. */
  const allowedVariants = String(env.LEMON_PLUS_VARIANT_IDS || "")
    .split(",").map(function (v) { return v.trim(); }).filter(Boolean);
  if (!env.LEMON_STORE_ID || !allowedVariants.length || !env.ENTITLEMENTS) {
    return jsonResponse(request, env, { detail:"Webhook not configured." }, 503);
  }
  const variantId = String(attrs.variant_id ||
    (attrs.first_order_item && attrs.first_order_item.variant_id) || "");
  if (!variantId || !allowedVariants.includes(variantId)) {
    return jsonResponse(request, env, { status:"ignored", event:eventName, reason:"variant" });
  }
  if (!attrs.store_id || String(attrs.store_id) !== String(env.LEMON_STORE_ID)) {
    return jsonResponse(request, env, { status:"ignored", event:eventName, reason:"store" });
  }

  const isOrderEvent = eventName.startsWith("order_");
  const subscriptionId = isOrderEvent ? "" : dataId;
  let userId = String(customData.user_id || "");
  if (!userId && subscriptionId) {
    userId = String(await env.ENTITLEMENTS.get("lemon-sub:" + subscriptionId) || "");
  }
  if (!userId && isOrderEvent && dataId) {
    userId = String(await env.ENTITLEMENTS.get("lemon-order:" + dataId) || "");
  }
  if (!userId || !/^[A-Za-z0-9_-]{1,128}$/.test(userId)) {
    return jsonResponse(request, env, { status:"ignored", event:eventName, reason:"unknown_user" });
  }
  /* Remember subscription/order -> user so renewal, cancellation and
     refund events resolve even without custom_data. */
  if (subscriptionId) {
    await env.ENTITLEMENTS.put("lemon-sub:" + subscriptionId, userId);
  }
  if (isOrderEvent && dataId) {
    await env.ENTITLEMENTS.put("lemon-order:" + dataId, userId);
  }
  if (eventName === "order_created") {
    return jsonResponse(request, env, { status:"ignored", event:eventName, reason:"order_only" });
  }

  const current = (await readEntitlementDoc(env, userId)) || {};
  const result = applyLemonEvent(current, {
    eventName:eventName, attrs:attrs, dataId:dataId, subscriptionId:subscriptionId
  }, env, new Date());
  if (result.action !== "apply") {
    return jsonResponse(request, env, { status:"ignored", event:eventName, reason:result.reason });
  }
  await saveEntitlement(env, userId, result.fields);
  return jsonResponse(request, env, { status:"success", event:eventName });
}

/* ---- Voice endpoints ---------------------------------------------
   Natural voice is the Google Translate TTS proxy (the live voice);
   text is chunked under the upstream limit and MP3 parts joined.
   Mic transcription stays on Groq Whisper. Both endpoints are
   abuse-prone, so: allowlisted Origin required (never "*"), per-IP
   minute + daily caps, global daily cap, size caps and timeouts.
   Counters are per-isolate load shedding, like the chat guardrails. */
const audioRateBuckets = new Map();
function audioRateLimited(kind, request, env) {
  const prefix = kind.toUpperCase();
  const minuteLimit = envInt(env, prefix + "_RATE_LIMIT_PER_MINUTE", kind === "tts" ? 60 : 6, 1, 10000);
  const dailyPerIp = envInt(env, prefix + "_DAILY_LIMIT_PER_IP", kind === "tts" ? 300 : 60, 1, 100000);
  const dailyGlobal = envInt(env, prefix + "_DAILY_GLOBAL_LIMIT", kind === "tts" ? 5000 : 500, 1, 1000000);
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const ip = requestIp(request);
  const minuteKey = kind + ":m:" + ip;
  const dailyKey = kind + ":d:" + day + ":" + ip;
  const globalKey = kind + ":g:" + day;
  const minute = (audioRateBuckets.get(minuteKey) || []).filter(function (at) { return at > now - 60000; });
  if (minute.length >= minuteLimit) return true;
  if ((audioRateBuckets.get(dailyKey) || 0) >= dailyPerIp) return true;
  if ((audioRateBuckets.get(globalKey) || 0) >= dailyGlobal) return true;
  minute.push(now);
  if (audioRateBuckets.size > 5000) audioRateBuckets.clear();
  audioRateBuckets.set(minuteKey, minute);
  audioRateBuckets.set(dailyKey, (audioRateBuckets.get(dailyKey) || 0) + 1);
  audioRateBuckets.set(globalKey, (audioRateBuckets.get(globalKey) || 0) + 1);
  return false;
}
function audioOriginAllowed(request, env) {
  const origin = request.headers.get("Origin") || "";
  return Boolean(origin) && allowedOrigins(env).has(origin);
}
function chunkTtsText(text, maxChars) {
  const limit = maxChars || 180;
  const parts = String(text || "").match(/[^.!?]+[.!?]+\s*|[^.!?]+$/g) || [];
  const chunks = [];
  let current = "";
  const pushLong = function (value) {
    let rest = value.trim();
    while (rest.length > limit) {
      let cut = rest.lastIndexOf(" ", limit);
      if (cut < 40) cut = limit;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
  };
  parts.forEach(function (part) {
    const piece = part.trim();
    if (!piece) return;
    if ((current + " " + piece).trim().length <= limit) {
      current = (current + " " + piece).trim();
    } else {
      if (current) chunks.push(current);
      current = "";
      if (piece.length > limit) pushLong(piece);
      else current = piece;
    }
  });
  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}
async function handleTts(request, env, fetchImpl) {
  if (!audioOriginAllowed(request, env)) {
    return jsonResponse(request, env, { detail:"Origin not allowed." }, 403);
  }
  if (audioRateLimited("tts", request, env)) {
    return jsonResponse(request, env, { detail:"Voice rate limit reached. Please pause and try again." }, 429);
  }
  let body;
  try { body = await request.json(); } catch (_) { body = {}; }
  const maxChars = envInt(env, "TTS_MAX_CHARS", 900, 50, 5000);
  const text = sanitizeInput(body && body.text, maxChars + 1);
  if (!text) return jsonResponse(request, env, { detail:"Voice unavailable" }, 503);
  if (text.length > maxChars) {
    return jsonResponse(request, env, { detail:"Text too long for voice." }, 413);
  }
  const lang = /^[a-z]{2}(?:-[A-Z]{2})?$/.test(String(body && body.lang || ""))
    ? String(body.lang) : "en";
  const chunks = chunkTtsText(text, 180);
  const audioParts = [];
  let totalBytes = 0;
  for (const chunk of chunks) {
    const url = "https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=" +
      encodeURIComponent(lang) + "&q=" + encodeURIComponent(chunk);
    let response;
    try {
      response = await fetchWithTimeout(url, {
        headers:{ "User-Agent":"Mozilla/5.0", "Accept":"audio/mpeg" }
      }, envInt(env, "TTS_TIMEOUT_MS", 8000, 1000, 30000), fetchImpl);
    } catch (_) {
      return jsonResponse(request, env, { detail:"Voice unavailable" }, 503);
    }
    if (!response || !response.ok) {
      return jsonResponse(request, env, { detail:"Voice unavailable" }, 503);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length) return jsonResponse(request, env, { detail:"Voice unavailable" }, 503);
    totalBytes += bytes.length;
    if (totalBytes > 4 * 1024 * 1024) {
      return jsonResponse(request, env, { detail:"Voice response too large." }, 502);
    }
    audioParts.push(bytes);
  }
  const audio = new Uint8Array(totalBytes);
  let offset = 0;
  audioParts.forEach(function (part) { audio.set(part, offset); offset += part.length; });
  const headers = corsHeaders(request, env);
  headers.set("Content-Type", "audio/mpeg");
  headers.set("Cache-Control", "no-store");
  return new Response(audio, { status:200, headers:headers });
}
const TRANSCRIBE_AUDIO_TYPES = /^(?:audio\/(?:webm|mp4|mpeg|mp3|wav|x-wav|ogg|m4a|x-m4a|aac|flac)|video\/mp4)(?:;.*)?$/i;
async function handleTranscribe(request, env, fetchImpl) {
  if (!audioOriginAllowed(request, env)) {
    return jsonResponse(request, env, { detail:"Origin not allowed." }, 403);
  }
  if (audioRateLimited("transcribe", request, env)) {
    return jsonResponse(request, env, { detail:"Mic rate limit reached. Please pause and try again." }, 429);
  }
  if (!env.GROQ_API_KEY) {
    return jsonResponse(request, env, { detail:"Transcription unavailable" }, 503);
  }
  const maxBytes = envInt(env, "TRANSCRIBE_MAX_BYTES", 2097152, 1024, 26214400);
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > maxBytes + 65536) {
    return jsonResponse(request, env, { detail:"Recording too large. Please keep it short." }, 413);
  }
  let form;
  try { form = await request.formData(); } catch (_) {
    return jsonResponse(request, env, { detail:"Transcription unavailable" }, 400);
  }
  const file = form.get("file");
  if (!file || typeof file.size !== "number") {
    return jsonResponse(request, env, { detail:"Transcription unavailable" }, 400);
  }
  /* Size cap is the duration proxy (browser Opus/MP4 voice is
     low-bitrate); the returned duration is also checked below. */
  if (file.size > maxBytes) {
    return jsonResponse(request, env, { detail:"Recording too large. Please keep it short." }, 413);
  }
  if (file.type && !TRANSCRIBE_AUDIO_TYPES.test(file.type)) {
    return jsonResponse(request, env, { detail:"Unsupported audio type." }, 415);
  }
  const out = new FormData();
  out.append("file", file, file.name || "voice.webm");
  out.append("model", "whisper-large-v3-turbo");
  out.append("response_format", "verbose_json");
  let response;
  try {
    response = await fetchWithTimeout(
      "https://api.groq.com/openai/v1/audio/transcriptions",
      { method:"POST", headers:{ Authorization:"Bearer " + env.GROQ_API_KEY }, body:out },
      envInt(env, "TRANSCRIBE_TIMEOUT_MS", 30000, 3000, 90000),
      fetchImpl
    );
  } catch (_) {
    return jsonResponse(request, env, { detail:"Transcription unavailable" }, 503);
  }
  const data = await response.json().catch(function () { return {}; });
  if (!response.ok) {
    return jsonResponse(request, env, { detail:"Transcription unavailable" }, 503);
  }
  const maxSeconds = envInt(env, "TRANSCRIBE_MAX_SECONDS", 180, 10, 1800);
  if (Number(data.duration) > maxSeconds) {
    return jsonResponse(request, env, { detail:"Recording too long. Please keep it under " + maxSeconds + " seconds." }, 413);
  }
  return jsonResponse(request, env, { text:String(data.text || "").slice(0, 2000) }, 200);
}

function health(env) {
  return {
    status:"active",
    service:"1into1 with Jesus Cloudflare API",
    version:"5.1.0",
    cloud_provider:"scarce-provider-pool",
    cloud_configured:providerPoolSummary(env).some(function (item) { return item.configured; }),
    providers:providerPoolSummary(env),
    db_connected:Boolean(env.ENTITLEMENTS), db_verified:Boolean(env.ENTITLEMENTS), entitlement_store:"cloudflare-kv"
  };
}

function readiness(env) {
  const checks = {
    database:Boolean(env.ENTITLEMENTS),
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
  extractPeople:extractPeople,
  peopleInstruction:peopleInstruction,
  extractConcerns:extractConcerns,
  extractClauseConcerns:extractClauseConcerns,
  quoteNearReference:quoteNearReference,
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
  denialPayload:denialPayload,
  verifyLemonSignature:verifyLemonSignature,
  verifyConfiguredLemonSignature:verifyConfiguredLemonSignature,
  resolveEntitlement:resolveEntitlement,
  sanitizeHistory:sanitizeHistory,
  dedupeRepeatedSentences:dedupeRepeatedSentences,
  hasRepeatedSentence:hasRepeatedSentence,
  parseNumberedItems:parseNumberedItems,
  incompleteReasons:incompleteReasons,
  isTruncationFinishReason:isTruncationFinishReason,
  verifyReferences:verifyReferences,
  invalidChapterReferences:invalidChapterReferences,
  cloudBudgetLimits:cloudBudgetLimits,
  plusAccess:plusAccess,
  applyLemonEvent:applyLemonEvent,
  handleLemonWebhook:handleLemonWebhook,
  saveEntitlement:saveEntitlement,
  readEntitlementDoc:readEntitlementDoc,
  chunkTtsText:chunkTtsText,
  audioRateLimited:audioRateLimited,
  handleTts:handleTts,
  handleTranscribe:handleTranscribe,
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
        return await handleTts(request, env);
      }
      if (request.method === "POST" && path === "/transcribe") {
        return await handleTranscribe(request, env);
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
