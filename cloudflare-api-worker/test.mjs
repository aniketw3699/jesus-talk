import assert from "node:assert/strict";
import worker, { __test } from "./src/worker.mjs";

assert.equal(__test.sanitizeInput("  hello\u0000 world  ", 20), "hello world");
assert.equal(__test.sanitizeMetadata("<script>Ani</script>", 30, "x"), "scriptAniscript");
assert.equal(__test.selectedMode("STUDY"), "study");
assert.equal(__test.selectedMode("conversation"), "conversation");
assert.equal(__test.selectedMode("unknown"), "comfort");

const built = __test.buildMessages({
  message: "Explain John 3:16",
  mode: "study",
  userName: "Aniket",
  userPsyche: "curious",
  userIntentions: "Bible study",
  history: [{ role: "user", content: "Earlier question" }]
});
assert.equal(built.mode, "study");
assert.equal(built.messages.at(-1).content, "Explain John 3:16");
assert.match(built.messages[0].content, /NOT Jesus Christ/);
assert.match(built.messages[0].content, /World English Bible \(WEB\)/);
assert.match(built.messages[0].content, /Original-language claims only if explicitly asked/);

const conversational = __test.buildMessages({
  message: "Who is Mother Mary?",
  mode: "conversation",
  userName: "beloved",
  userPsyche: "curious",
  userIntentions: "faith"
});
assert.equal(conversational.mode, "conversation");
assert.match(conversational.messages[0].content, /BIBLE-ONLY RADIUS/);
assert.match(conversational.messages[0].content, /LENGTH BY QUESTION/i);

assert.deepEqual(
  __test.modelCandidates({ AI_MODELS:"openai/gpt-oss-20b,openai/gpt-oss-120b" }, "standard"),
  ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]
);
assert.equal(
  __test.modelCandidates({ AI_MODELS:"openai/gpt-oss-20b,openai/gpt-oss-120b" }, "deep")[0],
  "openai/gpt-oss-120b"
);

const psalm23Rows = [
  { type:"header", value:"A Psalm by David." },
  { chapterNumber:23, verseNumber:1, value:"Yahweh is my shepherd: I shall lack nothing. " },
  { chapterNumber:23, verseNumber:2, value:"He makes me lie down in green pastures. " },
  { chapterNumber:23, verseNumber:3, value:"He restores my soul. " },
  { chapterNumber:23, verseNumber:4, value:"Even though I walk through the valley of the shadow of death, I will fear no evil. " },
  { chapterNumber:23, verseNumber:5, value:"You prepare a table before me in the presence of my enemies. " },
  { chapterNumber:23, verseNumber:6, value:"Surely goodness and loving kindness shall follow me all the days of my life. " }
];

const psalmRef = __test.extractBibleReferences("What does Psalm 23:1 mean in its biblical context?")[0];
assert.equal(psalmRef.book, "psalm");
assert.equal(psalmRef.chapter, 23);
assert.equal(psalmRef.startVerse, 1);
assert.equal(__test.referenceExistsInRows(psalmRef, psalm23Rows), true);

const impossiblePsalmRef = __test.extractBibleReferences("Psalm 23:9-10")[0];
assert.equal(__test.referenceExistsInRows(impossiblePsalmRef, psalm23Rows), false);

const psalmGrounding = __test.groundingFromRows(psalmRef, psalm23Rows);
assert.equal(psalmGrounding.maxVerse, 6);
assert.equal(psalmGrounding.sourceHeader, "A Psalm by David.");
assert.equal(psalmGrounding.targetVerseText, "Yahweh is my shepherd: I shall lack nothing.");
assert.match(psalmGrounding.contextText, /World English Bible \(WEB\)/);
assert.match(psalmGrounding.contextText, /verified chapter has verses 1-6/);
assert.match(psalmGrounding.contextText, /Source heading: A Psalm by David\./);
assert.match(psalmGrounding.contextText, /1\. Yahweh is my shepherd: I shall lack nothing\./);

