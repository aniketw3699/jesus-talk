(() => {
  "use strict";

  const DATA = window.ONEINTOONE_SCRIPTURE_DATA;
  const MEMORY_KEY = "oneintoone_local_memory_v1";
  const MAX_MEMORY_ITEMS = 80;
  const ANTI_REPEAT_WINDOW = 24;
  let sessionCounter = 0;
  const sessionRecent = [];
  const DAY_MS = 86400000;

  function normalize(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[’]/g, "'")
      .replace(/[^a-z0-9\s'-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function escapeRegex(value) {
    return value.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
  }

  function hasTerm(clean, rawTerm) {
    const term = normalize(rawTerm);
    if (!term) return false;
    if (term.includes(" ")) return clean.includes(term);
    return new RegExp("(?:^|\\s)" + escapeRegex(term) + "(?:$|\\s)", "i").test(clean);
  }

  function stableHash(text) {
    let h = 2166136261;
    const input = String(text || "");
    for (let i = 0; i < input.length; i += 1) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function pick(items, seed, offset) {
    if (!Array.isArray(items) || items.length === 0) return "";
    return items[Math.abs(seed + (offset || 0)) % items.length];
  }

  /* Independent deterministic RNG stream per component. The old
     seed+offset picks were correlated (opening/prayer/step moved in
     lockstep); separate streams make every component vary on its own,
     which is what makes the combination space effectively infinite. */
  function rngFor(seed, label) {
    let state = stableHash(String(seed) + "::" + String(label)) || 1;
    return function next() {
      state = (state + 0x6D2B79F5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffled(items, rng) {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
  }

  /* Choose an item avoiding recently used ids (most recent last).
     If the pool is smaller than the avoid list, relax the oldest
     exclusions first so a choice is always possible. */
  function chooseAvoid(items, rng, avoidIds, idOf) {
    if (!items.length) return null;
    const id = idOf || function(x) { return x; };
    const avoid = (avoidIds || []).filter(Boolean);
    for (let relax = 0; relax <= avoid.length; relax += 1) {
      const banned = new Set(avoid.slice(relax));
      const allowed = items.filter(function(item) { return !banned.has(id(item)); });
      if (allowed.length) return allowed[Math.floor(rng() * allowed.length)];
    }
    return items[Math.floor(rng() * items.length)];
  }

  function recentComponents() {
    const fromMemory = loadMemory().slice(-ANTI_REPEAT_WINDOW);
    const all = fromMemory.concat(sessionRecent).slice(-ANTI_REPEAT_WINDOW);
    const collect = function(key) {
      return all.map(function(item) {
        return item && item.components ? item.components[key] : (item ? item[key] : "");
      }).filter(Boolean);
    };
    return {
      signatures: all.map(function(item) { return item && item.signature; }).filter(Boolean),
      opening: collect("opening"),
      incident: collect("incident"),
      verse: collect("verse"),
      prayer: collect("prayer"),
      closing: collect("closing"),
      structure: collect("structure")
    };
  }

  function safeJsonParse(value, fallback) {
    try {
      const parsed = JSON.parse(value);
      return parsed == null ? fallback : parsed;
    } catch (_) {
      return fallback;
    }
  }

  function loadMemory() {
    try {
      const items = safeJsonParse(localStorage.getItem(MEMORY_KEY), []);
      return Array.isArray(items) ? items : [];
    } catch (_) {
      return [];
    }
  }

  function saveMemory(items) {
    try {
      localStorage.setItem(MEMORY_KEY, JSON.stringify(items.slice(-MAX_MEMORY_ITEMS)));
    } catch (_) {}
  }

  function detectSafety(text) {
    if (!DATA || !DATA.safetyPatterns) return null;
    const raw = String(text || "");
    for (const entry of Object.entries(DATA.safetyPatterns)) {
      const type = entry[0];
      const patterns = entry[1];
      for (const pattern of patterns) {
        const match = raw.match(pattern);
        if (!match) continue;
        /* Metaphorical "grief hits me" / "it hits me" is not abuse. */
        if (type === "abuse" && /^hits me$/i.test(match[0])) {
          const before = raw.slice(0, match.index).toLowerCase();
          if (/\b(grief|sadness|sorrow|pain|reality|it|this|that|loss|loneliness|fear|anxiety)\s*$/.test(before.trim() + " ") ||
              /\b(grief|sadness|sorrow|loss|loneliness)\b[^.?!]*$/.test(before)) continue;
        }
        return type;
      }
    }
    return null;
  }

  function safetyResponse(type) {
    /* Safety instructions stay exact and complete; only the framing
       lines vary, with anti-repeat, so even this path is not canned. */
    sessionCounter += 1;
    const rng = rngFor(Date.now() + ":" + Math.random() + ":" + sessionCounter, "safety:" + type);
    const pickLine = function(lines) { return lines[Math.floor(rng() * lines.length)]; };
    let paragraphs;
    if (type === "selfHarm") {
      paragraphs = [
        pickLine([
          "Your immediate safety matters more than continuing a prayer exercise right now.",
          "Please pause with me: your life and immediate safety come before anything else here.",
          "Before Scripture or prayer, this matters most: you need real human support right now."]),
        "If you might act on thoughts of harming yourself, contact local emergency services or a crisis service now, or go to the nearest emergency department. If possible, stay with someone you trust and move away from anything you could use to hurt yourself.",
        pickLine([
          "Prayer can stay beside that support, but it should not replace immediate human help.",
          "God\u2019s care for you includes the people who can be physically present. Please reach them now; we can pray after you are safe.",
          "You are worth protecting. Make the call first, then come back and we will pray together."])
      ];
    } else if (type === "violence") {
      paragraphs = [
        pickLine([
          "Do not act on an urge to hurt someone.",
          "Stop here with me: do not act on this urge.",
          "Whatever has provoked this, hurting someone is not the way through it."]),
        "Create distance from the person and from any weapon or object you could use to cause harm. If someone may be in immediate danger, contact local emergency services or another responsible person who can intervene now.",
        pickLine([
          "You can return to prayer after immediate safety is protected.",
          "Once everyone is safe, we can bring the anger and hurt underneath this to God honestly.",
          "Distance first, prayer next. I will be here for the second part."])
      ];
    } else {
      paragraphs = [
        pickLine([
          "If someone is hurting, threatening, or controlling you, your safety comes first.",
          "Hear this clearly: if you are being hurt or controlled, your safety comes before patience, silence or forgiveness.",
          "You do not have to endure harm to be faithful. Your safety comes first."]),
        "Move to a safer place if you can, contact someone you trust, and use local emergency or domestic-violence support if there is immediate danger.",
        pickLine([
          "Prayer can support you, but you do not have to remain in danger to prove faith, patience, or forgiveness.",
          "God does not ask you to stay in danger. Get support from people who can protect you, and let prayer walk beside that.",
          "Scripture\u2019s God is a refuge, not a reason to remain unprotected. Please reach someone safe now."])
      ];
    }
    const reply = paragraphs.join("\n\n");
    sessionRecent.push({ signature:String(stableHash(reply)), components:{ opening:"safety:" + type } });
    if (sessionRecent.length > ANTI_REPEAT_WINDOW) sessionRecent.shift();
    return reply;
  }

  /* Explicit intent outranks incidental context: "forgive my wife
     after our fight" is about forgiveness, not generic relationships;
     "grateful for my job" is gratitude, not work pressure. */
  const INTENT_BOOSTS = [
    { id:"guilt_forgiveness", boost:7,
      pattern:/\b(forgiv\w*|pardon\w*|reconcile|reconciliation|let go of (the )?(hurt|offense|resentment|bitterness))\b/ },
    { id:"gratitude", boost:7,
      pattern:/\b(thank\w*|grateful|gratitude|thanksgiving|praise|praising|rejoice|rejoicing)\b/ }
  ];

  function scoreTopics(clean) {
    if (!DATA || !Array.isArray(DATA.topics)) return [];
    return DATA.topics
      .map(function(topic) {
        let score = 0;
        const matched = [];
        for (const term of topic.terms || []) {
          if (hasTerm(clean, term)) {
            const weight = normalize(term).includes(" ") ? 3 : 1;
            score += weight;
            matched.push(term);
          }
        }
        for (const intent of INTENT_BOOSTS) {
          if (intent.id === topic.id && intent.pattern.test(clean)) {
            score += intent.boost;
            matched.push("intent:" + intent.id);
          }
        }
        return { topic: topic, score: score, matched: matched };
      })
      .filter(function(item) { return item.score > 0; })
      .sort(function(a, b) { return b.score - a.score; });
  }

  function detectEmotion(clean) {
    if (!DATA || !DATA.emotionLexicon) return { id:"unspecified", score:0 };
    let best = { id:"unspecified", score:0 };
    for (const entry of Object.entries(DATA.emotionLexicon)) {
      const emotion = entry[0];
      const terms = entry[1];
      let score = 0;
      for (const term of terms) {
        if (hasTerm(clean, term)) score += normalize(term).includes(" ") ? 2 : 1;
      }
      if (score > best.score) best = { id:emotion, score:score };
    }
    return best;
  }

  function detectIntensity(clean) {
    const highTerms = DATA && DATA.intensityTerms ? (DATA.intensityTerms.high || []) : [];
    const mediumTerms = DATA && DATA.intensityTerms ? (DATA.intensityTerms.medium || []) : [];
    const high = highTerms.filter(function(term) { return hasTerm(clean, term); });
    if (high.length) return { level:"high", matches:high };
    const medium = mediumTerms.filter(function(term) { return hasTerm(clean, term); });
    if (medium.length) return { level:"medium", matches:medium };
    return { level:"normal", matches:[] };
  }

  function fallbackTopic() {
    return (DATA && DATA.defaultTopic) || {
      id:"general",
      label:"Prayer & reflection",
      verses:["Matthew 11:28"],
      need:["peace"],
      acknowledgements:["You do not need perfect words to begin."],
      reflections:["Take the next faithful step that is actually within your control."],
      prayers:["God, give me wisdom and peace for the next step."],
      steps:["Name the next action within your control."],
      journey:""
    };
  }

  function analyze(text) {
    const clean = normalize(text);
    const safety = detectSafety(text);
    const scored = scoreTopics(clean);
    const primary = scored[0] ? scored[0].topic : fallbackTopic();
    const secondScore = scored[1] ? scored[1].score : 0;
    const firstScore = scored[0] ? scored[0].score : 1;
    const secondary = scored[1] && secondScore >= Math.max(1, firstScore * 0.55)
      ? scored[1].topic
      : null;
    /* Forgiving someone who hurt you is not the same need as guilt
       over your own sin. Route it to its own subtopic so the reply
       speaks about releasing hurt, mercy and boundaries — not about
       confessing what the user did. */
    let primaryTopic = primary;
    const forgivingOthers = /\bforgiv\w*\b/.test(clean) &&
      !/\b(forgive me|forgive myself|guilty|guilt|ashamed|shame|regret|i sinned|my sin|what i did|messed up)\b/.test(clean);
    if (forgivingOthers && primary.id === "guilt_forgiveness") {
      primaryTopic = {
        id:"forgiving_others",
        label:"Forgiveness & releasing hurt",
        verses:["Colossians 3:13","Ephesians 4:32","Matthew 6:14–15","Luke 23:34"],
        need:["release","mercy","boundaries"],
        acknowledgements:[
          "Forgiving someone who hurt you is rarely a single feeling; it is often a decision you return to as the hurt resurfaces.",
          "You can name what was done to you honestly and still choose not to let revenge or bitterness govern you.",
          "Forgiveness does not mean pretending it did not matter, and it does not automatically restore trust or access."
        ],
        reflections:[
          "Separate forgiveness from reconciliation: forgiveness releases the debt in your heart; reconciliation also needs truth, repentance and rebuilt trust over time.",
          "A boundary can stand beside forgiveness. You may forgive a person and still limit contact, access or confidence until change is proven.",
          "When the memory returns, treat it as a moment to renew the release rather than proof that you never forgave."
        ],
        prayers:[
          "God, You know how this hurt me. Give me grace to forgive as You forgave me, without denying the truth or surrendering healthy boundaries.",
          "Father, loosen bitterness from my heart. Help me release revenge into Your hands and choose mercy without pretending I was not wounded.",
          "God, teach me to forgive the person who hurt me. Heal what their actions damaged, and give me wisdom about trust, distance and repair."
        ],
        steps:[
          "Name the hurt and the person plainly in prayer, then say what you are choosing to release.",
          "Decide separately whether reconciliation is possible, and what evidence of change trust would require.",
          "If contact is unsafe or repeatedly harmful, keep a clear boundary and seek support from a trusted person."
        ],
        journey:"forgiveness"
      };
    }
    const emotion = detectEmotion(clean);
    const intensity = detectIntensity(clean);
    const confidence = scored.length ? Math.min(1, firstScore / 4) : 0.15;

    return {
      safety:safety,
      clean:clean,
      primary:primaryTopic,
      secondary:secondary,
      emotion:emotion.id,
      intensity:intensity.level,
      confidence:confidence,
      matchedTerms:scored[0] ? scored[0].matched : [],
      needs:[].concat(primaryTopic.need || [])
    };
  }


  /* Bible incidents: one Old Testament + one New Testament per theme.
     Paraphrased in our own words; references given so the user can read
     the exact text in the Bible reader. No API is used anywhere here. */
  const INCIDENTS = {
    anxiety:{ot:{ref:"1 Kings 19:3–8",who:"Elijah",story:"Elijah, exhausted and afraid after a great victory, ran into the wilderness and told God he had had enough. God did not scold him first — He let him sleep, fed him, and only then spoke in a gentle whisper."},
      nt:{ref:"Mark 4:35–41",who:"Jesus in the storm",story:"When a storm terrified the disciples in the boat, Jesus was with them in the same boat, not watching from far away. He calmed the wind and then asked them why they were so afraid."}},
    work_finance:{ot:{ref:"Genesis 39–41",who:"Joseph",story:"Joseph's career went through a pit, slavery and prison before Pharaoh's palace. God was with him in the low places, and the work he did faithfully there became preparation, not wasted time."},
      nt:{ref:"Luke 5:1–11",who:"Peter's empty nets",story:"Peter had fished all night and caught nothing. At Jesus' word he let down the nets once more, and the catch was so large the nets began to break — provision came after obedience in ordinary work."}},
    grief:{ot:{ref:"Ruth 1:16–17",who:"Naomi and Ruth",story:"Naomi lost her husband and sons and called herself bitter, yet Ruth refused to leave her side. God's comfort for Naomi arrived slowly, through loyalty and daily bread, not through an instant explanation."},
      nt:{ref:"John 11:32–44",who:"Jesus at Lazarus' tomb",story:"Before raising Lazarus, Jesus wept with Mary and Martha. He did not rush past their tears or correct their grief — He entered it first."}},
    relationships:{ot:{ref:"Genesis 33:1–11",who:"Jacob and Esau",story:"Jacob dreaded meeting Esau, whom he had wronged years before. He prayed, sent gifts ahead, bowed low — and Esau ran to embrace him. Reconciliation took humility, time and a prepared heart."},
      nt:{ref:"Luke 15:11–32",who:"the prodigal son",story:"The father in Jesus' parable watched the road, ran to his returning son, and restored him before the apology was finished — while also going out gently to the angry elder brother."}},
    guilt_forgiveness:{ot:{ref:"2 Samuel 12; Psalm 51",who:"David",story:"When Nathan confronted David, David did not hide behind his crown. He confessed plainly and prayed for a clean heart; forgiveness came with real consequences, but also with restoration."},
      nt:{ref:"John 21:15–19",who:"Peter restored",story:"Peter denied Jesus three times, yet after the resurrection Jesus asked him three times, 'Do you love me?' and gave him work to do again. Failure was answered with restoration, not rejection."}},
    forgiving_others:{ot:{ref:"Genesis 50:15–21",who:"Joseph forgiving his brothers",story:"Joseph's brothers had sold him into slavery, yet when they feared his revenge he wept and said, 'You intended to harm me, but God intended it for good.' He forgave without calling the evil good."},
      nt:{ref:"Luke 23:34",who:"Jesus on the cross",story:"While He was being crucified, Jesus prayed, 'Father, forgive them, for they do not know what they are doing.' Forgiveness was spoken from inside the wound, not after it stopped hurting."}},
    loneliness:{ot:{ref:"Genesis 16:7–13",who:"Hagar",story:"Hagar, alone and driven into the desert, was found by God's messenger beside a spring. She named God 'the God who sees me' — she was unseen by people, but not unseen by God."},
      nt:{ref:"Luke 19:1–10",who:"Zacchaeus",story:"Zacchaeus was isolated by his own choices and climbed a tree just to see Jesus. Jesus called him by name and went to his house; belonging began with being noticed and welcomed."}},
    health:{ot:{ref:"2 Kings 20:1–7",who:"Hezekiah",story:"King Hezekiah, told he would die, turned his face to the wall and prayed with tears. God heard, added years to his life, and still used ordinary means — a poultice of figs — alongside the miracle."},
      nt:{ref:"Mark 5:25–34",who:"the woman who touched Jesus' cloak",story:"A woman who had suffered for twelve years reached through the crowd to touch Jesus' cloak. He stopped, called her 'Daughter', and honoured her faith publicly instead of letting her slip away unnoticed."}},
    sleep:{ot:{ref:"Genesis 28:10–16",who:"Jacob at Bethel",story:"Jacob slept in the open with a stone for a pillow, fleeing for his life — and God met him there in a dream of a ladder to heaven. Even a fugitive's rough night became a place of promise."},
      nt:{ref:"Matthew 8:23–27",who:"Jesus asleep in the boat",story:"Jesus slept through a storm that frightened experienced fishermen. His rest was not carelessness; it showed a trust the disciples were still learning."}},
    purpose_decisions:{ot:{ref:"Esther 4:12–16",who:"Esther",story:"Esther had to decide whether to risk her life by approaching the king uninvited. She fasted, asked others to fast with her, and then acted — courage followed prayer and counsel, not impulse."},
      nt:{ref:"Acts 16:6–10",who:"Paul redirected",story:"Paul's plans were blocked twice before a vision redirected him to Macedonia. Closed doors were part of the guidance, not proof he had failed."}},
    family:{ot:{ref:"1 Samuel 1:9–20",who:"Hannah",story:"Hannah poured out her grief over childlessness so honestly that the priest thought she was drunk. God heard her, and her later song became one of Scripture's great prayers of gratitude."},
      nt:{ref:"Luke 10:38–42",who:"Mary and Martha",story:"In one home, Martha was anxious about serving while Mary sat listening to Jesus. Jesus protected Mary's choice and gently named Martha's worry — love in a family still needs right priorities."}},
    anger:{ot:{ref:"Jonah 4:1–11",who:"Jonah",story:"Jonah was furious that God showed mercy to Nineveh, and God questioned his anger patiently instead of crushing him for it — 'Is it right for you to be angry?'"},
      nt:{ref:"Luke 9:51–56",who:"James and John",story:"When a village rejected Jesus, James and John wanted to call down fire. Jesus rebuked that impulse and simply moved on — rejection did not have to become revenge."}},
    habit_temptation:{ot:{ref:"Judges 16",who:"Samson",story:"Samson kept returning to the same danger until it cost him his strength and freedom. His story warns that repeated compromise is a pattern to break early, not a game to keep playing."},
      nt:{ref:"Romans 7:15–25",who:"Paul's inner struggle",story:"Paul honestly described doing what he hated and failing to do what he wanted. He did not end in despair — he pointed to rescue through Jesus Christ."}},
    faith_doubt:{ot:{ref:"Habakkuk 1–3",who:"Habakkuk",story:"Habakkuk questioned God openly about injustice and delay, then chose to rejoice even before circumstances changed: 'yet I will rejoice in the LORD.'"},
      nt:{ref:"John 20:24–29",who:"Thomas",story:"Thomas refused to believe on second-hand reports and asked for evidence. Jesus met him with exactly what he asked for, and Thomas answered, 'My Lord and my God.'"}},
    gratitude:{ot:{ref:"Exodus 15:1–21",who:"Miriam's song",story:"After crossing the sea, Miriam led the women with tambourines and dancing. Gratitude in Scripture is often loud, shared and remembered on purpose."},
      nt:{ref:"Luke 17:11–19",who:"the one leper who returned",story:"Ten men were healed, but only one came back to thank Jesus — and he was the outsider. Jesus noticed the gratitude and blessed it."}},
    general:{ot:{ref:"Exodus 16:11–18",who:"manna in the wilderness",story:"In the wilderness God fed Israel day by day with manna — enough for today, gathered in trust rather than hoarded in fear."},
      nt:{ref:"Matthew 14:13–21",who:"feeding the five thousand",story:"Jesus took five loaves and two fish, gave thanks, and fed a multitude with baskets left over. Small things placed in His hands were not despised."}}
  };

  const VERSE_GIST = {
    "Philippians 4:6–7":"prayer instead of anxiety, and God's peace guarding heart and mind",
    "1 Peter 5:7":"casting your anxiety on God because He cares for you",
    "Psalm 56:3–4":"trusting God precisely when you are afraid",
    "John 14:27":"Jesus leaving His own peace, not as the world gives",
    "Matthew 6:31–34":"seeking God's kingdom first instead of worrying about tomorrow",
    "Proverbs 3:5–6":"trusting the LORD with all your heart and letting Him direct your paths",
    "Philippians 4:19":"God supplying every need according to His riches",
    "James 1:5":"asking God for wisdom, who gives generously",
    "Psalm 34:18":"the LORD near to the brokenhearted",
    "Psalm 147:3":"God healing the brokenhearted and binding up wounds",
    "John 11:35":"Jesus weeping with the grieving",
    "Revelation 21:4":"God wiping away every tear, with death and mourning ended",
    "James 1:19":"being quick to listen, slow to speak and slow to anger",
    "Ephesians 4:15":"speaking the truth in love",
    "Colossians 3:13":"bearing with and forgiving one another",
    "Proverbs 15:1":"a gentle answer turning away wrath",
    "1 John 1:9":"confessing sin and finding God faithful to forgive and cleanse",
    "Psalm 51:10":"asking God to create a clean heart and renew a right spirit",
    "Romans 8:1":"no condemnation for those in Christ Jesus",
    "Ephesians 4:32":"being kind and forgiving as God forgave you",
    "Psalm 23:4":"walking through the darkest valley with God present",
    "Psalm 68:6":"God setting the lonely in families",
    "Hebrews 13:5":"God's promise never to leave or forsake you",
    "Isaiah 41:10":"not fearing, because God is with you and will strengthen you",
    "Psalm 41:3":"the LORD sustaining you on your sickbed",
    "James 5:14–15":"the prayer of faith for the sick",
    "Psalm 121:1–2":"help coming from the LORD, maker of heaven and earth",
    "Psalm 4:8":"lying down and sleeping in peace because God keeps you safe",
    "Psalm 23:2":"being made to lie down in green pastures beside quiet waters",
    "Matthew 11:28":"Jesus inviting the weary and burdened to come and rest",
    "Proverbs 3:24":"sleeping without fear and finding rest sweet",
    "Psalm 119:105":"God's word as a lamp to your feet and light to your path",
    "Romans 12:2":"being transformed by the renewing of your mind",
    "Joshua 24:15":"choosing whom your household will serve",
    "Colossians 3:13–14":"forgiveness and love binding a family together",
    "Proverbs 17:17":"a friend loving at all times, a brother born for adversity",
    "Psalm 133:1":"how good it is when God's people live in unity",
    "Ephesians 4:26":"being angry without sinning, and not letting the sun go down on anger",
    "James 1:19–20":"human anger not producing God's righteousness",
    "Romans 12:19":"leaving vengeance to God instead of repaying evil",
    "1 Corinthians 10:13":"God providing a way out in temptation",
    "Galatians 5:16":"walking by the Spirit rather than gratifying the flesh",
    "2 Timothy 2:22":"fleeing youthful desires and pursuing righteousness with others",
    "James 4:7–8":"resisting the devil and drawing near to God",
    "Mark 9:24":"'I believe; help my unbelief'",
    "Psalm 13:1–2":"honestly asking God 'how long?' in sorrow",
    "John 20:24–29":"Jesus meeting Thomas in his doubt",
    "1 Thessalonians 5:18":"giving thanks in all circumstances",
    "Psalm 100:4":"entering God's gates with thanksgiving",
    "James 1:17":"every good and perfect gift coming from above",
    "Philippians 4:4":"rejoicing in the Lord always",
    "Matthew 6:14–15":"forgiving others as your heavenly Father forgives you",
    "Luke 23:34":"Jesus praying, 'Father, forgive them,' from the cross",
    "Psalm 55:22":"casting your burden on the LORD, who will sustain you"
  };

  /* Four more incidents per theme (2 OT + 2 NT), so each theme draws
     from six incidents instead of alternating between two. */
  const EXTRA_INCIDENTS = {
    anxiety:[
      {ref:"Exodus 14:10–14",who:"Israel at the Red Sea",story:"Trapped between Pharaoh's army and the sea, Israel panicked. Moses told them to stand firm and see God's deliverance — the way through appeared only after they stopped trying to run back."},
      {ref:"2 Chronicles 20:1–22",who:"Jehoshaphat",story:"Facing an army he could not defeat, King Jehoshaphat admitted, 'We do not know what to do, but our eyes are on you,' and sent singers ahead of the soldiers."},
      {ref:"Matthew 26:36–46",who:"Jesus in Gethsemane",story:"On the night before the cross Jesus was sorrowful and troubled, and prayed honestly for the cup to pass — then surrendered to the Father's will. Distress and trust lived in the same prayer."},
      {ref:"Acts 16:22–34",who:"Paul and Silas in prison",story:"Beaten and chained in a Philippian jail at midnight, Paul and Silas prayed and sang hymns. The earthquake came after the singing, not before it."}],
    work_finance:[
      {ref:"Ruth 2:1–12",who:"Ruth gleaning",story:"Ruth provided for Naomi by gathering leftover grain behind the harvesters — humble, daily work that God quietly turned into a future."},
      {ref:"2 Kings 4:1–7",who:"the widow's oil",story:"A widow facing creditors had only a small jar of oil. Elisha told her to gather empty jars and pour; the oil flowed until every jar was full, and the debt was paid."},
      {ref:"Matthew 25:14–30",who:"the parable of the talents",story:"In Jesus' parable, servants were praised not for the size of what they were given but for putting it to work instead of burying it in fear."},
      {ref:"Acts 16:13–15",who:"Lydia",story:"Lydia, a dealer in purple cloth, listened to Paul, believed, and opened her home. Her ordinary trade and her new faith were not kept in separate boxes."}],
    grief:[
      {ref:"Job 1–2; 42",who:"Job",story:"Job lost children, wealth and health, and argued honestly with God for chapters. God answered him personally, and restoration came without pretending the losses had not happened."},
      {ref:"Lamentations 3:19–26",who:"Jeremiah in the ruins",story:"Jeremiah wept over a destroyed city and still wrote that God's mercies never come to an end and are new every morning — hope spoken from inside grief, not after it."},
      {ref:"Luke 24:13–35",who:"the Emmaus road",story:"Two disciples walked away from Jerusalem crushed by disappointment, and the risen Jesus joined them unrecognised, listening first and opening Scripture as they walked."},
      {ref:"John 20:11–18",who:"Mary Magdalene at the tomb",story:"Mary stayed weeping outside the tomb when others had left. Jesus called her by name, and the mourner became the first witness of the resurrection."}],
    relationships:[
      {ref:"Genesis 13:5–18",who:"Abraham and Lot",story:"When Abraham's and Lot's herdsmen quarrelled, Abraham gave Lot first choice of the land rather than fight family over pasture. Peace was worth more than winning."},
      {ref:"1 Samuel 25",who:"Abigail",story:"Abigail met an angry David with food, humility and wise words, and stopped bloodshed her foolish husband had provoked. One person's peacemaking changed the whole outcome."},
      {ref:"Acts 15:36–41",who:"Paul and Barnabas",story:"Paul and Barnabas disagreed sharply about John Mark and parted ways — yet both kept serving, and Paul later called Mark useful. A broken partnership was not the end of either man's calling."},
      {ref:"Philemon 1",who:"Philemon and Onesimus",story:"Paul wrote to Philemon asking him to receive back his runaway slave Onesimus 'no longer as a slave, but as a dear brother' — reconciliation that cost pride and money."}],
    guilt_forgiveness:[
      {ref:"2 Chronicles 33:10–13",who:"Manasseh",story:"Manasseh, one of Judah's worst kings, was taken captive and humbled himself greatly before God. God heard him and restored him — even a long record was not beyond mercy."},
      {ref:"Jonah 3:1–3",who:"Jonah's second chance",story:"After running from God and being swallowed by a fish, Jonah heard the same call a second time: 'Go to Nineveh.' God reissued the assignment instead of discarding the man."},
      {ref:"John 8:2–11",who:"the woman brought to Jesus",story:"Dragged before Jesus by accusers, the woman heard neither condemnation nor permission: 'Neither do I condemn you. Go, and sin no more.' Grace and change were spoken together."},
      {ref:"Luke 18:9–14",who:"the tax collector",story:"The tax collector would not even look up, but prayed, 'God, have mercy on me, a sinner' — and Jesus said he went home justified, unlike the proud Pharisee."}],
    forgiving_others:[
      {ref:"Genesis 33:1–11",who:"Jacob and Esau",story:"Jacob dreaded meeting Esau, whom he had wronged years before. He prayed, sent gifts ahead and bowed low — and Esau ran to embrace him. Reconciliation took humility, time and a prepared heart."},
      {ref:"1 Samuel 24:1–15",who:"David sparing Saul",story:"David had Saul at his mercy in a cave and refused to kill the king who hunted him. He left vengeance with God and let Saul walk out alive."},
      {ref:"Acts 7:59–60",who:"Stephen forgiving his killers",story:"As stones struck him, Stephen prayed, 'Lord, do not hold this sin against them.' His forgiveness did not deny the wrong; it refused to answer it with hatred."},
      {ref:"Philemon 1",who:"Philemon and Onesimus",story:"Paul asked Philemon to receive back his runaway slave Onesimus 'no longer as a slave, but as a dear brother' — forgiveness that cost pride, money and status."}],
    loneliness:[
      {ref:"Jeremiah 38:1–13",who:"Jeremiah in the cistern",story:"Jeremiah was lowered into a muddy cistern and left to die for speaking truth. God sent Ebed-Melech, an outsider, to pull him out with ropes and old rags."},
      {ref:"Genesis 40:23–41:1",who:"Joseph forgotten in prison",story:"Joseph helped the cupbearer, asked to be remembered, and was forgotten for two full years. Being forgotten by people did not mean being forgotten by God."},
      {ref:"Mark 1:40–45",who:"the man with leprosy",story:"A man cut off from everyone by disease begged, 'If you are willing, you can make me clean.' Jesus touched him — touch first, then healing — and restored him to community."},
      {ref:"2 Timothy 4:16–18",who:"Paul deserted",story:"Paul wrote that at his defence everyone deserted him, 'but the Lord stood at my side and gave me strength.' Human absence was real; so was God's presence."}],
    health:[
      {ref:"2 Kings 5:1–14",who:"Naaman",story:"Naaman, a great general with leprosy, nearly refused healing because washing in the Jordan seemed too ordinary. He obeyed, dipped seven times, and was cleansed."},
      {ref:"Numbers 21:4–9",who:"the bronze serpent",story:"When venomous snakes struck Israel, God told Moses to lift up a bronze serpent; those who looked lived. Jesus later used this as a picture of Himself lifted up."},
      {ref:"Mark 10:46–52",who:"Bartimaeus",story:"Blind Bartimaeus shouted for mercy while the crowd told him to be quiet. Jesus stopped, asked what he wanted, and restored his sight; Bartimaeus followed Him on the road."},
      {ref:"2 Corinthians 12:7–10",who:"Paul's thorn",story:"Paul pleaded three times for his 'thorn in the flesh' to be removed. The answer was not removal but, 'My grace is sufficient for you, for my power is made perfect in weakness.'"}],
    sleep:[
      {ref:"1 Samuel 3:1–10",who:"Samuel in the night",story:"Young Samuel kept waking to a voice he did not recognise. Eli taught him to answer, 'Speak, LORD, for your servant is listening' — the night became the start of his calling."},
      {ref:"Daniel 6:16–23",who:"Daniel in the lions' den",story:"Daniel spent the night in a sealed den of lions while the king could not sleep. In the morning Daniel was unharmed; the anxious king had the worse night."},
      {ref:"Acts 12:1–11",who:"Peter sleeping in prison",story:"Chained between soldiers the night before his trial, Peter was asleep so soundly the angel had to strike him to wake him. Rest and danger shared the same cell."},
      {ref:"Acts 27:20–25",who:"Paul in the shipwreck storm",story:"After days without sun or stars, Paul told the crew God had promised no lives would be lost, and urged them to eat and take courage in the middle of the storm."}],
    purpose_decisions:[
      {ref:"Exodus 3:1–12",who:"Moses at the burning bush",story:"Moses argued with God about his inadequacy at the burning bush. God answered every objection with His presence: 'I will be with you.'"},
      {ref:"Judges 6:11–16",who:"Gideon",story:"Gideon was threshing wheat in hiding when the angel called him a mighty warrior. God named him by his calling, not by his fear."},
      {ref:"Luke 1:26–38",who:"Mary's yes",story:"Mary asked an honest question of the angel, then answered, 'I am the Lord's servant. May your word to me be fulfilled' — a decision that changed history."},
      {ref:"Acts 10",who:"Cornelius and Peter",story:"God prepared both a Roman officer and a reluctant apostle through separate visions before bringing them together. Guidance often works on both sides of a decision."}],
    family:[
      {ref:"Exodus 2:1–10",who:"Jochebed",story:"Moses' mother hid her baby, then placed him in a basket on the Nile in faith. She was then paid by Pharaoh's daughter to nurse her own son."},
      {ref:"Genesis 46:28–30",who:"Jacob reunited with Joseph",story:"Jacob, who had mourned Joseph as dead for years, finally embraced him in Egypt and said he could now die in peace. Some family stories take decades to turn."},
      {ref:"2 Timothy 1:5",who:"Timothy's grandmother and mother",story:"Paul traced Timothy's sincere faith first to his grandmother Lois and mother Eunice — quiet faith at home became strength for a whole church."},
      {ref:"Mark 3:31–35",who:"Jesus and His family",story:"When Jesus' mother and brothers stood outside, He pointed to His disciples: 'Whoever does God's will is my brother and sister and mother.' Family in God's kingdom is wider than blood."}],
    anger:[
      {ref:"Genesis 4:3–8",who:"Cain",story:"God warned Cain before the murder: sin was crouching at his door, but he must rule over it. The warning came while there was still a choice."},
      {ref:"Numbers 20:7–12",who:"Moses striking the rock",story:"Angry at a complaining people, Moses struck the rock instead of speaking to it. Water flowed, but his anger cost him entry into the promised land."},
      {ref:"John 2:13–17",who:"Jesus in the temple",story:"Jesus drove out the money changers because God's house was being turned into a market. His anger defended worship; it was not wounded pride looking for revenge."},
      {ref:"Matthew 26:51–54",who:"Peter's sword",story:"Peter drew a sword to defend Jesus and cut off a servant's ear. Jesus healed the ear and told Peter to put the sword away — even a 'righteous' cause did not justify the blow."}],
    habit_temptation:[
      {ref:"Genesis 39:7–12",who:"Joseph fleeing",story:"Joseph did not negotiate with temptation in Potiphar's house; he ran, leaving his cloak behind. Sometimes the faithful move is distance, not debate."},
      {ref:"Daniel 1:8–16",who:"Daniel's resolve",story:"Daniel resolved in advance not to defile himself with the king's food, and proposed a ten-day test. The decision was made before the pressure arrived."},
      {ref:"Matthew 4:1–11",who:"Jesus in the wilderness",story:"Hungry after forty days, Jesus answered each temptation with Scripture rather than appetite or display. The Word was His weapon, quoted in context."},
      {ref:"1 Corinthians 9:24–27",who:"Paul's discipline",story:"Paul compared the Christian life to an athlete in training, disciplining his body so that after preaching to others he would not be disqualified himself."}],
    faith_doubt:[
      {ref:"Judges 6:36–40",who:"Gideon's fleece",story:"Gideon asked God for a sign twice with a wool fleece, and God answered both times without shaming him for needing confirmation."},
      {ref:"Genesis 17:17–19",who:"Abraham laughing",story:"Abraham laughed at the promise of a son in old age and suggested Ishmael instead. God kept the promise anyway and named the child Isaac — 'he laughs.'"},
      {ref:"Matthew 11:2–6",who:"John the Baptist in prison",story:"John, who had baptised Jesus, sent from prison to ask if Jesus really was the One. Jesus answered with evidence and a blessing for those who do not stumble."},
      {ref:"Matthew 14:28–33",who:"Peter on the water",story:"Peter walked on water toward Jesus, saw the wind, and began to sink crying, 'Lord, save me.' Jesus caught him first, then spoke about his little faith."}],
    gratitude:[
      {ref:"1 Samuel 2:1–10",who:"Hannah's song",story:"Hannah's prayer of thanks after Samuel's birth became a song about God lifting the poor from the dust — gratitude that saw beyond her own story."},
      {ref:"2 Samuel 6:12–22",who:"David dancing",story:"David danced before the ark with all his might, undignified in his wife's eyes. His gratitude cared more about God's honour than his own image."},
      {ref:"Luke 1:46–55",who:"Mary's Magnificat",story:"Mary magnified the Lord for looking on her humble state and scattering the proud. Her thanksgiving was theology sung out loud."},
      {ref:"Luke 2:36–38",who:"Anna in the temple",story:"Anna, widowed young, worshipped in the temple for decades with fasting and prayer, and gave thanks when she saw the child Jesus. Long waiting ended in thanksgiving."}],
    general:[
      {ref:"Genesis 15:1–6",who:"Abraham under the stars",story:"God took Abram outside and told him to count the stars: 'So shall your offspring be.' Abram believed, and it was credited to him as righteousness."},
      {ref:"1 Samuel 7:12",who:"Samuel's Ebenezer",story:"After God helped Israel against the Philistines, Samuel set up a stone and named it Ebenezer: 'Thus far the LORD has helped us.' Remembered help became future courage."},
      {ref:"Luke 15:1–7",who:"the lost sheep",story:"The shepherd left the ninety-nine to search for one lost sheep and rejoiced when he found it. Heaven, Jesus said, rejoices over one sinner who repents."},
      {ref:"John 10:11–18",who:"the Good Shepherd",story:"Jesus called Himself the good shepherd who lays down His life for the sheep and knows them by name — guidance that is personal, not distant."}]
  };

  /* Eight more verses per theme, each with a one-line gist paraphrase. */
  const EXTRA_VERSES = {
    anxiety:[["Isaiah 41:13","God holding your right hand and saying, 'Do not fear; I will help you'"],["Psalm 94:19","God's consolation bringing joy when anxiety is great within you"],["Matthew 11:28–30","Jesus inviting the weary to take His yoke and find rest"],["2 Timothy 1:7","God giving a spirit not of fear, but of power, love and self-discipline"],["Psalm 46:1–3","God as refuge and strength, an ever-present help in trouble"],["Deuteronomy 31:8","the LORD going before you and never leaving or forsaking you"],["Romans 8:38–39","nothing in all creation separating you from God's love"],["Zephaniah 3:17","God rejoicing over you with singing and quieting you with His love"]],
    work_finance:[["Colossians 3:23","working wholeheartedly as for the Lord, not for people"],["Proverbs 16:3","committing your work to the LORD so plans are established"],["Psalm 90:17","asking God to establish the work of your hands"],["Deuteronomy 8:18","God giving the ability to produce wealth"],["Luke 16:10","faithfulness in very little things before greater trust"],["Philippians 4:11–13","learning contentment in plenty and in need through Christ's strength"],["Ecclesiastes 3:1","a season and a time for every matter under heaven"],["Matthew 6:33","seeking first God's kingdom and righteousness, with needs added"]],
    grief:[["Psalm 30:5","weeping staying for the night, but joy coming in the morning"],["Lamentations 3:22–24","great faithfulness and mercies that never end"],["2 Corinthians 1:3–4","the God of all comfort comforting us so we can comfort others"],["Romans 12:15","weeping with those who weep"],["Psalm 42:11","preaching hope to your own downcast soul"],["John 14:1–3","Jesus preparing a place and promising to come again"],["1 Thessalonians 4:13–14","grieving with hope because Jesus died and rose again"],["Isaiah 53:3–4","a Saviour acquainted with grief, carrying our sorrows"]],
    relationships:[["Romans 12:18","living at peace with everyone as far as it depends on you"],["Matthew 5:23–24","reconciling with your brother before offering your gift"],["Proverbs 27:17","iron sharpening iron, one person sharpening another"],["Ecclesiastes 4:9–10","two being better than one, lifting each other when they fall"],["Galatians 6:2","carrying one another's burdens and fulfilling Christ's law"],["1 Corinthians 13:4–7","love that is patient, kind and keeps no record of wrongs"],["Micah 6:8","doing justice, loving mercy and walking humbly with God"],["Hebrews 12:14","making every effort to live in peace with everyone"]],
    guilt_forgiveness:[["Isaiah 1:18","scarlet sins made white as snow"],["Psalm 32:5","confessing transgression and finding forgiveness"],["Micah 7:18–19","God delighting in mercy and casting sins into the sea"],["Luke 15:7","heaven rejoicing over one sinner who repents"],["Romans 5:8","God demonstrating love while we were still sinners"],["2 Corinthians 7:10","godly sorrow bringing repentance that leads to life"],["Psalm 103:12","transgressions removed as far as east from west"],["Hebrews 10:22","drawing near with a sincere heart and cleansed conscience"]],
    forgiving_others:[["Genesis 50:20","Joseph telling his brothers that God turned intended harm toward good"],["Romans 12:19","leaving vengeance to God instead of repaying evil"],["Matthew 5:44","loving your enemies and praying for those who persecute you"],["Luke 17:3–4","forgiving a brother who repents, again and again"],["Mark 11:25","forgiving others when you stand praying"],["Hebrews 12:15","watching that no root of bitterness grows up and defiles many"],["1 Peter 3:9","not repaying evil with evil, but blessing instead"],["Proverbs 19:11","overlooking an offence as wisdom and glory"]],
    loneliness:[["Deuteronomy 31:6","being strong and courageous because God goes with you"],["Psalm 139:7–10","nowhere you can flee from God's presence; His hand holds you"],["Isaiah 43:1–2","being called by name and passing through waters with God"],["Matthew 28:20","Jesus with you always, to the end of the age"],["Psalm 27:10","the LORD receiving you even if father and mother forsake you"],["John 14:18","Jesus promising, 'I will not leave you as orphans'"],["Romans 8:35–39","no trouble or hardship separating you from Christ's love"],["Genesis 28:15","God promising, 'I am with you and will watch over you'"]],
    health:[["Psalm 103:2–3","the LORD who forgives sins and heals diseases"],["Isaiah 40:29–31","strength renewed for those who wait on the LORD"],["Psalm 6:2","asking the LORD for mercy in weakness and troubled bones"],["Romans 8:26","the Spirit interceding with groanings when words fail"],["2 Corinthians 12:9","grace sufficient and power perfected in weakness"],["Psalm 73:26","God as strength of your heart when flesh fails"],["Matthew 9:12","Jesus coming for the sick, not the healthy"],["Jeremiah 17:14","praying, 'Heal me, LORD, and I will be healed'"]],
    sleep:[["Psalm 3:5","lying down, sleeping and waking because the LORD sustains you"],["Psalm 127:2","God granting sleep to those He loves"],["Isaiah 26:3","perfect peace for the mind stayed on God"],["Psalm 91:1–6","resting in the shadow of the Almighty, unafraid of night terrors"],["Psalm 63:6–7","remembering God through the night watches, helped by His wings"],["John 14:27","Christ's peace given, hearts not troubled or afraid"],["Psalm 121:3–4","the Keeper of Israel neither slumbering nor sleeping"],["Proverbs 3:21–24","sound wisdom making sleep sweet and unafraid"]],
    purpose_decisions:[["Proverbs 19:21","many plans in a heart, but the LORD's purpose prevailing"],["Isaiah 30:21","hearing a voice behind you saying, 'This is the way; walk in it'"],["Psalm 37:23–24","the LORD making firm the steps of the one who delights in Him"],["Ephesians 2:10","being God's workmanship, created for good works prepared in advance"],["Romans 8:28","God working in all things for the good of those who love Him"],["James 4:13–15","holding plans humbly: 'If the Lord wills, we will live and do this'"],["Psalm 32:8","God instructing and teaching you in the way you should go"],["Jeremiah 29:11–13","God's plans and seeking Him with all your heart, spoken to exiles"]],
    family:[["Deuteronomy 6:6–7","teaching God's words diligently to your children at home and on the road"],["Psalm 127:3","children as a heritage and reward from the LORD"],["Proverbs 22:6","training a child in the way he should go"],["Ephesians 6:1–4","children honouring parents and fathers not provoking children"],["Colossians 3:21","fathers not embittering their children"],["Isaiah 54:13","children taught by the LORD, with great peace"],["Psalm 128:1–4","the blessing of the household that fears the LORD"],["Joshua 24:15","choosing this day whom your household will serve"]],
    anger:[["Proverbs 14:29","patience bringing understanding; quick temper displaying folly"],["Ecclesiastes 7:9","anger lodging in the heart of fools, so not being quickly provoked"],["Psalm 37:8","refraining from anger and forsaking wrath"],["Romans 12:21","overcoming evil with good instead of being overcome by it"],["Matthew 5:21–24","anger and insult taken seriously by Jesus, reconciliation urged"],["Proverbs 29:11","the wise quietly holding back anger instead of venting it"],["Galatians 5:22–23","the Spirit's fruit: patience, gentleness and self-control"],["2 Timothy 2:24–25","the Lord's servant not quarrelling, but gently instructing"]],
    habit_temptation:[["Psalm 119:11","hiding God's word in your heart so as not to sin"],["Romans 6:12–14","not letting sin reign, but offering yourself to God"],["Titus 2:11–12","grace teaching us to say no to ungodliness"],["Hebrews 12:1–2","throwing off everything that hinders and fixing eyes on Jesus"],["Galatians 6:7–9","sowing to the Spirit and not giving up doing good"],["Romans 13:14","clothing yourself with Christ and making no provision for the flesh"],["James 4:7–8","submitting to God, resisting the devil, drawing near to God"],["2 Corinthians 10:5","taking every thought captive to obey Christ"]],
    faith_doubt:[["Hebrews 11:1","faith as confidence in what we hope for and assurance about what we do not see"],["Romans 10:17","faith coming by hearing the message of Christ"],["Isaiah 40:31","those who hope in the LORD renewing their strength"],["Psalm 77:11–12","remembering the deeds of the LORD when the night is long"],["John 6:68","Peter's answer: 'Lord, to whom shall we go? You have the words of eternal life'"],["Jude 22–23","being merciful to those who doubt"],["2 Corinthians 5:7","walking by faith, not by sight"],["Psalm 73:23–26","being continually with God, held by His right hand"]],
    gratitude:[["Psalm 107:1","giving thanks to the LORD, for He is good and His love endures forever"],["Colossians 3:17","doing everything in Jesus' name, giving thanks to God"],["Ephesians 5:20","always giving thanks to God the Father for everything"],["Psalm 136:1","thanks to the LORD whose love endures forever"],["1 Chronicles 16:34","giving thanks and calling on His name among the peoples"],["Psalm 92:1–2","declaring God's love in the morning and faithfulness at night"],["Psalm 103:2","not forgetting all His benefits"],["Philippians 4:6","presenting requests to God with thanksgiving"]],
    general:[["Genesis 1:27","being created in the image of God"],["Psalm 19:1","the heavens declaring the glory of God"],["Micah 6:8","acting justly, loving mercy and walking humbly with God"],["John 10:10","Jesus coming so that we may have life abundantly"],["Romans 15:13","the God of hope filling you with joy and peace"],["Isaiah 43:19","God doing a new thing and making a way in the wilderness"],["Psalm 118:24","rejoicing in the day the LORD has made"],["Matthew 22:37–39","loving God with all your heart and your neighbour as yourself"]]
  };
  for (const topicId of Object.keys(EXTRA_VERSES)) {
    for (const pair of EXTRA_VERSES[topicId]) {
      if (!VERSE_GIST[pair[0]]) VERSE_GIST[pair[0]] = pair[1];
    }
  }

  const OT_BOOKS = ["Genesis","Exodus","Leviticus","Numbers","Deuteronomy","Joshua","Judges","Ruth","1 Samuel","2 Samuel","1 Kings","2 Kings","1 Chronicles","2 Chronicles","Ezra","Nehemiah","Esther","Job","Psalm","Psalms","Proverbs","Ecclesiastes","Song of Songs","Isaiah","Jeremiah","Lamentations","Ezekiel","Daniel","Hosea","Joel","Amos","Obadiah","Jonah","Micah","Nahum","Habakkuk","Zephaniah","Haggai","Zechariah","Malachi"];
  function isOldTestament(ref) {
    return OT_BOOKS.some(function(book){ return String(ref).indexOf(book + " ") === 0; });
  }

  /* Pull the concrete thing the user actually mentioned, so the reply
     speaks about their presentation / rent / mother — not a generic burden. */
  const DETAIL_PATTERNS = [
    [/\bpresentation\b[^.?!]*/i, "your presentation"],
    [/\binterview\b[^.?!]*/i, "your interview"],
    [/\bexam(s)?\b[^.?!]*/i, "your exam"],
    [/\b(my )?(boss|manager)\b[^.?!]*/i, "things with your manager"],
    [/\b(work|job|office|business|career)\b[^.?!]*/i, "your work"],
    [/\b(money|finances?|income|expenses?)\b[^.?!]*/i, "this money pressure"],
    [/\b(fight|argument|conflict|quarrel)\b[^.?!]*/i, "this conflict"],
    [/\b(grief|grieving|mourning)\b[^.?!]*/i, "this grief"],
    [/\b(lonely|loneliness|alone)\b[^.?!]*/i, "this loneliness"],
    [/\b(guilty|guilt|shame|ashamed|regret)\b[^.?!]*/i, "this guilt you are carrying"],
    [/\b(angry|anger|furious|resentment)\b[^.?!]*/i, "this anger"],
    [/\b(doubt|doubting|unbelief)\b[^.?!]*/i, "these doubts"],
    [/\b(rent|emi|loan|debt|mortgage|bills?|salary)\b[^.?!]*/i, "this money pressure"],
    [/\b(surgery|operation)\b[^.?!]*/i, "the surgery"],
    [/\b(hospital|diagnosis|treatment|chemo\w*)\b[^.?!]*/i, "this hospital situation"],
    [/\b(my )?(mother|mom|father|dad|parents?|son|daughter|child|children|brother|sister|husband|wife|partner)\b[^.?!]*/i, null],
    [/\b(breakup|broke up|divorce|separation)\b[^.?!]*/i, "this breakup"],
    [/\b(lost my job|fired|laid off|unemployed)\b[^.?!]*/i, "losing your job"],
    [/\b(funeral|passed away|died|death)\b[^.?!]*/i, "this loss"],
    [/\b(can'?t sleep|insomnia|awake all night|nightmare)\b[^.?!]*/i, "these sleepless nights"],
    [/\b(addiction|drinking|gambling|porn\w*|smoking|relapse)\b[^.?!]*/i, "this habit you keep returning to"],
    [/\b(tomorrow|tonight|next week|this week)\b/i, null]
  ];

  const BIBLE_NAMES = new Set(["jesus","god","moses","david","paul","peter","mary","ruth","esther","jonah","joseph","daniel","thomas","elijah","abraham","job","john","matthew","mark","luke","james","isaiah","jeremiah","samuel","solomon","adam","eve","noah","sarah","isaac","jacob","rachel","leah","hannah","martha","lazarus","timothy","barnabas","silas","lydia","naomi","gideon","samson","cain","abel","pharaoh","herod","pilate","judas","stephen","philip","andrew","simon","zachariah","elizabeth","anna","simeon","nicodemus","zacchaeus","bartimaeus","cornelius","onesimus","philemon","abigail","hezekiah","naaman","elisha","habakkuk","miriam","aaron","joshua","caleb","deborah","jael","boaz","elkanah","eli","saul","jonathan","absalom","bathsheba","nathan","rehoboam","jeroboam","ahab","jezebel","jehoshaphat","manasseh","josiah","nehemiah","ezra","mordecai","vashti","haman","job","eliphaz","bildad","zophar","asaph","korah","balaam","balak","rahab","achan","ehud","shamgar","jephthah","delilah","peninnah","ichabod","hophni","phinehas","abner","ish-bosheth","mephibosheth","uriah","joab","amnon","tamar","adijah","solomon","sheba","jeroboam","nadab","baasha","omri","micaiah","hazael","jehu","athaliah","joash","amaziah","uzziah","jotham","ahaz","sennacherib","rabshakeh","isaiah","merodach","manasseh","amon","josiah","jehoahaz","jehoiakim","jehoiachin","zedekiah","nebuchadnezzar","belshazzar","darius","cyrus","artaxerxes","xerxes","haggai","zechariah","malachi","micah","nahum","zephaniah","obadiah","joel","amos","hosea","gomer","lo-ruhamah","lo-ammi","jezreel","ephraim","judah","benjamin","levi","simeon","reuben","gad","asher","naphtali","dan","issachar","zebulun","manasseh","ephraim","dinah","shechem","hamor","esau","edom","ishmael","hagar","keturah","lot","sodom","gomorrah","melchizedek","abimelech","isaac","rebekah","laban","bilhah","zilpah","potiphar","asenath","ephraim","manasseh","goshen","midian","jethro","zipporah","gershom","eliezar","korah","dathan","abiram","balak","balaam","phinehas","eleazar","ithamar","nadab","abihu","bezalel","oholiab","hur","caleb","joshua","rahab","achan","ai","gibeon","adoni-zedek","og","sihon","balak","midian","moab","ammon","edom","philistines","goliath","achish","abigail","nabal","michal","merab","jonathan","saul","david","joab","abishai","asahel","abner","ishbosheth","mephibosheth","ziba","shimei","absalom","ahithophel","hushai","zadok","abiathar","bathsheba","uriah","nathan","solomon","adijah","joab","shimei","hushai","ahimaaz","jonathan","ittai","barzillai","chimham","sheba","amasa","joab","abishai","benaiah","ira","gareb","eleazar","shammah","eleazar","dodai","shammah","agee","eleazar","shammah","shammah","eleazar","dodai","shammah","agee"]);

  function extractDetails(text) {
    const details = [];
    const raw = String(text || "");
    const when = raw.match(/\b(tomorrow morning|tomorrow evening|tomorrow night|tomorrow|tonight|this evening|this morning|next week|this week|next month|today|at \d{1,2}(:\d{2})?\s*(am|pm)?)\b/i);
    for (const pair of DETAIL_PATTERNS) {
      const match = raw.match(pair[0]);
      if (!match) continue;
      let label = pair[1];
      if (!label) {
        const word = match[0].toLowerCase().replace(/^(my)\s+/, "");
        if (/^(tomorrow|tonight|next|this|today)/.test(word)) continue;
        const fw = word.split(/\s+/)[0]; label = (fw==="wife"||fw==="husband"||fw==="partner") ? "things between you and your " + fw : "your " + fw;
      }
      if (when && /presentation|interview|exam|surgery|operation|appointment|meeting|deadline/.test(label) && !label.includes(when[0].toLowerCase())) {
        label = label + " " + when[0].toLowerCase();
      }
      if (!details.includes(label)) details.push(label);
      if (details.length >= 3) break;
    }
    /* A named person: "my sister Priya", "for Rahul", "with Sarah" —
       but never a Bible figure the user is asking about. */
    const named = raw.match(/\b(?:[Mm]y\s+(?:sister|brother|mother|father|mom|dad|wife|husband|son|daughter|friend|boss|manager|partner|child)\s+|[Ff]or\s+|[Ww]ith\s+|[Aa]bout\s+)([A-Z][a-z]{2,15})\b/);
    if (named && !BIBLE_NAMES.has(named[1].toLowerCase())) {
      const label = named[1];
      if (!details.some(function(d){ return d.toLowerCase().includes(label.toLowerCase()); })) details.splice(Math.min(1, details.length), 0, label);
    }
    /* A concrete amount / date / duration the user actually gave. */
    const amount = raw.match(/\b(?:rs\.?|inr|₹|\$|usd)?\s?\d[\d,]{2,}\b/i);
    if (amount && details.length < 3 && /\b(rent|loan|debt|emi|bill|salary|money|pay|due|fee|fees)\b/i.test(raw)) {
      details.push("the " + amount[0].trim() + " hanging over you");
    }
    return details.slice(0, 3);
  }

  /* The user's own clause after because/when/about/that — their words,
     lightly trimmed, so the reply can mirror their actual situation. */
  function extractClause(text) {
    const raw = String(text || "").replace(/\s+/g, " ").trim();
    const patterns = [
      /\bbecause\s+([^.?!]{8,90})/i,
      /\bwhen\s+([^.?!]{8,90})/i,
      /\bworried about\s+([^.?!]{5,80})/i,
      /\bafraid (?:of|that)\s+([^.?!]{5,80})/i,
      /\babout\s+([^.?!]{8,80})/i,
      /\bthat\s+([^.?!]{10,90})/i
    ];
    for (const pattern of patterns) {
      const match = raw.match(pattern);
      if (match) {
        let clause = match[1].trim().replace(/[,;]+$/, "");
        clause = clause.replace(/\bplease\b.*$/i, "").trim();
        if (clause.split(" ").length >= 3) return clause;
      }
    }
    return "";
  }

  function userEcho(text) {
    let clean = String(text || "").replace(/\s+/g, " ").trim();
    clean = clean.replace(/^(please\s+)?(pray for me|help me|i need prayer)[,.]?\s*/i, "");
    if (clean.length > 110) clean = clean.slice(0, 107).replace(/\s+\S*$/, "") + "…";
    return clean;
  }

  /* Session context: follow-ups like "still can't sleep" or "tell me more"
     continue the previous theme instead of restarting from a template. */
  const sessionTurns = [];
  function previousTurn(options) {
    if (options && Array.isArray(options.history) && options.history.length) {
      const users = options.history.filter(function(h){ return h && (h.role === "user") && h.content; });
      if (users.length) return { text: users[users.length - 1].content };
    }
    return sessionTurns.length ? sessionTurns[sessionTurns.length - 1] : null;
  }

  function isFollowUp(text, analysis) {
    const clean = normalize(text);
    if (!clean) return false;
    if (/\b(still|again|more|that|it|this|same|also|and then|what about|how about|tell me more|go on|continue|pray again|another|else)\b/.test(clean) && clean.split(" ").length <= 10) return true;
    return clean.split(" ").length <= 4 && analysis.confidence < 0.5;
  }

  const OFF_TOPIC = [
    /\b(write|debug|fix|generate)\b.*\b(code|program|script|function|app|website)\b/i,
    /\b(stock|crypto|bitcoin|share price|trading tip|which stock)\b/i,
    /\b(weather|forecast|temperature outside)\b/i,
    /\b(cricket|football|match score|who won)\b/i,
    /\b(buy|order|shopping|discount|coupon|best phone|laptop price)\b/i,
    /\b(homework|solve this equation|essay for school|assignment answers)\b/i,
    /\b(movie|song lyrics|celebrity|latest news|election result)\b/i
  ];
  function isOffTopic(text) {
    if (/\b(bible|jesus|god|scripture|verse|pray|psalm|gospel|church|faith)\b/i.test(text)) return false;
    return OFF_TOPIC.some(function(pattern){ return pattern.test(text); });
  }

  const PEOPLE = {
    moses:"Moses led Israel out of Egypt, received the Law on Sinai, and interceded for a complaining people for forty years (Exodus–Deuteronomy). He also doubted his own speaking ability at the burning bush — God used him anyway.",
    david:"David went from shepherd boy who faced Goliath (1 Samuel 17) to king, psalm-writer, and a man who fell badly and repented deeply (Psalm 51). Scripture calls him a man after God's own heart, not a man without failure.",
    paul:"Paul persecuted the early church, met the risen Jesus on the Damascus road (Acts 9), and became the apostle who carried the gospel across the Roman world and wrote much of the New Testament.",
    peter:"Peter was a fisherman who confessed Jesus as the Christ, denied Him three times, was restored by Him (John 21), and preached at Pentecost (Acts 2).",
    mary:"Mary, the mother of Jesus, received the angel's announcement with 'let it be to me according to your word' (Luke 1:38) and stood near the cross when others fled (John 19).",
    ruth:"Ruth, a Moabite widow, clung to Naomi with 'where you go, I will go' (Ruth 1:16) and became an ancestor of King David and of Jesus.",
    esther:"Esther, a Jewish queen in Persia, risked her life to save her people, after fasting and prayer (Esther 4).",
    jonah:"Jonah ran from God's call, was swallowed by a great fish, preached to Nineveh, and then argued with God about mercy (Jonah 1–4).",
    joseph:"Joseph was sold by his brothers, served faithfully in prison, and rose to govern Egypt, later telling his brothers that what they meant for evil, God meant for good (Genesis 50:20).",
    daniel:"Daniel kept praying openly in Babylon even when it meant the lions' den, and God shut the lions' mouths (Daniel 6).",
    thomas:"Thomas doubted the resurrection until Jesus showed him His wounds; his answer was 'My Lord and my God' (John 20:28).",
    elijah:"Elijah called down fire on Carmel, then fled in fear and exhaustion; God fed him, let him rest, and spoke in a gentle whisper (1 Kings 18–19).",
    abraham:"Abraham left his country at God's word, believed God's promise of descendants, and is called the father of faith (Genesis 12–22; Romans 4).",
    job:"Job lost everything and argued honestly with God through his suffering; God answered from the whirlwind and restored him (Job 38–42)."
  };
  function personAnswer(text) {
    const clean = normalize(text);
    if (!/\b(who|tell me about|about|story of)\b/.test(clean)) return null;
    for (const name of Object.keys(PEOPLE)) {
      if (hasTerm(clean, name)) return { name:name, reply:PEOPLE[name] };
    }
    return null;
  }

  /* ---- Combinatorial variation banks ---------------------------------
     Every block of a reply is assembled from independent banks, so the
     number of distinct replies per theme is the product of the bank
     sizes (openings x incidents x verses x prayer clauses x closings
     x structures) — effectively infinite, with anti-repeat memory on
     top so consecutive answers never reuse the same components. */
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function detailOr(ctx, fallback) { return ctx.detail || fallback; }

  const OPENING_BUILDERS = [
    function(c){ return "Thank you for saying this plainly. " + (c.detail ? cap(c.detail) + " is not a small thing to carry, and Scripture does not treat it as small either." : "You do not need polished words before God hears you."); },
    function(c){ return c.echo ? "I hear you: \u201C" + c.echo + "\u201D Let us stay with exactly that, inside what the Bible actually says." : "Let us stay with exactly what you brought, inside what the Bible actually says."; },
    function(c){ return c.clause ? "You named the heart of it yourself — " + c.clause + ". That is where we will pray, not around it." : "You named something real just now. That is where we will pray, not around it."; },
    function(c){ return "Before any verse, this: you are not bringing " + detailOr(c, "this") + " to a distant God. The Bible's God draws near first."; },
    function(c){ return (c.followUp ? "We are continuing, not restarting. " : "") + "What you are facing — " + detailOr(c, "this season") + " — has a counterpart in Scripture, and it is worth seeing."; },
    function(c){ return "Sit with this for a moment: the God who spoke to frightened, grieving, failing people in the Bible is the same God listening to you about " + detailOr(c, "this") + " right now."; },
    function(c){ return c.detail ? "Let us put " + c.detail + " on the table before God, by name, the way the psalmists put their exact trouble before Him." : "Let us put this before God by name, the way the psalmists put their exact trouble before Him."; },
    function(c){ return "You do not have to sound strong here. " + cap(detailOr(c, "what you described")) + " can be brought to God exactly as it is."; },
    function(c){ return "There is a pattern in the Bible for moments like this" + (c.detail ? " — and " + c.detail + " fits it more closely than you might expect." : "."); },
    function(c){ return c.emotion !== "unspecified" ? "The " + c.emotion + " underneath your words matters. Scripture never tells people to hide that part from God." : "The feeling underneath your words matters. Scripture never tells people to hide that part from God."; },
    function(c){ return "Start here: God is not waiting for you to fix " + detailOr(c, "this") + " before He will listen. In the Bible He listens first."; },
    function(c){ return c.secondDetail ? "Two things are tangled together for you — " + c.detail + " and " + c.secondDetail + ". God is not confused by either of them." : "One thing at a time, then. God is not confused by what feels tangled to you."; },
    function(c){ return "If we open the Bible beside " + detailOr(c, "your situation") + ", we will not find a slogan. We will find people who stood where you are standing."; },
    function(c){ return "Your words deserve a real answer, not a repeated one. So let us look at what God actually did in a moment like " + detailOr(c, "yours") + "."; },
    function(c){ return "Breathe first. Then let Scripture speak to " + detailOr(c, "this") + " — slowly, and by name."; },
    function(c){ return c.intensity === "high" ? "This feels urgent, so we will keep it simple and close to Scripture: one incident, one verse, one prayer, one step." : "We will keep this close to Scripture: one incident, one verse, one prayer, one honest step."; },
    function(c){ return "The Bible is honest about " + String(c.topicLabel || "this").toLowerCase() + ". It never pretends God's people were spared it — it shows how God met them inside it."; },
    function(c){ return c.detail ? cap(c.detail) + " — let us not rush past those words. God does not." : "Let us not rush past what you said. God does not."; },
    function(c){ return "Here is a place to stand while " + detailOr(c, "this") + " is still unresolved: God's character does not change with your circumstances."; },
    function(c){ return "You came for prayer, so we will pray — but first let a Bible story sit beside " + detailOr(c, "your story") + ", because that is how Scripture comforts."; },
    function(c){ return "Nothing you said is too ordinary or too messy for prayer. " + (c.detail ? cap(c.detail) + " belongs in the conversation with God." : "It belongs in the conversation with God."); },
    function(c){ return "Let us name it the way you did" + (c.echo ? ": \u201C" + c.echo + "\u201D" : "") + " — and then let God answer from His Word, not from our fears."; },
    function(c){ return "There is no need to tidy this up first. The psalms begin mid-crisis, and so can we, with " + detailOr(c, "this") + "."; },
    function(c){ return "What if " + detailOr(c, "this") + " is not a sign God has stepped back, but the very place He intends to meet you? Scripture is full of exactly that reversal."; }
  ];

  const INCIDENT_BRIDGES = [
    function(c){ return "Think of " + c.incident.who + " (" + c.incident.ref + ")."; },
    function(c){ return "Scripture tells of " + c.incident.who + " (" + c.incident.ref + ")."; },
    function(c){ return "There is an incident worth sitting with: " + c.incident.who + " (" + c.incident.ref + ")."; },
    function(c){ return "Open " + c.incident.ref + " in your mind — " + c.incident.who + "."; },
    function(c){ return "You are not the first to stand here. Consider " + c.incident.who + " (" + c.incident.ref + ")."; },
    function(c){ return "The " + (isOldTestament(c.incident.ref) ? "Old" : "New") + " Testament gives us " + c.incident.who + " (" + c.incident.ref + ")."; },
    function(c){ return "Let this scene stand beside yours: " + c.incident.who + " (" + c.incident.ref + ")."; },
    function(c){ return "God has met this kind of moment before — see " + c.incident.who + " (" + c.incident.ref + ")."; }
  ];

  const INCIDENT_APPLICATIONS = [
    function(c){ return "Notice the order: God drew near before the situation changed. That order can hold for " + detailOr(c, "you") + " too."; },
    function(c){ return "The point is not that your story will copy theirs, but that the same God is present in " + detailOr(c, "this") + "."; },
    function(c){ return "What God did there tells you something about who He is here, with " + detailOr(c, "this") + " still unresolved."; },
    function(c){ return "Their turning point began with honesty before God, not with having everything sorted. Yours can begin the same way."; },
    function(c){ return "Hold that scene next to " + detailOr(c, "your situation") + " for a moment. The distance between them is smaller than it feels."; },
    function(c){ return "Scripture kept this incident for people in your exact kind of night. You are allowed to borrow its hope."; },
    function(c){ return "God did not wait for perfect faith there, and He is not waiting for it from you now."; },
    function(c){ return "That is not a formula; it is a portrait of God's character. Portraits are for trusting, especially with " + detailOr(c, "this") + "."; },
    function(c){ return "See how practical God's care was — food, sleep, a word, a person sent. Watch for His practical care around " + detailOr(c, "this") + " too."; },
    function(c){ return "Their story did not end where the fear said it would. Neither, necessarily, will yours."; },
    function(c){ return "If God could work inside that mess, " + detailOr(c, "your situation") + " is not outside His reach."; },
    function(c){ return "Let their experience lend you language for prayer when your own words run out."; }
  ];

  const VERSE_INTROS = [
    function(c){ return c.verse + " speaks of " + c.verseGist + "."; },
    function(c){ return "Hold on to " + c.verse + " — " + c.verseGist + "."; },
    function(c){ return "One verse to carry into " + detailOr(c, "this") + ": " + c.verse + ", " + c.verseGist + "."; },
    function(c){ return "Read " + c.verse + " slowly in the Bible reader. Its heart is " + c.verseGist + "."; },
    function(c){ return "Scripture anchors this in " + c.verse + ": " + c.verseGist + "."; },
    function(c){ return "Let " + c.verse + " have a say here — " + c.verseGist + "."; },
    function(c){ return "There is a promise shaped for this: " + c.verse + ", " + c.verseGist + "."; },
    function(c){ return "When the loudest thought returns, answer it with " + c.verse + " — " + c.verseGist + "."; },
    function(c){ return "The " + (isOldTestament(c.verse) ? "Old" : "New") + " Testament says it plainly in " + c.verse + ": " + c.verseGist + "."; },
    function(c){ return "Keep " + c.verse + " close tonight. It is about " + c.verseGist + "."; },
    function(c){ return "This is not positive thinking; it is a written promise — " + c.verse + ", " + c.verseGist + "."; },
    function(c){ return "Underline " + c.verse + " in your mind: " + c.verseGist + "."; }
  ];

  const PRINCIPLES = [
    "God's nearness in Scripture is rarely loud; it is steady, personal and timed to the need.",
    "In the Bible, waiting is never empty time — it is where trust is formed.",
    "Scripture separates what belongs to you from what belongs to God, and peace lives in that separation.",
    "God often answers through ordinary means — a person, a meal, sleep, a next small obedience — not only through the spectacular.",
    "The Bible never asks you to call pain good. It asks you to bring pain to a good God.",
    "Faith in Scripture is usually one obedient step taken before the whole road is visible.",
    "God's people in the Bible lamented honestly and still belonged to Him. Honesty is not unbelief.",
    "What God has done before is the Bible's own argument for trusting Him now.",
    "Grace in Scripture arrives before improvement, not as a reward for it.",
    "The God of the Bible works in both testaments with the same character: holy, merciful and near.",
    "Peace in Scripture is a Person's presence before it is a change of circumstances.",
    "God is not in a hurry, and He is never late — the Bible's timing stories insist on both.",
    "Repentance, rest, reconciliation, provision: God meets the actual need, not a religious performance of it.",
    "You are known by name in Scripture's story, not processed as a crowd.",
    "The Bible's hope is anchored in resurrection, so no present chapter gets to call itself the ending.",
    "Small faithfulness, repeated daily, is how most Bible stories actually turn.",
    "God hears prayers that are mostly tears. Several psalms are exactly that.",
    "In Scripture, being corrected by God and being loved by God are never opposites.",
    "The wilderness in the Bible is a place God leads people through, not a place He abandons them in.",
    "God's promises are not fragile. They survive your worst week."
  ];

  const PRAYER_ADDRESSES = ["Lord Jesus","Father","Lord","Gracious Father","Lord God","Abba Father","Merciful Lord","Faithful God","God of all comfort","Shepherd of my soul"];
  const PRAYER_ACKS = [
    function(c){ return "You see " + detailOr(c, "what I am carrying") + " more clearly than I do."; },
    function(c){ return "I bring You " + detailOr(c, "this") + " exactly as it is, without dressing it up."; },
    function(c){ return "You already know the part I cannot put into words."; },
    function(c){ return "I come to You tired of carrying " + detailOr(c, "this") + " alone."; },
    function(c){ return "Thank You that You listen before You instruct."; },
    function(c){ return "You have met Your people in moments like this before; meet me here too."; },
    function(c){ return "I do not understand all of " + detailOr(c, "this") + ", but I know Your character."; },
    function(c){ return "Here is my honest heart about " + detailOr(c, "this") + " — no pretending."; },
    function(c){ return "You are near, even when I feel far from You because of " + detailOr(c, "this") + "."; },
    function(c){ return "I place " + detailOr(c, "this") + " in Your hands, where it belongs."; }
  ];
  const TOPIC_PETITIONS = {
    anxiety:["quiet my racing thoughts with Your peace","teach my heart to trust You one hour at a time","steady me when fear speaks louder than truth","guard my mind tonight as You promised","replace dread about tomorrow with grace for today","help me breathe, pray, and take only the next step"],
    work_finance:["provide what is needed, in Your way and time","give wisdom for every decision about money and work","open the right door and close the wrong ones","keep shame away from honest work and honest need","teach me contentment while I work faithfully","bless the work of my hands and guide my planning"],
    grief:["comfort me in the waves of grief as they come","be near in the empty places this loss has left","give me people who will sit with me, not rush me","hold my memories with tenderness","carry me through the ordinary days that hurt most","keep hope of resurrection alive in my sorrow"],
    relationships:["give me words that are true and gentle","show me my part, and give me courage to own it","soften hearts — mine first","teach me to listen before I defend","make a way for reconciliation where it is possible","guard this relationship from pride and old wounds"],
    guilt_forgiveness:["forgive me and cleanse my conscience","give me courage to confess and make repair where I can","silence the accuser with Your finished work","create in me a clean heart and renew a right spirit","teach me to receive grace instead of punishing myself","turn this failure into humility, not hiding"],
    forgiving_others:["help me forgive the person who hurt me, as You forgave me","loosen bitterness and resentment from my heart","teach me mercy without denying the truth","give me wisdom about boundaries, trust and repair","heal the wound their actions left in me","keep revenge out of my hands and in Yours"],
    loneliness:["remind me that I am seen and known by You","bring the right people into my life in Your time","fill the quiet rooms with Your presence","give me courage to reach out instead of withdrawing","heal the places where rejection taught me to hide","set me in a family of faith where I belong"],
    health:["touch the body that needs healing with Your mercy","guide the doctors and every treatment decision","give strength for today and rest for tonight","calm the fear that comes with waiting for answers","sustain those who are caring and being cared for","be my strength when my body feels weak"],
    sleep:["quiet my mind and let my body rest","take the worries I keep rehearsing tonight","guard my sleep and my dreams","teach me to leave tomorrow with You","renew my strength while I sleep","let Your peace settle over this room"],
    purpose_decisions:["show me the next step, even if not the whole road","give wisdom generously, as You promised","close doors that are not from You","give courage to obey what You make clear","free me from deciding out of fear or pride","confirm Your direction through Scripture and wise counsel"],
    family:["bless and protect my family, near and far","give patience where we keep hurting each other","heal old patterns and start new ones","give wisdom for every family decision","keep love stronger than our disagreements","be present in our home in ordinary moments"],
    anger:["cool my anger before it becomes harm","show me the hurt underneath this rage","give me a gentle answer instead of a cutting one","teach me to leave vengeance in Your hands","guard my tongue and my hands today","turn this energy toward repair, not revenge"],
    habit_temptation:["break the pull of this habit by Your Spirit","give me an escape route and the will to take it","surround me with people who will help me stand","replace this craving with hunger for You","forgive my relapses and teach me to rise quickly","make new patterns stronger than old ones"],
    faith_doubt:["meet me in my questions without shaming me","help my unbelief where faith feels thin","remind me of what You have already done","give me honest answers through Your Word","keep me close while I wrestle","turn doubt into deeper, truer trust"],
    gratitude:["thank You for mercies I almost missed","keep my heart awake to Your goodness","teach me to give as freely as I have received","let gratitude guard me from envy and fear","multiply this thanksgiving into generosity","thank You for being faithful in every season"],
    general:["give wisdom for what belongs to me and peace about what does not","meet me in this situation with Your presence","show me the next faithful step","hold what I cannot control","speak through Your Word to my exact need","let Your peace rule in my heart today"]
  };
  const PRAYER_DETAIL_PETITIONS = [
    function(c){ return "Especially, Lord, walk with me through " + c.detail + "."; },
    function(c){ return "You know what " + c.detail + " is costing me; carry what I cannot."; },
    function(c){ return "Be present in " + c.detail + " — before, during and after."; },
    function(c){ return "Give what is needed for " + c.detail + ", in Your way and time."; },
    function(c){ return "Do not let " + c.detail + " have the final word over my heart."; },
    function(c){ return "Prepare me, and prepare the way, for " + c.detail + "."; },
    function(c){ return "Meet every person touched by " + c.detail + " with Your mercy."; },
    function(c){ return "Turn " + c.detail + " into a place where I see Your faithfulness."; }
  ];
  const PRAYER_SURRENDERS = [
    "I entrust the outcome to You, because You are good.",
    "Not my will, but Yours be done — and give me peace with that.",
    "I release what I cannot control into Your capable hands.",
    "Teach me to wait without despairing.",
    "Whatever tomorrow holds, hold me.",
    "Let Your Word, not my fear, interpret this season.",
    "I choose trust again, even before I see the answer.",
    "Keep me close to You through all of it.",
    "Do in me what I cannot do in myself.",
    "Your grace is enough for this, and for me."
  ];
  const PRAYER_CLOSINGS = ["In Jesus' name, Amen.","Through Jesus Christ our Lord, Amen.","In the name of Jesus, Amen.","Amen — and thank You for hearing me.","I pray this trusting Your love. Amen.","In Jesus' name I pray, Amen."];

  function buildPrayer(ctx, rng, recent) {
    const address = PRAYER_ADDRESSES[Math.floor(rng() * PRAYER_ADDRESSES.length)];
    const ack = PRAYER_ACKS[Math.floor(rng() * PRAYER_ACKS.length)](ctx);
    const petitions = TOPIC_PETITIONS[ctx.topicId] || TOPIC_PETITIONS.general;
    const chosenPetitions = shuffled(petitions, rng).slice(0, 2 + Math.floor(rng() * 2));
    const ackJoined = /^I\b/.test(ack) ? ack : ack.charAt(0).toLowerCase() + ack.slice(1);
    const parts = [address + ", " + ackJoined];
    parts.push("Please " + chosenPetitions.join(", and ") + ".");
    if (ctx.detail && rng() < 0.85) {
      parts.push(PRAYER_DETAIL_PETITIONS[Math.floor(rng() * PRAYER_DETAIL_PETITIONS.length)](ctx));
    }
    if (rng() < 0.7) {
      parts.push("Your Word speaks of " + ctx.verseGist + " (" + ctx.verse + ") — let that be true in me.");
    }
    parts.push(PRAYER_SURRENDERS[Math.floor(rng() * PRAYER_SURRENDERS.length)]);
    parts.push(PRAYER_CLOSINGS[Math.floor(rng() * PRAYER_CLOSINGS.length)]);
    const prayer = parts.join(" ");
    return { text:prayer, id:String(stableHash(prayer)) };
  }

  const GENERIC_STEPS = [
    function(c){ return "Write " + detailOr(c, "the burden") + " in one sentence, pray over that sentence, then choose the smallest action that is actually yours to take."; },
    function(c){ return "Read " + c.verse + " aloud twice — once slowly, once as a prayer with your own name in it."; },
    function(c){ return "Tell one trusted person the truth about " + detailOr(c, "this") + " today; Scripture's comfort often arrives wearing a friend's face."; },
    function(c){ return "Before the next worry spiral, set a timer for five minutes of prayer instead of rehearsing outcomes."; },
    function(c){ return "Open the Bible reader to " + c.incident.ref + " and read the whole incident, not only the summary here."; },
    function(c){ return "Do the next ordinary faithful thing — eat, rest, send the message, make the call — and entrust the rest to God."; },
    function(c){ return "Write down one way God has helped you before. Ebenezer stones are for nights like this."; },
    function(c){ return "If " + detailOr(c, "this") + " needs a practical step today, take the smallest version of it before evening."; },
    function(c){ return "Put the phone down for ten minutes and sit with " + c.verse + " instead of the news of your fears."; },
    function(c){ return "Pray the prayer above once more, slowly, pausing at the line that touches " + detailOr(c, "this") + " most."; },
    function(c){ return "Ask: what is mine to do, what is God's to do, and what is simply to be waited through? Act only on the first."; },
    function(c){ return "End today by naming three mercies, however small. Gratitude is a discipline before it is a feeling."; }
  ];

  const CLOSING_BUILDERS = [
    function(c){ return c.detail ? "Would you like us to pray once more, specifically for " + c.detail + ", or open " + c.verse + " together?" : "Which part of this feels heaviest right now? We can pray over that part by name."; },
    function(c){ return "Tell me more about " + detailOr(c, "what happened") + " whenever you are ready — I will stay inside Scripture with you."; },
    function(c){ return "Shall we look at " + c.incident.ref + " in full, or stay with prayer for " + detailOr(c, "this") + " a while longer?"; },
    function(c){ return "What would trusting God with " + detailOr(c, "this") + " look like in the next twenty-four hours?"; },
    function(c){ return "You do not have to carry the next hour alone. What is the very next thing in front of you?"; },
    function(c){ return "If you want, give me the next detail — the part you have not said yet — and we will bring that to God too."; },
    function(c){ return "Would a short prayer to repeat through the day help, or shall we study " + c.verse + " together?"; },
    function(c){ return "Stay here as long as you need. When you are ready, tell me what changed, even slightly."; },
    function(c){ return "Which line of that prayer do you most need to be true tonight?"; },
    function(c){ return "Shall we pray for the other people touched by " + detailOr(c, "this") + " as well?"; },
    function(c){ return "What is one thing you can thank God for in the middle of " + detailOr(c, "this") + ", however small?"; },
    function(c){ return "Do you want comfort, a plan for the next step, or simply to sit with Scripture a while? All three are allowed here."; },
    function(c){ return "When the fear returns — and it may — come back and we will open another passage. The Bible is not short of them."; },
    function(c){ return "Is there a name, a date, or a decision inside " + detailOr(c, "this") + " that we should pray over specifically?"; },
    function(c){ return "Let us end where Scripture ends so often: God is near. What shall we bring Him next?"; },
    function(c){ return "Would it help to hear how the other testament echoes this, or is one incident enough for now?"; }
  ];

  const CASUAL_VARIANTS = {
    greeting:[
      "Hello. I\u2019m here with you. We can talk, pray, or open Scripture together\u2014whatever feels most helpful right now.",
      "Peace to you. What is on your heart today\u2014a worry, a question, or something to thank God for?",
      "Hello, and welcome. Tell me what you are carrying, and we will bring it to God from His Word.",
      "Good to see you here. Shall we pray, study a passage, or simply talk first?",
      "Hello. The Bible is open and there is no hurry. Where would you like to begin?",
      "Peace be with you. What part of life needs God\u2019s Word spoken into it today?",
      "Hi there. You can bring the real thing here\u2014joy, grief, doubt, gratitude. What is it today?",
      "Hello. I live inside the Bible\u2019s world, Old and New Testament. What shall we look at together?"],
    howAreYou:[
      "I\u2019m here and ready to listen. What\u2019s on your mind today?",
      "Ready when you are. More importantly\u2014how are you, honestly?",
      "Here, with Scripture open. How is your heart doing today?",
      "I\u2019m well for a companion made of words and verses. Tell me how you are carrying things.",
      "Present and listening. What kind of day has it been for you?",
      "Here for you. Shall we start with how you are, or with a passage?"],
    identity:[
      "I\u2019m 1into1 with Jesus, a Scripture-guided Christian companion\u2014not Jesus himself. I can listen, help you pray, explore the Bible, or talk through what you\u2019re carrying.",
      "I\u2019m a Bible-only companion: my world is Scripture, Old and New Testament. I answer with Bible incidents, verses and prayer\u2014and I\u2019m honest about not being Jesus or a pastor.",
      "Think of me as a prayer companion built from the Bible. Bring a burden, a doubt or a thanksgiving, and I\u2019ll meet it with Scripture, not slogans.",
      "I\u2019m 1into1 with Jesus. I don\u2019t answer beyond the Bible\u2019s radius\u2014inside it, I\u2019ll pray with you, study with you and point you to the text itself."],
    thanks:[
      "You\u2019re welcome. I\u2019m here whenever you want to talk, pray, or look at Scripture together.",
      "Glad it helped. May the verse we touched stay with you through the day.",
      "Any time. God\u2019s Word is deep enough for every return visit.",
      "You\u2019re welcome. Come back with the next chapter of this, whenever it comes.",
      "Thank God, not me\u2014I only opened the Book. I\u2019m here when you need it again.",
      "You\u2019re welcome. Shall we end with a short blessing, or leave it here for now?"],
    bye:[
      "Take care. When you come back, we can continue from here.",
      "Go in peace. May the Lord bless you and keep you until we talk again.",
      "Goodbye for now. The same God who met you here goes with you.",
      "Rest well. Scripture will be here, and so will I.",
      "Until next time\u2014may God\u2019s peace guard your heart and mind.",
      "Take care, and carry one verse with you today."],
    talk:[
      "Of course. You don\u2019t have to turn everything into a prayer immediately. Tell me what\u2019s on your mind, and we can take it from there.",
      "Yes, let\u2019s talk. Start wherever it hurts or wherever it\u2019s confusing\u2014I\u2019ll listen first.",
      "Of course we can. No polished words needed; say it the way it actually is.",
      "I\u2019m listening. Talk first, Scripture and prayer when you\u2019re ready.",
      "Yes. Tell me the whole of it, in your own order. We\u2019ll find the Bible\u2019s word for it together."],
    frustrated:[
      "I hear that you\u2019re frustrated. I won\u2019t argue with you or force this into a prayer. If something in my response felt wrong, tell me what missed the mark and I\u2019ll try to respond more clearly within the Christian and Scripture-focused space.",
      "That\u2019s fair to say plainly. I won\u2019t fight you. If my last answer missed you, tell me what you actually needed and I\u2019ll answer from Scripture, differently.",
      "I hear you. No argument from me. We can stop, or you can tell me what felt wrong and we\u2019ll start that part again.",
      "Understood. I\u2019d rather be honest than defensive: tell me what you wanted from this conversation and I\u2019ll meet you there, inside the Bible\u2019s world."]
  };

  function variedReply(category) {
    sessionCounter += 1;
    const variants = CASUAL_VARIANTS[category] || [];
    const recent = recentComponents();
    const rng = rngFor(Date.now() + ":" + Math.random() + ":" + sessionCounter, "casual:" + category);
    const chosen = chooseAvoid(variants, rng, recent.signatures,
      function(variant){ return String(stableHash(variant)); });
    const signature = String(stableHash(chosen));
    sessionRecent.push({ signature:signature, components:{ opening:"casual:" + category } });
    if (sessionRecent.length > ANTI_REPEAT_WINDOW) sessionRecent.shift();
    return chosen;
  }

  function buildCasualExperience(text) {
    const clean = normalize(text);
    let category = "";
    if (/^(hi|hello|hey|hiya|good morning|good afternoon|good evening|shalom|peace)( there)?$/.test(clean)) category = "greeting";
    else if (/^(how are you|how are you doing|how is it going|hows it going|how have you been)$/.test(clean)) category = "howAreYou";
    else if (/^(who are you|what are you|what is this|what can you do|tell me about yourself)$/.test(clean)) category = "identity";
    else if (/^(thanks|thank you|thank you so much|thanks a lot|appreciate it)$/.test(clean)) category = "thanks";
    else if (/^(bye|goodbye|good night|see you|see you later|talk later)$/.test(clean)) category = "bye";
    else if (/^(can we talk|i want to talk|i just want to talk|talk to me|can i talk to you)$/.test(clean)) category = "talk";
    else if (/\b(fuck you|fuck off|go away|i hate you|i dont like you|i don't like you|you are stupid|youre stupid|you're stupid|idiot)\b/.test(clean)) category = "frustrated";
    else return null;

    return {
      route:"local-conversation",
      reply:variedReply(category),
      analysis:{
        topic:"conversation",
        topicLabel:"Conversation",
        secondaryTopic:"",
        emotion:"unspecified",
        intensity:"normal",
        confidence:1,
        needs:[]
      },
      scriptureRefs:[],
      journey:"",
      privacy:"local"
    };
  }

  function getContinuityNote(analysis) {
    if (!analysis || analysis.confidence < 0.25 || !Array.isArray(analysis.matchedTerms) || analysis.matchedTerms.length === 0) return "";
    const now = Date.now();
    const recent = loadMemory().filter(function(item) { return now - item.at < 7 * DAY_MS; });
    const repeats = recent.filter(function(item) { return item.topic === analysis.primary.id; });
    if (repeats.length >= 2) {
      return "This theme has come up more than once recently. You do not have to restart from zero—notice what has changed, what has not, and what one step is still available now.";
    }
    if (repeats.length === 1) {
      return "This seems connected to something you have brought here recently. You can build on the last small step instead of trying to solve the whole situation again.";
    }
    return "";
  }

  function remember(analysis, extra) {
    if (analysis.safety) return;
    const memory = loadMemory();
    memory.push({
      at:Date.now(),
      topic:analysis.primary.id,
      secondary:analysis.secondary ? analysis.secondary.id : "",
      emotion:analysis.emotion,
      intensity:analysis.intensity,
      needs:analysis.needs.slice(0, 3),
      incident:(extra && extra.incident) || "",
      verse:(extra && extra.verse) || "",
      detail:(extra && extra.detail) || "",
      signature:(extra && extra.signature) || "",
      components:(extra && extra.components) || {}
    });
    saveMemory(memory);
  }

  function versePool(analysis) {
    const pool = [];
    const extra = function(topic) {
      return (EXTRA_VERSES[topic.id] || []).map(function(pair){ return pair[0]; });
    };
    const all = [].concat(analysis.primary.verses || [], extra(analysis.primary),
      analysis.secondary ? [].concat(analysis.secondary.verses || [], extra(analysis.secondary)) : []);
    for (const ref of all) if (!pool.includes(ref)) pool.push(ref);
    return pool.length ? pool : ["Matthew 11:28"];
  }

  function scriptureRefs(analysis, seed, avoidRef) {
    const pool = versePool(analysis);
    const rng = rngFor(seed || 0, "verses");
    const avoid = Array.isArray(avoidRef) ? avoidRef : (avoidRef ? [avoidRef] : []);
    const first = chooseAvoid(pool, rng, avoid);
    const refs = [first];
    const otherPool = pool.filter(function(ref){ return ref !== first && isOldTestament(ref) !== isOldTestament(first); });
    if (otherPool.length) refs.push(chooseAvoid(otherPool, rng, avoid));
    const rest = pool.filter(function(ref){ return !refs.includes(ref); });
    if (rest.length && rng() < 0.8) refs.push(chooseAvoid(rest, rng, avoid));
    return refs;
  }

  function incidentPool(topicId) {
    const set = INCIDENTS[topicId] || INCIDENTS.general;
    return [set.ot, set.nt].concat(EXTRA_INCIDENTS[topicId] || EXTRA_INCIDENTS.general || []);
  }

  function scriptureLine(analysis) {
    return scriptureRefs(analysis).join(" · ");
  }

  function modeHeading(mode) {
    if (mode === "prayer") return "A prayer you can use";
    if (mode === "guidance") return "A grounded way forward";
    if (mode === "study") return "Scripture anchors";
    return "A place to begin";
  }

  function buildNormalExperience(text, mode, analysis, options) {
    const prev = previousTurn(options);
    const prevTopic = prev ? (prev.topic || analyze(prev.text).primary.id) : "";
    const followUp = !!(prev && prevTopic && prevTopic !== "general" && isFollowUp(text, analysis));
    let effective = analysis;
    if (followUp && analysis.primary.id === "general") {
      effective = analyze(prev.text + " " + text);
    }
    const topic = effective.primary;
    sessionCounter += 1;
    const turnNumber = sessionCounter + sessionTurns.length +
      ((options && options.history) ? options.history.length : 0);
    const details = extractDetails(text);
    const prevDetails = prev ? extractDetails(prev.text) : [];
    const detail = details[0] || (followUp ? prevDetails[0] : "") || "";
    const prevRelated = followUp && (prevTopic === topic.id || (effective.secondary && prevTopic === effective.secondary.id));
    const secondDetail = details[1] || (prevRelated && prevDetails[0] !== detail ? prevDetails[0] : "") || "";
    const echo = userEcho(text);
    const clause = extractClause(text) || (followUp ? extractClause(prev.text) : "");
    const recent = recentComponents();
    const continuity = getContinuityNote(effective);

    /* Generation attempts: each attempt re-rolls every component from
       independent RNG streams. A candidate is rejected if its full
       signature, or its opening+incident+verse combination, matches a
       recent reply — so the same answer cannot repeat back-to-back or
       within the anti-repeat window, even for the identical prompt. */
    let candidate = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const nonce = Date.now() + ":" + Math.random() + ":" + turnNumber + ":" + attempt;
      const seed = stableHash(normalize(text) + "|" + String(mode || "comfort") + "|" + nonce);
      const rng = function(label) { return rngFor(seed, label); };

      const refs = scriptureRefs(effective, seed, recent.verse);
      const incidents = incidentPool(topic.id);
      const incident = chooseAvoid(incidents, rng("incident"), recent.incident,
        function(item){ return item.ref; });
      const echoPool = incidents.filter(function(item){
        return item.ref !== incident.ref && isOldTestament(item.ref) !== isOldTestament(incident.ref);
      });
      const echoIncident = echoPool.length
        ? chooseAvoid(echoPool, rng("echo-incident"), recent.incident, function(item){ return item.ref; })
        : null;

      const ctx = {
        detail:detail, secondDetail:secondDetail, echo:echo, clause:clause,
        followUp:followUp, emotion:effective.emotion, intensity:effective.intensity,
        topicId:topic.id, topicLabel:topic.label,
        incident:incident, verse:refs[0],
        verseGist:VERSE_GIST[refs[0]] || "God meeting His people in this kind of moment"
      };

      const openingIndex = OPENING_BUILDERS.indexOf(
        chooseAvoid(OPENING_BUILDERS, rng("opening"), recent.opening,
          function(builder){ return String(OPENING_BUILDERS.indexOf(builder)); }));
      const opening = OPENING_BUILDERS[openingIndex](ctx);
      const acknowledgment = pick(topic.acknowledgements, seed, 7);
      const bridge = INCIDENT_BRIDGES[Math.floor(rng("bridge")() * INCIDENT_BRIDGES.length)](ctx);
      const application = INCIDENT_APPLICATIONS[Math.floor(rng("application")() * INCIDENT_APPLICATIONS.length)](ctx);
      const incidentPara = bridge + " " + incident.story + " " + application;
      const echoPara = echoIncident && rng("echo-use")() < 0.65
        ? "The " + (isOldTestament(echoIncident.ref) ? "Old" : "New") + " Testament echoes it in " +
          echoIncident.who + " (" + echoIncident.ref + "): " +
          echoIncident.story
        : "";
      const versePara = VERSE_INTROS[Math.floor(rng("verse-intro")() * VERSE_INTROS.length)](ctx) +
        (refs[1] ? " Beside it stands " + refs[1] + " — " +
          (VERSE_GIST[refs[1]] || "the same faithful God speaking again") + "." : "");
      const reflection = pick(topic.reflections, seed, 11) + " " +
        PRINCIPLES[Math.floor(rng("principle")() * PRINCIPLES.length)];
      const prayerBuilt = buildPrayer(ctx, rng("prayer"), recent);
      const basePrayer = pick(topic.prayers, seed, 13);
      const prayer = rng("prayer-style")() < 0.25
        ? basePrayer + " " + prayerBuilt.text
        : prayerBuilt.text;
      const topicStep = pick(topic.steps, seed, 17);
      const genericStep = GENERIC_STEPS[Math.floor(rng("step")() * GENERIC_STEPS.length)](ctx);
      const step = rng("step-style")() < 0.5 ? topicStep : genericStep;
      const closingIndex = CLOSING_BUILDERS.indexOf(
        chooseAvoid(CLOSING_BUILDERS, rng("closing"), recent.closing,
          function(builder){ return String(CLOSING_BUILDERS.indexOf(builder)); }));
      const closing = CLOSING_BUILDERS[closingIndex](ctx);
      const secondaryPara = effective.secondary && effective.secondary.id !== topic.id && mode !== "study"
        ? "This also touches " + String(effective.secondary.label || "another part of life").toLowerCase() +
          ". " + pick(effective.secondary.reflections, seed, 19)
        : "";

      const blocks = {
        opening:opening,
        acknowledgment:acknowledgment,
        incident:incidentPara,
        echo:echoPara,
        verse:versePara,
        reflection:reflection,
        secondary:secondaryPara,
        continuity:(!followUp && continuity) ? continuity : "",
        prayer:(mode === "prayer" ? "A prayer for this: " : "Prayer: ") + prayer,
        step:"One small step: " + step,
        closing:closing
      };

      /* Structure permutation: opening first, closing last, the middle
         blocks shuffled under mode constraints. */
      let middle;
      if (mode === "prayer") {
        middle = ["prayer", "incident", "verse", "reflection", "step"];
      } else if (mode === "study") {
        middle = ["incident", "echo", "verse", "reflection"];
        blocks.moreScripture = "More Scripture: " + refs.join(" · ") +
          ". Compare how God acts in both testaments here — the pattern is the teaching.";
        middle.push("moreScripture");
      } else if (mode === "guidance") {
        middle = shuffled(["incident", "verse", "reflection"], rng("structure"))
          .concat(["step", "prayer"]);
      } else {
        middle = shuffled(["incident", "verse", "reflection", "prayer", "step"], rng("structure"));
      }
      if (blocks.echo && mode !== "study" && rng("echo-place")() < 0.5) {
        middle.splice(Math.min(2, middle.length), 0, "echo");
      }
      if (blocks.secondary) middle.splice(1 + Math.floor(rng("secondary-place")() * 2), 0, "secondary");
      if (blocks.continuity) middle.splice(Math.min(2, middle.length), 0, "continuity");
      if (rng("ack-use")() < 0.35) middle.unshift("acknowledgment");

      const structure = middle.join(">");
      const paragraphs = [blocks.opening]
        .concat(middle.map(function(key){ return blocks[key]; }))
        .concat(mode === "study" ? [] : [blocks.closing]);
      if (effective.intensity === "high" &&
          /panic|terrified|desperate|overwhelmed|emergency|cant cope|can't cope/i.test(text) &&
          mode !== "study") {
        paragraphs.push("Because this feels especially intense, keep the next action small and concrete. If you are in immediate danger or need urgent medical help, seek local emergency support rather than relying on this app.");
      }
      /* Guarantee the user's own detail is mixed in by name, even when
         the randomly chosen opening/prayer did not happen to use it. */
      const joinedSoFar = paragraphs.filter(Boolean).join("\n\n");
      const detailKey = detail.replace(/^(your|the|this)\s+/i, "").toLowerCase();
      const nameDetail = details.find(function(d){ return /^[A-Z][a-z]+$/.test(d); }) || "";
      const missingDetail = detail && !joinedSoFar.toLowerCase().includes(detailKey);
      const missingName = nameDetail && !joinedSoFar.includes(nameDetail);
      if (missingDetail || missingName) {
        const focus = [detail, nameDetail && nameDetail !== detail ? nameDetail : ""]
          .filter(Boolean).join(" and ");
        paragraphs.splice(1, 0,
          "We will keep " + focus + " at the centre of this prayer, by name, not as a general burden.");
      }
      const reply = paragraphs.filter(Boolean).join("\n\n");
      const signature = String(stableHash(reply));
      const combo = openingIndex + "|" + incident.ref + "|" + refs[0];
      const recentCombos = recent.opening.map(function(_, i){
        return recent.opening[i] + "|" + (recent.incident[i] || "") + "|" + (recent.verse[i] || "");
      });
      candidate = {
        reply:reply, refs:refs, incident:incident, signature:signature,
        components:{
          opening:String(openingIndex), incident:incident.ref, verse:refs[0],
          prayer:prayerBuilt.id, closing:String(closingIndex), structure:structure
        }
      };
      if (!recent.signatures.includes(signature) && !recentCombos.includes(combo)) break;
    }

    remember(effective, {
      incident:candidate.incident.ref, verse:candidate.refs[0], detail:detail,
      signature:candidate.signature, components:candidate.components
    });
    sessionRecent.push({ signature:candidate.signature, components:candidate.components });
    if (sessionRecent.length > ANTI_REPEAT_WINDOW) sessionRecent.shift();
    sessionTurns.push({ text:text, topic:topic.id, incident:candidate.incident.ref, verse:candidate.refs[0] });
    if (sessionTurns.length > 12) sessionTurns.shift();

    return {
      route:"local",
      reply:candidate.reply,
      analysis:{
        topic:topic.id,
        topicLabel:topic.label,
        secondaryTopic:effective.secondary ? effective.secondary.id : "",
        emotion:effective.emotion,
        intensity:effective.intensity,
        confidence:effective.confidence,
        needs:effective.needs,
        details:details,
        followUp:followUp,
        incident:candidate.incident.ref
      },
      scriptureRefs:candidate.refs,
      journey:topic.journey || "",
      privacy:"local"
    };
  }

  function buildExperience(text, mode, options) {
    const selectedMode = mode || "comfort";
    const analysis = analyze(text);
    if (analysis.safety) {
      return {
        route:"local-safety",
        reply:safetyResponse(analysis.safety),
        analysis:{ safety:analysis.safety, topic:"safety", intensity:"high" },
        scriptureRefs:[],
        journey:"",
        privacy:"local"
      };
    }
    const casual = buildCasualExperience(text);
    if (casual) return casual;
    if (isOffTopic(text)) {
      sessionCounter += 1;
      const rng = rngFor(Date.now() + ":" + Math.random() + ":" + sessionCounter, "off-topic");
      const redirects = [
        "That is outside my world. I live inside the Bible \u2014 Old and New Testament \u2014 so I will not pretend to answer that well.",
        "I am made for one radius only: Scripture. That question belongs elsewhere, and I would rather be honest than invent an answer.",
        "My world is the Bible only, so I cannot help with that one directly.",
        "That one sits beyond the Bible\u2019s radius, and I stay inside it on purpose.",
        "I don\u2019t answer that kind of question \u2014 not from inability to guess, but because my whole world is Scripture.",
        "Outside my radius, friend. Inside it, I can go deep; outside it, I won\u2019t fake depth.",
        "That belongs to another kind of tool. Mine is the Bible, cover to cover, and nothing beyond it.",
        "I\u2019ll be straight with you: that is not a Bible question, so it is not mine to answer."
      ];
      const bridges = [
        "But if there is worry, gratitude, guilt, hope or a decision underneath it, tell me that part \u2014 there is a Bible incident and a verse for that, and we can pray over it by name.",
        "What I can do: if this is weighing on you, bring me the weight itself. Scripture has a story and a prayer for it.",
        "If underneath that question there is fear about money, work, family or the future, say so \u2014 that part is exactly my world.",
        "Tell me what this stirs in you \u2014 anxiety, ambition, disappointment, gratitude \u2014 and we will open the Bible there.",
        "Bring me the human part of it and I will bring you an incident from Scripture, a verse, and a prayer with your name in it.",
        "Or ask me about anyone in the Bible, any burden, any thanksgiving \u2014 that is where I am at home."
      ];
      const recent = recentComponents();
      const redirect = chooseAvoid(redirects, rng, recent.signatures,
        function(v){ return String(stableHash(v)); });
      const bridge = bridges[Math.floor(rng() * bridges.length)];
      const reply = redirect + "\n\n" + bridge;
      sessionRecent.push({ signature:String(stableHash(reply)), components:{ opening:"off-topic" } });
      if (sessionRecent.length > ANTI_REPEAT_WINDOW) sessionRecent.shift();
      return {
        route:"local",
        reply:reply,
        analysis:{ topic:"off-topic", topicLabel:"Outside Bible radius", confidence:1, needs:[] },
        scriptureRefs:[],
        journey:"",
        privacy:"local"
      };
    }
    const person = personAnswer(text);
    if (person) {
      sessionCounter += 1;
      const rng = rngFor(Date.now() + ":" + Math.random() + ":" + sessionCounter, "person");
      const displayName = person.name.charAt(0).toUpperCase() + person.name.slice(1);
      const intros = [
        "", "A good person to ask about. ", "Here is " + displayName + " in brief. ",
        displayName + "\u2019s story is worth knowing. ", "Let us look at " + displayName + ". ",
        "Scripture gives us " + displayName + " honestly, strengths and failures together. "
      ];
      const followUps = [
        "Would you like the passage itself opened, or shall we see what " + displayName + "\u2019s story says to what you are carrying today?",
        "Shall we read the key passage together, or pray from " + displayName + "\u2019s experience into your situation?",
        "Which part of " + displayName + "\u2019s story touches your life right now?",
        "Want the fuller story chapter by chapter, or the one incident that speaks to today?",
        "We can study " + displayName + " further, or turn this into a prayer for your own road. Which would help more?",
        "Tell me what you are facing, and we will see which moment of " + displayName + "\u2019s life stands beside it."
      ];
      const reply = intros[Math.floor(rng() * intros.length)] + person.reply + "\n\n" +
        followUps[Math.floor(rng() * followUps.length)];
      sessionTurns.push({ text:text, topic:"person:" + person.name, incident:"", verse:"" });
      sessionRecent.push({ signature:String(stableHash(reply)), components:{ opening:"person:" + person.name } });
      if (sessionRecent.length > ANTI_REPEAT_WINDOW) sessionRecent.shift();
      return {
        route:"local",
        reply:reply,
        analysis:{ topic:"person", topicLabel:"Bible person", confidence:1, needs:[] },
        scriptureRefs:[],
        journey:"",
        privacy:"local"
      };
    }
    return buildNormalExperience(text, selectedMode, analysis, options);
  }

  function containsPremiumDeepQuestion(text) {
    const value = String(text || "");
    const patterns = [
      /\b(greek|hebrew|aramaic|manuscript|textual variant|canon formation)\b/i,
      /\b(theology|theological|doctrine|doctrinal|trinity|trinitarian|predestination|eschatology|soteriology|christology)\b/i,
      /\b(historical context|literary context|original language|verse[- ]by[- ]verse|exegesis|hermeneutic|hermeneutics)\b/i,
      /\b(compare|difference between|catholic|orthodox|protestant|reformed|pentecostal)\b.*\b(view|views|teaching|teachings|interpretation|interpretations)\b/i,
      /\b(contradiction|contradictions|contradict)\b/i,
      /\bwhy did (jesus|paul|god|moses|peter)\b/i
    ];
    if (patterns.some(function(pattern) { return pattern.test(value); })) return true;
    return value.length > 700 && /\?/.test(value);
  }

  function looksLikeExplicitPrayerRequest(text) {
    const clean = normalize(text);
    return /\b(pray|prayer|pray for|help me pray|write a prayer|say a prayer|bless|blessing)\b/.test(clean);
  }

  function looksLikeGuidanceRequest(text) {
    const clean = normalize(text);
    return /\b(what should i do|help me decide|need guidance|guide me|next step|discern|decision|choose|choice)\b/.test(clean);
  }

  function looksLikeKnowledgeQuestion(text) {
    const clean = normalize(text);
    if (!clean) return false;
    if (/^(who|what|when|where|why|how|which)\b/.test(clean)) return true;
    if (/\b(tell me about|explain|define|meaning of|what is|who is|who was|where is|when did|why did|how did|how many)\b/.test(clean)) return true;
    if (/\b(ten commandments|commandments|apostles|disciples|mother mary|virgin mary|mary magdalene|baptism|eucharist|communion|resurrection|crucifixion|old testament|new testament|gospel|psalm|proverb)\b/.test(clean)) return true;
    return /\?$/.test(String(text || "").trim()) && clean.split(" ").length <= 16;
  }

  function looksLikeSeriousPersonalSituation(text) {
    const clean = normalize(text);
    return /\b(dying|terminal|cancer|hospital|icu|surgery|doctor said|medical emergency|lost my job|fired|death|died|funeral|abused|abuse|violence)\b/.test(clean);
  }

  function decideRoute(text, mode, online) {
    /* Bible-only local engine: every chat turn is answered on-device.
       No Groq/Grok/OpenAI API is required, so answers cannot collapse
       into one canned cloud fallback when a key, quota or network fails. */
    const analysis = analyze(text);
    if (analysis.safety) return { route:"local", reason:"safety", analysis:analysis };
    const localKnowledge = window.ONEINTOONE_LOCAL_KNOWLEDGE;
    if (localKnowledge && typeof localKnowledge.canAnswer === "function" && localKnowledge.canAnswer(text)) {
      return { route:"local-knowledge", reason:"device-knowledge", analysis:analysis };
    }
    return { route:"local", reason:"bible-only-local", analysis:analysis };
  }

  function shouldHandleLocally(text, mode, online) {
    return decideRoute(text, mode, online).route === "local";
  }

  function clearLocalMemory() {
    try { localStorage.removeItem(MEMORY_KEY); } catch (_) {}
  }

  function getLocalMemorySummary() {
    const memory = loadMemory();
    const counts = {};
    for (const item of memory) counts[item.topic] = (counts[item.topic] || 0) + 1;
    return {
      count:memory.length,
      themes:Object.entries(counts)
        .sort(function(a,b) { return b[1] - a[1]; })
        .map(function(entry) { return { topic:entry[0], count:entry[1] }; })
    };
  }

  function getVariationStats() {
    const topics = {};
    let minCombinations = Infinity;
    const topicIds = Object.keys(INCIDENTS);
    for (const topicId of topicIds) {
      const incidents = incidentPool(topicId).length;
      const dataTopic = DATA && Array.isArray(DATA.topics)
        ? DATA.topics.find(function(t){ return t.id === topicId; }) : null;
      const verses = versePool({
        primary:{ id:topicId, verses:dataTopic ? dataTopic.verses : [] }, secondary:null
      }).length;
      const petitions = (TOPIC_PETITIONS[topicId] || TOPIC_PETITIONS.general).length;
      /* openings x bridges x incidents x applications x verse intros x
         verses x principles x prayer(address x ack x petition subsets x
         surrender x closing) x steps x closings x structures */
      const combinations = OPENING_BUILDERS.length * INCIDENT_BRIDGES.length * incidents *
        INCIDENT_APPLICATIONS.length * VERSE_INTROS.length * verses * PRINCIPLES.length *
        PRAYER_ADDRESSES.length * PRAYER_ACKS.length *
        (petitions * (petitions - 1) * (petitions - 2)) *
        PRAYER_SURRENDERS.length * PRAYER_CLOSINGS.length *
        GENERIC_STEPS.length * CLOSING_BUILDERS.length * 120;
      topics[topicId] = { incidents:incidents, verses:verses, combinations:combinations };
      if (combinations < minCombinations) minCombinations = combinations;
    }
    return {
      openings:OPENING_BUILDERS.length,
      closings:CLOSING_BUILDERS.length,
      principles:PRINCIPLES.length,
      antiRepeatWindow:ANTI_REPEAT_WINDOW,
      minCombinationsPerTopic:minCombinations,
      topics:topics
    };
  }

  window.OneIntoOneOffline = {
    version:"4.0.0-bible-only-infinite-variation",
    getVariationStats:getVariationStats,
    analyze:analyze,
    buildExperience:buildExperience,
    buildResponse:function(text, mode, options) { return buildExperience(text, mode, options).reply; },
    decideRoute:decideRoute,
    shouldHandleLocally:shouldHandleLocally,
    clearLocalMemory:clearLocalMemory,
    getLocalMemorySummary:getLocalMemorySummary
  };
})();