const badPsalmDraft = [
  "Psalm 23 is a Davidic psalm, and David chose this picture because he had been a shepherd.",
  "Verse 1 says, “The Lord is my shepherd; I shall not want.”",
  "Psalm 23 culminates in God’s presence in v. 9-10.",
  "The Hebrew word yeh means to lack.",
  "The shepherd image also appears in Isaiah 53:5."
].join("\n");
const psalmViolations = __test.findGroundingViolations(
  badPsalmDraft,
  "What does Psalm 23:1 mean in its biblical context?",
  psalmGrounding
);
assert.ok(psalmViolations.some((item) => /Impossible shorthand verse reference/.test(item)));
assert.ok(psalmViolations.some((item) => /Unrequested original-language claim/.test(item)));
assert.ok(psalmViolations.some((item) => /Unrequested cross-reference: Isaiah 53:5/.test(item)));
assert.ok(psalmViolations.some((item) => /Quoted wording does not match the verified WEB source exactly/.test(item)));
assert.ok(psalmViolations.some((item) => /Authorship\/authorial-intent overclaim/.test(item)));
assert.equal(
  __test.quoteMatchesGrounding("Yahweh is my shepherd: I shall lack nothing.", psalmGrounding),
  true
);
assert.equal(
  __test.quoteMatchesGrounding("The Lord is my shepherd; I shall not want.", psalmGrounding),
  false
);
assert.equal(__test.hasAuthorshipOverclaim("Traditionally attributed to David, Psalm 23 presents God as shepherd.", psalmGrounding), false);
assert.equal(__test.hasAuthorshipOverclaim("David chose this picture because he had been a shepherd.", psalmGrounding), true);

const repairedPsalm = __test.repairRemainingGroundingIssues(
  "Psalm 23 is a Davidic psalm. Verse 1 says, “The Lord is my shepherd; I shall not want.”",
  psalmGrounding
);
assert.match(repairedPsalm, /The WEB heading for this psalm reads, “A Psalm by David\.”/);
assert.match(repairedPsalm, /“Yahweh is my shepherd: I shall lack nothing\.”/);
assert.doesNotMatch(repairedPsalm, /I shall not want/);
assert.doesNotMatch(repairedPsalm, /Davidic psalm/);

const crossRefAllowed = __test.findGroundingViolations(
  "Compare Psalm 23:1 with Isaiah 40:11.",
  "What cross-references help explain Psalm 23:1?",
  psalmGrounding
);
assert.equal(crossRefAllowed.some((item) => /Unrequested cross-reference/.test(item)), false);

const mockWebFetch = async () => ({ ok:true, json:async () => psalm23Rows });
assert.deepEqual(
  await __test.invalidWebReferences("Psalm 23:1 is valid; Psalm 23:9-10 is not.", mockWebFetch),
  ["Psalm 23:9-10"]
);

const correctedMessages = __test.buildCorrectionMessages(
  built.messages,
  badPsalmDraft,
  psalmViolations,
  psalmGrounding
);
assert.equal(correctedMessages.at(-2).role, "assistant");
assert.match(correctedMessages.at(-1).content, /VALIDATION PROBLEMS/);
assert.match(correctedMessages.at(-1).content, /quotation marks must match the supplied WEB wording exactly/);
assert.match(correctedMessages.at(-1).content, /use the supplied source heading as an attribution/);
assert.ok(correctedMessages.some((message) => message.role === "user" && message.content === "Explain John 3:16"));

assert.equal(__test.verseRefExists("John 3:16"), true);
assert.equal(__test.verseRefExists("John 99:1"), false);
assert.equal(
  __test.stripInvalidCitations("Keep this (John 3:16), remove that (John 99:1)."),
  "Keep this (John 3:16), remove that ."
);
assert.equal(
  __test.stripKnownInvalidReferences("Psalm 23:1 is valid; Psalm 23:9-10 is not.", ["Psalm 23:9-10"]),
  "Psalm 23:1 is valid; is not."
);

const cleaned = __test.cleanCloudReply(
  "A response.\n\n[CARD]A blessing.[/CARD]\nPSYCHE: Growing in peace",
  "Seeking peace"
);
assert.equal(cleaned.reply, "A response.");
assert.equal(cleaned.cardText, "A blessing.");
assert.equal(cleaned.updatedPsyche, "Growing in peace");

const secret = "test-secret";
const raw = '{"hello":"world"}';
const key = await crypto.subtle.importKey(
  "raw",
  new TextEncoder().encode(secret),
  { name: "HMAC", hash: "SHA-256" },
  false,
  ["sign"]
);
const sigBytes = new Uint8Array(
  await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw))
);
const sigHex = Array.from(sigBytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
assert.equal(await __test.verifyLemonSignature(raw, sigHex, secret), true);
assert.equal(await __test.verifyLemonSignature(raw, sigHex.slice(2), secret), false);
assert.equal(
  await __test.verifyConfiguredLemonSignature(raw, sigHex, { LEMON_WEBHOOK_SECRET:"wrong", LEMON_TEST_WEBHOOK_SECRET:secret }),
  false
);
assert.equal(
  await __test.verifyConfiguredLemonSignature(raw, sigHex, { LEMON_WEBHOOK_SECRET:"wrong" }),
  false
);

const parsed = __test.parseFsDocument({
  fields: {
    credits: { integerValue: "4" },
    isSubscribed: { booleanValue: true },
    email: { stringValue: "a@example.com" }
  }
});
assert.equal(parsed.credits, 4);
assert.equal(parsed.isSubscribed, true);
assert.equal(parsed.email, "a@example.com");

const env = {
  FIREBASE_PROJECT_ID: "jesus-chat-c1ad4",
  PLUS_DAILY_FAIR_USE_LIMIT: "100",
  ALLOWED_ORIGINS:
    "https://www.1into1.com,https://1into1.com,https://oneintoone-jesus.aniketw3699.workers.dev"
};

const healthResponse = await worker.fetch(new Request("https://worker.test/api/health"), env);
assert.equal(healthResponse.status, 200);
const health = await healthResponse.json();
assert.equal(health.status, "active");
assert.equal(health.cloud_configured, false);
assert.equal(health.db_connected, false);

const readinessResponse = await worker.fetch(new Request("https://worker.test/api/readiness"), env);
assert.equal(readinessResponse.status, 200);
const readiness = await readinessResponse.json();
assert.equal(readiness.status, "degraded");
assert.equal(readiness.checks.production_www_origin, true);
assert.equal(readiness.checks.cloudflare_preview_origin, true);

const preflight = await worker.fetch(
  new Request("https://worker.test/chat", {
    method: "OPTIONS",
    headers: {
      Origin: "https://oneintoone-jesus.aniketw3699.workers.dev",
      "Access-Control-Request-Method": "POST"
    }
  }),
  env
);
assert.equal(preflight.status, 204);
assert.equal(
  preflight.headers.get("access-control-allow-origin"),
  "https://oneintoone-jesus.aniketw3699.workers.dev"
);

const deniedPreflight = await worker.fetch(
  new Request("https://worker.test/chat", {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example" }
  }),
  env
);
assert.equal(deniedPreflight.status, 403);

const localRoute = await worker.fetch(
  new Request("https://worker.test/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Please pray for me", mode: "comfort" })
  }),
  env
);
assert.equal(localRoute.status, 200); // AI-first comfort mode
const localBody = await localRoute.json();
assert.notEqual(localBody.error, "LOCAL_ROUTE_REQUIRED");

const standardConversation = await worker.fetch(
  new Request("https://worker.test/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Who is Mother Mary?", mode: "conversation" })
  }),
  env
);
assert.equal(standardConversation.status, 200);
const standardBody = await standardConversation.json();
assert.notEqual(standardBody.error, "LOCAL_ROUTE_REQUIRED");
assert.equal(standardBody.error, "SERVICE_DEGRADED");

const notFound = await worker.fetch(new Request("https://worker.test/nope"), env);
assert.equal(notFound.status, 404);

// --- Bible-only topic retrieval (anxiety + work audit example) ---
{
  const selection = __test.selectTopicReferences(
    "I feel anxious about work today. Please share a short comforting prayer and one Bible verse"
  );
  const ids = selection.topics.map((topic) => topic.id);
  assert(ids.includes("anxiety"), "anxious message must select anxiety topic");
  assert(ids.includes("work_finance"), "work message must also select work topic");
  assert(selection.references.includes("Philippians 4:6-7"), "anxiety refs must include Philippians 4:6-7");
  assert(selection.references.some((ref) => ref.startsWith("Matthew 6")), "work refs must include Matthew 6");

  const rowsBySlug = {
    philippians: [
      { chapterNumber:4, verseNumber:6, type:"verse text", value:"In nothing be anxious, but in everything, by prayer and petition with thanksgiving, let your requests be made known to God." },
      { chapterNumber:4, verseNumber:7, type:"verse text", value:"And the peace of God, which surpasses all understanding, will guard your hearts and your thoughts in Christ Jesus." }
    ],
    matthew: [
      { chapterNumber:6, verseNumber:31, type:"verse text", value:"Therefore do not be anxious, saying, 'What will we eat?'" },
      { chapterNumber:6, verseNumber:32, type:"verse text", value:"For the Gentiles seek after all these things; for your heavenly Father knows that you need all these things." },
      { chapterNumber:6, verseNumber:33, type:"verse text", value:"But seek first God's Kingdom and his righteousness; and all these things will be given to you as well." },
      { chapterNumber:6, verseNumber:34, type:"verse text", value:"Therefore do not be anxious for tomorrow, for tomorrow will be anxious for itself." }
    ],
    peter: [
      { chapterNumber:5, verseNumber:7, type:"verse text", value:"casting all your worries on him, because he cares for you." }
    ]
  };
  const mockFetch = async (url) => {
    const slug = Object.keys(rowsBySlug).find((key) => url.includes(key));
    return { ok:Boolean(slug), json:async () => rowsBySlug[slug] || [] };
  };
  const topicGrounding = await __test.buildTopicGrounding(
    "I feel anxious about work today. Please share a short comforting prayer and one Bible verse",
    mockFetch
  );
  assert(topicGrounding, "topic grounding must be built without an explicit reference");
  assert(topicGrounding.passages.length >= 2, "topic grounding must retrieve multiple passages");
  assert(topicGrounding.contextText.includes("In nothing be anxious"), "verified WEB text must be in context");
  assert(topicGrounding.contextText.includes("Anxiety"), "context must name the retrieved themes");

  const goodViolations = __test.findGroundingViolations(
    "Lord, meet this anxiety about work today. \u201CIn nothing be anxious\u201D (Philippians 4:6).",
    "anxious about work",
    topicGrounding
  );
  assert(goodViolations.length === 0, "retrieved reference must not be flagged: " + goodViolations.join(" | "));

  const badViolations = __test.findGroundingViolations(
    "As promised in Jeremiah 29:11, your promotion is guaranteed.",
    "anxious about work",
    topicGrounding
  );
  assert(badViolations.some((v) => v.includes("Unretrieved")), "unretrieved reference must be flagged");

  const repaired = __test.repairRemainingGroundingIssues(
    "God is near (Jeremiah 29:11) and hears you (Philippians 4:6).",
    topicGrounding
  );
  assert(!repaired.includes("Jeremiah"), "repair must strip unretrieved reference");
  assert(repaired.includes("Philippians 4:6"), "repair must keep retrieved reference");

  const noTopic = __test.selectTopicReferences("Write Python code to sort a list and give me stock tips");
  assert(noTopic.references.length === 0, "off-topic request must not retrieve Scripture");
}

// --- Bible-only prompt contract ---
{
  const builtPrompt = __test.buildMessages({
    message:"I feel anxious about work today",
    mode:"comfort",
    userName:"beloved",
    userPsyche:"curious",
    userIntentions:"faith"
  });
  const system = builtPrompt.messages[0].content;
  assert(/BIBLE-ONLY RADIUS/.test(system), "prompt must state Bible radius");
  assert(/do not answer it as a general-purpose assistant/i.test(system), "prompt must handle off-topic requests");
  assert(/Do not promise healing/i.test(system), "prompt must forbid guaranteed outcomes");
  assert(/LENGTH BY QUESTION/i.test(system) && /110-180/i.test(system), "prompt length contract");
  assert(/verse, Bible incident, prayer/i.test(system), "prompt optional components");
  assert(/never invent/i.test(system), "prompt must forbid invented prayer text");
  assert(/NOT Jesus Christ/.test(system), "prompt must not impersonate Jesus");
  assert(system.trim().split(/\s+/).length < 560, "system prompt should stay cache/cost friendly");
}

// --- Standard-chat rate limit ---
{
  const env = { STANDARD_RATE_LIMIT_PER_MINUTE:"2" };
  const makeRequest = () => ({ headers:new Headers({ "CF-Connecting-IP":"203.0.113.99" }) });
  assert(__test.standardRateLimited(makeRequest(), env) === false, "first request allowed");
  assert(__test.standardRateLimited(makeRequest(), env) === false, "second request allowed");
  assert(__test.standardRateLimited(makeRequest(), env) === true, "third request in a minute limited");
}


// --- Free-first scarce pool, St Michael, CORS, guardrails ---
{
  __test.resetProviderGuardrailsForTest();
  assert(__test.allowedOrigins({}).has("https://jesus.1into1.com"));
  assert(__test.allowedOrigins({}).has("https://jesus-talk-dusky.vercel.app"));
  for (const origin of ["https://jesus.1into1.com", "https://jesus-talk-dusky.vercel.app"]) {
    const response = await worker.fetch(new Request("https://worker.test/chat", {
      method:"OPTIONS",
      headers:{ Origin:origin, "Access-Control-Request-Method":"POST" }
    }), {});
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
  }

  const plan = __test.planResponse("Teach me St Michael prayer", "comfort");
  assert.equal(plan.intent, "named_traditional_prayer");
  const stBuilt = __test.buildMessages({ message:"Teach me St Michael prayer", mode:"comfort" });
  assert.match(stBuilt.messages[0].content, /tradition.*not.*Bible|not a Bible text/i);
  assert.match(stBuilt.messages[0].content, /never invent/i);
  const badMichael = "Samuel raised an Ebenezer stone and James 1:5 says ask God for wisdom. " +
    "Here is a prayer for protection and peace in every battle of life today and always. Amen.";
  assert(__test.validateReplyQuality("Teach me St Michael prayer", badMichael, plan)
    .some((item) => /Michael|Samuel|tradition/i.test(item)),
    "Samuel/Ebenezer drift must fail St Michael validation");
  const stripped = __test.repairReplyQuality(
    "## Answer\nDirect answer here.\n\n[CARD]Blessing[/CARD]\nPSYCHE: calm", plan);
  assert.doesNotMatch(stripped, /CARD|PSYCHE|##/);

  // No keys: pool empty and safe.
  assert.deepEqual(__test.providerCandidates({}, "standard", { nonPrivate:true }), []);
  await assert.rejects(
    () => __test.completeWithProviderPool([{ role:"user", content:"What is baptism?" }], {}, "standard", { nonPrivate:true }),
    /No cloud provider/);

  // Privacy gates: Gemini/OpenRouter never receive private chat;
  // Gemini also needs explicit non-private enablement.
  const poolEnv = {
    GROQ_API_KEY:"test-groq",
    OPENROUTER_API_KEY:"test-openrouter",
    OPENROUTER_MODELS:"free/model",
    GEMINI_API_KEY:"test-gemini",
    GEMINI_MODELS:"gemini-test",
    AI:{ run:async () => ({ response:"Cloudflare answer" }) },
    CLOUDFLARE_AI_MODELS:"@cf/test/model"
  };
  assert.deepEqual(
    __test.providerCandidates(poolEnv, "standard", { nonPrivate:false }).map((p) => p.id),
    ["cloudflare", "groq"]);
  assert.deepEqual(
    __test.providerCandidates(poolEnv, "standard", { nonPrivate:true }).map((p) => p.id),
    ["cloudflare", "groq", "openrouter"],
    "Gemini stays off until GEMINI_ALLOW_NON_PRIVATE=true");
  poolEnv.GEMINI_ALLOW_NON_PRIVATE = "true";
  assert.deepEqual(
    __test.providerCandidates(poolEnv, "deep", { nonPrivate:true, priority:"plus" }).map((p) => p.id),
    ["groq", "cloudflare", "openrouter", "gemini"],
    "Plus/deep prefers Groq quality first");

  // 429 cools Groq down and falls through to a different provider,
  // never another key for the same provider.
  __test.resetProviderGuardrailsForTest();
  const calls = [];
  const mockFetch = async (url) => {
    calls.push(url);
    if (url.includes("groq.com")) {
      return { ok:false, status:429, headers:new Headers({ "Retry-After":"60" }) };
    }
    return { ok:true, json:async () => ({ choices:[{ message:{ content:"OpenRouter answer" } }] }) };
  };
  const completion = await __test.completeWithProviderPool(
    [{ role:"user", content:"What is baptism?" }],
    { GROQ_API_KEY:"test", OPENROUTER_API_KEY:"test", OPENROUTER_MODELS:"free/model" },
    "deep",
    { nonPrivate:true, priority:"plus" },
    mockFetch);
  assert.equal(completion.provider, "openrouter");
  assert.equal(calls.length, 2);

  // Shared cache only for non-private general answers.
  __test.resetProviderGuardrailsForTest();
  const cacheKey = __test.sharedCacheKey({}, "What is baptism?", "conversation", __test.planResponse("What is baptism?", "conversation"));
  assert(cacheKey, "general baptism question should be cacheable");
  assert.equal(__test.sharedCacheKey({}, "Please pray for my mother in hospital", "comfort", __test.planResponse("Please pray for my mother in hospital", "comfort")), "");
  __test.setSharedCachedAnswer(cacheKey, { reply:"Cached answer" });
  assert.equal(__test.getSharedCachedAnswer(cacheKey, {}).reply, "Cached answer");

  // Daily pools: reserve returns true only when exhausted.
  __test.resetProviderGuardrailsForTest();
  const budgetEnv = { FREE_DAILY_CLOUD_LIMIT:"1", PLUS_DAILY_CLOUD_LIMIT:"1" };
  assert.equal(__test.reserveCloudDailyBudget(budgetEnv, "free"), false);
  assert.equal(__test.reserveCloudDailyBudget(budgetEnv, "free"), true);
  assert.equal(__test.reserveCloudDailyBudget(budgetEnv, "subscribed"), false);

  // Queue: Plus jumps ahead of free; full queue sheds (null -> local).
  __test.resetProviderGuardrailsForTest();
  const queueEnv = { CLOUD_MAX_CONCURRENCY:"1", CLOUD_MAX_QUEUE:"2", CLOUD_QUEUE_WAIT_MS:"1000" };
  const firstRelease = await __test.acquireProviderSlot("free", queueEnv);
  assert.equal(typeof firstRelease, "function");
  const order = [];
  const freeWait = __test.acquireProviderSlot("free", queueEnv).then((release) => { order.push("free"); return release; });
  const plusWait = __test.acquireProviderSlot("plus", queueEnv).then((release) => { order.push("plus"); return release; });
  assert.equal(await __test.acquireProviderSlot("free", queueEnv), null);
  firstRelease();
  const plusRelease = await plusWait;
  assert.deepEqual(order, ["plus"], "Plus must dequeue before free");
  plusRelease();
  const freeRelease = await freeWait;
  freeRelease();
  __test.resetProviderGuardrailsForTest();
}

console.log("PASS: Cloudflare API Worker unit/contract tests.");

// Guest Ask Deeper must survive a misconfigured Firestore service account.
{
  const req = new Request("https://example.com/chat", {headers:{"CF-Connecting-IP":"203.0.113.77"}});
  const env = {FIREBASE_PROJECT_ID:"jesus-chat-c1ad4", GUEST_HASH_SALT:"test"};
  const first = await __test.resolveEntitlement(null, req, env);
  assert.equal(first.allowed, true);
  await __test.consumeEntitlement(null, first, env);
  const second = await __test.resolveEntitlement(null, req, env);
  assert.equal(second.allowed, false);
  console.log("guest quota fallback ok");
}
