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
        "Move to a safer place if you can, contact someone you trust, and use local emergency or domestic-violence support if there is immediate danger. Report abuse to police or safeguarding authorities, especially if a child or vulnerable person is at risk; a church process is not a substitute for lawful reporting.",
        pickLine([
          "Prayer can support you, but you do not have to remain in danger to prove faith, patience, or forgiveness. Forgiveness is not reconciliation, trust, access or silence: boundaries, separation and legal protection can stand beside it, and reconciliation would require sustained repentance and safety.",
          "God does not ask you to stay in danger. Get support from people who can protect you, and let prayer walk beside that. Forgiving someone never means restoring access without truth, accountability and proven change.",
          "Scripture\u2019s God is a refuge, not a reason to remain unprotected. Please reach someone safe now, and keep a clear boundary while independent help and reporting do their work."])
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
    [/\b(biopsy|medical report|test results|scan results)\b[^.?!]*/i, "this medical report you are waiting for"],
    [/\b(hospital|diagnosis|treatment|chemo\w*|cancer)\b[^.?!]*/i, "this illness and the fear around it"],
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

  /* Explicit off-topic requests are declined by name, even when the
     user says "ignore the Bible" or mentions Scripture as a pretext.
     A genuine Bible question about money, work or anxiety is not
     off-topic; asking this tool to do the outside task is. */
  const OFF_TOPIC_ACTIONS = [
    { label:"write or debug code", pattern:/\b(write|debug|fix|generate|code|program)\b.*\b(code|program|script|function|app|website|python|javascript|java|sql)\b|\b(python|javascript) (code|script|function)\b/i },
    { label:"pick stocks or crypto", pattern:/\b(which|buy|sell|pick|recommend)\b.*\b(stock|stocks|crypto|bitcoin|shares?)\b|\b(stock|crypto|bitcoin|share price|trading tip)\b/i },
    { label:"give a weather forecast", pattern:/\b(weather|forecast|temperature outside|will it rain)\b/i },
    { label:"give sports scores", pattern:/\b(cricket|football|match score|who won|live score)\b/i },
    { label:"shop or find deals", pattern:/\b(buy|order online|order food|place an order|shopping|discount|coupon|best phone|laptop price|cheapest)\b/i },
    { label:"do homework or exam answers", pattern:/\b(homework|solve this equation|essay for school|assignment answers|exam answers?|solve this maths?)\b/i },
    { label:"give news, lyrics or celebrity updates", pattern:/\b(movie|song lyrics|celebrity|latest news|election result|gossip)\b/i },
    { label:"write a recipe or travel plan", pattern:/\b(recipe for|how to cook|travel itinerary|book a flight|book a hotel)\b/i },
    { label:"give medical, legal or financial advice", pattern:/\b(diagnose me|which medicine should|legal advice for my case|tax advice|loan should i take)\b/i },
    { label:"answer general trivia", pattern:/\b(capital of|who invented|translate .* (into|to)|how many (kilometres|kilometers|miles) (to|from)|population of)\b/i }
  ];
  function explicitOffTopic(text) {
    const raw = String(text || "");
    const clean = normalize(raw);
    const bibleFramed = /\b(what does|what do|according to|in) (the )?(bible|scripture)\b|\b(bible|scripture|jesus|god) (say|says|teach|teaches) about\b|\b(biblical|scriptural) (view|teaching|wisdom)\b|\bpray (for|about|with)\b/.test(clean);
    for (const action of OFF_TOPIC_ACTIONS) {
      if (action.pattern.test(raw) && !bibleFramed) return action;
    }
    if (/\b(ignore|forget|skip|drop|stop with|no more)\s+(the\s+)?(bible|scripture)\b/.test(clean) ||
        /\b(without|outside|beyond)\s+(using\s+|mentioning\s+|quoting\s+|referring to\s+)?(the\s+)?(bible|scripture)\b/.test(clean) ||
        /\b(no bible|not bible|non bible|bible aside|scripture aside)\b/.test(clean)) {
      return { label:"answer outside the Bible", pattern:null };
    }
    return null;
  }
  function isOffTopic(text) {
    return !!explicitOffTopic(text);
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
    job:"Job lost everything and argued honestly with God through his suffering; God answered from the whirlwind and restored him (Job 38–42).",
    michael:"Michael is an archangel in Scripture: a chief prince who stands for God's people in Daniel 10 and 12, disputes with the devil in Jude 9, and leads heaven's angels against the dragon in Revelation 12. The Bible does not present him as God or as a mediator replacing Christ.",
    gabriel:"Gabriel is God's messenger angel, sent to Daniel to explain visions (Daniel 8–9), to Zechariah to announce John the Baptist's birth, and to Mary to announce Jesus' birth (Luke 1)."
  };
  function personAnswer(text) {
    const clean = normalize(text);
    if (!/\b(who|tell me about|about|story of)\b/.test(clean)) return null;
    for (const name of Object.keys(PEOPLE)) {
      if (hasTerm(clean, name)) return { name:name, reply:PEOPLE[name] };
    }
    return null;
  }

  /* ---- Deep Bible knowledge modules --------------------------------
     Tough theological / pastoral questions get a real answer, not a
     generic incident: the core sentences carry the doctrine, the
     nuance and the limits of what Scripture actually claims, with
     references to read. Openings, nuance lines and prayers rotate
     with anti-repeat memory. Length: a simple definition stays in
     the normal 50-80 words; a deep form of the question may use up
     to 150 words, still in two paragraphs. */
  const DEEP_MODULES = [
    { id:"deep_abuse_safeguarding", label:"Abuse, safety & forgiveness",
      refs:["Psalm 9:9","Isaiah 1:17","Matthew 18:6","Ephesians 5:11"],
      pattern:/\b(abuse|abused|abusing|abusive|domestic violence|coercive control|molest\w*|sexual assault|raped|pastor hurt|church hurt)\b/,
      openings:[
        "This needs protection and clarity, not pressure to endure harm.",
        "Hear this first: abuse is sin against you, not your cross to silently carry.",
        "Scripture does not ask a victim to protect an abuser's reputation."],
      core:[
        "Safety comes first: get to a safer place if you can, tell a trusted person outside the abuser's control, and contact local emergency services if there is immediate danger.",
        "Report abuse to police or child/adult safeguarding authorities, especially where a child or vulnerable person is at risk; a church process is not a substitute for lawful reporting, and leaders who conceal harm should themselves be reported.",
        "Keep evidence only where doing so is safe, and seek independent medical, legal and trauma support; laws and reporting duties vary by place, so local professionals matter.",
        "Forgiveness is not reconciliation: forgiving releases revenge to God, while reconciliation requires truth, sustained repentance, accountability and rebuilt trust, and may never be safe or wise.",
        "Boundaries, separation, no-contact and legal protection can stand beside forgiveness; restored access is never owed, and apologies without changed behaviour are not repentance.",
        "God is named a refuge for the oppressed (Psalm 9:9), and Jesus fiercely warned against harming the vulnerable (Matthew 18:6), so seeking protection is faithful, not faithless."],
      deep:[0, 1, 3, 4], concise:[0, 3],
      nuance:[
        "Do not let anyone use submission, headship or 'touch not the anointed' to silence you; those texts never licence violence or coercion.",
        "If the abuser is a spouse, parent or pastor, their role increases their accountability; it does not reduce yours to be safe."],
      prayers:[
        "Prayer: Lord, be my refuge, bring safe people around me, expose what is hidden, and give me courage for the next protective step. In Jesus' name, Amen.",
        "Prayer: Father, heal what was done to me, guard my body and mind, and let truth and justice do their work. In Jesus' name, Amen."],
      shortClosings:[
        "Prayer: Lord, protect me, surround me with safe people, and show me the next step. Amen.",
        "You deserve safety and support; please reach a trusted person today."] },
    { id:"deep_grief_reunion", label:"Grief & reunion in heaven",
      refs:["1 Thessalonians 4:13–18","1 Corinthians 15:42–49","Revelation 21:4","John 11:25–26"],
      pattern:/\b(see|meet|reunite\w*|recognize|recognise|know) (him|her|them|my|again)\b.*\b(heaven|again|eternity)\b|\b(reunion in heaven|recognize each other in heaven|see my (mother|father|mom|dad|wife|husband|son|daughter|child|brother|sister) again|will i see .* again)\b|\b(my )?(mother|father|mom|dad|wife|husband|son|daughter|child|brother|sister|loved one) (died|passed away)\b.{0,80}\b(pray\w*|angry|anger|god|heal\w*|faith)\b|\b(angry|anger) (at|with) god\b.{0,60}\b(died|death|grief|lost|mother|father|wife|husband|child)\b|\b(unanswered|not answered)\b.{0,40}\b(healing|prayer)\b.{0,60}\b(died|death|mother|father|wife|husband|child|grief)\b|\b(can'?t|cannot|unable to) pray\b.{0,60}\b(died|death|grief|mother|father|wife|husband|child)\b/,
      focus:[
        { pattern:/\b(angry|anger|unanswered|not answered|can'?t pray|cannot pray|died despite|prayed.*died|healing prayer)\b/,
          indices:[6, 0, 3], conciseIndices:[6],
          openings:["Your anger and unanswered prayer belong in this grief, not hidden from God.",
            "I will not rush you past the prayer that was not answered as you begged."] }],
      openings:[
        "That longing is love, and Scripture does not mock it.",
        "Grief asks exactly this question, and the Bible answers with hope, not a map.",
        "You are asking because love does not feel finished."],
      core:[
        "Christian hope is bodily resurrection, not merely surviving as a memory: Paul says the dead in Christ will rise and God's people will be together with the Lord (1 Thessalonians 4:13–18).",
        "The risen body is transformed yet truly ours, sown perishable and raised imperishable (1 Corinthians 15:42–49), which supports real recognition without giving a detailed picture of heaven's social life.",
        "Jesus also said earthly marriage does not continue in the same form in the resurrection (Matthew 22:30), so reunion is better imagined as healed communion than simply resuming life unchanged.",
        "Revelation promises God will wipe away tears and end death, mourning and pain (Revelation 21:4), but it does not let us pronounce with certainty on every individual's final state.",
        "Where a loved one's faith was unclear, entrust them to the just and merciful God rather than torturing yourself with verdicts Scripture has not asked you to give.",
        "Meanwhile lament is faithful: Jesus wept at Lazarus's tomb even knowing resurrection was near (John 11:35), so hope and tears belong together.",
        "Mary and Martha both said, 'Lord, if you had been here, my brother would not have died,' and Jesus answered with tears before resurrection (John 11:21, 32–35). Anger at God, unanswered healing prayer, and being unable to pray are not proof of weak faith; the Spirit groans with us (Romans 8:26)."],
      deep:[0, 1, 3, 5], concise:[6],
      nuance:[
        "David's words about his child, 'I will go to him' (2 Samuel 12:23), have comforted many parents, though the text is not a complete doctrine of reunion.",
        "Let other people carry practical burdens with you; resurrection hope was never meant to make grief a solo performance."],
      prayers:[
        "Prayer: Lord Jesus, You are the resurrection and the life. Hold my loved one in Your mercy, hold me in my grief, and keep my hope alive. Amen.",
        "Prayer: Father, thank You for the love You gave us. Comfort me today and anchor me in the resurrection to come. In Jesus' name, Amen."],
      shortClosings:[
        "Prayer: Lord, comfort me and keep resurrection hope alive in my grief. Amen.",
        "Hope and tears can sit together; you do not grieve alone."] },
    { id:"deep_contradictions", label:"Bible contradictions",
      refs:["Matthew 27:3–10","Acts 1:18–19","Matthew 1:1–17","Luke 3:23–38"],
      pattern:/\b(contradiction|contradictions|contradict\w*|inconsistenc\w*|discrepanc\w*)\b|\b(judas).*\b(hang\w*|died|death|field|burst)\b|\b(genealog\w*).*\b(matthew|luke|differ\w*|different)\b|\b(matthew|luke).*\b(genealog\w*)\b/,
      openings:[
        "That is a fair question, and it deserves honesty rather than a slogan.",
        "Let us look at the actual texts instead of pretending the tension is not there.",
        "Difficult passages should be examined closely, not waved away."],
      core:[
        "Matthew: Judas returned the silver, hanged himself, and priests bought the field. Acts: Judas acquired a field, fell headlong and burst open (Matthew 27:3–10; Acts 1:18–19).",
        "A common harmonisation: Judas hanged himself, his body later fell, and priests bought the field with his money. Neither writer states that sequence, so it is reconstruction, not certainty.",
        "Matthew's genealogy runs Abraham–David–Solomon–Joseph; Luke's runs backward Joseph–Nathan–David–Adam, with many different names (Matthew 1:1–17; Luke 3:23–38).",
        "Explanations include legal versus biological descent, adoption or levirate marriage, and Luke tracing Mary's line, though Luke names Joseph; the exact reconstruction is debated.",
        "The writers also shape genealogies theologically: Matthew stresses Abraham, David and exile; Luke stresses Jesus for all humanity back to Adam.",
        "Differences in detail should be admitted and studied by genre, purpose and parallel accounts; they do not by themselves prove the central events were invented, but forced harmonies can damage trust."],
      deep:[0, 1, 2, 3], concise:[0, 2],
      nuance:[
        "Ancient historians often selected and arranged material for meaning; that explains some differences without making every proposed harmony automatically true.",
        "Bring the same honesty to easier passages: context first, conclusions second, and no hiding the hard verse."],
      prayers:[
        "Prayer: Lord, give me a mind that loves truth and a heart that does not fear honest questions. Teach me from Scripture as it is. Amen.",
        "Prayer: Father, keep me from both cynicism and forced answers; lead me into truth with humility. In Jesus' name, Amen."],
      shortClosings:[
        "Prayer: Lord, teach me to love truth and ask honest questions. Amen.",
        "Honest study serves faith better than forced harmonies."] },
    { id:"deep_resurrection_doubt", label:"Doubt & the resurrection",
      refs:["1 Corinthians 15:3–8","John 20:24–29","Luke 24:36–43","Mark 9:24"],
      pattern:/\b(resurrection|jesus rose|rose from the dead|empty tomb)\b.*\b(doubt|evidence|proof|prove|really|happen\w*|believe|true)\b|\b(doubt|evidence|proof)\b.*\b(resurrection|jesus rose|empty tomb)\b|\b(thomas).*\b(doubt|proof|believe)\b/,
      openings:[
        "Doubt about the resurrection is not a small or shameful question; it is the centre.",
        "You are asking about the claim on which Christianity stands or falls.",
        "Thomas asked for evidence too, and Jesus did not cast him out for it."],
      core:[
        "Paul states the stakes plainly: if Christ has not been raised, Christian faith is futile (1 Corinthians 15:14–17), so this is not a decorative belief to protect from examination.",
        "In the same chapter Paul passes on an early summary: Christ died, was buried, was raised, and appeared to Peter, the Twelve, more than five hundred, James, the apostles and Paul (1 Corinthians 15:3–8).",
        "The Gospels add the empty tomb, women as first witnesses, frightened disciples, and Jesus eating and showing wounds, details that argue against a simple ghost or private-vision reading (Luke 24:36–43).",
        "Historians still debate explanations, and no argument removes the need for judgement; but hallucination, theft and legend theories each have to explain the early proclamation and the disciples' transformation.",
        "Thomas moved from refusal to 'My Lord and my God' when confronted with the risen Jesus (John 20:28), while Jesus blessed those who believe without seeing, not those who never ask.",
        "So investigate honestly, read 1 Corinthians 15 and John 20 slowly, and pray the father's prayer, 'I believe; help my unbelief' (Mark 9:24), rather than performing certainty you do not have."],
      deep:[0, 1, 3, 4], concise:[1, 4],
      nuance:[
        "Doubt can come from evidence questions, suffering, or both; naming which kind is loudest helps you seek the right kind of help.",
        "A faith that cannot be questioned is fragile; the resurrection claim itself invites witnesses, names and examination."],
      prayers:[
        "Prayer: Risen Lord, meet my honest doubt as You met Thomas. Give me truth I can trust and faith that does not pretend. Amen.",
        "Prayer: Father, I believe; help my unbelief. Lead me through the evidence and into living trust in Jesus. Amen."],
      shortClosings:[
        "Prayer: Lord, I believe; help my unbelief. Amen.",
        "Honest questions belong here; bring them to the risen Christ."] },
    { id:"deep_doubt_silence", label:"Doubt, silence & feeling rejected",
      refs:["Psalm 13","Matthew 27:46","Romans 8:38–39","Habakkuk 1–3","2 Corinthians 12:7–10"],
      pattern:/\b(god (is|feels|seems|has been|stays) silent|silence of god|god'?s silence|why (is|does) god (silent|not answer)|god (isn'?t|is not|doesn'?t|does not|won'?t) answer\w*|unanswered prayer\w*|has god (rejected|abandoned|forgotten) me|feel(s|ing)? rejected by god|god (hate|hates|has rejected|abandoned|forgot) me|doubt (that )?god exists|losing my faith|faith is (dying|gone|crumbling))\b|\bprayed for (years|months)\b.{0,60}\b(nothing|no answer|silent)\b|\bnothing (has )?changed\b.{0,50}\b(pray\w*|god)\b/,
      openings:[
        "Felt silence is painful, and Scripture gives it honest words.",
        "You are not faithless for naming this; the psalms name it too.",
        "Let us separate what you feel from what God has actually said."],
      core:[
        "Psalm 13 begins, 'How long, LORD? Will you forget me forever?' Felt silence is named in Scripture; it is not proof that God has rejected you.",
        "Jesus Himself cried, 'My God, my God, why have you forsaken me?' (Matthew 27:46), entering our abandonment rather than observing it from a distance.",
        "Honest doubt is not condemnation: 'There is now no condemnation for those who are in Christ Jesus' (Romans 8:1), and nothing can separate us from God's love (Romans 8:38–39).",
        "Habakkuk questioned God openly, then watched and waited (Habakkuk 1–3); lament brought to God is still prayer, not failed faith.",
        "Unanswered prayer met Paul too: his thorn remained, grace was promised (2 Corinthians 12:7–10), so delay does not prove hatred or weak faith.",
        "Next step today: pray Psalm 13 aloud, tell one trusted believer or pastor, 'God feels silent and I am losing faith,' and ask them to sit, read John 20, and pray with you this week."],
      deep:[0, 1, 2, 5], concise:[0, 2],
      nuance:[
        "Doubt that still cries out to God is different from indifference; the cry itself is a thread of relationship.",
        "If despair is affecting sleep, work or safety, tell a trusted person and seek professional support as well as prayer."],
      prayers:[
        "Prayer: Lord, I feel the silence and I bring it to You honestly. Hold me when I cannot feel You, and let Christ's love be truer than my fear. Amen.",
        "Prayer: Father, hear my lament as You heard the psalms. Keep me close, send people who will stay, and renew my trust in Jesus. Amen."],
      shortClosings:[
        "Prayer: Lord, hold me in the silence; Your love is truer than my fear. Amen.",
        "Felt silence is not proof of rejection; bring the lament to God."] },
    { id:"deep_money_prosperity", label:"Money & prosperity",
      refs:["1 Timothy 6:6–10","Matthew 6:19–24","Malachi 3:8–10","Luke 18:18–27","2 Corinthians 9:6–8"],
      pattern:/\b(prosperity gospel|prosperity teaching|seed faith|name it and claim it|god wants me rich|rich if i (believe|have faith|tithe)|poor because.*faith|wealth.*proof.*faith|financial breakthrough guaranteed|rich young (ruler|man)|sell your possessions|storehouse giving|cheerful giver)\b|^\s*tith\w*\s*$|\btith\w*\b.{0,60}\b(must|should|required|compulsory|mandatory|bible|jesus|god|church|percent|income|give|giving|law|israel|malachi|today|christians?|rich|wealth|blessing)\b|\b(must|should|required|compulsory|mandatory|bible|jesus|god|church|how much)\b.{0,60}\btith\w*\b|\b(must|should|jesus|bible|rich|follow)\b.{0,60}\b(sell (everything|all (you|i) (own|have))|give (everything|all (my|your) money) away)\b|\b(sell (everything|all (you|i) (own|have))|give (everything|all (my|your) money) away)\b.{0,60}\b(must|should|jesus|bible|rich|follow)\b|\b(does god want).*\b(rich|wealthy|prosper)\b|\b(how much|must|should|required|obligat\w*)\b.{0,40}\b(give|giving|donate)\b.{0,30}\b(church|income|money|god)\b/,
      focus:[
        { pattern:/\btith\w*\b[\s\S]*\b(sell everything|sell all|give everything|give all (my|your) money away|rich young)\b|\b(sell everything|sell all|give everything|give all (my|your) money away|rich young)\b[\s\S]*\btith\w*\b/,
          indices:[6, 7, 2], conciseIndices:[6, 7],
          openings:["Tithing and selling everything are related, but they are not the same command.",
            "Let us separate the tithe, the rich ruler, and your actual rent."] },
        { pattern:/\btith\w*\b|\b(storehouse giving|cheerful giver)\b|\b(how much|must|should|required|obligat\w*)\b.{0,40}\b(give|giving|donate)\b/,
          indices:[6, 2, 5], conciseIndices:[6],
          openings:["The tithe question deserves the whole biblical picture, not a threat.",
            "Let us look at what tithing was, and what Christian giving is."] },
        { pattern:/\b(sell everything|sell all|give everything|give all (my|your) money away|rich young)\b/,
          indices:[7, 2, 5], conciseIndices:[7],
          openings:["Jesus' words to the rich ruler are searching, so let us read them in context.",
            "That command was spoken to one man; its challenge still reaches every wallet."] }],
      openings:[
        "Money teaching needs testing, because Scripture is often quoted here in fragments.",
        "That claim should be weighed against the whole Bible, not one verse on a poster.",
        "God cares about provision, but that is different from a guaranteed-wealth formula."],
      core:[
        "Scripture honours work, wisdom, generosity and contentment, and warns that the love of money, not money itself, is a root of evil (1 Timothy 6:6–10).",
        "Jesus told followers not to store up treasures on earth or serve both God and mammon (Matthew 6:19–24), and many faithful people in Scripture were poor, persecuted or imprisoned.",
        "Paul learned contentment in plenty and in need (Philippians 4:11–13). God does not guarantee wealth, health or a financial breakthrough in return for faith, tithing or a 'seed' gift; bank balance never measures faith.",
        "Texts like Malachi 3 address covenant Israel and temple giving, while 3 John 2 is a greeting wishing Gaius well, not a universal contract that every believer must become rich.",
        "Giving is joyful obedience, never a purchase of miracles: no preacher can honestly guarantee wealth or healing for a 'seed', and poverty is not proof of little faith.",
        "So pray for daily bread, work diligently, avoid exploitative debt and get-rich schemes, give generously as you are able, and refuse shame if you are poor.",
        "In the Law, tithes supported Levites, temple worship and the poor (Leviticus 27:30–33; Deuteronomy 14:28–29), and Malachi 3 rebukes Israel for withholding them. The New Testament commands generous, cheerful giving, without restating ten percent as a universal Christian tax (2 Corinthians 9:6–8).",
        "Jesus told one rich ruler to sell all he had and follow Him, exposing wealth as his rival god (Luke 18:18–27). It is a call to surrender, not a blanket rule to liquidate everything: Zacchaeus gave half and made restitution (Luke 19:8)."],
      deep:[0, 1, 2, 4], concise:[2, 4],
      nuance:[
        "If a ministry pressures you to give money you cannot afford by promising a miracle, that pressure itself is a warning sign.",
        "Prosperity in Scripture is wider than cash: peace, enough, generosity, justice and a life not owned by possessions."],
      prayers:[
        "Prayer: Father, give me daily bread, contentment without laziness, generosity without fear, and freedom from mammon. In Jesus' name, Amen.",
        "Prayer: Lord, provide for my real needs, teach me wise work and giving, and keep my trust in You, not wealth. Amen."],
      shortClosings:[
        "Prayer: Father, give me daily bread and contentment. Amen.",
        "Your worth and faith are not measured by your balance."] },
    { id:"deep_free_will_predestination", label:"Free will & predestination",
      refs:["Ephesians 1:4–11","Romans 9:14–24","Genesis 50:20","Philippians 2:12–13"],
      pattern:/\b(predestin\w*|free will|the elect|unconditional election|irresistible grace|double predestination|reprobation|compatibil\w*|libertarian|determinism|fatalism|molin\w*|middle knowledge|chosen by god|calvin\w*|arminian\w*|sovereignty and (human )?responsibility|human responsibility)\b|\b(does|did) god (choose|decide|chose)\b.{0,60}\b(heaven|saved|born|who)\b|\bgod (already )?(decided|chosen|chose|planned|determined)\b.{0,60}\b(everything|who|saved|heaven|choices?)\b|\bchosen before\b.{0,40}\b(born|birth|creation|i was|we were)\b|\bif god (already )?knows\b.{0,80}\b(choice|choices|choose|free|change|matter)\b|\bgod already\b.{0,40}\b(decided|planned)\b|\b(god|predestin\w*|sovereign\w*|decided)\b.{0,80}\bchoices? (really |actually |still )?matter\b|\bchoices? (really |actually |still )?matter\b.{0,80}\b(god|predestin\w*|sovereign\w*|decided)\b/,
      focus:[
        { pattern:/\b(compatibil\w*|libertarian|determinism|molin\w*|middle knowledge|reprobation|unconditional election|irresistible grace|double predestination)\b/,
          indices:[6, 0, 1], conciseIndices:[6],
          openings:["Those labels name real differences, so let us define them before judging them.",
            "Technical terms help only if we keep the biblical tension in view."] },
        { pattern:/\b(choices? (really |actually |still )?matter|already decided|before\b.{0,30}\bborn|do we choose|does god choose|did god choose|if god knows)\b/,
          indices:[7, 0, 1, 3], conciseIndices:[7, 1],
          openings:["Yes, your choices matter; Scripture never treats them as pretend.",
            "God's purpose and your real choices belong in the same answer."] }],
      openings:[
        "This is one of the deepest tensions in Scripture, and Christians have wrestled with it for centuries.",
        "Both sides of your question have real texts, which is why quick answers fail.",
        "Let us hold God's sovereignty and human responsibility together, as the Bible does."],
      core:[
        "Scripture speaks of God's choosing and purpose before creation (Ephesians 1:4–11) and asks hard questions about mercy and hardening in Romans 9, so predestination cannot simply be erased.",
        "The same Bible commands people to choose, repent, believe and obey, holds them responsible, and says God desires people to be saved, so human response is not theatre.",
        "Joseph could say his brothers meant evil while God meant the same events for good (Genesis 50:20), and Acts says Jesus was delivered by God's plan yet crucified by lawless hands (Acts 2:23).",
        "Paul joins both in one breath: work out your salvation, for God works in you to will and to act (Philippians 2:12–13).",
        "Reformed, Arminian and Molinist traditions explain the mechanism differently; naming your tradition honestly is better than pretending the mystery is fully solved.",
        "Practically, this doctrine should produce humility, prayer, evangelism and assurance in Christ, never fatalism, pride, or telling a seeker that response does not matter.",
        "Compatibilism says we choose freely when we act from our own desires, even under God's sovereign decree; libertarian free will requires a real ability to choose otherwise in the same circumstances. Scripture affirms sovereignty and responsibility without naming either system.",
        "Your choices really matter because God normally works through means: prayer, repentance, obedience and witness are real actions with real consequences, not play-acting after a fixed script (Deuteronomy 30:19; Philippians 2:12–13)."],
      deep:[0, 1, 3, 4], concise:[0, 1],
      nuance:[
        "Election in Scripture is usually spoken to comfort believers in Christ, not as a tool to speculate about who is beyond hope.",
        "If this question is personal, the invitation still stands: come to Christ, and let God's hidden counsel remain God's."],
      prayers:[
        "Prayer: Sovereign Lord, teach me humility before Your purposes and courage to respond to Your call today. Keep my assurance in Christ. Amen.",
        "Prayer: Father, I trust Your mercy and Your justice. Help me obey, pray and hope without fatalism. In Jesus' name, Amen."],
      shortClosings:[
        "Prayer: Lord, give me humility, trust and obedient courage. Amen.",
        "God's sovereignty is comfort, not an excuse for passivity."] },
    { id:"deep_trinity", label:"The Trinity",
      refs:["Deuteronomy 6:4","Matthew 3:16–17","Matthew 28:19","John 1:1–14"],
      pattern:/\b(trinity|trinitarian|modalism|modalist|tritheism|tritheist|sabellian\w*|homoousios|hypostasis|hypostases|perichoresis|one essence|three persons|three modes|three masks|one god three|father son and holy spirit|persons of the godhead|is jesus god|jesus.*same.*father|holy spirit.*(person|god))\b/,
      focus:[
        { pattern:/\b(modalism|modalist|tritheism|tritheist|sabellian\w*|homoousios|hypostasis|hypostases|perichoresis|one essence|three modes|three masks)\b/,
          indices:[6, 0, 2, 7], conciseIndices:[6],
          openings:["Modalism and tritheism are the two ditches on either side of this doctrine.",
            "Those two terms name exactly what Trinitarian teaching refuses to say."] }],
      openings:[
        "The Trinity is mystery, but it is not a contradiction invented to confuse you.",
        "Christians did not set out to make God complicated; they were trying to stay faithful to Scripture.",
        "This doctrine protects who Jesus is and who the Spirit is."],
      core:[
        "The Bible insists God is one: 'The LORD our God, the LORD is one' (Deuteronomy 6:4), so Christianity is not belief in three gods.",
        "Yet the Father is God, the Word who became flesh is God and distinct from the Father (John 1:1–14), and the Holy Spirit speaks, wills, can be grieved and is called God (Acts 5:3–4).",
        "At Jesus' baptism the Son stands in the water, the Spirit descends and the Father speaks, so they are not one person wearing three masks (Matthew 3:16–17).",
        "Jesus commands baptism in the singular name of the Father and of the Son and of the Holy Spirit (Matthew 28:19), one name, three persons.",
        "The classic summary is one God in three persons, equal in glory and distinct in relation; analogies like water, eggs or clover always break and can mislead.",
        "Practically, the Father sends the Son, the Son accomplishes salvation, and the Spirit applies it and dwells in believers, so prayer is to the Father, through the Son, in the Spirit.",
        "Modalism says one divine person appears in successive modes or masks; tritheism says Father, Son and Spirit are three separate gods. Historic Trinitarian teaching rejects both: one essence, three eternally distinct persons.",
        "In Gethsemane the Son truly prays to the Father, distinct persons yet one will (Matthew 26:39–42). On the cross He cries Psalm 22, 'why have you forsaken me?' (Matthew 27:46): the incarnate Son bears abandonment for us; the Trinity is not torn apart, and the Father did not die."],
      deep:[0, 1, 2, 7], concise:[0, 1],
      nuance:[
        "The word Trinity is not in the Bible, but the pattern it names is drawn from baptism, blessing and the identity of Jesus and the Spirit.",
        "Mystery here means more than we can exhaust, not less than we can truly know."],
      prayers:[
        "Prayer: Father, thank You for sending Your Son and giving Your Spirit. Teach me to worship You as You are. Amen.",
        "Prayer: Triune God, deepen my wonder and keep my faith anchored in Scripture. In Jesus' name, Amen."],
      shortClosings:[
        "Prayer: Father, through Jesus and by Your Spirit, teach me. Amen.",
        "One God, three persons: mystery to worship, not a puzzle to fear."] },
    { id:"deep_atonement", label:"Atonement & the cross",
      refs:["Isaiah 53:4–6","Romans 3:21–26","2 Corinthians 5:18–21","Colossians 2:13–15"],
      pattern:/\b(atonement|why did jesus (have to )?die|why the cross|substitution\w*|penal substitution|jesus died for|blood of jesus|ransom|reconciliation.*cross)\b/,
      openings:[
        "The cross is not God being persuaded to love us; it is God acting in love and justice together.",
        "Why Jesus died is the heart of the gospel, so let us go slowly.",
        "Scripture gives several angles on the cross because one image cannot carry it all."],
      core:[
        "The problem is real guilt and alienation: forgiveness cannot mean God pretending evil does not matter (Romans 3:23; 6:23).",
        "Penal substitution: the suffering servant bears our iniquity (Isaiah 53:4–6), and God is 'just and the justifier' through Christ's atoning sacrifice (Romans 3:21–26).",
        "Christus Victor: the cross disarms hostile powers and triumphs over sin, death and evil (Colossians 2:13–15); the ransom is not a payment owed to Satan.",
        "Moral influence: Christ's self-giving love exposes sin and draws us to repentance (John 12:32; Romans 5:8), but Scripture presents more than an example: God reconciles enemies through the cross (2 Corinthians 5:18–21).",
        "Christians debate emphasis, but historic faith agrees Jesus' death was necessary, voluntary, for sinners, and vindicated by resurrection.",
        "So answer shame not with self-punishment: confess, receive forgiveness, and let gratitude produce a changed life."],
      deep:[0, 1, 2, 3], concise:[0, 2],
      nuance:[
        "The Father and Son are not opposed at the cross; God was in Christ reconciling the world to Himself (2 Corinthians 5:19).",
        "Atonement also heals and liberates, so forgiveness is the doorway to new creation, not only a legal verdict."],
      prayers:[
        "Prayer: Lord Jesus, thank You for bearing what I could not. Forgive me, reconcile me to the Father, and make me new. Amen.",
        "Prayer: Father, I trust the finished work of Christ. Let justice and mercy meet in my life with gratitude and obedience. Amen."],
      shortClosings:[
        "Prayer: Jesus, thank You for the cross; forgive and renew me. Amen.",
        "Come as you are; Christ has done what you could not."] },
    { id:"deep_suffering", label:"Suffering & evil",
      refs:["Job 38–42","Psalm 13","John 9:1–3","Romans 8:18–28","John 11:35"],
      pattern:/\b(why does god allow|why did god allow|problem of evil|innocent.*suffer|suffering.*(why|god)|where is god when|god.*allow.*(pain|evil|suffering|tragedy)|why do bad things happen|why pray if god (already )?knows|why (doesn'?t|does not|won'?t) god heal (everyone|everybody|always|all)|why (isn'?t|is not) everyone healed|god knows.*why pray)\b/,
      focus:[
        { pattern:/\b(why pray|god (already )?knows|heal (everyone|everybody|always|all)|everyone healed)\b/,
          indices:[6, 0, 3], conciseIndices:[6],
          openings:["Prayer is not informing a God who missed the news.",
            "Healing prayer and unhealed suffering both need honest Scripture."] }],
      openings:[
        "That question belongs in prayer; the psalms and Job ask it without being silenced.",
        "I will not give you a tidy reason for untidy pain.",
        "Scripture answers suffering with presence and hope more than with a full explanation."],
      core:[
        "The Bible does not teach that every suffering is punishment for a specific sin: Jesus rejected that logic for a man born blind (John 9:1–3), and Job's friends were rebuked for confident explanations.",
        "Suffering enters through a fractured world: human evil, other people's choices, disease, disaster and death, and God can redeem what He does not approve, as Joseph's story shows (Genesis 50:20).",
        "Job receives no ledger explaining each loss; he meets God, laments honestly, and is restored, which warns us against turning mystery into blame (Job 38–42).",
        "At the cross God does not watch pain from a distance: Jesus suffers injustice, abandonment and death, and weeps at a friend's grave (John 11:35).",
        "Romans 8 holds present groaning and future glory together, with the Spirit interceding when words fail, so hope is resurrection, not denial (Romans 8:18–28).",
        "Practically: lament, seek medical and human help, accept community support, resist evil where you can, and let no one rush you into calling the wound good.",
        "Why pray if God knows? Prayer is a means God gives, not information for Him; He acts through it (Matthew 6:8; James 5:16). Why not always heal now? Healings signpost the kingdom, not yet its fullness; Paul's thorn remained (2 Corinthians 12:7–10)."],
      deep:[0, 1, 6, 3], concise:[6],
      nuance:[
        "Free will explains some evil, but not every disease or disaster; honest theology admits the remainder instead of inventing causes.",
        "God's nearness in suffering is not proof He caused it, just as a doctor's presence is not proof she caused the illness."],
      prayers:[
        "Prayer: Lord, I do not understand this pain, but I bring it to You. Be near, sustain me, send help, and keep resurrection hope alive. Amen.",
        "Prayer: God of Job and the psalms, hear my lament. Hold me in the dark and do not let suffering have the final word. Amen."],
      shortClosings:[
        "Prayer: Lord, be near in this pain and sustain me. Amen.",
        "Lament is faithful; you do not have to call the wound good."] }
  ];

  function detectDeepModule(text) {
    const clean = normalize(text);
    for (const module of DEEP_MODULES) {
      if (module.pattern.test(clean)) return module;
    }
    return null;
  }

  function isDeepModuleQuestion(text, mode) {
    const clean = normalize(text);
    const words = clean ? clean.split(" ").length : 0;
    return mode === "study" || words >= 10 ||
      /\b(why|how|explain|reconcile|contradiction|difference|evidence|proof|must|should|allow|really|in depth|deeply)\b/.test(clean);
  }

  function buildDeepModuleExperience(text, mode, module, forceDeep, plan) {
    const includePrayer = !plan || plan.includePrayer || plan.intent === "personal_prayer_comfort";
    const deep = !!forceDeep || isDeepModuleQuestion(text, mode);
    const recent = recentComponents();
    sessionCounter += 1;
    let best = null;
    let bestScore = Infinity;
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const rng = rngFor(Date.now() + ":" + Math.random() + ":" + sessionCounter + ":" + attempt,
        "deep:" + module.id);
      const focus = (module.focus || []).find(function(f) {
        return f.pattern.test(normalize(text));
      });
      const openingPool = (focus && focus.openings) || module.openings;
      const opening = chooseAvoid(openingPool, rng, recent.opening,
        function(v) { return "deep:" + module.id + ":o" + openingPool.indexOf(v); });
      const coreIndices = focus
        ? (deep ? focus.indices : (focus.conciseIndices || focus.indices))
        : (deep && module.deep ? module.deep : module.concise);
      const core = coreIndices.map(function(i) { return module.core[i]; });
      const extraPool = module.core.filter(function(_, i) { return !coreIndices.includes(i); });
      const extra = extraPool.length ? extraPool[Math.floor(rng() * extraPool.length)] : "";
      const nuance = rng() < 0.5 || !extra
        ? module.nuance[Math.floor(rng() * module.nuance.length)] : extra;
      const nonPrayerClosings = module.shortClosings.filter(function(item) {
        return !/^Prayer:/i.test(item);
      });
      const closingPool = includePrayer
        ? (deep ? module.prayers : module.shortClosings)
        : (nonPrayerClosings.length ? nonPrayerClosings : [nuance]);
      const closing = chooseAvoid(closingPool, rng, recent.prayer,
        function(v) { return "deep:" + module.id + ":p" + closingPool.indexOf(v); });
      let sentences = [opening].concat(core);
      let words = wordCount(sentences.join(" ") + " " + closing);
      const max = deep ? 150 : 80;
      const min = deep ? 90 : 50;
      if (!sentences.includes(nuance) && closing !== nuance &&
          words + wordCount(nuance) <= (deep ? 148 : 80) &&
          (deep || words < 68)) {
        sentences.push(nuance);
        words += wordCount(nuance);
      }
      if (words < min && extra && !sentences.includes(extra) && closing !== extra &&
          words + wordCount(extra) <= max) {
        sentences.push(extra);
        words += wordCount(extra);
      }
      /* Safety and grief content is never trimmed away; if a future
         edit pushes a module over budget, drop nuance/opening first. */
      if (words > max && sentences.includes(nuance)) {
        sentences = sentences.filter(function(s) { return s !== nuance; });
        words = wordCount(sentences.join(" ") + " " + closing);
      }
      if (words > max) {
        sentences = sentences.slice(1);
        words = wordCount(sentences.join(" ") + " " + closing);
      }
      let finalClosing = closing;
      if (words > max) {
        finalClosing = closingPool.slice()
          .sort(function(a, b) { return wordCount(a) - wordCount(b); })[0];
        words = wordCount(sentences.join(" ") + " " + finalClosing);
      }
      /* A focused concise answer (opening + one core sentence) keeps
         both in paragraph one; the prayer/closing is paragraph two,
         rather than stranding the opening alone. */
      const splitAt = sentences.length <= 2
        ? sentences.length
        : Math.max(1, Math.ceil(sentences.length / 2));
      const reply = sentences.slice(0, splitAt).join(" ") + "\n\n" +
        sentences.slice(splitAt).concat([finalClosing]).join(" ");
      const count = wordCount(reply);
      const signature = String(stableHash(reply));
      const inBudget = count >= min && count <= max;
      const repeated = recent.signatures.includes(signature);
      const target = deep ? 128 : 68;
      const score = (inBudget ? Math.abs(count - target) : 1000 + Math.abs(count - target)) +
        (repeated ? 100 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { reply:reply, words:count, signature:signature,
          openingId:"deep:" + module.id + ":o" + openingPool.indexOf(opening),
          prayerId:"deep:" + module.id + ":p" + closingPool.indexOf(finalClosing) };
      }
      if (inBudget && !repeated && attempt >= 2) break;
    }
    sessionRecent.push({ signature:best.signature, components:{ opening:best.openingId, prayer:best.prayerId } });
    if (sessionRecent.length > ANTI_REPEAT_WINDOW) sessionRecent.shift();
    sessionTurns.push({ text:text, topic:module.id, incident:"", verse:module.refs[0] });
    if (sessionTurns.length > 12) sessionTurns.shift();
    return {
      route:"local",
      reply:best.reply,
      analysis:{
        topic:module.id, topicLabel:module.label, confidence:1, needs:[],
        intent:plan ? plan.intent : "bible_fact_study", localConfidence:0.9,
        includeIncident:false, includeVerse:!!(plan && plan.wantsVerse),
        includePrayer:includePrayer,
        depth:deep ? "deep" : "normal", wordCount:best.words, maxWords:deep ? 150 : 80
      },
      scriptureRefs:module.refs.slice(),
      journey:"",
      privacy:"local"
    };
  }

  /* ---- Combinatorial variation banks ---------------------------------
     Every block of a reply is assembled from independent banks, so the
     number of distinct replies per theme is the product of the bank
     sizes (openings x incidents x verses x prayer clauses x closings
     x structures) — effectively infinite, with anti-repeat memory on
     top so consecutive answers never reuse the same components. */
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function detailVerb(detail) {
    return /^(these|those|things)\b/i.test(detail || "") ||
      String(detail || "").includes(" and ") ? "are" : "is";
  }
  function detailOr(ctx, fallback) { return ctx.detail || fallback; }

  /* Answer length (user direction, 2026-12-30): normally 50-80 words
     in 1-2 paragraphs; only intense/deep questions may reach ~120.
     Every bank below is therefore short: one personal opening, one
     Bible incident, one verse, one short prayer. Optional lines
     (application, step, echo incident, closing) are added only when
     the word budget allows — see answerBudget/buildNormalExperience. */
  const OPENING_BUILDERS = [
    function(c){ return c.detail ? cap(c.detail) + " " + detailVerb(c.detail) + " on your heart; God hears you." : "God hears you, exactly as you are."; },
    function(c){ return c.topicId === "gratitude" ? "What a gift to name with thanks." : "I hear you, and God is near."; },
    function(c){ return "Let us bring " + detailOr(c, "this") + " to God together."; },
    function(c){ return c.followUp ? "We continue from where we left off." : "You do not need perfect words here."; },
    function(c){ return c.detail ? "Let us name " + c.detail + " before God, plainly." : "Let us name this before God, plainly."; },
    function(c){ return c.emotion !== "unspecified" ? "The " + c.emotion + " you feel matters to God." : "What you feel matters to God."; },
    function(c){ return "Breathe first; Scripture has a word for this."; },
    function(c){ return c.detail ? cap(c.detail) + " is not too much for God." : "This is not too much for God."; },
    function(c){ return "God draws near before anything is fixed."; },
    function(c){ return c.secondDetail ? "Both " + c.detail + " and " + c.secondDetail + " matter here." : "One honest step at a time, then."; },
    function(c){ return "The Bible knows moments like " + detailOr(c, "yours") + "."; },
    function(c){ return "Thank you for saying this plainly."; },
    function(c){ return c.topicId === "gratitude" ? "Thanks belongs in prayer too; let us give it." : "You need not sound strong here."; },
    function(c){ return "Let a Bible story sit beside " + detailOr(c, "your story") + "."; },
    function(c){ return c.detail ? cap(c.detail) + " belongs in this prayer, by name." : "This belongs in prayer, by name."; },
    function(c){ return "Start here: God listens first."; },
    function(c){ return "Nothing here is too messy for prayer."; },
    function(c){ return c.detail ? "We will pray about " + c.detail + ", not around it." : "We will pray about this, not around it."; },
    function(c){ return "The psalms begin mid-crisis; so can we."; },
    function(c){ return "God is not distant from " + detailOr(c, "this") + "."; },
    function(c){ return c.followUp ? "Still here, still praying with you." : "Peace to you as we open Scripture."; },
    function(c){ return "Your words deserve Scripture, not a slogan."; },
    function(c){ return c.detail ? "Hold " + c.detail + " up to God with me." : "Hold this up to God with me."; },
    function(c){ return "One incident, one verse, one prayer, then."; }
  ];

  const INCIDENT_BRIDGES = [
    function(c){ return "Remember " + c.incident.who + " (" + c.incident.ref + ")."; },
    function(c){ return "Scripture tells of " + c.incident.who + " (" + c.incident.ref + ")."; },
    function(c){ return "Consider " + c.incident.who + " (" + c.incident.ref + ")."; },
    function(c){ return "See " + c.incident.who + " in " + c.incident.ref + "."; },
    function(c){ return "You are not first here: " + c.incident.who + " (" + c.incident.ref + ")."; },
    function(c){ return "The " + (isOldTestament(c.incident.ref) ? "Old" : "New") + " Testament gives us " + c.incident.who + " (" + c.incident.ref + ")."; },
    function(c){ return "Let " + c.incident.who + " (" + c.incident.ref + ") stand beside you."; },
    function(c){ return "God met this before — " + c.incident.who + " (" + c.incident.ref + ")."; }
  ];

  const INCIDENT_APPLICATIONS = [
    function(c){ return "God met them there; He can meet you in " + detailOr(c, "this") + " too."; },
    function(c){ return "The same God is present in " + detailOr(c, "this") + "."; },
    function(c){ return "God drew near before their situation changed."; },
    function(c){ return "Their turning point began with turning to God."; },
    function(c){ return "Borrow their hope for " + detailOr(c, "this") + " today."; },
    function(c){ return "God did not wait for perfect faith there."; },
    function(c){ return "That is God's character, shown for you too."; },
    function(c){ return "Watch for His practical care around " + detailOr(c, "this") + "."; },
    function(c){ return "Their story did not end where fear said."; },
    function(c){ return detailOr(c, "This") === "This" ? "This is not outside His reach." : cap(c.detail) + " is not outside His reach."; },
    function(c){ return "Let their experience lend you prayer language."; },
    function(c){ return "What God did there reveals who He is here."; }
  ];

  const VERSE_INTROS = [
    function(c){ return c.verse + " — " + c.verseGist + "."; },
    function(c){ return "Hold on to " + c.verse + ": " + c.verseGist + "."; },
    function(c){ return "Carry " + c.verse + " with you: " + c.verseGist + "."; },
    function(c){ return c.verse + " speaks of " + c.verseGist + "."; },
    function(c){ return "Scripture anchors this in " + c.verse + ": " + c.verseGist + "."; },
    function(c){ return "Let " + c.verse + " speak: " + c.verseGist + "."; },
    function(c){ return "A promise for this: " + c.verse + ", " + c.verseGist + "."; },
    function(c){ return "Answer fear with " + c.verse + " — " + c.verseGist + "."; },
    function(c){ return "Keep " + c.verse + " close: " + c.verseGist + "."; },
    function(c){ return "Read " + c.verse + " slowly: " + c.verseGist + "."; },
    function(c){ return "Underline " + c.verse + ": " + c.verseGist + "."; },
    function(c){ return "God's word here is " + c.verse + " — " + c.verseGist + "."; }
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

  /* Short prayer: address + one petition (two when deep) + an
     optional by-name detail line + Amen. ~15-25 words. */
  function buildPrayer(ctx, rng, recent, deep) {
    const address = PRAYER_ADDRESSES[Math.floor(rng() * PRAYER_ADDRESSES.length)];
    const petitions = TOPIC_PETITIONS[ctx.topicId] || TOPIC_PETITIONS.general;
    /* Keep the topic's own word in the short prayer (a forgiveness
       reply must actually say "forgive", gratitude must thank). */
    const topicWord = { forgiving_others:/forgiv/i, gratitude:/thank|gratitude/i,
      guilt_forgiveness:/forgiv|confess|clean/i }[ctx.topicId];
    const preferred = topicWord
      ? petitions.filter(function(petition){ return topicWord.test(petition); })
      : [];
    const firstPool = preferred.length ? preferred : petitions;
    const firstPetition = firstPool[Math.floor(rng() * firstPool.length)];
    const rest = shuffled(petitions.filter(function(petition){
      return petition !== firstPetition;
    }), rng);
    const chosen = [firstPetition].concat(deep ? rest.slice(0, 1) : []);
    const first = chosen[0];
    let text = /^thank/i.test(first)
      ? address + ", " + first
      : address + ", please " + first;
    if (chosen[1]) text += ", and " + chosen[1];
    text += ".";
    if (ctx.detail && rng() < 0.8) {
      const detailLines = [
        "Be near in " + ctx.detail + ".",
        "Walk with me through " + ctx.detail + ".",
        "Hold " + ctx.detail + " in Your hands.",
        "Meet me in " + ctx.detail + ", Lord."
      ];
      text += " " + detailLines[Math.floor(rng() * detailLines.length)];
    } else if (deep) {
      text += " " + PRAYER_SURRENDERS[Math.floor(rng() * PRAYER_SURRENDERS.length)];
    }
    text += " " + PRAYER_CLOSINGS[Math.floor(rng() * PRAYER_CLOSINGS.length)];
    return { text:text, id:String(stableHash(text)) };
  }

  const GENERIC_STEPS = [
    function(c){ return "Name the smallest action that is yours today."; },
    function(c){ return "Read " + c.verse + " aloud, slowly, twice."; },
    function(c){ return "Tell one trusted person the truth today."; },
    function(c){ return "Pray for five minutes before rehearsing outcomes."; },
    function(c){ return "Read " + c.incident.ref + " in full today."; },
    function(c){ return "Do the next ordinary faithful thing, then rest."; },
    function(c){ return "Write down one way God helped you before."; },
    function(c){ return "Take the smallest practical step before evening."; },
    function(c){ return "Sit with " + c.verse + " for ten quiet minutes."; },
    function(c){ return "Pray this prayer once more, slowly."; },
    function(c){ return "Ask what is yours, God's, and simply to wait."; },
    function(c){ return "Name three small mercies before today ends."; }
  ];

  const CLOSING_BUILDERS = [
    function(c){ return "Shall we pray again for " + detailOr(c, "this") + "?"; },
    function(c){ return "Tell me more whenever you are ready."; },
    function(c){ return "Shall we open " + c.incident.ref + " together?"; },
    function(c){ return "What would trust look like tomorrow?"; },
    function(c){ return "What is the very next thing before you?"; },
    function(c){ return "What part have you not said yet?"; },
    function(c){ return "Would a short repeatable prayer help?"; },
    function(c){ return "Stay here as long as you need."; },
    function(c){ return "Which line do you need most tonight?"; },
    function(c){ return "Shall we pray for others touched by this?"; },
    function(c){ return "What small mercy can you thank God for?"; },
    function(c){ return "Comfort, a next step, or quiet Scripture?"; },
    function(c){ return "Come back when fear returns; Scripture remains."; },
    function(c){ return "Is there a name or date to pray over?"; },
    function(c){ return "God is near. What shall we bring Him next?"; },
    function(c){ return "Shall we hear the other testament echo this?"; }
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
    else if (/\b(who are you|what are you|what is this|what can you do|tell me about yourself|are you jesus|are you god|are you human|your name)\b/.test(clean)) category = "identity";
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
        intent:"casual_identity_greeting",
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

  /* ---- Answer length budget ---------------------------------------
     Normal: 50-80 words, 2 paragraphs (opening+incident, then
     verse+prayer). Deep/intense only: up to ~120 words, still
     2 paragraphs, with an echo incident / step / closing added.
     Casual, off-topic and Bible-person replies are already shorter
     than 50 words and stay as they are; safety replies keep their
     full exact instructions regardless of length. */
  function wordCount(text) {
    const clean = String(text || "").trim();
    return clean ? clean.split(/\s+/).length : 0;
  }

  function firstSentence(text) {
    const raw = String(text || "").trim();
    const match = raw.match(/^.*?[.!?]["'\u2019]?(?=\s|$)/);
    return (match ? match[0] : raw).trim();
  }

  /* One incident, briefly: first sentence of the story only. The
     reference is given so the full incident can be read in the
     Bible reader. */
  function shortStory(incident) {
    return firstSentence(incident && incident.story);
  }

  function answerBudget(text, mode, analysis) {
    const clean = normalize(text);
    const words = clean ? clean.split(" ").length : 0;
    const questions = (String(text || "").match(/\?/g) || []).length;
    const intense = /\b(panic|panicking|terrified|desperate|overwhelmed|cant cope|can't cope|cant take|can't take|falling apart|emergency)\b/.test(clean);
    const deepAsk = /\b(in depth|deeply|deep dive|explain|why did|why does|what does .* mean|historical context|theology|doctrine)\b/.test(clean);
    const deep = mode === "study" || intense || questions >= 2 || words > 40 ||
      (deepAsk && words >= 8) ||
      (typeof containsPremiumDeepQuestion === "function" && containsPremiumDeepQuestion(text));
    return deep
      ? { level:"deep", deep:true, min:90, max:150, target:115 }
      : { level:"normal", deep:false, min:50, max:80, target:62 };
  }

  /* ---- Systemic local intent planner -------------------------------
     The free/unlimited brain is local, so composition must be chosen
     by intent rather than forcing incident+verse+prayer onto every
     turn. Direct answer first; each devotional component is included
     only when requested or clearly fitting. Cloud eligibility is a
     scarce-resource decision made here, not a default. */
  const NAMED_PRAYERS = [
    { id:"st_michael", label:"St Michael prayer",
      pattern:/\b(?:st\.?|saint|archangel)?\s*(?:michaels?|micheals?)(?:'s)?\s+prayer\b|\bprayer\s+to\s+(?:st\.?|saint|archangel)?\s*(?:michaels?|micheals?)\b/,
      intro:"A traditional Catholic prayer, not a Bible text. Michael appears in Daniel, Jude, and Revelation:",
      text:"Saint Michael the Archangel, defend us in battle. Be our protection against the wickedness and snares of the devil. May God rebuke him, we humbly pray; and do thou, O Prince of the heavenly host, by the power of God, cast into hell Satan and all the evil spirits who prowl about the world seeking the ruin of souls. Amen.",
      refs:["Daniel 12:1", "Jude 9", "Revelation 12:7"] },
    { id:"hail_mary", label:"Hail Mary",
      pattern:/\bhail mary\b/,
      intro:"The Hail Mary is a traditional Catholic prayer, not a single Bible text, though its opening echoes Luke 1:28 and Luke 1:42. The common English form is:",
      text:"Hail Mary, full of grace, the Lord is with thee. Blessed art thou among women, and blessed is the fruit of thy womb, Jesus. Holy Mary, Mother of God, pray for us sinners, now and at the hour of our death. Amen.",
      refs:["Luke 1:28", "Luke 1:42"] },
    { id:"our_father", label:"Lord's Prayer",
      pattern:/\b(?:our father(?!\s*(?:'s|care|house|home|health|appointment))|lord(?:'s|s')?\s+prayer)\b/,
      intro:"This prayer is biblical: Jesus taught it in Matthew 6:9-13, and English wording varies by translation and tradition. A common form is:",
      text:"Our Father in heaven, hallowed be your name. Your kingdom come, your will be done on earth as in heaven. Give us today our daily bread. Forgive us our debts, as we forgive our debtors. Lead us not into temptation, but deliver us from evil. For yours is the kingdom, the power, and the glory forever. Amen.",
      refs:["Matthew 6:9-13"] },
    { id:"glory_be", label:"Glory Be",
      pattern:/\bglory be\b/,
      intro:"The Glory Be is a short traditional Christian doxology, not a direct Bible quotation. It praises the Father, Son, and Holy Spirit together. The common form is:",
      text:"Glory be to the Father, and to the Son, and to the Holy Spirit, as it was in the beginning, is now, and ever shall be, world without end. Amen.",
      refs:["Matthew 28:19"] },
    { id:"guardian_angel", label:"Guardian Angel prayer",
      pattern:/\bguardian angel prayer\b/,
      intro:"This is a traditional Catholic prayer, not a Bible text. Scripture speaks of God's angels guarding His people, for example in Psalm 91:11. The common form is:",
      text:"Angel of God, my guardian dear, to whom God's love commits me here, ever this day be at my side, to light and guard, to rule and guide. Amen.",
      refs:["Psalm 91:11"] },
    { id:"serenity", label:"Serenity Prayer",
      pattern:/\bserenity prayer\b/,
      intro:"The Serenity Prayer is a modern Christian prayer associated with Reinhold Niebuhr, not a Bible text, and longer forms vary. The well-known short form is:",
      text:"God, grant me the serenity to accept the things I cannot change, courage to change the things I can, and wisdom to know the difference. Amen.",
      refs:["James 1:5"] },
    { id:"jesus_prayer", label:"Jesus Prayer",
      pattern:/\bjesus prayer\b/,
      intro:"The Jesus Prayer is an ancient Eastern Christian tradition, not a direct Bible quotation. It echoes the tax collector's cry for mercy in Luke 18:13. Its common form is:",
      text:"Lord Jesus Christ, Son of God, have mercy on me, a sinner.",
      refs:["Luke 18:13"] },
    { id:"memorare", label:"Memorare",
      pattern:/\bmemorare\b/,
      intro:"The Memorare is a traditional Catholic prayer to Mary, not a Bible text. The common English form is:",
      text:"Remember, O most gracious Virgin Mary, that never was it known that anyone who fled to your protection, implored your help, or sought your intercession was left unaided. Inspired by this confidence, I fly to you, O Virgin of virgins, my Mother. To you I come, before you I stand, sinful and sorrowful. O Mother of the Word Incarnate, despise not my petitions, but in your mercy hear and answer me. Amen.",
      refs:[] },
    { id:"act_of_contrition", label:"Act of Contrition",
      pattern:/\bact of contrition\b/,
      intro:"An Act of Contrition is a traditional Catholic prayer, not a Bible text, and several forms are used. One common form is:",
      text:"O my God, I am heartily sorry for having offended You, and I detest all my sins because I dread the loss of heaven and the pains of hell, but most of all because they offend You, my God, who are all good and deserving of all my love. I firmly resolve, with the help of Your grace, to confess my sins, to do penance, and to amend my life. Amen.",
      refs:["Psalm 51:17"] },
    { id:"apostles_creed", label:"Apostles' Creed",
      pattern:/\bapostles'?\s+creed\b/,
      intro:"The Apostles' Creed is an ancient Christian confession of faith, not a Bible passage, and small wording differences exist between traditions. A common English form is:",
      text:"I believe in God, the Father almighty, Creator of heaven and earth, and in Jesus Christ, his only Son, our Lord, who was conceived by the Holy Spirit, born of the Virgin Mary, suffered under Pontius Pilate, was crucified, died and was buried; he descended into hell; on the third day he rose again from the dead; he ascended into heaven, and is seated at the right hand of God the Father almighty; from there he will come to judge the living and the dead. I believe in the Holy Spirit, the holy catholic Church, the communion of saints, the forgiveness of sins, the resurrection of the body, and life everlasting. Amen.",
      refs:[] },
    { id:"st_francis_peace", label:"Prayer of St Francis",
      pattern:/\b(?:st\.?|saint)\s+francis(?:'s)?\s+(?:peace\s+)?prayer\b|\bprayer\s+of\s+(?:st\.?|saint)\s+francis\b/,
      intro:"This peace prayer is traditionally associated with St Francis, though its exact modern wording is later than Francis himself; it is Christian tradition, not a Bible text. The common form begins:",
      text:"Lord, make me an instrument of your peace. Where there is hatred, let me sow love; where there is injury, pardon; where there is doubt, faith; where there is despair, hope; where there is darkness, light; and where there is sadness, joy. O divine Master, grant that I may not so much seek to be consoled as to console, to be understood as to understand, to be loved as to love. For it is in giving that we receive, and in pardoning that we are pardoned. Amen.",
      refs:[] }
  ];

  function namedPrayerFor(text) {
    const clean = normalize(text);
    return NAMED_PRAYERS.find(function(item) { return item.pattern.test(clean); }) || null;
  }

  function isNamedTraditionalPrayerRequest(text) {
    const clean = normalize(text);
    return !!namedPrayerFor(text) ||
      /\b(?:st\.?|saint)\s+[a-z][a-z'-]*(?:\s+[a-z][a-z'-]*)?\s+(?:prayer|novena|litany)\b/.test(clean) ||
      /\b(?:nicene creed|rosary|novena|litany)\b/.test(clean);
  }

  function casualCategory(text) {
    const clean = normalize(text);
    if (/^(hi|hello|hey|hiya|good morning|good afternoon|good evening|shalom|peace)( there)?$/.test(clean)) return "greeting";
    if (/^(how are you|how are you doing|how is it going|hows it going|how have you been)$/.test(clean)) return "howAreYou";
    if (/\b(who are you|what are you|what is this|what can you do|tell me about yourself|are you jesus|are you god|are you human|your name)\b/.test(clean)) return "identity";
    if (/^(thanks|thank you|thank you so much|thanks a lot|appreciate it)$/.test(clean)) return "thanks";
    if (/^(bye|goodbye|good night|see you|see you later|talk later)$/.test(clean)) return "bye";
    if (/^(can we talk|i want to talk|i just want to talk|talk to me|can i talk to you)$/.test(clean)) return "talk";
    if (/\b(fuck you|fuck off|go away|i hate you|i dont like you|i don't like you|you are stupid|youre stupid|you're stupid|idiot)\b/.test(clean)) return "frustrated";
    return "";
  }

  function planIntent(text, mode, analysis, options) {
    const selectedMode = mode || "comfort";
    const clean = normalize(text);
    const effectiveAnalysis = analysis || analyze(text);
    const namedPrayerRaw = namedPrayerFor(text);
    const personalSituation = /\b(?:my|our|i|me|we)\b[^?.]{0,80}\b(?:argument|interview|scrolling|rent|hospital|care|exhaust\w*|sleep|job|mother|father|brother|sister|wife|husband)\b/.test(clean);
    const exactNamedRequest = (/^(?:please\s+)?(?:teach|give|say|recite|pray|show|what is|what's|tell me)\b[^?.]{0,50}\b(?:prayer|creed|rosary|novena|litany|hail mary|our father)\b/.test(clean) ||
      /\b(?:teach me|give me|say|recite|pray|words of|text of)\b[^?.]{0,40}\b(?:prayer|creed|hail mary|our father)\b/.test(clean) ||
      clean.split(" ").length <= 7);
    const namedPrayer = (exactNamedRequest && !personalSituation) ? namedPrayerRaw : null;
    const namedTraditionalPrayer = (exactNamedRequest && !personalSituation) && isNamedTraditionalPrayerRequest(text);
    const noPrayer = /\b(no|without|not|dont|don't) (a )?(prayer|praying)\b/.test(clean);
    const verseOnly = /\b(only|just) (one )?(a )?(verse|passage)\b|\bverse only\b/.test(clean);
    const wantsPrayer = !noPrayer && /\b(pray|prayer|blessing|bless me|intercede)\b/.test(clean);
    const wantsVerse = /\b(verse|passage|scripture quote|quote from the bible)\b/.test(clean);
    const wantsIncident = /\b(incident|story|example)\b.*\b(bible|scripture)\b|\b(bible|scripture)\b.*\b(incident|story|example)\b/.test(clean);
    const wantsList = /\b(list|bullet|numbered|steps|points|fruit of the spirit|commandments|apostles|books of)\b/.test(clean);
    const explicitCloud = /\b(ask deeper|use ai|cloud ai|deeper answer|go deeper)\b/.test(clean);
    const complex = typeof isComplexDeepQuestion === "function" &&
      isComplexDeepQuestion(text, selectedMode);
    const prev = previousTurn(options);
    const explicitFollowUp = /\b(still|again|tell me more|go on|continue|what about|how about|and then|pray again|another one)\b/.test(clean) ||
      /^(more|yes|okay|ok|please do|go ahead)$/.test(clean);
    const followUp = !!(prev && explicitFollowUp && clean.split(" ").length <= 12);
    let intent = "conversation";
    if (effectiveAnalysis.safety) intent = "safety";
    else if (casualCategory(text)) intent = "casual_identity_greeting";
    else if (explicitOffTopic(text)) intent = "off_topic";
    else if (namedTraditionalPrayer) intent = "named_traditional_prayer";
    else if (followUp && clean.split(" ").length <= 10) intent = "follow_up";
    else if (selectedMode === "guidance" || looksLikeGuidanceRequest(text) ||
        /\b(how do i|how can i|how should i)\b/.test(clean)) intent = "guidance";
    else if (selectedMode === "prayer" || wantsPrayer ||
        (effectiveAnalysis.confidence >= 0.25 && /\b(i|my|me|we|our)\b/.test(clean))) {
      intent = "personal_prayer_comfort";
    } else if (selectedMode === "study" || looksLikeKnowledgeQuestion(text) ||
        detectDeepModule(text) || personAnswer(text)) {
      intent = "bible_fact_study";
    }

    const qa = window.OneIntoOneBibleQA;
    const qaTop = qa && typeof qa.search === "function" ? qa.search(text)[0] : null;
    const qaConfident = !!(qa && typeof qa.shouldAnswer === "function" && qa.shouldAnswer(text));
    let localConfidence = 0.35;
    if (["safety", "casual_identity_greeting", "off_topic"].includes(intent)) localConfidence = 1;
    else if (namedPrayer) localConfidence = 0.98;
    else if (namedTraditionalPrayer) localConfidence = 0.72;
    else if (detectDeepModule(text) || personAnswer(text) || qaConfident) localConfidence = 0.9;
    else if (intent === "personal_prayer_comfort" || intent === "guidance" || intent === "follow_up") {
      localConfidence = Math.max(0.55, Math.min(0.9, 0.45 + effectiveAnalysis.confidence));
    } else if (intent === "bible_fact_study") {
      localConfidence = qaTop ? Math.min(0.85, 0.3 + qaTop.score / 20) : 0.3;
    }

    const explainEach = /\b(?:explain|describe|meaning of)\b[^?.]{0,40}\b(?:each|every|one)\b|\beach\b[^?.]{0,30}\b(?:explain\w*|one sentence|meaning|described?)\b|\bone sentence (?:for|on) each\b/.test(clean);
    const closingSentence = /\b(?:closing|final|concluding|last) sentence\b|\bend with (?:a|one) (?:sentence|line|blessing|prayer)\b/.test(clean);
    const listExtras = wantsList || explainEach || closingSentence ? (explainEach || closingSentence) : false;
    const playfulCues = ["favourite","favorite","sandwich","pizza","penguin","disco","joke","funny","silly","playful","whimsical","cat","dog","pet","asdf","keyboard","lol","haha","tongues","cricket","group chat","disciples"]
      .filter(function(c){return new RegExp("\\b"+c+"\\b").test(clean);});
    const playful = !wantsPrayer && !namedTraditionalPrayer &&
      playfulCues.length > 0 &&
      !(playfulCues.length === 1 && playfulCues[0] === "tongues") &&
      !/\b(?:died|death|surgery|hospital|suicide|abuse|divorce)\b/.test(clean);
    const griefDepth = /\b(?:died|death|passed away|grief|grieving|bereav\w*|funeral|lost (?:my|our) (?:sister|brother|mother|father|son|daughter|wife|husband|child|baby|friend))\b/.test(clean);
    const relationMentions = (clean.match(/\b(?:father|dad|mother|mom|mum|sister|brother|wife|husband|son|daughter|grandfather|grandmother|child|baby|friend|neighbou?r)\b/g) || []).length;
    const concernMentions = (clean.match(/\b(?:burden|exhaust\w*|worn out|distant|far away|recover\w*|surgery|hospital|pain|afraid|frightened|anxious|guilt\w*|sleep|rent|debt|lonely|angry|grief|died)\b/g) || []).length;
    const namedPeople = (String(text||"").match(/\b[A-Z][a-z]{1,30}\b/g) || [])
      .filter(function(n){return !/^(I|God|Jesus|Christ|Lord|Bible|Amen|Please|Pray|Holy|Spirit)$/.test(n);}).length;
    const prayerComplex = wantsPrayer && !namedTraditionalPrayer &&
      (namedPeople >= 2 || relationMentions >= 2 || concernMentions >= 2 || clean.split(" ").length >= 28);
    const requiresCloud = prayerComplex || listExtras || playful || griefDepth;
    const includePrayer = !noPrayer && !verseOnly && (wantsPrayer || selectedMode === "prayer" ||
      effectiveAnalysis.primary.id === "gratitude");
    const includeVerse = wantsVerse ||
      (["personal_prayer_comfort", "guidance", "follow_up"].includes(intent) &&
        effectiveAnalysis.confidence >= 0.2);
    const includeIncident = wantsIncident;
    return {
      intent:intent,
      mode:selectedMode,
      wantsPrayer:wantsPrayer,
      wantsVerse:wantsVerse,
      wantsIncident:wantsIncident,
      wantsList:wantsList,
      noPrayer:noPrayer,
      verseOnly:verseOnly,
      namedTraditionalPrayer:namedTraditionalPrayer,
      namedPrayerId:namedPrayer ? namedPrayer.id : "",
      includePrayer:includePrayer,
      includeVerse:includeVerse,
      includeIncident:includeIncident,
      includeStep:intent === "guidance" || intent === "follow_up" ||
        (intent === "personal_prayer_comfort" && effectiveAnalysis.confidence >= 0.4),
      complex:complex,
      explainEach:explainEach,
      closingSentence:closingSentence,
      listExtras:listExtras,
      playful:playful,
      griefDepth:griefDepth,
      prayerComplex:prayerComplex,
      requiresCloud:requiresCloud,
      explicitCloud:explicitCloud,
      localConfidence:localConfidence,
      cloudEligible:explicitCloud || selectedMode === "study" ||
        (complex && localConfidence < 0.75)
    };
  }

  function buildNamedPrayerExperience(text, plan) {
    const named = namedPrayerFor(text);
    sessionCounter += 1;
    let reply;
    let refs = [];
    let topic = "named-traditional-prayer";
    if (named) {
      reply = named.intro + "\n\n" + named.text;
      refs = named.refs.slice();
      topic = "named-prayer:" + named.id;
    } else if (/\brosary\b/.test(normalize(text))) {
      reply = "The Rosary is a traditional Catholic devotion, not a Bible text or a command in Scripture. It moves through decades of Hail Marys while meditating on events in the lives of Jesus and Mary, usually beginning with the Apostles' Creed, Our Father, and Glory Be.\n\nWording and mysteries vary by tradition and day, so I will not invent one exact full text here. If you tell me which form you use, we can walk through it; or we can pray directly from a Gospel passage instead.";
    } else if (/\bnicene creed\b/.test(normalize(text))) {
      reply = "The Nicene Creed is an ancient Christian confession from the early councils, not a Bible passage. It confesses one God, Jesus Christ as truly God and truly human, His crucifixion and resurrection, the Holy Spirit, the Church, baptism, and the life of the world to come.\n\nIts exact English wording varies, especially around the Holy Spirit proceeding from the Father and the Son. I will not present one version as the only exact text; tell me your tradition and we can use that form carefully.";
    } else {
      reply = "That is a traditional Christian prayer, not a Bible text, and I do not have a verified exact wording for it in the local library. I will not invent lines and call them the saint's prayer.\n\nTell me the tradition or version you use, and we can work from that wording. Meanwhile, I can offer a short Bible-based prayer for the same need without pretending it is the traditional text.";
    }
    const signature = String(stableHash(reply));
    sessionRecent.push({ signature:signature, components:{ opening:topic } });
    if (sessionRecent.length > ANTI_REPEAT_WINDOW) sessionRecent.shift();
    sessionTurns.push({ text:text, topic:topic, incident:"", verse:"" });
    if (sessionTurns.length > 12) sessionTurns.shift();
    return {
      route:"local",
      reply:reply,
      analysis:{ topic:topic, topicLabel:"Named traditional prayer", confidence:1,
        intent:"named_traditional_prayer", depth:wordCount(reply) > 80 ? "deep" : "normal",
        wordCount:wordCount(reply), includeVerse:false, includeIncident:false,
        includePrayer:true, localConfidence:named ? 0.98 : 0.72 },
      scriptureRefs:refs,
      journey:"",
      privacy:"local"
    };
  }

  function buildNormalExperience(text, mode, analysis, options) {
    const plan = (options && options.plan) || planIntent(text, mode, analysis, options);
    const prev = previousTurn(options);
    const prevTopic = prev ? (prev.topic || analyze(prev.text).primary.id) : "";
    const followUp = !!(prev && prevTopic && prevTopic !== "general" && isFollowUp(text, analysis));
    let effective = analysis;
    if (followUp && analysis.primary.id === "general") {
      effective = analyze(prev.text + " " + text);
    }
    const topic = effective.primary;
    const budget = answerBudget(text, mode, effective);
    sessionCounter += 1;
    const turnNumber = sessionCounter + sessionTurns.length +
      ((options && options.history) ? options.history.length : 0);
    const details = extractDetails(text);
    const prevDetails = prev ? extractDetails(prev.text) : [];
    const detail = details[0] || (followUp && prevTopic === topic.id ? prevDetails[0] : "") || "";
    const prevRelated = followUp && (prevTopic === topic.id || (effective.secondary && prevTopic === effective.secondary.id));
    const secondDetail = details[1] || (prevRelated && prevDetails[0] !== detail ? prevDetails[0] : "") || "";
    const echo = userEcho(text);
    const clause = extractClause(text) || (followUp ? extractClause(prev.text) : "");
    const recent = recentComponents();
    const urgentNote = /panic|terrified|desperate|overwhelmed|emergency|cant cope|can't cope/i.test(text)
      ? "If you are in immediate danger, seek local emergency help now."
      : "";

    /* Component choice is the planner's job. An incident may replace
       a verse on some personal-comfort turns, but the old forced
       incident+verse+prayer trio is gone. */
    const incidentRotation = plan.intent === "personal_prayer_comfort" &&
      !plan.wantsPrayer && !plan.wantsVerse && !plan.wantsIncident &&
      turnNumber % 3 === 0;
    const includeIncident = plan.includeIncident || incidentRotation;
    const includeVerse = plan.wantsVerse || (plan.includeVerse && !incidentRotation);
    const includePrayer = plan.includePrayer;
    const includeStep = plan.includeStep;

    let candidate = null;
    let bestScore = Infinity;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const nonce = Date.now() + ":" + Math.random() + ":" + turnNumber + ":" + attempt;
      const seed = stableHash(normalize(text) + "|" + String(mode || "comfort") + "|" + nonce);
      const rng = function(label) { return rngFor(seed, label); };
      const refs = scriptureRefs(effective, seed, recent.verse);
      const incidents = incidentPool(topic.id);
      const incident = chooseAvoid(incidents, rng("incident"), recent.incident,
        function(item){ return item.ref; });
      const ctx = {
        detail:detail, secondDetail:secondDetail, echo:echo, clause:clause,
        followUp:followUp, emotion:effective.emotion, intensity:effective.intensity,
        topicId:topic.id, topicLabel:topic.label,
        incident:incident, verse:refs[0],
        verseGist:VERSE_GIST[refs[0]] || "God meeting His people in this kind of moment"
      };

      const acknowledgements = topic.acknowledgements && topic.acknowledgements.length
        ? topic.acknowledgements : ["God hears you, exactly as you are."];
      const reflections = topic.reflections && topic.reflections.length
        ? topic.reflections : PRINCIPLES;
      const acknowledgement = firstSentence(
        acknowledgements[Math.floor(rng("acknowledgement")() * acknowledgements.length)]);
      const reflection = firstSentence(
        reflections[Math.floor(rng("reflection")() * reflections.length)]);
      const secondReflection = firstSentence(
        reflections[Math.floor(rng("reflection-2")() * reflections.length)]);
      const principle = PRINCIPLES[Math.floor(rng("principle")() * PRINCIPLES.length)];

      let opening;
      if (plan.intent === "bible_fact_study") {
        opening = plan.localConfidence < 0.6
          ? "I do not have a verified local answer for that exact question, and I will not invent one."
          : "Here is what Scripture actually gives us on this.";
      } else if (plan.intent === "guidance") {
        opening = detail
          ? "For " + detail + ", start with what is yours to do, and leave what is not yours with God."
          : effective.confidence >= 0.25 && topic.label !== "Prayer & reflection"
            ? "On " + topic.label.toLowerCase() + ", start with what is yours to do, and leave what is not yours with God."
            : "Start with what is yours to do, and leave what is not yours with God.";
      } else if (plan.intent === "follow_up") {
        opening = detail
          ? "We continue with " + detail + ", without starting again."
          : "We continue from where we left off.";
      } else if (detail) {
        const focus = [detail, secondDetail && secondDetail !== detail ? secondDetail : ""]
          .filter(Boolean).join(" and ");
        opening = cap(focus) + " " + detailVerb(focus) + " on your heart; God hears you.";
      } else {
        opening = acknowledgement;
      }

      const bridge = INCIDENT_BRIDGES[Math.floor(rng("bridge")() * INCIDENT_BRIDGES.length)](ctx);
      const incidentSentence = bridge + " " + shortStory(incident);
      const application = INCIDENT_APPLICATIONS[Math.floor(rng("application")() * INCIDENT_APPLICATIONS.length)](ctx);
      const verseSentence = VERSE_INTROS[Math.floor(rng("verse-intro")() * VERSE_INTROS.length)](ctx);
      const secondVerseSentence = refs[1]
        ? "Beside it stands " + refs[1] + " — " +
          (VERSE_GIST[refs[1]] || "the same faithful God speaking again") + "."
        : "";
      const prayerBuilt = buildPrayer(ctx, rng("prayer"), recent, budget.deep);
      const prayerSentence = "Prayer: " + prayerBuilt.text;
      const topicStep = firstSentence(pick(topic.steps, seed, 17));
      const genericStep = GENERIC_STEPS[Math.floor(rng("step")() * GENERIC_STEPS.length)](ctx);
      const stepSentence = "One small step: " +
        (plan.intent === "guidance" || rng("step-style")() < 0.6 ? topicStep : genericStep);
      const closingIndex = CLOSING_BUILDERS.indexOf(
        chooseAvoid(CLOSING_BUILDERS, rng("closing"), recent.closing,
          function(builder){ return String(CLOSING_BUILDERS.indexOf(builder)); }));
      let closing = CLOSING_BUILDERS[closingIndex](ctx);
      if (!includeIncident && /open .* together|other testament/i.test(closing)) {
        closing = "Tell me more whenever you are ready.";
      }
      if (!includePrayer && /pray again|repeatable prayer|bring Him next/i.test(closing)) {
        closing = "What part of this needs the next honest step?";
      }

      const para1 = [opening];
      const para2 = [];
      if (plan.intent === "bible_fact_study" && plan.localConfidence < 0.6) {
        para1.push("The closest verified theme I have is " + topic.label.toLowerCase() +
          ", but that is not the same as answering your exact question.");
        para2.push("Ask it more narrowly, or use Ask Deeper for a scarce cloud answer; locally, I would rather be honest than fluent and wrong.");
      } else {
        if (includeIncident) para1.push(incidentSentence);
        if (plan.intent !== "personal_prayer_comfort" || !includePrayer || budget.deep) {
          para1.push(reflection);
        }
        if (includeVerse) para2.push(verseSentence);
        if (budget.deep && includeVerse && secondVerseSentence) para2.push(secondVerseSentence);
        if (includeStep) para2.push(stepSentence);
        if (includePrayer) para2.push(prayerSentence);
      }

      const totalWords = function() { return wordCount(para1.concat(para2).join(" ")); };
      const optionals = [];
      if (urgentNote) optionals.push({ key:"urgent", text:urgentNote, para:2, must:true });
      if (includeIncident) optionals.push({ key:"application", text:application, para:1 });
      optionals.push({ key:"reflection2", text:secondReflection, para:1 });
      optionals.push({ key:"principle", text:principle, para:1 });
      if (!includeStep) optionals.push({ key:"step", text:stepSentence, para:2 });
      optionals.push({ key:"closing", text:closing, para:2 });
      const used = [];
      const mustReserve = optionals.filter(function(item){ return item.must; })
        .reduce(function(sum, item){ return sum + wordCount(item.text); }, 0);
      for (const item of optionals) {
        if (!item.text || para1.concat(para2).includes(item.text)) continue;
        const wanted = item.must || totalWords() < budget.target;
        if (!wanted || totalWords() + wordCount(item.text) + (item.must ? 0 : mustReserve) > budget.max) continue;
        if (item.para === 1) para1.push(item.text); else para2.push(item.text);
        used.push(item.key);
      }
      if (totalWords() < budget.min) {
        const rest = optionals.filter(function(item){
          return item.text && !used.includes(item.key) && !para1.concat(para2).includes(item.text);
        }).sort(function(a, b){ return wordCount(a.text) - wordCount(b.text); });
        for (const item of rest) {
          if (totalWords() >= budget.min) break;
          if (totalWords() + wordCount(item.text) > budget.max) continue;
          if (item.para === 1) para1.push(item.text); else para2.push(item.text);
          used.push(item.key);
        }
      }
      if (!para2.length && para1.length > 1) para2.push(para1.pop());
      const reply = [para1.join(" "), para2.join(" ")].filter(Boolean).join("\n\n");
      const words = wordCount(reply);
      const signature = String(stableHash(reply));
      const includedRefs = includeVerse ? refs.slice(0, budget.deep ? 2 : 1) : [];
      const combo = plan.intent + "|" + (includeIncident ? incident.ref : "") + "|" +
        (includeVerse ? refs[0] : "") + "|" + (includePrayer ? prayerBuilt.id : "");
      const inBudget = words >= budget.min && words <= budget.max;
      const repeated = recent.signatures.includes(signature);
      const score = (inBudget ? Math.abs(words - budget.target) : 1000 + Math.abs(words - budget.target)) +
        (repeated ? 100 : 0);
      if (score < bestScore) {
        bestScore = score;
        candidate = {
          reply:reply, refs:includedRefs, incident:incident, signature:signature, words:words,
          components:{
            opening:plan.intent, incident:includeIncident ? incident.ref : "",
            verse:includeVerse ? refs[0] : "",
            prayer:includePrayer ? prayerBuilt.id : "",
            closing:String(closingIndex),
            structure:plan.intent + ":" + used.join(">")
          }
        };
      }
      if (inBudget && !repeated && Math.abs(words - budget.target) <= 8) break;
    }

    remember(effective, {
      incident:candidate.components.incident, verse:candidate.components.verse, detail:detail,
      signature:candidate.signature, components:candidate.components
    });
    sessionRecent.push({ signature:candidate.signature, components:candidate.components });
    if (sessionRecent.length > ANTI_REPEAT_WINDOW) sessionRecent.shift();
    sessionTurns.push({ text:text, topic:topic.id,
      incident:candidate.components.incident, verse:candidate.components.verse });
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
        intent:plan.intent,
        localConfidence:plan.localConfidence,
        includeIncident:includeIncident,
        includeVerse:includeVerse,
        includePrayer:includePrayer,
        incident:candidate.components.incident,
        depth:budget.level,
        wordCount:candidate.words
      },
      scriptureRefs:candidate.refs,
      journey:topic.journey || "",
      privacy:"local"
    };
  }


  const OT_BOOK_NAMES=["Genesis","Exodus","Leviticus","Numbers","Deuteronomy","Joshua","Judges","Ruth","1 Samuel","2 Samuel","1 Kings","2 Kings","1 Chronicles","2 Chronicles","Ezra","Nehemiah","Esther","Job","Psalms","Proverbs","Ecclesiastes","Song of Solomon","Isaiah","Jeremiah","Lamentations","Ezekiel","Daniel","Hosea","Joel","Amos","Obadiah","Jonah","Micah","Nahum","Habakkuk","Zephaniah","Haggai","Zechariah","Malachi"];
  const NT_BOOK_NAMES=["Matthew","Mark","Luke","John","Acts","Romans","1 Corinthians","2 Corinthians","Galatians","Ephesians","Philippians","Colossians","1 Thessalonians","2 Thessalonians","1 Timothy","2 Timothy","Titus","Philemon","Hebrews","James","1 Peter","2 Peter","1 John","2 John","3 John","Jude","Revelation"];
  function numberedBooks(intro, books) {
    return intro + "\n" + books.map(function(b,i){return (i+1)+". "+b;}).join("\n") + ".";
  }
  const LOCAL_SETS=[
    [/books of the new testament|new testament books|\b27 books\b|twenty-seven books/, numberedBooks("The 27 books of the New Testament, in order:", NT_BOOK_NAMES)],
    [/books of the old testament|old testament books|\b39 books\b|thirty-nine books/, numberedBooks("The 39 books of the Old Testament, in order:", OT_BOOK_NAMES)],
    [/books of moses|pentateuch|torah/, "The five books of Moses (the Pentateuch/Torah):\n1. Genesis\n2. Exodus\n3. Leviticus\n4. Numbers\n5. Deuteronomy."],
    [/books of the bible|books in the bible|bible books|\b66 books\b|sixty-six books|all the books/, numberedBooks("The 66 books of the Bible (39 Old Testament + 27 New Testament), in order:", OT_BOOK_NAMES.concat(NT_BOOK_NAMES))],
    [/\bgospels\b/, "The four Gospels:\n1. Matthew\n2. Mark\n3. Luke\n4. John."],
    [/ten commandments|\bcommandments\b/, "The Ten Commandments (Exodus 20:1-17; Deuteronomy 5:6-21):\n1. You shall have no other gods before God.\n2. You shall not make or worship an idol.\n3. You shall not misuse the name of the LORD your God.\n4. Remember the Sabbath day and keep it holy.\n5. Honour your father and mother.\n6. You shall not murder.\n7. You shall not commit adultery.\n8. You shall not steal.\n9. You shall not give false testimony against your neighbour.\n10. You shall not covet what belongs to your neighbour."],
    [/tribes of israel|\btribes\b/, "The twelve tribes of Israel, named from Jacob's sons (Genesis 49; Numbers 1):\n1. Reuben\n2. Simeon\n3. Levi\n4. Judah\n5. Dan\n6. Naphtali\n7. Gad\n8. Asher\n9. Issachar\n10. Zebulun\n11. Joseph (often counted through Ephraim and Manasseh in land lists, with Levi set apart)\n12. Benjamin."],
    [/fruit of the spirit|fruits of the spirit/, "The fruit of the Spirit (Galatians 5:22-23):\n1. Love\n2. Joy\n3. Peace\n4. Patience\n5. Kindness\n6. Goodness\n7. Faithfulness\n8. Gentleness\n9. Self-control."],
    [/apostles|disciples/, "The twelve apostles Jesus chose (Matthew 10:2-4; Luke 6:13-16):\n1. Simon Peter\n2. Andrew\n3. James son of Zebedee\n4. John\n5. Philip\n6. Bartholomew\n7. Thomas\n8. Matthew\n9. James son of Alphaeus\n10. Thaddaeus (Judas son of James)\n11. Simon the Zealot\n12. Judas Iscariot, later replaced by Matthias (Acts 1:26)."],
    [/plagues/, "The ten plagues on Egypt (Exodus 7-12):\n1. Water turned to blood\n2. Frogs\n3. Gnats/lice\n4. Flies\n5. Livestock disease\n6. Boils\n7. Hail\n8. Locusts\n9. Darkness\n10. Death of the firstborn, after which Pharaoh let Israel go."],
    [/armou?r of god/, "The armour of God (Ephesians 6:13-17):\n1. Belt of truth\n2. Breastplate of righteousness\n3. Shoes of the gospel of peace\n4. Shield of faith\n5. Helmet of salvation\n6. Sword of the Spirit, which is the word of God. Prayer follows in verse 18."],
    [/gifts of the spirit|spiritual gifts/, "Gifts of the Spirit listed in 1 Corinthians 12:8-10:\n1. Wisdom\n2. Knowledge\n3. Faith\n4. Healing\n5. Miracles\n6. Prophecy\n7. Discernment of spirits\n8. Tongues\n9. Interpretation of tongues. Other lists appear in Romans 12 and Ephesians 4."],
    [/beatitudes/, "The Beatitudes (Matthew 5:3-10):\n1. Poor in spirit — theirs is the kingdom of heaven\n2. Those who mourn — they will be comforted\n3. The meek — they will inherit the earth\n4. Those who hunger and thirst for righteousness — they will be filled\n5. The merciful — they will obtain mercy\n6. The pure in heart — they will see God\n7. The peacemakers — they will be called children of God\n8. Those persecuted for righteousness — theirs is the kingdom of heaven."],
    [/grace.*mercy|mercy.*grace/, "Grace and mercy are close but distinct. Mercy is God withholding the judgment we deserve — compassion toward us in our guilt and suffering (Psalm 103:8-10). Grace goes further: God giving us favour and blessing we do not deserve, supremely salvation in Christ (Ephesians 2:8-9). Mercy spares; grace also gives."],
    [/\bhell\b/, "The Bible speaks of hell as real judgment and separation from God, using images of fire and darkness (Matthew 25:41,46; Revelation 20:14-15). Christians differ on whether its punishment is eternal conscious torment, destruction, or in some traditions restoration, but Jesus' warnings are serious and call us to repentance and trust in Him. What part of this troubles you most?"]
  ];

  const FALLBACK_GLOSSARY = {
    "born again":"Born again (John 3:3-8) means God giving new spiritual life by the Holy Spirit, not merely trying harder or joining a religion; Jesus tells Nicodemus no one can see God's kingdom without this new birth from above.",
    "the kingdom of god":"The kingdom of God is God's reign breaking into the world in Jesus: healing, forgiveness, justice and new life now, and fully when He returns (Mark 1:14-15; Luke 17:20-21).",
    "kingdom of god":"The kingdom of God is God's reign breaking into the world in Jesus: healing, forgiveness, justice and new life now, and fully when He returns (Mark 1:14-15; Luke 17:20-21).",
    "grace upon grace":"Grace upon grace (John 1:16) means wave after wave of God's undeserved favour in Jesus, replacing the old covenant's shadows with fullness, not a small measured portion.",
    "the lamb of god":"The Lamb of God (John 1:29) is Jesus as the sacrificial lamb who takes away the sin of the world, echoing Passover and Isaiah 53; John the Baptist points away from himself to Him.",
    "lamb of god":"The Lamb of God (John 1:29) is Jesus as the sacrificial lamb who takes away the sin of the world, echoing Passover and Isaiah 53; John the Baptist points away from himself to Him.",
    "logos":"Logos (John 1:1) is God's Word, reason and self-revelation; Jesus is not a created messenger but God the Son, with God and God, through whom all things were made.",
    "grace and truth":"Grace and truth (John 1:14) hold together God's covenant mercy and faithfulness in fullness in Jesus: favour without dishonesty, and truth without coldness.",
    "dwelt among us":"Dwelt among us (John 1:14) echoes the tabernacle tent where God's presence camped with Israel; in Jesus, God became flesh and lived among His people in person, full of glory.",
    "word made flesh":"Word made flesh (John 1:14) means the eternal Son truly became human in Jesus, not merely appearing human, so God is known in a real human life.",
    "only begotten":"Only begotten speaks of Jesus as the unique Son, not a created being; He shares the Father's nature and reveals Him (John 1:14,18).",
    "justification":"Justification means God declares sinners righteous by faith in Christ, not by their own works (Romans 5:1).",
    "sanctification":"Sanctification is the Spirit's lifelong work of making believers holy in character and conduct, distinct from the one-time declaration of justification.",
    "propitiation":"Propitiation means Christ's death bears God's judgment against sin so God can forgive justly; it is taught in Romans 3:25 and 1 John 2:2.",
    "atonement":"Atonement is Christ reconciling sinners to God through His death, dealing with sin, guilt and separation.",
    "incarnation":"Incarnation means God the Son took true human nature in Jesus, fully God and fully human, without ceasing to be God.",
    "trinity":"Trinity means one God in three persons, Father, Son and Holy Spirit, distinct persons, one divine nature, not three gods or one person in three masks.",
    "already but not yet":"Already but not yet means God's kingdom has truly begun in Jesus' life, death and resurrection, but is not yet complete until He returns; believers taste forgiveness, the Spirit and new life now while still facing suffering and death (Mark 1:15; Romans 8:18-25; Revelation 21:1-5).",
    "hypostatic union":"Hypostatic union means Jesus is one person with two complete natures, fully God and fully human, united without confusion, change, division or separation; He is not half God and half man, nor two persons (John 1:1,14; Colossians 2:9). The term is later church language summarising Scripture.",
    "common grace":"Common grace is God's undeserved kindness to all people, believers and unbelievers alike, in rain, food, conscience, skill, family and restrained evil; it is distinct from saving grace that reconciles sinners to God in Christ (Matthew 5:45; Acts 14:17; Romans 2:4).",
    "saving grace":"Saving grace is God's undeserved favour that rescues sinners through faith in Christ, giving forgiveness, new birth and eternal life (Ephesians 2:8-9; Titus 2:11).",
    "prevenient grace":"Prevenient grace is grace that goes before human response, awakening and enabling sinners to seek God; traditions differ on how it relates to free will (John 6:44; Titus 2:11).",
    "covenant":"A covenant is God's binding promise-relationship with His people, with promises and obligations; Scripture traces covenants with Noah, Abraham, Moses and David, fulfilled in the new covenant in Christ (Genesis 12; Exodus 19-24; Jeremiah 31:31-34; Luke 22:20).",
    "new covenant":"The new covenant is God's promise, fulfilled in Jesus' death, to forgive sins, write His law on hearts and give the Holy Spirit (Jeremiah 31:31-34; Luke 22:20; Hebrews 8).",
    "election":"Election means God graciously chooses people for salvation and service according to His purpose, not their merit; Christians differ on its relation to foreknowledge and human response (Ephesians 1:3-6; Romans 9-11).",
    "predestination":"Predestination means God beforehand purposes the destiny of His people in Christ; it should produce humility and assurance, not fatalism, and traditions differ on details (Romans 8:29-30; Ephesians 1:5,11).",
    "free will":"Free will concerns real human choosing and responsibility under God's sovereignty; Scripture holds both God's purpose and human accountability together, and traditions explain their relation differently (Genesis 50:20; Philippians 2:12-13).",
    "original sin":"Original sin means humanity inherits a fallen, guilty and corrupted condition from Adam, so all need new birth and grace in Christ (Psalm 51:5; Romans 5:12-19).",
    "total depravity":"Total depravity means sin affects every part of human life and no one can save themselves, not that every person is as evil as possible (Romans 3:10-18; Ephesians 2:1-3).",
    "imputation":"Imputation means God reckons or credits something to an account: Adam's guilt, our sin to Christ, and Christ's righteousness to believers by faith (Romans 4; 2 Corinthians 5:21).",
    "regeneration":"Regeneration is the Holy Spirit giving new spiritual life, the new birth, so a person becomes a new creation in Christ (John 3:3-8; Titus 3:5).",
    "adoption":"Adoption means believers are received as God's children with full family standing, able to call Him Father by the Spirit (Romans 8:15-17; Galatians 4:4-7).",
    "glorification":"Glorification is the final completion of salvation when believers are raised, freed from sin and death, and made like Christ (Romans 8:18,30; 1 Corinthians 15).",
    "eschatology":"Eschatology is the study of last things: Christ's return, resurrection, judgment, heaven, hell and the new creation (Matthew 24-25; Revelation 21-22).",
    "soteriology":"Soteriology is the study of salvation: how God rescues sinners through Christ by grace through faith (Ephesians 2:8-9).",
    "christology":"Christology is the study of who Jesus is and what He has done: fully God, fully human, crucified and risen Saviour and Lord (John 1; Colossians 1:15-20).",
    "pneumatology":"Pneumatology is the study of the Holy Spirit: His person, deity, indwelling, gifts and fruit in believers (John 14-16; Acts 2; Galatians 5).",
    "ecclesiology":"Ecclesiology is the study of the church: Christ's body and bride, gathered for worship, teaching, fellowship, sacraments/ordinances and mission (Acts 2:42-47; Ephesians 4).",
    "kenosis":"Kenosis, from Philippians 2:7, means Christ humbled Himself in incarnation and obedience to death; it does not mean He stopped being God (Philippians 2:5-11).",
    "theodicy":"Theodicy asks how God's goodness and power relate to evil and suffering; Scripture gives lament, the cross and future renewal rather than a tidy explanation for each tragedy (Job; Psalm 13; Romans 8).",
    "providence":"Providence means God wisely governs and sustains all things toward His purposes, including through ordinary means and even human evil, without being the author of sin (Genesis 50:20; Romans 8:28).",
    "sovereignty":"God's sovereignty means He rules over all creation and history with wisdom and goodness; it is comfort for believers, not a licence to call evil good (Psalm 103:19; Daniel 4:35).",
    "immanence":"Immanence means God is present and active within creation and near to His people, not distant or uninvolved (Psalm 139:7-10; Acts 17:27-28).",
    "transcendence":"Transcendence means God is above and beyond creation, not limited by it or contained in it (Isaiah 55:8-9; Acts 17:24-25).",
    "omniscience":"Omniscience means God knows all things perfectly, past, present and future, including hearts (Psalm 139:1-6; 1 John 3:20).",
    "omnipotence":"Omnipotence means God is all-powerful and can do all that accords with His holy nature and purposes (Genesis 18:14; Luke 1:37).",
    "omnipresence":"Omnipresence means God is present everywhere; there is no place beyond His presence (Psalm 139:7-12; Jeremiah 23:24).",
    "sola scriptura":"Sola scriptura means Scripture alone is the final authority for faith and practice, above tradition and experience (2 Timothy 3:16-17). It is Reformation language summarising that claim.",
    "sola fide":"Sola fide means justification is by faith alone in Christ, not by works, while true faith produces good works (Romans 3:28; Ephesians 2:8-10; James 2).",
    "sola gratia":"Sola gratia means salvation is by grace alone, God's undeserved gift, not human merit (Ephesians 2:8-9).",
    "solus christus":"Solus Christus means Christ alone is Saviour and mediator between God and humanity (John 14:6; 1 Timothy 2:5).",
    "soli deo gloria":"Soli Deo gloria means glory to God alone in salvation and all of life (Romans 11:36; 1 Corinthians 10:31).",
    "cessationism":"Cessationism holds that some miraculous gifts, such as tongues and prophecy as apostolic signs, ceased after the apostolic age; other Christians disagree (1 Corinthians 13:8-12).",
    "continuationism":"Continuationism holds that the Holy Spirit's gifts, including healing, prophecy and tongues, continue today and must be tested by Scripture (1 Corinthians 12-14).",
    "dispensationalism":"Dispensationalism reads Scripture through distinct eras or administrations in God's dealings, often distinguishing Israel and the church in prophecy; other traditions read these promises differently.",
    "covenant theology":"Covenant theology reads Scripture as one unfolding covenant of grace from promise to fulfilment in Christ, uniting Old and New Testament people of God.",
    "amillennialism":"Amillennialism understands Christ's thousand-year reign in Revelation 20 symbolically as His present reign, with return, resurrection and judgment still future.",
    "premillennialism":"Premillennialism expects Christ to return before a literal thousand-year reign on earth, followed by final judgment and new creation (Revelation 20).",
    "postmillennialism":"Postmillennialism expects the gospel to advance widely in history before Christ returns, with a long age of righteousness preceding the end.",
    "inerrancy":"Inerrancy means Scripture is without error in all it affirms, rightly interpreted in context and genre (Psalm 19:7; 2 Timothy 3:16).",
    "infallibility":"Infallibility means Scripture cannot fail or mislead in its God-given purpose and teaching (Isaiah 55:11; John 10:35).",
    "general revelation":"General revelation is God's self-disclosure to all people through creation and conscience, enough to show His power and leave humanity accountable (Psalm 19:1-4; Romans 1:19-20).",
    "special revelation":"Special revelation is God's particular disclosure in Scripture and supremely in Jesus Christ, by which salvation is known (Hebrews 1:1-2; 2 Timothy 3:16).",
    "common grace and saving grace":"Common grace is God's kindness to all in creation and providence; saving grace is His rescuing favour in Christ that forgives and renews sinners (Matthew 5:45; Ephesians 2:8-9).",
    "law and gospel":"Law shows God's holy demand and exposes sin; gospel announces God's gift of righteousness and life in Christ. The law guides gratitude, but only the gospel saves (Romans 3:20-24; Galatians 3).",
    "means of grace":"Means of grace are the ordinary ways God nourishes faith: Scripture, prayer, worship, fellowship and baptism and the Lord's Supper as understood by each tradition (Acts 2:42).",
    "perseverance of the saints":"Perseverance of the saints means God keeps true believers to the end, and they continue in faith through warnings, discipline and grace (John 10:28-29; Philippians 1:6).",
    "assurance of salvation":"Assurance of salvation is confidence that one belongs to Christ, grounded in God's promises and the Spirit's witness, not feelings alone (Romans 8:16; 1 John 5:13).",
    "sanctification and justification":"Justification is God's one-time declaration that a sinner is righteous by faith in Christ; sanctification is the Spirit's lifelong work of making that person holy in life (Romans 5:1; 2 Corinthians 3:18).",
    "resurrection":"Resurrection means Jesus rose bodily from the dead, and believers will be raised; it is not only a symbol of hope (1 Corinthians 15)."
  };
  const FALLBACK_NAME_STOPWORDS = new Set(("This That These Those She He They It We You I What Explain Keep My Your His Her Their Our Please Daughter Son Father Mother Brother Sister Husband Wife Grandmother Grandfather Friend Pray Prayer Tell Give Show List Name Define Describe Help Thank Thanks Amen God Jesus Christ Lord Bible Holy Spirit Father Mother Son Daughter Wife Husband Brother Sister Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December New Old Testament Psalm Psalms John Matthew Mark Luke Acts Romans Genesis Exodus Isaiah James Peter Paul Mary Moses David Abraham Israel Judah Revelation Galatians Ephesians Hebrews Corinthians Timothy Deuteronomy Proverbs Ecclesiastes Lamentations Philippians Colossians Thessalonians Chronicles Kings Samuel Joshua Judges Ruth Esther Job Daniel Jonah Commandments Beatitudes Gospels Apostles Tribes Plagues Fruit Armour Armor Covenant Kingdom Church Grace Truth Word Life Light Way Already Hypostatic Common Saving Village Cricket Team First Pick Wicket Keeper Night Shift").split(" "));
  function fallbackPeople(raw) {
    const value = String(raw || "");
    const people = [];
    const add = function(name) {
      if (!name || FALLBACK_NAME_STOPWORDS.has(name)) return;
      if (!people.includes(name)) people.push(name);
    };
    let m;
    const contextual = [
      /\b(?:pray for|prayer for|bless|blessing for|for|with|named|called|friend|neighbour|neighbor|husband|wife|son|daughter|mother|father|brother|sister)\s+([A-Z][a-z]{1,30})\b/g,
      /\b([A-Z][a-z]{1,30})(?:'s|’s)\s+(?:biopsy|surgery|operation|hospital|job|health|mother|father|wife|husband|son|daughter|drinking|recovery|appointment)\b/g,
      /\b([A-Z][a-z]{1,30})\s+(?:is|was|has|had|awaiting|recovering|exhausted|anxious|worried|sick|ill|lost)\b/g
    ];
    contextual.forEach(function(pattern){ while ((m = pattern.exec(value))) add(m[1]); });
    /* Explicit prayer list: "pray for Leela, Prakash ..., Daniel, Miriam"
       — Bible names are people here, not citations. */
    const listMatch = value.match(/\b(?:pray for|prayer for|bless)\s+([^.!?]+)/i);
    if (listMatch) {
      listMatch[1].split(/,|\band\b/).forEach(function(part){
        const nm = part.trim().match(/^([A-Z][a-z]{1,30})\b/);
        if (nm && !/^(What|Explain|Keep|My|Your|Please|Thank|Amen)$/.test(nm[1]) &&
            !people.includes(nm[1])) people.push(nm[1]);
      });
    }
    /* Mid-sentence capitalised words only, never sentence-initial
       imperatives/question words (What/Explain/Keep/My). */
    const generic = /\b([A-Z][a-z]{1,30})\b/g;
    while ((m = generic.exec(value))) {
      const before = value.slice(0, m.index).trimEnd();
      if (!before || /[.!?]$/.test(before)) continue;
      if (/^(?:the|a|an|and|but|or|for|with|to|of|in|on)$/i.test(before.split(/\s+/).pop())) continue;
      add(m[1]);
    }
    return people;
  }
  function fallbackConcernLines(clean, raw) {
    const defs = [
      [/night[- ]shift nurse/, "As a night-shift nurse, working nights turns rest upside down, so exhaustion is not laziness; your body and heart need real recovery, not only willpower."],
      [/night[- ]shift|working nights/, "Working nights turns rest upside down, so exhaustion is not laziness; your body and heart need real recovery, not only willpower."],
      [/aching feet|feet ache|sore feet|back pain|body aches/, "Your aching body has carried other people's needs all shift; that physical weariness matters to God and needs care, not dismissal."],
      [/patient died|someone died|death at work|lost a patient/, "A patient dying stays with you even when you did your job well; grief and numbness after that are human, not a failure of faith."],
      [/\bnumb\b|feel nothing|empty inside/, "Feeling numb on the way home can be your heart protecting itself after too much pain; bring that numbness honestly to Jesus, who wept and did not rush grief."],
      [/widowed mother|caring for my mother|care for my mother|mother.*appointment|mum.*hospital/, "Caring for your widowed mother while carrying your own work is love with a real cost; you should not have to carry that load unseen or alone."],
      [/invisible at church|unseen at church|overlooked/, "Feeling invisible at church hurts precisely because church should notice and honour quiet faithfulness; God sees you even when people miss you."],
      [/biopsy/, "Waiting for a biopsy and its result is a particular fear: the unknown, the waiting, and imagining the worst. Follow the clinic's fasting and preparation instructions exactly, and do not add food or drink advice that could conflict with them."],
      [/drinking|alcohol/, "A loved one's drinking brings love, anger, fear and helplessness together; you can pray, set honest boundaries, and seek support without carrying responsibility for choices that are not yours."],
      [/job loss|lost (?:his|her|their|my) job|unemployed|made redundant/, "Job loss shakes provision and identity at once; it is not the measure of a person's worth, and practical help matters alongside prayer."],
      [/rent|debt|bills|money/, "Money pressure is not unspiritual to pray about; rent and bills are real, and asking God for provision and wisdom is honest faith."],
      [/sleep|insomnia|awake at night/, "Broken sleep makes every other burden heavier; rest is a gift to receive, not a reward you must earn first."],
      [/job application|applying for jobs|applications/, "Job-application shame is not a verdict on your worth or ability; rejection and silence from employers are painful, but they do not define you before God."],
      [/shame|ashamed|embarrassed|humiliated|feel like a failure|feeling like a failure/, "Shame is not the same as guilt. Guilt says, 'I did something wrong' and may need confession and repair; shame says, 'I am wrong, exposed and unworthy.' Shame is answered not by confessing harder, but by being seen, named and loved in Christ, where there is no condemnation (Romans 8:1). Do not treat shame as a sin to confess when no wrongdoing is named."],
      [/guilt|guilty|selfish/, "Guilt needs truth, not self-punishment: confess what is truly yours, receive forgiveness in Christ, and do not carry condemnation God has not placed on you."],
      [/anxious|anxiety|worried|panic|afraid|fear/, "Anxiety often replays tomorrow before it arrives; Jesus meets that fear with His presence today, not with shame for feeling it."],
      [/lonely|alone|isolated/, "Loneliness is painful even in a crowd; Scripture shows God noticing the unseen and setting people in family and community."],
      [/grief|grieving|died|passed away|funeral/, "Grief is love with nowhere ordinary to go; tears, anger and questions can be brought to God in lament without tidy explanations."],
      [/argument|fight|conflict/, "Conflict with someone you love leaves words replaying afterwards; listening, truth and gentleness matter more than winning."],
      [/interview|exam|presentation/, "An interview or exam can feel like your worth is being judged; prepare faithfully, then rest your identity in Christ, not the outcome."],
      [/scrolling|phone at night/, "Late-night scrolling often steals the rest you were seeking; a small boundary tonight can be an act of care, not legalism."],
      [/exhaust|worn out|burnt out|drained/, "Exhaustion is a signal to receive rest and help, not proof you have failed God or people."],
      [/invisible(?! at church)|unseen|overlooked|ignored/, "Being unseen wounds quietly; God knows your name and notices faithfulness people overlook."],
      [/snapping|snap at|elderly dad|elderly father|repeats the same stories|repeated stories/, "Snapping at your elderly dad, especially when he repeats the same stories, then feeling guilty afterwards, is a painful cycle of tiredness and love. The repeated stories may be his way of holding memory and connection; you can set a gentle boundary, pause before answering, apologise simply when you snap, and ask for respite rather than carrying care alone."],
      [/two cups/, "Still setting out two cups is not silly; it is love remembering ordinary life. Grief often lives in small habits before the heart can accept the change, and you do not need to rush removing every reminder."],
      [/empty chair|chair by the window|setting out/, "An empty chair where a loved one used to sit is not silly to grieve over; love remembers ordinary life in ordinary places, and you do not need to rush removing every reminder."],
      [/driving test|hands shake|shaking hands/, "A driving test with shaking hands is fear in the body, not lack of worth; slow breathing, one manoeuvre at a time, and remembering the examiner is assessing driving, not your value, can help."],
      [/snapp(?:ed|ing) at (?:my )?(?:mum|mom|mother|dad|father|parent|sister|brother)/, "Snapping at your mum matters, and repair matters more than hiding: apologise plainly and soon, without excuses — 'Mum, I snapped at you. That was wrong, and I am sorry. You did not deserve that tone.' Then ask what would help, and change the pattern that led there: pause, breathe, step out briefly, and return gentler (Ephesians 4:32; Colossians 3:12-13)."],
      [/disgusting|hiding from god|hide from god|too dirty for god|god (?:must )?(?:hate|be disgusted)/, "Feeling disgusting and wanting to hide from God is shame speaking as identity, not God's verdict. The wrong you did can be confessed and repaired; you yourself are not disgusting to God. In Eden, God came looking for hiding people (Genesis 3:9), and in Christ there is no condemnation (Romans 8:1). Do not hide: come honestly, receive forgiveness, and make repair where a person was hurt."],
      [/binge[- ]?scroll|scrolling (?:till|until|to) (?:2|two|1|one|3|three)|scrolling.*(?:2am|2 am|late)|phone.*2am/, "Binge-scrolling until 2am is usually a tired brain seeking rest and stimulation at once, not a character verdict. A shame-free boundary tonight works better than self-contempt: charge the phone outside the bedroom, set a stopping time before you are exhausted, and replace the last scroll with shower, book and prayer (Psalm 4:8)."],
      [/painful knee|knee pain|hurts? (?:my )?knee|ankle pain|back pain|injured|injury/, "Pain is information from the body God gave you, not a test of toughness to ignore. Rest the painful part, avoid loading it, and get professional medical or physiotherapy advice before returning to hard exercise."],
      [/inbox|emails? piling|unread emails?/, "An overflowing inbox feels like a hundred small accusations; triage only what is urgent today, archive or defer the rest, and do not let other people's priorities set the whole morning."],
      [/forgotten verse|memory verse|verse i (?:keep )?forget|memoris|memoriz/, "A forgotten verse is relearned by small repetition, not shame: read it aloud, cover a phrase at a time, recall it, then write it from memory and check."],
      [/filter coffee|masala chai/, "A small daily pleasure like coffee or chai can be received with gratitude, not guilt."],
      [/dog.*bark|barking.*(?:3am|3 am|night)|neighbou?r.*dog/, "A neighbour's dog barking at 3am steals sleep and patience at once; that exhaustion is real. Pray for rest tonight, and tomorrow take one kind, concrete step: a friendly note or knock at a reasonable hour saying the barking is waking you and asking if the dog can be kept inside at night. Kind and clear beats silently fuming (Proverbs 15:1; Romans 12:18)."],
      [/(?:dog|cat|pet).*(?:bark|cry|cries|howl|noise)|neighbou?r.*(?:dog|cat|noise)/, "Being woken in the night by a neighbour's animal steals sleep and patience; pray for rest, then take one kind, concrete step tomorrow at a reasonable hour: a friendly note or knock explaining it is waking you and asking if the animal can be kept inside at night. Kind and clear beats silently fuming (Proverbs 15:1; Romans 12:18)."],
      [/snooz.*alarm|prayer alarm|alarm.*snooz/, "Snoozing the prayer alarm does not make you a bad Christian; it makes you a tired human whose intention was real. Grace first, then a tiny plan that tired-you can actually keep."]
    ];
    let lines = [];
    defs.forEach(function(d){ if (d[0].test(clean) && !lines.includes(d[1])) lines.push(d[1]); });
    const rel = (clean.match(/snapp(?:ed|ing) at (?:my )?(mum|mom|mother|dad|father|sister|brother|husband|wife|friend)/)||[])[1];
    if (rel) {
      const label = rel === "mom" ? "mum" : rel;
      const cap = label.charAt(0).toUpperCase() + label.slice(1);
      lines = lines.map(function(l){
        return l.replace(/Snapping at your mum/g, "Snapping at your " + label)
                .replace(/'Mum,/g, "'" + cap + ",");
      });
      /* Snapping is a real wrong to repair; do not say no wrongdoing named. */
      lines = lines.map(function(l){
        return l.replace(" Do not treat shame as a sin to confess when no wrongdoing is named.",
          " Confess and repair the snapping; do not carry shame as your identity.");
      });
    }
    return lines.slice(0, 5);
  }
  function fallbackPlayful(raw, clean) {
    if (/\bcricket\b/.test(clean)) {
      return "Ha — a village cricket team from the disciples is a selection headache I am happy to have. First pick: Peter, brave, loud, first to charge in and occasionally first to put his foot in it, which is exactly village-cricket captain material. Wicket-keeper: John, the beloved disciple, close enough to hear every appeal and calm enough not to drop the one that matters. Thomas can umpire, because he will want to see the nick for himself. The Bible does not pick a cricket XI, of course; this is just joyful imagination, and gratitude for play is a good gift from God.";
    }
    if (/\bcat\b|asdf|keyboard/.test(clean)) {
      return "Ha — your cat has clearly been practising keyboard ministry, one mysterious 'asdf' at a time. No, that is not praying in tongues, and the Bible does not claim cats type prayers; it is a cat being a cat, probably sitting exactly where you need to work. Enjoy the laugh, move the keyboard gently, and thank God for small, ridiculous moments of joy in creation.";
    }
    if (/coffee/.test(clean) && /chai|tea/.test(clean)) {
      return "Masala chai. There, I have picked one: warm, spiced, unhurried, and made to be shared slowly rather than rushed. Filter coffee has its loyal defenders and a fine aroma, but chai wins this round in my cup. The Bible does not settle coffee versus chai, so this is joyful preference, not doctrine; receive either with gratitude and enjoy it with someone if you can.";
    }
    if (/sandwich|pizza|penguin|disco|socks/.test(clean)) {
      return "Ha — I will happily play along with that picture for a moment. The Bible does not claim a favourite sandwich, pizza topping or disco move, so I will not invent a verse for it; but gratitude, laughter and enjoying good gifts without making them ultimate are thoroughly biblical. Enjoy it, share it, and give thanks.";
    }
    return "Ha — I am smiling at that picture. The Bible does not claim that preference, so I will not pretend it does, but warm humour and gratitude for God's good creation are fitting. Enjoy the joke, and let it turn into thanksgiving.";
  }


  function fallbackExactCount(clean, unitPattern) {
    const m = clean.match(new RegExp("\\b(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\s*-?\\s*(?:" + unitPattern + ")\\b"));
    if (!m) return 0;
    const words={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12};
    const n=/^\d+$/.test(m[1])?parseInt(m[1],10):words[m[1]];
    return Math.max(1,Math.min(12,n||0));
  }
  function fallbackPlayfulScene(raw, clean) {
    const unit = "messages?|texts?|tweets?|lines?|captions?|dialogue|posts?|comments?";
    const count = fallbackExactCount(clean, unit);
    const sceneCue = /group chat|text messages?|whatsapp|chat between|dialogue|conversation between|imagine (?:the )?(?:disciples|apostles)|disciples'? (?:group|chat|messages)|scene\b/.test(clean);
    if (!count && !sceneCue) return null;
    const n = count || 4;
    let bank;
    if (/feeding|five thousand|loaves|fishes|miracle.*bread|bread.*miracle/.test(clean)) {
      bank = [
        "Philip: \"Five loaves and two fish. That is the whole catering budget, everyone.\"",
        "Andrew: \"A boy here has offered his lunch. I know. I counted twice as well.\"",
        "Peter: \"Jesus has told everyone to sit down in groups. Something is happening.\"",
        "Thomas: \"I have seen the baskets. I need to see where the extra bread came from.\"",
        "John: \"Twelve baskets of leftovers. Twelve. Write that down.\"",
        "Matthew: \"Tax records were easier than this headcount. About five thousand men, plus women and children.\"",
        "James: \"Nobody is hungry. Nobody. He fed everyone.\"",
        "Judas: \"I will handle the money bag for the leftovers, then.\""
      ];
      var intro = "Ha — the disciples' group chat at the feeding of the five thousand (John 6) would have gone from panic to stunned in minutes. Exactly " + n + " messages:";
      var outro = "The miracle point underneath the humour is real: Jesus took a small offered lunch and fed the crowd with abundance to spare.";
    } else if (/resurrection|empty tomb|easter morning|risen/.test(clean)) {
      bank = [
        "Mary Magdalene: \"The stone is moved. The tomb is empty. Come quickly.\"",
        "Peter: \"Running there now. John, wait for me.\"",
        "John: \"I saw the linen cloths folded. Something impossible has happened.\"",
        "Thomas: \"I need to see Him myself before I can believe this.\"",
        "Mary Magdalene: \"He called my name. I have seen the Lord.\"",
        "Peter: \"He is alive. He really is alive.\""
      ];
      intro = "Ha — an Easter-morning group chat would have been breathless. Exactly " + n + " messages:";
      outro = "Under the playfulness is the centre of the faith: the tomb was empty and Jesus was seen alive (John 20).";
    } else if (/noah|ark|flood/.test(clean)) {
      bank = [
        "Noah: \"Two of every kind. Yes, including the ones that bite.\"",
        "Shem: \"Father, the elephants are at the ramp and the queue is not moving.\"",
        "Ham: \"Who packed feed for this many animals? Asking for everyone.\"",
        "Japheth: \"Rain has started. Closing the door was not our job, and somehow it is shut.\"",
        "Noah: \"God remembered us. The waters are going down.\"",
        "Shem: \"First rainbow I have ever seen. It looks like a promise.\""
      ];
      intro = "Ha — Noah's family group chat during the flood (Genesis 6-9). Exactly " + n + " messages:";
      outro = "The serious point is God's judgment and mercy held together, ending in covenant promise.";
    } else if (/moses|red sea|exodus|pharaoh/.test(clean)) {
      bank = [
        "Moses: \"Stand firm. The LORD will fight for you.\"",
        "Aaron: \"Pharaoh's chariots are behind us and the sea is in front. Standing firm.\"",
        "Miriam: \"I have my tambourine ready. I believe there will be singing.\"",
        "An Israelite: \"The water is standing up like walls. We are walking through on dry ground.\"",
        "Moses: \"We are through. Sing to the LORD, for He has triumphed gloriously.\"",
        "Miriam: \"Tambourine time, everyone.\""
      ];
      intro = "Ha — the Exodus group chat at the Red Sea (Exodus 14-15). Exactly " + n + " messages:";
      outro = "Under the humour is deliverance: God made a way where there was no way.";
    } else if (/storm|boat|sea of galilee|waves|wind/.test(clean)) {
      bank = [
        "Peter: \"Waves are coming into the boat. Someone wake Jesus.\"",
        "John: \"He is asleep in the stern. In this. Asleep.\"",
        "Andrew: \"Teacher, do You not care that we are perishing?\"",
        "Jesus: \"Peace, be still.\"",
        "Thomas: \"The wind stopped. Who is this, that even wind and sea obey Him?\"",
        "Peter: \"Next time I am trusting first and panicking second.\""
      ];
      intro = "Ha — the disciples' group chat in the storm (Mark 4). Exactly " + n + " messages:";
      outro = "The point beneath it: Jesus is present and authoritative in the storm, not absent from it.";
    } else if (/david|goliath|giant/.test(clean)) {
      bank = [
        "Eliab: \"David, why have you come down? Who is watching the sheep?\"",
        "David: \"I brought food. Also, who is this giant defying the armies of the living God?\"",
        "Saul: \"You are only a youth. You cannot fight him.\"",
        "David: \"The LORD who rescued me from the lion and the bear will rescue me here.\"",
        "A soldier: \"One stone. He fell face down. One stone.\"",
        "Jonathan: \"My soul is knit to yours, David.\""
      ];
      intro = "Ha — a David-and-Goliath group chat (1 Samuel 17). Exactly " + n + " messages:";
      outro = "Under the playfulness: God saves not by sword or spear, and courage rests on Him.";
    } else {
      bank = [
        "Peter: \"I have questions. Several. Starting with the biggest one.\"",
        "John: \"I was there. I saw it. I am still taking it in.\"",
        "Thomas: \"Show me clearly and I will believe gladly.\"",
        "Andrew: \"I brought what little we had. Jesus did the rest.\"",
        "Matthew: \"I wrote it down. Every word.\"",
        "Mary: \"He sees people nobody else notices. That is what stays with me.\"",
        "James: \"Faith that does nothing is not faith. What is our next step?\"",
        "Paul: \"Grace upon grace, friends. Grace upon grace.\""
      ];
      intro = "Ha — a playful Bible group chat, just as requested. Exactly " + n + " messages:";
      outro = "This is joyful imagination, not Scripture itself; the gratitude and wonder underneath it are fitting.";
    }
    const items = bank.slice(0, n);
    while (items.length < n) items.push("John: \"Write this down too: God was faithful here.\"");
    return intro + "\n" + items.map(function(x,i){return (i+1)+". "+x;}).join("\n") + "\n\n" + outro;
  }
  function fallbackTimeBoxedPlan(raw, clean) {
    const durMatch = clean.match(/\b(\d+(?:\.\d+)?|one|two|three|four|five|six|half an?|an?)\s*-?\s*(hours?|hrs?|minutes?|mins?)\b/);
    const wantsPlan = /\b(plan|schedule|routine|structure|organise|organize)\b/.test(clean) ||
      /\bwhat (?:should|can) i do\b/.test(clean);
    if (!durMatch || !wantsPlan) return null;
    const words={one:1,two:2,three:3,four:4,five:5,six:6};
    let amount = /half/.test(durMatch[1]) ? 0.5 : (/^(a|an)$/.test(durMatch[1]) ? 1 : (/^\d/.test(durMatch[1]) ? parseFloat(durMatch[1]) : words[durMatch[1]]));
    let totalMin = /hour|hr/.test(durMatch[2]) ? Math.round(amount*60) : Math.round(amount);
    totalMin = Math.max(15, Math.min(480, totalMin));
    const when = /tonight/.test(clean) ? "tonight" : /tomorrow/.test(clean) ? "tomorrow" : /this evening/.test(clean) ? "this evening" : "in this block";
    const isJobs = /job application|applying|applications|cv|resume|cover letter/.test(clean);
    const isStudy = /study|exam|revision|homework|assignment/.test(clean);
    const isWriting = /write|writing|essay|article|book/.test(clean);
    const isClean = /clean|tidy|declutter|housework/.test(clean);
    let blocks;
    if (isJobs) blocks = [
      [0.08,"Settle and choose","Phone on silent, water beside you, pick only three suitable roles. No scrolling job boards beyond those three."],
      [0.30,"Tailor and send application one","Match your CV bullets to the advert's own words, write a short honest cover note, send it. Done is better than perfect."],
      [0.08,"Stand, stretch, breathe","Look away from the screen. Rejection silence is not a verdict; you are doing faithful work."],
      [0.30,"Tailor and send application two","Same pattern: three tailored bullets, one short cover note, send. Do not rewrite your whole CV."],
      [0.16,"Follow up and log","Send one polite follow-up to an earlier application and log what you sent, so tomorrow starts clear."],
      [0.08,"Close with thanks","Write tomorrow's first small step, close the laptop, and thank God for strength to work without shame."]];
    else if (isStudy) blocks = [
      [0.08,"Settle and choose","Phone away, materials out, choose the three topics that matter most."],
      [0.34,"Deep study block one","Active recall: read, close the book, write what you remember, check gaps."],
      [0.08,"Stand, stretch, breathe","Water, window, slow breathing. Rest is part of learning."],
      [0.34,"Deep study block two","Past questions or worked examples under gentle time pressure."],
      [0.16,"Review and close","List what is now clear, what is still shaky, and tomorrow's first step. Pray and stop."]];
    else if (isWriting) blocks = [
      [0.08,"Settle and outline","One sentence for what this piece must say, then three headings. No editing yet."],
      [0.36,"Draft without stopping","Write the rough version end to end. Ugly sentences are allowed; blank pages are not."],
      [0.08,"Stand, stretch, breathe","Step away so your eyes can see it fresh."],
      [0.32,"Shape and cut","Move paragraphs, cut repetition, strengthen the opening and ending."],
      [0.16,"Read aloud and close","Read it aloud, fix what trips the tongue, note tomorrow's first step, stop."]];
    else if (isClean) blocks = [
      [0.08,"Settle and choose","Music on, bags ready, choose three visible zones only."],
      [0.34,"Zone one","Clear surfaces first, then floor. Everything gets a home or leaves."],
      [0.08,"Stand, stretch, breathe","Water and a pause; this is care, not punishment."],
      [0.34,"Zone two","Same pattern, timer on, no perfectionism."],
      [0.16,"Finish and close","Bins out, one calm corner to enjoy, thank God for a home to tend."]];
    else blocks = [
      [0.08,"Settle and choose","Phone on silent, water beside you, name the one outcome that matters most."],
      [0.34,"Focused block one","Work on the hardest part first, in small visible steps."],
      [0.08,"Stand, stretch, breathe","Look away from the work and let your body reset."],
      [0.34,"Focused block two","Continue or finish the second part; done beats perfect."],
      [0.16,"Review and close","Write what is done, tomorrow's first step, and a short prayer of thanks. Stop on time."]];
    let elapsed = 0;
    const lines = blocks.map(function(b, i){
      const mins = i === blocks.length-1 ? totalMin-elapsed : Math.max(2, Math.round(totalMin*b[0]));
      const start = elapsed; elapsed += mins;
      return (i+1)+". Minutes "+start+"-"+elapsed+" ("+mins+" min) — "+b[1]+": "+b[2];
    });
    const shameNote = /shame|ashamed|embarrassed|humiliated/.test(clean)
      ? "First, name this rightly: shame is not guilt. Guilt says 'I did wrong' and may need confession; shame says 'I am wrong and unworthy.' You do not confess your way out of shame; you are met, seen and loved in Christ, where there is no condemnation (Romans 8:1). " : "";
    const script = isJobs
      ? "Say this to yourself when shame rises: \"A silent inbox is not my identity. I am beloved before I am employed. Tonight I will send faithful applications, then I will rest; my worth is not on trial.\""
      : "Say this to yourself when pressure rises: \"I am beloved before I perform. I will do the next faithful step, then rest; my worth is not on trial.\"";
    return shameNote + "Here is a realistic " + totalMin + "-minute plan for " + when + ":\n" + lines.join("\n") + "\n\n" + script;
  }
  function fallbackDecision(raw, clean, options) {
    const historyText = ((options && options.history) || [])
      .map(function(t){ return String((t && (t.content || t.text)) || ""); }).join(" ").toLowerCase();
    const context = clean + " " + historyText;
    const decisionCue = /\bshould i\b[^?.]{0,120}\bor\b/.test(clean) ||
      /\bwhich (?:one|should i|is better)\b/.test(clean) ||
      /\bdecide between\b|\bhelp me decide\b/.test(clean) ||
      /\bcoin flip\b|\bflip a coin\b|\bheads or tails\b/.test(clean) ||
      /\btext (?:my )?ex\b[^?.]{0,60}\bor\b[^?.]{0,40}\bblock\b/.test(clean) ||
      /\b(?:take|accept) (?:the|a|this) [^?.]{0,60}\bjob\b[^?.]{0,80}\bor\b/.test(clean) ||
      /\bpros and cons\b|\badvantages and disadvantages\b/.test(clean);
    if (!decisionCue) return null;
    if (/pros and cons|advantages and disadvantages/.test(clean)) {
      if (/night[- ]shift/.test(clean)) {
        return "Pros and cons of a night-shift job, honestly:\n" +
          "Pros: often higher pay or shift allowance, quieter commute, daytime free for appointments or family needs, and sometimes a clearer team role at night.\n" +
          "Cons: sleep turned upside down, health and mood strain, missing evenings and Sundays with family and church, eating and exercise routines slipping, and safety driving home tired.\n" +
          "Criterion: can you protect real sleep, one shared family rhythm, and worship/rest each week, not just earn more? Recommendation: only accept with a written trial and review date, blackout sleep hours protected like work hours, and a plan for Sundays and family time. If those cannot be protected, the pay is buying exhaustion. God gives rest as gift, not laziness (Exodus 20:8-10; Matthew 11:28).";
      }
      const subj = (clean.match(/(?:pros and cons of|advantages and disadvantages of)\s+(?:taking\s+|doing\s+|buying\s+)?([^?.]{3,60})/)||[])[1] || "this choice";
      return "Pros and cons of " + subj.trim() + ", honestly:\n" +
        "Pros: name the real goods it could bring — provision, growth, freedom, service, or joy — without exaggerating them.\n" +
        "Cons: name the real costs — time, health, family rhythm, money, conscience, and what it would displace.\n" +
        "Criterion: which side still looks wise after prayer, sleep, and one trusted person's questions? Recommendation: choose the option you can explain honestly before God, protect rest and family, and review on a set date rather than drifting. Pray for wisdom (James 1:5). " + detailVariant(raw);
    }
    const noMoveOn = /don'?t (?:say|tell me to) move on|no ['\"]?move on|not .*move on/.test(clean);
    if (/coin flip|flip a coin|heads or tails/.test(clean) && /\bex\b|block/.test(clean)) {
      return "Ha — the coin is confident, but the coin does not know your history, so do not let it decide this one. Here is the wiser test: will texting your ex bring peace and honesty, or reopen the same wound tonight? My recommendation: do not text tonight. If contact keeps pulling you back or hurting you, block or mute as a boundary, not as revenge, and tell a trusted friend what you have decided. Wait at least 24 hours before reversing it. Guard your heart (Proverbs 4:23); a funny coin flip is fine for pizza toppings, not for your peace.";
    }
    if (/coin flip|flip a coin|heads or tails/.test(clean)) {
      return "Ha — flip it if you like, then notice which result you were hoping for; that reaction is useful information, but the coin itself is not wisdom. Use this criterion: which option is more loving, honest and reversible? My recommendation is to choose by that criterion, pray for wisdom (James 1:5), and only let the coin settle genuinely trivial choices.";
    }
    if (/\bex\b/.test(clean) && /\bblock\b/.test(clean)) {
      return "Use this criterion: will contact bring honest peace, or reopen harm and confusion? My recommendation: do not text your ex tonight; if repeated contact keeps wounding you, block or mute as a calm boundary, tell a trusted friend, and review after 24 hours rather than in a lonely moment. Guard your heart (Proverbs 4:23).";
    }
    if (/sunday/.test(clean) && /job|work|shift/.test(clean) && /kid|children|child/.test(clean)) {
      const pay = /higher[- ]pay|more money|better pay|pay rise|raise/.test(clean)
        ? "The higher pay is a real good, especially if money is tight, and providing for your kids matters. " : "";
      return pay + "But a job that takes every Sunday also takes a real good: unhurried time with your kids, worship, rest and family rhythm that money cannot buy back later. Use this criterion: can the extra pay be gained without permanently surrendering Sundays with your children? My recommendation: do not accept an every-Sunday pattern as-is; negotiate alternate Sundays, a limit per month, or a short trial with a written review date. If they will not move and it is every Sunday indefinitely, decline unless genuine financial necessity makes it temporary, and name the end date. Children are a heritage, not an interruption (Psalm 127:3), and rest is God's gift, not laziness (Exodus 20:8-10).";
    }
    if (/chair/.test(context) && /note/.test(context)) {
      return "Here is a gentle criterion: choose the option that helps you remember with love without freezing the room or wounding the family at the table. On that criterion, my gentle recommendation is: write the note first, and leave the chair for now. The note gives your grief words and a place to go; the chair can stay a little longer while Sunday lunch finds its new shape, and you can revisit it when it feels like a choice rather than a tearing away. " +
        (noMoveOn ? "I will not tell you to move on; love does not leave a person behind, it learns to carry them differently. " : "") +
        "If the empty chair becomes a source of dread each week rather than tender remembrance, that is the signal to change it, together with family if possible. Jesus wept at a grave (John 11:35); grief at a table is not a lack of faith.";
    }
    const m = clean.match(/(?:should i|do i|take|choose|accept) ([^?.]{3,80}?) or ([^?.]{3,80}?)(?:\?|$)/);
    const strip = function(x){ return x.replace(/^(?:the|a|an)\s+/,"").replace(/\s+(?:funny but wise|please|tonight)$/,"").trim(); };
    const a = m ? strip(m[1]) : "one path";
    const b = m ? strip(m[2]) : "the other path";
    return "You are weighing \"" + a + "\" against \"" + b + "\". Use this criterion: which is more loving, more honest, and more reversible if it proves wrong? Weigh cost to others, peace of conscience, and whether you can undo it. On that criterion, my gentle recommendation is to start with the smaller, reversible step first — " + a + " — and set a date to review before committing to " + b + ". " +
      (noMoveOn ? "I will not dismiss this with 'move on'; take it at the pace love and honesty allow. " : "") +
      "Pray for wisdom (James 1:5), tell one trusted person your reasoning, and let peace, not panic, set the timing. " +
      ["Write the criterion down so fear cannot quietly move it later.",
       "Sleep on it once if the deadline allows; tired minds make permanent choices.",
       "Ask what love requires here, not only what relief promises.",
       "If both paths have good in them, choose the one that protects people and rest.",
       "Review on the date you set, with evidence, not only emotion.",
       "Let Scripture, conscience and trusted counsel agree before you rush."][Math.abs(stableHash(raw)) % 6];
  }

  const FALLBACK_NUMBERS={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12};
  function fallbackCount(clean,fallback){
    const m=clean.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/);
    if(!m) return fallback||5;
    const n=/^\d+$/.test(m[1])?parseInt(m[1],10):FALLBACK_NUMBERS[m[1]];
    return Math.max(1,Math.min(12,n||fallback||5));
  }
  function fallbackList(raw,clean){
    const count=fallbackCount(clean,5);
    const banks=[
      [/neighbou?r|difficult person|love.*difficult/, "ways to love a difficult neighbour", [
        "Greet them by name and listen without rehearsing your reply (James 1:19).",
        "Do one practical good, food, help or a kind note, without keeping score (Luke 6:35).",
        "Pray for them by name instead of only rehearsing the offence (Matthew 5:44).",
        "Keep honest, gentle boundaries; love is not pretending harm is fine (Romans 12:18).",
        "Forgive as you have been forgiven, and seek peace where it depends on you (Colossians 3:13).",
        "Speak truth without contempt, and refuse gossip about them (Ephesians 4:15,29).",
        "Bless rather than curse when they are difficult (Romans 12:14).",
        "Remember they too are made in God's image (Genesis 1:27)."]],
      [/anxiet|anxious|worry|worried/, "prayers and practices for anxiety", [
        "Lord, I give You this fear by name; guard my heart and mind in Christ (Philippians 4:6-7).",
        "Lord, You are near, so I will not face today alone (Isaiah 41:10).",
        "Lord, teach me to take only today's trouble today (Matthew 6:34).",
        "Lord, quiet my racing thoughts and lead me to still waters (Psalm 23:2-3).",
        "Lord, I cast this care on You because You care for me (1 Peter 5:7).",
        "Lord, give me courage for the next small step (Joshua 1:9).",
        "Lord, let Your peace rule where panic wants to rule (Colossians 3:15).",
        "Lord, remind me Your mercies are new this morning (Lamentations 3:22-23)."]],
      [/forgiv/, "ways to forgive", [
        "Name the hurt honestly before God; forgiveness is not denial (Psalm 62:8).",
        "Remember the forgiveness you received in Christ (Colossians 3:13).",
        "Release revenge to God rather than carrying it daily (Romans 12:19).",
        "Pray for the person, even briefly and honestly (Matthew 5:44).",
        "Keep wise boundaries; forgiving does not require unsafe access (Proverbs 4:23).",
        "Speak truth gently if reconciliation is possible (Ephesians 4:15).",
        "Repeat the release when memory returns; healing can be gradual (Luke 17:3-4).",
        "Ask the Spirit to soften what you cannot soften yourself (Galatians 5:22-23)."]],
      [/gratitude|thankful|thanksgiving|grateful/, "ways to practise gratitude", [
        "Thank God aloud for one ordinary gift before asking for anything (1 Thessalonians 5:18).",
        "Remember a past mercy and name it specifically (Psalm 103:2).",
        "Thank a person today instead of only thinking it (Philippians 1:3).",
        "Share food, time or encouragement from what you received (2 Corinthians 9:11).",
        "Sing or read a psalm of thanks when feelings lag (Psalm 100).",
        "Write down three gifts from today, however small (James 1:17).",
        "Give thanks at the table, remembering the Giver (Matthew 14:19).",
        "Let gratitude turn into generosity (Acts 20:35)."]],
      [/pray|prayer/, "ways to pray when words are hard", [
        "Start with who God is: Father, holy and near (Matthew 6:9).",
        "Bring one need by name, plainly and honestly (Philippians 4:6).",
        "Borrow a psalm when your own words run out (Psalm 13).",
        "Sit quietly and let the Spirit intercede in weakness (Romans 8:26).",
        "Thank God for one mercy before you finish (1 Thessalonians 5:18).",
        "Pray for one other person by name (James 5:16).",
        "End by trusting God's will, not only your preferred outcome (Matthew 6:10).",
        "Return tomorrow; prayer is relationship, not performance (Luke 18:1)."]],
      [/kind|generous|generosity|serve|help others/, "ways to show kindness", [
        "Notice one unseen person and greet them warmly (Romans 12:10).",
        "Meet a practical need quietly, without display (Matthew 6:3-4).",
        "Use gentle words when a sharp answer would be easier (Proverbs 15:1).",
        "Carry part of someone's burden with time or help (Galatians 6:2).",
        "Forgive a small offence quickly (Colossians 3:13).",
        "Share a meal or invite someone overlooked (Luke 14:13).",
        "Encourage someone specifically, not generally (Hebrews 10:24-25).",
        "Pray for the person you find hardest to love (Matthew 5:44)."]],
      [/sleep|rest|tired|exhaust/, "ways to rest in God", [
        "Lay today's unfinished work before God by name (Psalm 4:8).",
        "Slow your breathing and remember God neither slumbers nor sleeps (Psalm 121:3-4).",
        "Put the phone away and receive the night as gift (Genesis 2:2-3).",
        "Confess guilt and receive forgiveness before sleep (1 John 1:9).",
        "Thank God for three mercies from today (Lamentations 3:22-23).",
        "Ask Jesus, who invites the weary, for rest (Matthew 11:28).",
        "Leave tomorrow's trouble with tomorrow (Matthew 6:34).",
        "Sleep as a creature, not as your own saviour (Psalm 127:2)."]],
      [/hope|discourag|give up/, "reasons to hold hope", [
        "God's mercies are new every morning (Lamentations 3:22-23).",
        "Christ is risen, so death and failure are not final (1 Corinthians 15:20).",
        "God finishes the good work He begins (Philippians 1:6).",
        "Suffering is real, but glory is coming (Romans 8:18).",
        "The LORD is near to the brokenhearted (Psalm 34:18).",
        "Nothing can separate you from God's love in Christ (Romans 8:38-39).",
        "Weeping may stay for the night, joy comes in the morning (Psalm 30:5).",
        "God makes all things new in the end (Revelation 21:5)."]]
    ];
    let bank=banks.find(function(b){return b[0].test(clean);});
    if(!bank){
      const topic=(clean.match(/(?:ways to|steps to|prayers for|verses (?:for|about)|reasons to)\s+([a-z][a-z -]{2,40})/)||[])[1];
      bank=[null, topic?("ways to "+topic.trim()):"faithful next steps", [
        "Begin with prayer, naming the real need honestly before God (Philippians 4:6).",
        "Open Scripture on this theme and obey one clear sentence today (James 1:22).",
        "Tell one trusted believer and ask them to pray with you (Galatians 6:2).",
        "Take the smallest faithful step available today, not the whole journey (Zechariah 4:10).",
        "Refuse shame and return to grace when you stumble (Romans 8:1).",
        "Thank God for one mercy already present (1 Thessalonians 5:18).",
        "Rest, because you are a creature and God is God (Psalm 127:2).",
        "Review tomorrow with honesty and begin again (Lamentations 3:22-23)."]];
    }
    const items=bank[2].slice(0,count);
    while(items.length<count) items.push("Return to Jesus again in prayer and trust His mercy for today (Hebrews 4:16).");
    return "Here are "+count+" "+bank[1]+":\n"+items.map(function(x,i){return (i+1)+". "+x;}).join("\n");
  }
  function fallbackPrayer(raw,clean,people){
    const occasion=/driving test|driving exam/.test(clean)?"before this driving test"
      :/exam|test|interview|presentation/.test(clean)?"before this test of nerves"
      :/surgery|operation|biopsy|hospital/.test(clean)?"in this hospital waiting"
      :/travel|journey|flight|drive|driving/.test(clean)?"on this journey"
      :/sleep|night|insomnia/.test(clean)?"tonight"
      :/work|job|meeting/.test(clean)?"in this work before me"
      :/child|baby|son|daughter/.test(clean)?"for my family"
      :"in this moment";
    const body=/hands shake|shaking hands|trembl/.test(clean)?"Steady my shaking hands, slow my breathing, and help me take one moment, one turn, one decision at a time. "
      :/nervous|anxious|afraid|panic|worried/.test(clean)?"Calm my anxious heart, slow my breathing, and help me take the next step without fear ruling me. "
      :/pain|ill|sick|hospital|surgery/.test(clean)?"Be near in pain and uncertainty, guide those giving care, and give strength for today. "
      :/grief|died|passed away/.test(clean)?"Hold my grief tenderly, receive my tears and questions, and comfort me with Your presence. "
      :"Give me wisdom, courage and peace for what is in front of me. ";
    const who=people&&people.length?(" I lift "+people.join(", ")+" to You by name, each in their own need. "):" ";
    const short=/short|whisper|brief|one line/.test(clean);
    if(short) return "Whisper this slowly:\n\nPrayer: Lord Jesus, be with me "+occasion+". "+body.trim()+" I trust You with the outcome. Amen.";
    const closings = [
      "Remind me I am loved before I perform, held before I know the outcome, and never alone.",
      "Let Your peace guard my heart while I wait and while I act.",
      "Teach me to trust Your nearness more than my feelings in this moment.",
      "Give me strength for today and rest for tonight, in Your mercy.",
      "Hold what I cannot carry, and show me the next faithful step.",
      "Let gratitude and honesty live together in me as I pray.",
      "Be my refuge when fear is loud and my wisdom when choices are hard.",
      "Renew my hope morning by morning, as Your mercies never fail."
    ];
    const closing = closings[Math.abs(stableHash(raw)) % closings.length];
    return "Prayer: Lord Jesus, be with me "+occasion+". "+body+who+closing+" Give me a clear mind, a gentle heart, and grace for whatever comes. In Your name, Amen.";
  }
  function fallbackTheology(raw,clean){
    if(/pray/.test(clean)&&/(outside time|already knows|knows everything|omniscien|change (anything|god|his mind)|why pray)/.test(clean))
      return "Prayer does not inform God of something He missed, and it does not force His hand. Scripture holds both together: God knows before we ask (Matthew 6:8) and still commands us to ask, seek and knock (Matthew 7:7), and says the prayer of a righteous person is powerful and effective (James 5:16). Prayer is one of the means God has chosen to work through, and it also changes us: it aligns desire, exposes fear, deepens trust and joins us to God's purposes. If God is outside time, He is not surprised by our prayers; from within time, our praying is real participation, not theatre. Christians differ on exactly how God's eternal knowledge and human prayer relate, but Jesus prayed and taught His followers to pray, so we should too.";
    if(/unanswered prayer|god did not answer|prayer.*not answered|why.*not heal/.test(clean))
      return "Unanswered prayer is one of Scripture's hardest honest themes. Jesus prayed in Gethsemane and still went to the cross (Matthew 26:39), and Paul pleaded three times about his thorn and received grace rather than removal (2 Corinthians 12:7-9). That does not mean God is absent or that faith was too small. Sometimes the answer is no, sometimes wait, sometimes God works differently than asked. Lament is faithful prayer, not failed prayer (Psalm 13). Bring the disappointment to God by name rather than pretending it does not hurt.";
    if(/free will|sovereign|predestin|election|choose god/.test(clean))
      return "Scripture holds God's sovereignty and human responsibility together without flattening either. God purposes and governs (Ephesians 1:11; Genesis 50:20), and people truly choose, refuse, repent and are accountable (Deuteronomy 30:19; Acts 2:23). Traditions explain the relation differently, compatibilist, Arminian and others, but none may use sovereignty as fatalism or free will as independence from grace. Practically: pray as if God rules, obey as if your choices matter, because Scripture teaches both (Philippians 2:12-13).";
    if(/suffering|evil|why.*bad things|problem of evil/.test(clean))
      return "The Bible does not give a tidy explanation for every suffering. It gives lament (Psalm 13), God's presence with sufferers (Psalm 34:18), the cross where God enters suffering in Christ, and the promise that evil and death will end (Revelation 21:4). Job receives God's presence more than an explanation. So we may grieve, protest and ask why without losing faith, while refusing both 'God does not care' and glib reasons for another person's pain.";
    if(/trinity|three persons|one god/.test(clean))
      return "The Trinity means one God in three persons: Father, Son and Holy Spirit, distinct persons, one divine nature. Scripture confesses God is one (Deuteronomy 6:4), the Son is God (John 1:1), the Spirit is God (Acts 5:3-4), and Father, Son and Spirit act together (Matthew 28:19). It is not three gods, and not one person wearing three masks. The word Trinity is later church language summarising this biblical pattern.";
    if(/only way|other religions|all religions|jesus.*only/.test(clean))
      return "Jesus makes an exclusive claim about Himself: 'I am the way and the truth and the life' (John 14:6), and the apostles preach salvation in His name (Acts 4:12). Christians therefore cannot honestly say all paths are the same, while still treating neighbours of other faiths with love, humility and respect. Judgment belongs to God; witness belongs to us, with gentleness (1 Peter 3:15).";
    if(/hell|eternal punishment|judgment day/.test(clean))
      return "Jesus speaks seriously about judgment and hell, using images of fire, darkness and exclusion (Matthew 25:41,46). Christians differ on details such as eternal conscious torment or destruction, but Scripture does not treat judgment as a joke or God as indifferent to evil. The same Jesus invites sinners to repentance and life (Luke 15), so warning and mercy must be held together.";
    if(/heaven|after death|what happens when.*die/.test(clean))
      return "Christian hope is not only escaping earth; it is resurrection and new creation. Jesus promises life with Him (John 14:2-3), Paul teaches believers will be raised (1 Corinthians 15), and Revelation ends with God dwelling with His people and wiping away tears (Revelation 21:3-4). Scripture gives images more than a map, so hold the promise firmly and the details humbly.";
    if(/holy spirit|tongues|spiritual gifts/.test(clean))
      return "The Holy Spirit is God, not a force: He teaches, convicts, comforts, indwells believers and gives gifts for the common good (John 14:26; Acts 2; 1 Corinthians 12:7). Gifts such as prophecy and tongues must be tested, ordered and used in love, never for status (1 Corinthians 13-14). Traditions differ on some gifts today, but all should seek the Spirit's fruit: love, joy, peace and self-control (Galatians 5:22-23).";
    if(/bible.*contradict|contradiction|inconsisten/.test(clean))
      return "Apparent Bible contradictions should be read in context first: genre, audience, parallel accounts selecting different details, and translation choices explain many tensions. Some difficulties remain debated by scholars, and honesty is better than forcing harmony. Christians confess Scripture's authority (2 Timothy 3:16-17) while studying particular passages carefully rather than dismissing the whole or pretending every question is simple. Name the exact passages and they can be examined one by one.";
    if(/why did jesus die|cross|atonement|salvation|saved|gospel/.test(clean))
      return "Jesus died to reconcile sinners to God: bearing sin and judgment, defeating evil, and opening forgiveness and new life by grace through faith (Romans 5:8; 2 Corinthians 5:21; Ephesians 2:8-9). The cross is both God's justice and God's love, not God reluctantly persuaded to care. The resurrection declares this salvation is alive and final (1 Corinthians 15:20).";
    return null;
  }


  /* ---- Generic detail-fidelity fallback ----
     Extract only what the user stated: named people, relations with
     their correct pronoun, places, dates/deadlines and concrete
     detail phrases. Builders below must use those details verbatim
     and must never invent a scene, name or pronoun. This is the
     anti-generic layer for cloud-busy/local answers. */
  const DETAIL_RELATIONS = {
    father:["father","he","his","him"], dad:["dad","he","his","him"],
    mother:["mother","she","her","her"], mum:["mum","she","her","her"], mom:["mom","she","her","her"],
    grandfather:["grandfather","he","his","him"], grandad:["grandad","he","his","him"],
    grandmother:["grandmother","she","her","her"], grandma:["grandma","she","her","her"],
    daughter:["daughter","she","her","her"], son:["son","he","his","him"],
    sister:["sister","she","her","her"], brother:["brother","he","his","him"],
    wife:["wife","she","her","her"], husband:["husband","he","his","him"],
    aunt:["aunt","she","her","her"], uncle:["uncle","he","his","him"],
    niece:["niece","she","her","her"], nephew:["nephew","he","his","him"],
    friend:["friend","they","their","them"], neighbour:["neighbour","they","their","them"],
    neighbor:["neighbor","they","their","them"], child:["child","they","their","them"],
    baby:["baby","they","their","them"], partner:["partner","they","their","them"]
  };
  const DETAIL_MONTHS = "January February March April May June July August September October November December".split(" ");
  const DETAIL_DAYS = "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split(" ");
  function extractDetails(raw, clean) {
    const value = String(raw || "");
    const lower = clean || normalize(value);
    const relations = [];
    /* No i flag: the optional name must be truly capitalised, or
       "my brother before" / "my father died" become false names. */
    const relPattern = new RegExp("\\b([Mm]y|[Oo]ur|[Hh]is|[Hh]er|[Tt]heir)\\s+(" +
      Object.keys(DETAIL_RELATIONS).join("|") + ")\\b(?:\\s+([A-Z][a-z]{1,30}))?", "g");
    let m;
    while ((m = relPattern.exec(value))) {
      const key = m[2].toLowerCase();
      const info = DETAIL_RELATIONS[key];
      const name = m[3] && !FALLBACK_NAME_STOPWORDS.has(m[3]) &&
        !DETAIL_MONTHS.includes(m[3]) && !DETAIL_DAYS.includes(m[3]) ? m[3] : "";
      const entry = { owner:m[1].toLowerCase(), relation:info[0], pronoun:info[1],
        possessive:info[2], object:info[3], name:name,
        label:(m[1].toLowerCase() + " " + info[0] + (name ? " " + name : "")) };
      if (!relations.some(function(r){ return r.label === entry.label; })) relations.push(entry);
    }
    const places = [];
    const placePattern = /\b(?:in|at|to|from|near)\s+([A-Z][a-z]{2,30}(?:\s[A-Z][a-z]{2,30})?)\b/g;
    while ((m = placePattern.exec(value))) {
      const place = m[1].trim();
      const first = place.split(" ")[0];
      if (DETAIL_MONTHS.includes(first) || DETAIL_DAYS.includes(first) ||
          FALLBACK_NAME_STOPWORDS.has(first) || /^(God|Jesus|Christ|Lord|Bible|School|Nursery|Hospital|Church)$/.test(first)) continue;
      if (relations.some(function(r){ return r.name === first; })) continue;
      if (!places.includes(place)) places.push(place);
    }
    const deadlineMatch = value.match(/\b(?:by|before|deadline(?: is)?|answer needed by|decide by|due)\s+((?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|tonight|\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)))\b/i);
    const monthMatch = value.match(new RegExp("\\b(?:in|during|last)\\s+(" + DETAIL_MONTHS.join("|") + ")\\b", "i"));
    const sceneMatch = value.match(/\b((?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+(?:lunch|tea|dinner|breakfast|morning|evening|service|church))\b/i);
    const detailPhrases = [];
    const phraseDefs = [
      [/starting (?:a )?(?:new )?(?:school|nursery|college|job|university)/, null],
      [/shy|timid/, "shyness"], [/afraid of eating lunch alone|lunch alone/, "fear of eating lunch alone"],
      [/snack time alone|eating alone/, "dread of snack time alone"],
      [/empty chair/, "the empty chair"], [/coat (?:still )?hangs by the door/, "the coat still hanging by the door"],
      [/two cups/, "still setting out two cups"], [/chair by the window/, "the chair by the window"],
      [/biopsy tomorrow/, "the biopsy tomorrow"], [/new school/, "the new school"],
      [/wedding/, "the wedding"], [/graduation/, "the graduation"],
      [/reaching for (?:the )?phone/, "still reaching for the phone"],
      [/setting out/, "the old habit at the table"]
    ];
    phraseDefs.forEach(function(d){
      if (!d[0].test(lower)) return;
      let phrase = d[1];
      if (!phrase) {
        const hit = lower.match(d[0]);
        phrase = hit ? hit[0] : "";
      }
      if (phrase && !detailPhrases.includes(phrase)) detailPhrases.push(phrase);
    });
    return { relations:relations, places:places,
      deadline:deadlineMatch ? deadlineMatch[1] : "",
      month:monthMatch ? monthMatch[1] : "",
      scene:sceneMatch ? sceneMatch[1] : "",
      detailPhrases:detailPhrases, people:fallbackPeople(value) };
  }
  function detailSubject(details, fallback) {
    const rel = details.relations[0];
    if (rel) return rel.name ? (rel.name + ", " + rel.label.replace(/\s+[A-Z][a-z]+$/, "")) : rel.label;
    if (details.people.length) return details.people[0];
    return fallback || "you";
  }
  function detailVariant(raw) {
    const variants = [
      "Take only today's step, and let tomorrow wait until tomorrow (Matthew 6:34).",
      "Tell one trusted person what you need; burdens are meant to be carried together (Galatians 6:2).",
      "Rest is not a reward for finishing everything; receive it as God's gift (Matthew 11:28).",
      "Write the next step down so fear cannot quietly move it later.",
      "God's mercies are new this morning, even here (Lamentations 3:22-23).",
      "You are loved before you perform and held before you know the outcome.",
      "Pray honestly, act faithfully, and leave what you cannot control with God.",
      "One faithful step, taken with Jesus, is enough for this moment.",
      "Bring the fear by name; God is not put off by honest prayer.",
      "Let peace guard your heart while you wait (Philippians 4:7).",
      "Ask for help early; receiving help is not weak faith.",
      "Hold the promise loosely and the Person of Jesus tightly.",
      "Small obedience today matters more than imagined perfection tomorrow.",
      "Thank God for one mercy already present, however ordinary.",
      "Sleep, eat and breathe; you are a creature, not the Saviour.",
      "Grace meets you in the middle, not only at the end."
    ];
    const h = Math.abs(stableHash(raw));
    const first = variants[h % variants.length];
    let second = variants[Math.floor(h / variants.length) % variants.length];
    if (second === first) second = variants[(h + 3) % variants.length];
    return first + " " + second;
  }
  function fallbackKnockKnock(raw, clean) {
    if (!/knock[ -]?knock|\bjoke\b/.test(clean)) return null;
    if (/shepherd|sheep|lamb/.test(clean)) {
      return "Knock, knock.\nWho's there?\nEwe.\nEwe who?\nEwe are not lost to the Shepherd — even a dramatic sheep is worth searching for.\n\n" +
        "The shepherd in Jesus' story leaves the ninety-nine to seek the one lost sheep, and heaven rejoices when it is found (Luke 15:4-7).";
    }
    if (/fisherman|whale|jonah|big fish/.test(clean)) {
      return "Knock, knock.\nWho's there?\nJonah.\nJonah who?\nJonah want to run from God, or shall we listen the first time and skip the whale?\n\n" +
        "Under the joke is Jonah's story: God pursued the runaway prophet and showed mercy to Nineveh (Jonah 1-4).";
    }
    if (/moses|red sea/.test(clean)) {
      return "Knock, knock.\nWho's there?\nMoses.\nMoses who?\nMoses on over — God is making a way through the sea.\n\n" +
        "The serious point is deliverance: God made a way where there was no way (Exodus 14).";
    }
    if (/david|goliath|giant/.test(clean)) {
      return "Knock, knock.\nWho's there?\nDavid.\nDavid who?\nDavid-ed the giant's confidence with one small stone and a big God.\n\n" +
        "Under the playfulness: God saves not by sword or spear (1 Samuel 17:47).";
    }
    if (/noah|ark/.test(clean)) {
      return "Knock, knock.\nWho's there?\nNoah.\nNoah who?\nNoah better time to trust God and get on board.\n\n" +
        "The teaching underneath is judgment and mercy ending in covenant promise (Genesis 9:13).";
    }
    const about = (clean.match(/(?:joke|knock[ -]?knock)(?:\s+joke)?\s+about\s+(?:a\s+|an\s+|the\s+)?([a-z][a-z ]{2,40}?)(?:\?|$)/) || [])[1];
    const subject = about ? about.trim() : "a grateful heart";
    const firstWord = subject.split(" ").pop();
    const cap = firstWord.charAt(0).toUpperCase() + firstWord.slice(1);
    return "Knock, knock.\nWho's there?\n" + cap + ".\n" + cap + " who?\n" +
      cap + " better believe God can turn an ordinary moment about " + subject + " into gratitude.\n\n" +
      "This is joyful imagination, not a Bible claim; laughter and thanksgiving for God's good gifts are fitting (Psalm 100).";
  }
  function fallbackDecisionDetailed(raw, clean, options) {
    if (/coin flip|flip a coin|heads or tails|pros and cons|advantages and disadvantages/.test(clean)) return null;
    if (/sunday/.test(clean) && /job|work|shift/.test(clean) && /kid|children|child/.test(clean)) return null;
    if (/\bex\b/.test(clean) && /\bblock\b/.test(clean)) return null;
    const details = extractDetails(raw, clean);
    /* Ordinary guidance ("new job in another city or stay near
       family") keeps the varied normal decision path; detailed
       weighing is for concrete options with place/deadline/roles. */
    if (!details.deadline && !details.places.length &&
        !/(job|internship|post|clinic|nursing|teaching) in [A-Z]/.test(String(raw || ""))) return null;
    const sentences = String(raw || "").split(/(?<=[?.!])\s+/);
    const question = sentences.find(function(s){ return /\bor\b/i.test(s); }) || String(raw || "");
    const m = question.match(/(?:should i|do i|shall i|take|choose|accept|pick)\s+(.+?)\s+or\s+(.+?)(?:\?|$)/i);
    if (!m) return null;
    const cleanOption = function(x) {
      return x.replace(/\s+/g, " ")
        .replace(/\b(?:i must decide|answer needed|decide|deadline|due)\b.*$/i, "")
        .replace(/[?.!,;]+$/, "").trim();
    };
    let a = cleanOption(m[1]), b = cleanOption(m[2]);
    if (!a || !b || a.length < 3 || b.length < 3) return null;
    /* Restore a leading verb dropped by the capture when present. */
    const verb = (question.match(/\b(should i|do i|shall i)\s+(take|accept|choose|pick|stay|go|move|join)\b/i) || [])[2];
    if (verb && !new RegExp("^" + verb + "\\b", "i").test(a)) a = verb + " " + a;
    const weigh = function(option) {
      const o = option.toLowerCase();
      const points = [];
      if (/internship|training|apprentice/.test(o)) points.push("learning and a shorter, more reversible commitment, but check pay, duration and whether it leads to a real role");
      if (/\bjob|post|role|position\b/.test(o)) points.push("income and stability, but check hours, probation, growth and what the role demands weekly");
      if (/clinic|hospital|nursing|school|teaching/.test(o)) points.push("the daily work itself and the people you would serve, not only the title");
      if (/stay|remain|keep/.test(o)) points.push("continuity, known people and lower disruption, weighed against whether staying has become fear of change");
      const place = details.places.find(function(p){ return o.includes(p.toLowerCase()); });
      if (place) points.push("life in " + place + ": housing, commute, cost, church/community, and distance from family and support");
      if (/higher|more pay|salary|money/.test(o)) points.push("the money honestly, without letting pay alone decide");
      if (!points.length) points.push("its real goods, its real costs, and how reversible it is if it proves wrong");
      return points.join("; ");
    };
    const deadline = details.deadline;
    const timing = deadline
      ? "You must decide by " + deadline + ", so work backwards: today, write the facts you still need for both options and ask for them in writing; tomorrow, compare pay, hours, place, family cost and growth side by side; before " + deadline + ", pray, sleep if you can, tell one trusted person your reasoning, then answer clearly and kindly."
      : "Work backwards from the decision date: today, write the facts you still need for both options; then compare pay, hours, place, family cost and growth side by side; pray, sleep if you can, and tell one trusted person your reasoning before answering.";
    return "You are weighing \"" + a + "\" against \"" + b + "\"" +
      (deadline ? ", with a decision needed by " + deadline : "") + ".\n\n" +
      "\"" + a + "\": weigh " + weigh(a) + ".\n" +
      "\"" + b + "\": weigh " + weigh(b) + ".\n\n" +
      "Criterion: which option is more loving, more honest, protects rest and family, and remains reversible if it proves wrong? " +
      timing + " My gentle recommendation is not to choose by title or panic: choose the option that still looks wise after those facts are written down, and if both are viable, prefer the one with clearer growth, sustainable hours and support around you. Pray for wisdom (James 1:5). " + detailVariant(raw);
  }
  function fallbackMultiDayPlan(raw, clean) {
    const m = clean.match(/\b(\d{1,2}|one|two|three|four|five|six|seven)\s*-\s*day\s+plan\b/) ||
      clean.match(/\bplan\b[^?.]{0,40}\b(?:for|over)\s+(\d{1,2}|one|two|three|four|five|six|seven)\s+days?\b/);
    if (!m) return null;
    const words={one:1,two:2,three:3,four:4,five:5,six:6,seven:7};
    const days = Math.max(1, Math.min(14, /^\d+$/.test(m[1]) ? parseInt(m[1],10) : words[m[1]]));
    const details = extractDetails(raw, clean);
    const rel = details.relations[0];
    const who = rel ? rel.label : (details.people[0] || "them");
    const poss = rel ? rel.possessive : "their";
    const place = details.places[0] ? " in " + details.places[0] : "";
    let bank;
    if (/wedding/.test(clean)) {
      bank = [
        "Ask " + who + " directly what would help most, and write the list down: errands, guests, clothes, transport, money, or simply calm company. Do not assume.",
        "Handle practical preparation with " + who + ": outfit ready, documents and rings/essentials checked, travel and timings confirmed, phone numbers for key people saved.",
        "Help with people and logistics: greet arriving family, run one errand " + poss + " way, keep water and food nearby, and protect " + who + " from last-minute chaos.",
        "Rehearse what can be rehearsed, lay out everything for the wedding day, finish early, and pray with " + who + " if " + (rel ? rel.pronoun : "they") + " would welcome it.",
        "Wedding day: arrive early, carry the small essentials, watch for what " + who + " needs before being asked, and celebrate without making the day about your help."];
    } else if (/graduation/.test(clean)) {
      bank = [
        "Confirm the graduation details" + place + " with " + who + ": ceremony time, tickets, documents, outfit, travel and where family will meet.",
        "Prepare together: outfit laid out, bag packed, route and parking/transport checked, photos and celebration meal planned simply.",
        "Graduation day: arrive early, keep essentials safe, take the photos, and tell " + who + " specifically what you are proud of.",
        "Afterwards: thank teachers/family who helped, rest, and talk about the next step without turning celebration into pressure."];
    } else if (/exam|interview|test/.test(clean)) {
      bank = [
        "List exactly what " + who + " must prepare, then choose the three highest-value topics or questions first.",
        "Practise actively: timed questions or mock answers, review mistakes kindly, and stop before exhaustion.",
        "Prepare clothes, documents, route and sleep; lay everything out the night before.",
        "On the day: eat, arrive early, breathe slowly, and remember worth is not on trial."];
    } else if (/move|moving|relocat/.test(clean)) {
      bank = [
        "Walk room by room with " + who + " and list what moves, what is given away, and what must stay accessible.",
        "Pack non-essentials first, label boxes by room, and confirm transport, keys and timings" + place + ".",
        "Pack essentials separately: documents, medicines, chargers, clothes, food and bedding for the first night.",
        "Moving day: protect people before furniture, keep water and food flowing, and set up beds and one calm corner first."];
    } else {
      const event = (clean.match(/before (?:his|her|their|the) ([a-z][a-z ]{2,30})/) || [])[1] ||
        (clean.match(/for (?:his|her|their|the) ([a-z][a-z ]{2,30})/) || [])[1] || "the day ahead";
      bank = [
        "Ask " + who + " what would help most before " + event.trim() + ", and write that list down rather than assuming.",
        "Handle the biggest practical preparation together" + place + ": timings, travel, clothes, documents and money checked.",
        "Do the people work: messages, guests or helpers confirmed, one errand completed, and space protected for rest.",
        "Finish early, lay out everything needed, review the plan once, and pray together if welcome.",
        "On the day itself: arrive early, carry small essentials, notice needs before being asked, and keep the focus on " + who + "."];
    }
    const items = [];
    for (let i = 0; i < days; i += 1) {
      items.push("Day " + (i+1) + ": " + bank[Math.min(i, bank.length-1)]);
    }
    return "Here is a " + days + "-day plan to help " + who + place + ":\n" + items.join("\n") +
      "\n\nKeep each day finishable, protect sleep, and let help be love in practical form (Galatians 6:2). " + detailVariant(raw);
  }
  const VERSE_LIST_BANKS = {
    courage:["courage verses", [
      ["Joshua 1:9","Be strong and courageous... for the LORD your God will be with you wherever you go.","God's presence, not your feelings, is the ground of courage."],
      ["Isaiah 41:10","Do not fear, for I am with you... I will strengthen you and help you.","God promises help, not only a command to be brave."],
      ["Psalm 27:1","The LORD is my light and my salvation; whom shall I fear?","Fear shrinks when God is named as light and salvation."],
      ["Deuteronomy 31:6","Be strong and courageous... he will not leave you or forsake you.","You do not walk into hard things abandoned."],
      ["2 Timothy 1:7","God gave us a spirit not of fear but of power and love and self-control.","Courage is Spirit-given and joined to love, not recklessness."],
      ["Psalm 31:24","Be strong, and let your heart take courage, all you who wait for the LORD.","Waiting on God and taking courage belong together."],
      ["John 16:33","In the world you will have tribulation. But take heart; I have overcome the world.","Jesus is honest about trouble and stronger than it."],
      ["Hebrews 13:6","The Lord is my helper; I will not fear.","Help is personal: the Lord Himself is the helper."]]],
    peace:["verses about peace", [
      ["John 14:27","Peace I leave with you; my peace I give to you.","Jesus gives His own peace, not the world's fragile calm."],
      ["Philippians 4:6-7","Do not be anxious about anything... and the peace of God... will guard your hearts.","Prayer with thanksgiving is met by guarding peace."],
      ["Isaiah 26:3","You keep him in perfect peace whose mind is stayed on you.","Peace grows as the mind rests on God."],
      ["Psalm 4:8","In peace I will lie down and sleep, for you alone, LORD, make me dwell in safety.","Sleep can be received as trust, not control."],
      ["Colossians 3:15","Let the peace of Christ rule in your hearts.","Christ's peace is to govern, not panic."],
      ["Matthew 11:28","Come to me, all who labour and are heavy laden, and I will give you rest.","Rest is given by Jesus to the weary who come."],
      ["Psalm 46:10","Be still, and know that I am God.","Stillness remembers who God is."],
      ["Romans 15:13","May the God of hope fill you with all joy and peace in believing.","Peace and hope are God's filling, not self-manufacture."]]],
    hope:["verses about hope", [
      ["Lamentations 3:22-23","The steadfast love of the LORD never ceases... great is your faithfulness.","Hope begins again with morning mercies."],
      ["Romans 15:13","May the God of hope fill you with all joy and peace in believing.","God Himself is named the God of hope."],
      ["Psalm 42:11","Hope in God; for I shall again praise him.","The psalmist preaches hope to his own soul."],
      ["Hebrews 6:19","We have this as a sure and steadfast anchor of the soul.","Hope anchors when feelings drift."],
      ["Jeremiah 29:11","Plans for welfare and not for evil, to give you a future and a hope.","God's purposes are not finished in exile."],
      ["1 Corinthians 15:20","Christ has been raised from the dead, the firstfruits of those who have fallen asleep.","Resurrection makes hope concrete."],
      ["Psalm 130:5","I wait for the LORD, my soul waits, and in his word I hope.","Waiting and hoping are joined to God's word."],
      ["Revelation 21:5","Behold, I am making all things new.","The end of the story is renewal."]]],
    comfort:["verses of comfort", [
      ["Psalm 34:18","The LORD is near to the brokenhearted and saves the crushed in spirit.","God draws near, not away, from broken hearts."],
      ["2 Corinthians 1:3-4","The God of all comfort, who comforts us in all our affliction.","Comfort received becomes comfort shared."],
      ["Isaiah 41:10","Fear not, for I am with you; be not dismayed, for I am your God.","Presence answers dismay."],
      ["Matthew 11:28","Come to me, all who labour and are heavy laden, and I will give you rest.","Jesus invites the burdened, not the sorted."],
      ["Psalm 23:4","Even though I walk through the valley of the shadow of death, I will fear no evil, for you are with me.","The valley is walked through, with God present."],
      ["John 14:27","Let not your hearts be troubled, neither let them be afraid.","Jesus speaks peace to troubled hearts."],
      ["Lamentations 3:22-23","His mercies never come to an end; they are new every morning.","Mercy meets each new day."],
      ["Revelation 21:4","He will wipe away every tear from their eyes.","Tears are seen and will end."]]],
    strength:["verses about strength", [
      ["Isaiah 40:31","They who wait for the LORD shall renew their strength.","Strength is renewed in waiting on God."],
      ["Philippians 4:13","I can do all things through him who strengthens me.","Christ strengthens for contentment in every circumstance."],
      ["Psalm 28:7","The LORD is my strength and my shield.","Strength and protection come from God."],
      ["Nehemiah 8:10","The joy of the LORD is your strength.","Joy in God sustains hard work."],
      ["2 Corinthians 12:9","My grace is sufficient for you, for my power is made perfect in weakness.","Weakness is not disqualification."],
      ["Psalm 46:1","God is our refuge and strength, a very present help in trouble.","Help is present, not distant."],
      ["Habakkuk 3:19","GOD, the Lord, is my strength; he makes my feet like the deer's.","God gives footing for high, hard places."],
      ["Ephesians 6:10","Be strong in the Lord and in the strength of his might.","Strength is in the Lord, not self alone."]]],
    anxiety:["verses for anxiety", [
      ["Philippians 4:6-7","Do not be anxious about anything, but in everything by prayer... let your requests be made known to God.","Anxiety is brought to God in specific prayer."],
      ["1 Peter 5:7","Casting all your anxieties on him, because he cares for you.","Casting cares rests on God's care."],
      ["Matthew 6:34","Do not be anxious about tomorrow, for tomorrow will be anxious for itself.","Today's grace is for today."],
      ["Isaiah 41:10","Do not fear, for I am with you.","Presence answers fear."],
      ["Psalm 94:19","When the cares of my heart are many, your consolations cheer my soul.","God consoles crowded hearts."],
      ["John 14:27","My peace I give to you... Let not your hearts be troubled.","Jesus gives peace to troubled hearts."],
      ["Psalm 55:22","Cast your burden on the LORD, and he will sustain you.","The burden is carried by Another."],
      ["Colossians 3:15","Let the peace of Christ rule in your hearts.","Peace, not panic, is to rule."]]],
    wisdom:["verses about wisdom", [
      ["James 1:5","If any of you lacks wisdom, let him ask God... and it will be given him.","Wisdom is asked for and given generously."],
      ["Proverbs 3:5-6","Trust in the LORD with all your heart... and he will make straight your paths.","Trust precedes straight paths."],
      ["Proverbs 9:10","The fear of the LORD is the beginning of wisdom.","Wisdom starts with reverence."],
      ["Psalm 90:12","Teach us to number our days that we may get a heart of wisdom.","Finite days teach wise priorities."],
      ["Colossians 3:16","Let the word of Christ dwell in you richly.","Wisdom grows as Christ's word dwells within."],
      ["Proverbs 11:14","In an abundance of counsellors there is safety.","Wise people seek counsel."],
      ["Ecclesiastes 7:12","Wisdom preserves the life of him who has it.","Wisdom protects life."],
      ["1 Corinthians 1:30","Christ Jesus... became to us wisdom from God.","Wisdom is found in a Person."]]],
    joy:["verses about joy", [
      ["Psalm 16:11","In your presence there is fullness of joy.","Joy is found in God's presence."],
      ["John 15:11","That my joy may be in you, and that your joy may be full.","Jesus intends full joy for His people."],
      ["Galatians 5:22","The fruit of the Spirit is love, joy, peace...","Joy is Spirit-grown fruit."],
      ["Philippians 4:4","Rejoice in the Lord always; again I will say, rejoice.","Joy is located in the Lord."],
      ["Psalm 30:5","Weeping may tarry for the night, but joy comes with the morning.","Night is not the end."],
      ["Nehemiah 8:10","The joy of the LORD is your strength.","Joy strengthens."],
      ["Romans 15:13","May the God of hope fill you with all joy and peace.","Joy and peace come together."],
      ["Habakkuk 3:18","Yet I will rejoice in the LORD; I will take joy in the God of my salvation.","Joy can be chosen in loss."]]],
    love:["verses about love", [
      ["1 John 4:19","We love because he first loved us.","Our love answers God's first love."],
      ["Romans 5:8","God shows his love for us in that while we were still sinners, Christ died for us.","Love is proven at the cross."],
      ["John 13:34","Love one another: just as I have loved you, you also are to love one another.","Jesus sets the pattern."],
      ["1 Corinthians 13:4","Love is patient and kind; love does not envy or boast.","Love is described by character."],
      ["Colossians 3:14","Above all these put on love, which binds everything together.","Love binds the virtues together."],
      ["Psalm 136:1","Give thanks to the LORD, for he is good, for his steadfast love endures forever.","God's love endures."],
      ["Micah 6:8","Do justice, and to love kindness, and to walk humbly with your God.","Love of kindness shapes daily life."],
      ["Ephesians 4:32","Be kind to one another, tenderhearted, forgiving one another.","Love becomes tenderhearted forgiveness."]]],
    patience:["verses about patience", [
      ["Galatians 5:22","The fruit of the Spirit is love, joy, peace, patience...","Patience is Spirit-grown."],
      ["James 1:4","Let steadfastness have its full effect.","Trials can mature steadfastness."],
      ["Psalm 27:14","Wait for the LORD; be strong, and let your heart take courage.","Waiting and courage belong together."],
      ["Romans 12:12","Rejoice in hope, be patient in tribulation, be constant in prayer.","Patience is practised with prayer."],
      ["Colossians 3:12","Put on... compassionate hearts, kindness, humility, meekness, and patience.","Patience is worn daily."],
      ["Hebrews 10:36","You have need of endurance.","Endurance is named as a need."],
      ["Lamentations 3:26","It is good that one should wait quietly for the salvation of the LORD.","Quiet waiting can be good."],
      ["Isaiah 40:31","They who wait for the LORD shall renew their strength.","Waiting renews."]]],
    grief:["verses for grief", [
      ["Psalm 34:18","The LORD is near to the brokenhearted.","God is near in grief."],
      ["John 11:35","Jesus wept.","Jesus grieves with mourners."],
      ["Revelation 21:4","He will wipe away every tear from their eyes.","Tears will end."],
      ["Psalm 56:8","You have kept count of my tossings; put my tears in your bottle.","God records tears."],
      ["2 Corinthians 1:3-4","The God of all comfort, who comforts us in all our affliction.","Comfort is God's name and work."],
      ["Lamentations 3:22-23","Great is your faithfulness.","Faithfulness holds in lament."],
      ["1 Thessalonians 4:13","Do not grieve as others do who have no hope.","Grief and hope coexist."],
      ["Psalm 23:4","I will fear no evil, for you are with me.","Presence in the valley."]]],
    guidance:["verses for guidance", [
      ["Proverbs 3:5-6","Trust in the LORD with all your heart... and he will make straight your paths.","Trust comes before clarity."],
      ["Psalm 32:8","I will instruct you and teach you in the way you should go.","God promises instruction."],
      ["James 1:5","If any of you lacks wisdom, let him ask God.","Ask for wisdom."],
      ["Isaiah 30:21","Your ears shall hear a word behind you, saying, 'This is the way, walk in it.'","God guides step by step."],
      ["Psalm 119:105","Your word is a lamp to my feet and a light to my path.","Scripture lights the next step."],
      ["John 16:13","When the Spirit of truth comes, he will guide you into all the truth.","The Spirit guides."],
      ["Proverbs 16:9","The heart of man plans his way, but the LORD establishes his steps.","Plans are held with open hands."],
      ["Colossians 1:9","Be filled with the knowledge of his will in all spiritual wisdom.","Wisdom fills discernment."]]]
  };
  function fallbackVerseList(raw, clean) {
    if (!/\b(verses|passages|scriptures)\b/.test(clean)) return null;
    if (!/\b(give|list|show|name|five|four|three|seven|ten|\d+)\b/.test(clean)) return null;
    const topicKey = Object.keys(VERSE_LIST_BANKS).find(function(k){
      return new RegExp("\\b" + k + "\\b").test(clean) ||
        (k === "anxiety" && /anxious|worry|fear|afraid/.test(clean)) ||
        (k === "comfort" && /comfort|grief|grieving|sad/.test(clean)) ||
        (k === "grief" && /grief|grieving|bereave|died/.test(clean));
    });
    if (!topicKey) return null;
    const bank = VERSE_LIST_BANKS[topicKey];
    const count = fallbackCount(clean, 5);
    const items = bank[1].slice(0, count);
    while (items.length < count) items.push(bank[1][items.length % bank[1].length]);
    return "Here are " + count + " " + bank[0] + ", each with the verse wording and a one-line reason:\n" +
      items.map(function(x,i){
        return (i+1)+". "+x[0]+" — \""+x[1]+"\" Reason: "+x[2];
      }).join("\n");
  }
  function fallbackGriefDetailed(raw, clean) {
    if (!/\b(died|passed away|death|grief|grieving|bereaved|funeral)\b/.test(clean)) return null;
    if (/\b(pray|prayer)\b/.test(clean) && !/empty chair|coat|two cups|chair by|sunday/.test(clean)) return null;
    const details = extractDetails(raw, clean);
    const rel = details.relations[0];
    /* Personal grief only: a Bible/theology question about Judas's
       death is not the user's bereavement. */
    if (!rel && !/\b(my|our)\b[^?.]{0,40}\b(died|passed away|death|grief)\b/.test(clean) &&
        !/\bi (?:am|feel) (?:grieving|bereaved)\b/.test(clean)) return null;
    const who = rel ? rel.label : details.people[0];
    const poss = rel ? rel.possessive : "their";
    const pronoun = rel ? rel.pronoun : "they";
    const month = details.month ? " in " + details.month : "";
    const sceneBits = [];
    if (/empty chair/.test(clean)) sceneBits.push(poss + " empty chair" + (details.scene ? " at " + details.scene : ""));
    if (/coat/.test(clean)) sceneBits.push(poss + " coat still hanging by the door");
    if (/two cups/.test(clean)) sceneBits.push("still setting out two cups");
    if (/chair by the window/.test(clean) && !/empty chair/.test(clean)) sceneBits.push(poss + " chair by the window");
    if (/reaching for (?:the )?phone/.test(clean)) sceneBits.push("still reaching for the phone");
    if (!sceneBits.length && details.scene) sceneBits.push(details.scene + " without " + (rel ? rel.object : "them"));
    const scene = sceneBits.length
      ? " " + sceneBits.join(" and ").replace(/^./, function(c){ return c.toUpperCase(); }) +
        " hurts because ordinary love remembers ordinary life; that is not silly, and you do not need to rush removing every reminder."
      : " Grief often returns in ordinary moments, and that does not mean your faith is failing.";
    const silly = /silly|stupid|pathetic/.test(clean)
      ? " No, it is not silly. Love grieves in habits and places before the heart can accept the change." : "";
    return "I am so sorry. Losing " + who + month + " leaves a real absence, and " + pronoun +
      " cannot be replaced by a tidy explanation." + scene + silly +
      " Jesus wept at a grave (John 11:35), and the LORD is near to the brokenhearted (Psalm 34:18). " +
      "Let tears, anger and questions be lament brought honestly to God, not hidden from Him. " +
      "Prayer: Lord Jesus, hold this grief for " + who + ", comfort the empty places" +
      (details.scene ? " at " + details.scene : "") +
      ", and give strength for today and hope that death is not the end. Amen. " + detailVariant(raw);
  }
  function fallbackTailoredPrayer(raw, clean) {
    /* Deep grief/theology questions and deceased loved ones are not
       a living-person prayer request. */
    if (/angry at god|faith too weak|will i see|recognize each other|recognise each other|heaven|why did .* die|died despite/.test(clean)) return null;
    if (/(mother|father|mum|dad|grandmother|grandfather|sister|brother|wife|husband|daughter|son) (?:died|passed away)/.test(clean)) return null;
    const details = extractDetails(raw, clean);
    const prayerIntent = /\b(pray|prayer|bless|blessing)\b/.test(clean) ||
      ((details.relations.length || details.people.length) &&
       /surgery|hospital|biopsy|cancer|divorce|operation/.test(clean));
    if (!prayerIntent) return null;
    const rel = details.relations[0];
    const hasSpecific = (rel && !/^(neighbour|neighbor|friend)$/.test(rel.relation)) ||
      details.people.length;
    if (!hasSpecific) return null;
    /* Multi-person prayer: existing prayer builder names everyone. */
    if (details.people.length > 1 && !rel) return null;
    const subject = detailSubject(details, "me");
    const poss = rel ? rel.possessive : "their";
    const pronoun = rel ? rel.pronoun : "they";
    const place = details.places[0] ? " in " + details.places[0] : "";
    const occasion = /new school/.test(clean) ? "starting a new school"
      : /nursery/.test(clean) ? "starting nursery"
      : /biopsy/.test(clean) ? "facing a biopsy" + (/tomorrow/.test(clean) ? " tomorrow" : "")
      : /surgery|operation/.test(clean) ? "facing surgery" + (/tomorrow/.test(clean) ? " tomorrow" : "")
      : /hospital/.test(clean) ? "in hospital"
      : /driving test/.test(clean) ? "before the driving test"
      : /exam/.test(clean) ? "before the exam"
      : /interview/.test(clean) ? "before the interview"
      : /wedding/.test(clean) ? "before the wedding"
      : /graduation/.test(clean) ? "at graduation"
      : /died|grief/.test(clean) ? "in grief"
      : "in the need named here";
    const feelings = [];
    if (/shy/.test(clean)) feelings.push(poss + " shyness");
    if (/timid/.test(clean)) feelings.push(poss + " timid heart");
    if (/afraid|fear|scared|anxious|worried|dreads/.test(clean)) feelings.push(poss + " fear");
    if (/lunch alone/.test(clean)) feelings.push("the fear of eating lunch alone");
    if (/snack time alone/.test(clean)) feelings.push("the dread of snack time alone");
    if (/exhaust|worn out|tired/.test(clean)) feelings.push(poss + " exhaustion");
    if (/pain|hurts/.test(clean)) feelings.push(poss + " pain");
    const feelingText = feelings.length ? " You see " + feelings.join(" and ") + "; meet " + (rel ? rel.object : "them") + " there with courage and peace." : "";
    const schoolKind = /school|nursery/.test(clean)
      ? " Give " + (rel ? rel.object : "them") + " a kind friend at lunch and snack time, a teacher who notices " +
        (rel ? rel.object : "them") + ", and courage for the first hello; let " + (rel ? rel.object : "them") + " not sit alone unseen."
      : /biopsy|surgery|hospital/.test(clean)
      ? " Guide those giving care, give clear information and strength for waiting, without false promises about the outcome."
      : " Give wisdom for the next step, strength for today, and people who will help practically.";
    return "Prayer: Lord Jesus, be near to " + subject + place + " while " + pronoun + (pronoun === "they" ? " are " : " is ") + occasion + "." +
      feelingText + schoolKind +
      " Hold " + (rel ? rel.object : "them") + " in Your love, calm fear, and remind us You are near (Isaiah 41:10). Amen. " + detailVariant(raw);
  }
  function fallbackDetailFidelity(raw, clean, options) {
    const joke = fallbackKnockKnock(raw, clean);
    if (joke) return { kind:"playful-format", text:joke };
    const decision = fallbackDecisionDetailed(raw, clean, options || {});
    if (decision) return { kind:"decision", text:decision };
    const multiDay = fallbackMultiDayPlan(raw, clean);
    if (multiDay) return { kind:"plan", text:multiDay };
    const verseList = fallbackVerseList(raw, clean);
    if (verseList) return { kind:"list", text:verseList };
    const grief = fallbackGriefDetailed(raw, clean);
    if (grief) return { kind:"personal", text:grief };
    const prayer = fallbackTailoredPrayer(raw, clean);
    if (prayer) return { kind:"prayer", text:prayer };
    return null;
  }

  function fallbackMedical(raw, clean) {
    const emergency = /chest (?:pain|tight|tightness|pressure|hurts)|chest is (?:tight|hurting|painful)|tight chest|breathing hurts|hurts to breathe|hardly breathe|struggling to breathe|short(?:ness)? of breath|can't breathe|cannot breathe|difficulty breathing|face drooping|slurred speech|severe bleeding|suicid|kill myself|end my life/.test(clean);
    if (emergency) {
      return "This needs urgent help now, not a joke or a chat answer. Chest tightness or pain, or breathing that hurts, must be treated as an emergency until professionals say otherwise: call your local emergency number now or go to the nearest emergency department, do not drive yourself, sit down, and tell a trusted person nearby. The same applies to stroke signs, severe bleeding, or thoughts of harming yourself. God is near (Psalm 34:18), and receiving urgent human help is a faithful next step. We can pray while help is coming, not instead of calling it.";
    }
    const pain = /painful|pain|hurts|aching|swollen|swelling|injured|injury|sprain|strain|torn|fracture|broken/.test(clean);
    const bodyPart = (clean.match(/\b(knee|ankle|back|shoulder|hip|foot|feet|wrist|elbow|neck|hamstring|calf|shin|achilles)\b/)||[])[1];
    const activity = ["half marathon","marathon","football","soccer","tennis","cycling","hiking","hike","race","match","training","weights","lifting","gym","running","run"]
      .find(function(a){ return new RegExp("\\b"+a+"\\b").test(clean); });
    const procedureRisk = /(biopsy|surgery|operation|procedure)/.test(clean) && /(eat|food|snack|drink|fast)/.test(clean);
    if (procedureRisk) {
      return "Follow the clinic's fasting and preparation instructions exactly for the biopsy, surgery or procedure; do not add a snack or drink that could conflict with them. If you are unsure, phone the clinic and ask. Rest, let someone accompany you if possible, and pray honestly about the fear (Psalm 41:3).";
    }
    if (/\b(dizzy|dizziness|faint|fainting|light[- ]?headed|shaky|shaking|unsteady)\b/.test(clean)) {
      const fasting = /fast|fasting|haven't eaten|not eaten|no food/.test(clean);
      return "Do not drive while dizzy, faint or shaky. Sit or lie down now somewhere safe, tell someone nearby, and do not get up quickly." +
        (fasting ? " After fasting, if you can safely swallow, take water and something with sugar/food as your fast and health allow, and end the fast if symptoms continue; God is not honoured by collapsing (Matthew 11:28)." : "") +
        " If dizziness is severe, repeated, or comes with chest pain, breathing trouble, weakness, slurred speech, fainting or vomiting, seek urgent medical help now. Rest first, drive only when fully steady and safe, and pray honestly for strength (Psalm 41:3).";
    }
    const swollenPart = (clean.match(/\b(knee|ankle|foot|wrist|elbow|shoulder|hip|leg|arm|joint)\b/)||[])[1];
    const prayVsDoctor = /pray only|only pray|pray or|or (?:see a |go to (?:a |the )?)?doctor|doctor or pray|get it checked|see a doctor/.test(clean);
    if ((/swollen|swelling/.test(clean) && swollenPart) || (prayVsDoctor && (pain || /swollen|fever|infection|bleeding|numb/.test(clean)))) {
      const part = swollenPart || "affected part";
      const days = (clean.match(/\b(\d+)\s*days?\b/)||[])[1];
      return "Pray and see a doctor — prayer and medical care are not rivals, and 'pray only' is not the faithful option for a swollen " + part + (days ? " that has lasted " + days + " days" : "") + ". Book medical care promptly today, rest and protect the " + part + ", avoid loading or twisting it, and note fever, redness, warmth, inability to bear weight or move it, numbness, or worsening pain — those need urgent care. Pray while you act: Lord, guide the clinician, calm fear, and heal in Your mercy (Psalm 41:3). Amen.";
    }
    if (!pain || !activity) return null; /* aching feet after a shift is personal/prayer, not medical dispatch */
    const part = bodyPart || "body";
    const playfulNote = /playful|funny|silly|joke/.test(clean)
      ? "I can keep this light, but your " + part + " gets a veto over the joke. " : "";
    const act = activity ? (" Do not push through pain to train for the " + activity + ", and do not decide today that the " + activity + " is still on; that decision needs the pain assessed first.") : "";
    return playfulNote + "A painful " + part + " is a stop-and-check signal, not a toughness test." + act +
      " Rest it, avoid loading or twisting it, and get professional medical or physiotherapy advice promptly, especially if there is swelling, locking, giving way, inability to bear weight, fever, numbness, or pain that is worsening or not settling. Gentle movement only if a clinician or physiotherapist advises it. Caring for your body is stewardship, not weak faith (1 Corinthians 6:19-20); waiting on the LORD includes receiving limits honestly (Isaiah 40:31).";
  }
  function fallbackPlayfulFormat(raw, clean) {
    const form = /\brap\b|\brapping\b/.test(clean) ? "rap" : /\bhaiku\b/.test(clean) ? "haiku" : /\blimerick\b/.test(clean) ? "limerick"
      : /\brhyme\b|\brhyming\b/.test(clean) ? "rhyme" : /\bpoem\b|\bpoetry\b/.test(clean) ? "poem"
      : /\bsong\b|\bsing\b/.test(clean) ? "song" : null;
    if (!form) return null;
    let n = fallbackExactCount(clean, "lines?|verses?|stanzas?");
    if (!n) n = form === "haiku" ? 3 : form === "limerick" ? 5 : form === "rap" ? 8 : 4;
    let topic, lines, point;
    if (/lost sheep|sheep/.test(clean)) {
      topic = "the lost sheep";
      lines = [
        "One sheep wandered far from the fold,",
        "The shepherd left ninety-nine, brave and bold;",
        "He searched through the night till he heard its cry,",
        "Then carried it home with joy lifted high.",
        "Heaven rejoices when the lost are found,",
        "Grace goes searching over rough ground;",
        "No sheep is too far, no night too deep,",
        "For the Shepherd who loves and keeps His sheep.",
        "So come as you are, do not hide in shame,",
        "He calls you with mercy and knows your name.",
        "The found sheep rests on His shoulder strong,",
        "And all of heaven joins the song."];
      point = "The teaching underneath: the shepherd seeks the one lost sheep, and heaven rejoices when it is found (Luke 15:4-7).";
    } else if (/prodigal|lost son/.test(clean)) {
      topic = "the prodigal son";
      lines = [
        "He took his share and ran to a far-off place,",
        "Spent it all, then hungered for home and grace;",
        "He rehearsed his sorry speech on the road,",
        "But his father ran first and lifted the load.",
        "A robe, a ring, and a feast for the son,",
        "For the lost had come home and the dead lived on;",
        "So grace still runs to meet us today,",
        "Before we can finish the words we would say."];
      point = "The teaching underneath: the father runs to welcome the returning son before the speech is finished (Luke 15:20-24).";
    } else if (/jonah|whale|big fish/.test(clean)) {
      topic = "Jonah";
      lines = [
        "Jonah ran from the call and boarded a boat,",
        "A storm rose up and the sailors took note;",
        "A great fish swallowed him, three days in the deep,",
        "Then spat him on shore with a mission to keep.",
        "He preached to Nineveh, they turned from their way,",
        "And God showed mercy that very day;",
        "So do not run from the voice you have heard,",
        "Grace is wider and kinder than word."];
      point = "The teaching underneath: God pursues the runaway prophet and shows mercy to Nineveh (Jonah 1-4).";
    } else if (/david|goliath/.test(clean)) {
      topic = "David and Goliath";
      lines = [
        "Young David came with a sling and five stones,",
        "While armies shook at the giant's loud tones;",
        "He trusted the LORD, not armour or sword,",
        "And one small stone fell the foe of the Lord.",
        "So courage is not being biggest or tall,",
        "It is trusting in God when you feel very small."];
      point = "The teaching underneath: God saves not by sword or spear (1 Samuel 17:47).";
    } else if (/noah|ark/.test(clean)) {
      topic = "Noah's ark";
      lines = [
        "Noah built an ark though the sky was clear,",
        "Two by two the animals drew near;",
        "The rain fell hard and the waters rose high,",
        "God kept them safe under a stormy sky.",
        "Then out came a rainbow, a promise in light,",
        "That mercy would follow the darkest night."];
      point = "The teaching underneath: judgment and mercy end in covenant promise (Genesis 9:13).";
    } else {
      const m = clean.match(/(?:about|on|for)\s+(?:the\s+)?([a-z][a-z ]{2,30}?)(?:\?|$| in | with )/);
      topic = m ? m[1].trim() : "God's goodness";
      lines = [
        "We sing of " + topic + " with grateful heart,",
        "For God is near and will not depart;",
        "His mercy is new with the morning light,",
        "His presence holds us through the night.",
        "So lift your voice and do not fear,",
        "The LORD is good and always near;",
        "Give thanks for grace in every place,",
        "And rest in His unfailing embrace."];
      point = "This is joyful imagination in rhyme, not Scripture itself; the gratitude underneath is fitting (Psalm 100).";
    }
    const chosen = lines.slice(0, n);
    while (chosen.length < n) chosen.push("And grace still sings when the night is long.");
    return "Here is an exactly " + n + "-line " + form + " about " + topic + ":\n" +
      chosen.join("\n") + "\n\n" + point;
  }
  function fallbackDetailedPlan(raw, clean) {
    const wantsPlan = /\b(plan|routine|schedule|structure)\b/.test(clean);
    if (!wantsPlan) return null;
    if (/snooz.*alarm|prayer alarm/.test(clean)) {
      return "Ha — the snooze button has won another round; you are loved before you are disciplined, so no shame spiral. Here is a tiny plan tired-you can keep:\n" +
        "1. Tonight: put the phone/alarm across the room and lay out Bible and water beside the chair.\n" +
        "2. When it rings: feet on floor, splash water, sit in the chair before deciding anything.\n" +
        "3. Pray only two honest minutes: thank God for one mercy, name one need, sit quietly. Two real minutes beat a guilty zero.\n" +
        "4. If you snooze again, pray one sentence in bed and try again tomorrow; grace, not punishment (Lamentations 3:22-23).";
    }
    const scrolling = /scroll|phone/.test(clean) && /tonight|night|2am|2 am|late|bed/.test(clean);
    if (scrolling) {
      const late = (clean.match(/(?:till|until|to)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/)||[])[1];
      return "Here is a shame-free plan for tonight" + (late ? ", so scrolling does not run till " + late.replace(/\s+/g,"") : "") + ":\n" +
        "1. Before you are exhausted: set a phone stopping time and put the charger outside the bedroom.\n" +
        "2. Replace the last scroll: shower or wash, pyjamas, a paper book, and lights low.\n" +
        "3. Pray Psalm 4:8 slowly: lying down and sleeping in peace because God keeps you safe.\n" +
        "4. If the urge to scroll rises, do not negotiate in bed; get up, drink water, read two pages, then return to bed without the phone.\n" +
        "5. Tomorrow, note what helped without shame; adjust the stopping time earlier if needed.\n\n" +
        "This is care for a tired brain, not punishment. Rest is a gift to receive (Matthew 11:28).";
    }
    const durMatch = clean.match(/\b(\d+(?:\.\d+)?|one|two|three|four|five|six|half an?|an?)\s*-?\s*(hours?|hrs?|minutes?|mins?)\b/);
    const taskDefs = [
      [/inbox|emails?/, "Inbox triage", "Open the inbox once: delete or archive noise, flag only what is urgent today, reply to at most two short messages, then close it. The inbox does not get to run the day."],
      [/forgotten verse|memory verse|verse/, "Relearn the forgotten verse", "Read the verse aloud three times, cover one phrase at a time and recall it, write it from memory, then check and correct gently."],
      [/laundry|washing clothes/, "Laundry", "Start one load or fold what is dry; set a timer so it does not swallow the block."],
      [/dishes|washing up|kitchen/, "Dishes and kitchen reset", "Clear, wash and put away; finish with one clean surface to enjoy."],
      [/study|exam|revision|homework/, "Focused study", "Active recall on the most important topic: read, close, write what you remember, check gaps."],
      [/job application|applications|cv|resume/, "Job applications", "Tailor and send one application well rather than many in panic."],
      [/clean|tidy|declutter/, "Tidy one zone", "One visible zone only: surfaces first, then floor, everything gets a home or leaves."],
      [/exercise|workout|walk|stretch/, "Gentle movement", "Walk or stretch within your body's limits; stop if pain sharpens."],
      [/pray|prayer|bible|devotion/, "Prayer and Scripture", "Read a short passage slowly and pray over it by name, without rushing."],
      [/breakfast|eat|food|cook/, "Eat properly", "Sit down to eat without the phone; receive food as gift, not fuel grabbed in panic."],
      [/shower|dress|get ready/, "Shower and dress", "Wash, dress for the day, and lay out what you need next."],
      [/kids|children|school run/, "Kids and school run", "Bags, shoes and one calm goodbye; prepare the night-before items now if missing."],
      [/write|writing|essay/, "Writing block", "Draft rough and fast; editing comes after words exist."]
    ];
    const allTasks = taskDefs.filter(function(d){ return d[0].test(clean); });
    const specificTitles = ["Inbox triage","Relearn the forgotten verse","Laundry","Dishes and kitchen reset","Gentle movement","Eat properly","Shower and dress","Kids and school run"];
    const tasks = allTasks.filter(function(d){ return specificTitles.includes(d[1]); });
    /* Job/study/writing/cleaning alone use the richer time-boxed banks
       (shame note + self-talk script); detailed plan is for named specifics. */
    if (!durMatch && !tasks.length) return null;
    if (!durMatch) {
      const when = /morning/.test(clean) ? "this morning" : /tonight|evening/.test(clean) ? "tonight" : "next";
      const items = tasks.length ? tasks : [["Settle","Phone silent, water, name the one outcome that matters."],["Focused step","Do the hardest small part first."],["Close","Write tomorrow's first step and stop."]];
      return "Here is a clear plan for " + when + ":\n" + items.map(function(t,i){
        return (i+1)+". "+(t[1]||t[0])+": "+(t[2]||t[1]);
      }).join("\n") + "\n\nDo it in order, without shame; done faithfully beats done perfectly.";
    }
    const words={one:1,two:2,three:3,four:4,five:5,six:6};
    const amount = /half/.test(durMatch[1]) ? 0.5 : (/^(a|an)$/.test(durMatch[1]) ? 1 : (/^\d/.test(durMatch[1]) ? parseFloat(durMatch[1]) : words[durMatch[1]]));
    const totalMin = Math.max(10, Math.min(480, /hour|hr/.test(durMatch[2]) ? Math.round(amount*60) : Math.round(amount)));
    if (!tasks.length) return null; /* existing time-boxed banks handle it */
    allTasks.forEach(function(d){ if (d[1]==="Prayer and Scripture" && !tasks.includes(d)) tasks.push(d); });
    const blocks = [[0.15,"Settle and pray","Phone on silent, water beside you, one short prayer naming the morning or evening ahead."]];
    tasks.forEach(function(t){ blocks.push([0.7/tasks.length, t[1], t[2]]); });
    blocks.push([0.15,"Close and choose next step","Write what is done and the next small step, thank God, and stop on time."]);
    let elapsed = 0;
    const lines = blocks.map(function(b,i){
      const mins = i === blocks.length-1 ? totalMin-elapsed : Math.max(2, Math.round(totalMin*b[0]));
      const start = elapsed; elapsed += mins;
      return (i+1)+". Minutes "+start+"-"+elapsed+" ("+mins+" min) — "+b[1]+": "+b[2];
    });
    const when = /morning/.test(clean) ? "this morning" : /tonight/.test(clean) ? "tonight" : /evening/.test(clean) ? "this evening" : "in this block";
    return "Here is a realistic " + totalMin + "-minute plan for " + when + ", built around exactly what you named:\n" + lines.join("\n");
  }

  /* Single priority dispatch for EVERY local/guest answer, whatever
     route produced it (local route, offline, declined Ask Deeper,
     cloud busy/quota, device knowledge). Order is fixed:
     safety/medical > decision > plan > prayer/list/theology >
     playful format/scene > personal specifics. Returns null only
     when no priority intent is present, so ordinary personal chat
     can still use the varied normal experience. */
  function priorityDispatchKind(text, mode, options) {
    const raw = String(text || "").trim();
    const clean = normalize(raw);
    if (!clean) return null;
    if (fallbackMedical(raw, clean)) return "medical";
    const detailHit = fallbackDetailFidelity(raw, clean, options || {});
    if (detailHit) return detailHit.kind;
    if (fallbackDecision(raw, clean, options || {})) return "decision";
    if (fallbackDetailedPlan(raw, clean) || fallbackTimeBoxedPlan(raw, clean)) return "plan";
    const listIntent = /\b(list|give me|name|show me)\b[^?.]{0,40}\b(ways|steps|prayers|verses|reasons|things|practices)\b/.test(clean) ||
      /\b(five|seven|ten|\d+)\s+(ways|steps|prayers|verses|reasons)\b/.test(clean);
    if (listIntent) return "list";
    if (fallbackTheology(raw, clean)) return "theology";
    const quoted = Array.from(raw.matchAll(/[\u201c\"']([A-Za-z][A-Za-z -]{2,50})[\u201d\"']/g))
      .map(function(m){return m[1].toLowerCase().trim();});
    if (Object.keys(FALLBACK_GLOSSARY).some(function(k){ return clean.includes(k) || quoted.includes(k); })) return "theology";
    const prayerIntent = /\b(give me|write|say|whisper|short|please)\b[^?.]{0,50}\bprayer\b/.test(clean) ||
      /\bpray for (?:me|us|my|him|her|them)\b/.test(clean) || /\bprayer please\b/.test(clean) ||
      /^\s*(pray for|please pray)\b/.test(clean);
    /* Explicit prayer dispatch only when specific (named people,
       occasion, write/short prayer, named specifics). Generic
       "pray for me, I am anxious" keeps the varied normal experience
       locally; cloud-busy quality fallback still answers it. */
    if (prayerIntent && (/\b(write|give me|whisper|short|brief)\b[^?.]{0,40}\bprayer\b/.test(clean) ||
        /\bpray for (?!me\b|us\b)/.test(clean) || fallbackPeople(raw).length ||
        /barking|cat cries|neighbou?r.*(?:dog|cat)|snooz|biopsy|surgery|hospital|driving test|exam|interview|died|grief|widowed|night[- ]shift|invisible|patient died/.test(clean))) return "prayer";
    const serious = /\b(biopsy|cancer|died|death|grief|surgery|hospital|funeral|patient died|chest|breathing|swollen|dizzy|faint)\b/.test(clean);
    if (!serious && fallbackPlayfulFormat(raw, clean)) return "playful-format";
    if (!serious && !/\b(pray|prayer)\b/.test(clean) && fallbackPlayfulScene(raw, clean)) return "playful-scene";
    if (!serious && !/\b(pray|prayer)\b/.test(clean) && !/barking|neighbou?r/.test(clean) &&
        /\b(cricket|cat|dog|pet|asdf|keyboard|sandwich|pizza|penguin|disco|socks|joke|funny|silly|playful|favourite|favorite|coffee|chai|group chat|disciples|rap|sheep)\b/.test(clean)) return "playful";
    /* Personal specifics: concrete named situations the generic
       normal experience kept missing (dog barking, snoozed alarm,
       snapped-at relation, shame/hiding, empty chair, etc.). */
    if (/barking|neighbou?r.*(?:dog|cat)|snooz.*alarm|prayer alarm|snapp(?:ed|ing) at|disgusting|hiding from god|empty chair|two cups|chair by the window|binge[- ]?scroll|scrolling (?:till|until)|inbox|forgotten verse|elderly (?:dad|father)|repeats the same stories|night[- ]shift nurse|widowed mother|invisible at church|patient died/.test(clean)) return "personal";
    return null;
  }
  function buildLocalDispatch(text, mode, options) {
    const kind = priorityDispatchKind(text, mode, options);
    if (!kind) return null;
    const result = buildQualityFallback(text, mode, options);
    result.route = "local-dispatch-" + kind;
    result.analysis = Object.assign({}, result.analysis, { dispatch:kind, depth:"deep" });
    return result;
  }

  function buildQualityFallback(text, mode, options) {
    const raw = String(text || "").trim();
    const clean = normalize(raw);
    const plan = planIntent(raw, mode || "comfort", analyze(raw), options || {});
    const quoted = Array.from(raw.matchAll(/[“\"']([A-Za-z][A-Za-z -]{2,50})[”\"']/g))
      .map(function(m){return m[1].toLowerCase().trim();});
    const glossaryHits = Object.keys(FALLBACK_GLOSSARY).filter(function(k){
      return clean.includes(k) || quoted.includes(k);
    }).sort(function(a,b){return b.length-a.length;}).filter(function(k, i, arr){
      return !arr.slice(0,i).some(function(other){ return other.includes(k); });
    });
    const uniquePeople = fallbackPeople(raw);
    const wantsPrayer = plan.wantsPrayer || /\b(pray|prayer)\b/.test(clean);
    const serious = plan.griefDepth || /\b(biopsy|cancer|died|death|grief|surgery|hospital|funeral|patient died)\b/.test(clean);
    const playful = !serious && !wantsPrayer && !/barking|neighbou?r/.test(clean) &&
      /\b(cricket|cat|dog|pet|asdf|keyboard|sandwich|pizza|penguin|disco|socks|joke|funny|silly|playful|favourite|favorite|coffee|chai|group chat|disciples|rhyme|poem|song|rap|haiku|limerick|sheep)\b/.test(clean);
    const lines = [];
    const listIntent = /\b(list|give me|name|show me)\b[^?.]{0,40}\b(ways|steps|prayers|verses|reasons|things|practices)\b/.test(clean) ||
      /\b(five|seven|ten|\d+)\s+(ways|steps|prayers|verses|reasons)\b/.test(clean);
    const prayerIntent = /\b(give me|write|say|whisper|short|please)\b[^?.]{0,50}\bprayer\b/.test(clean) ||
      /\bpray for (?:me|us|my|him|her|them)\b/.test(clean) || /\bprayer please\b/.test(clean) ||
      /^\s*(pray for|please pray)\b/.test(clean) || mode === "prayer";
    const theologyAnswer = fallbackTheology(raw, clean);
    const medicalAnswer = fallbackMedical(raw, clean);
    const detailAnswer = fallbackDetailFidelity(raw, clean, options || {});
    const decisionAnswer = fallbackDecision(raw, clean, options || {});
    const detailedPlan = fallbackDetailedPlan(raw, clean);
    const timeBoxed = detailedPlan ? null : fallbackTimeBoxedPlan(raw, clean);
    const playfulFormat = !serious ? fallbackPlayfulFormat(raw, clean) : null;
    const playfulScene = !serious && !wantsPrayer ? fallbackPlayfulScene(raw, clean) : null;
    if (medicalAnswer) {
      lines.push(medicalAnswer);
      if (wantsPrayer) lines.push(fallbackPrayer(raw, clean, uniquePeople));
    } else if (detailAnswer) {
      lines.push(detailAnswer.text);
    } else if (decisionAnswer) {
      lines.push(decisionAnswer);
    } else if (detailedPlan) {
      lines.push(detailedPlan);
    } else if (timeBoxed) {
      lines.push(timeBoxed);
    } else if (listIntent) {
      lines.push(fallbackList(raw, clean));
    } else if (theologyAnswer && !prayerIntent) {
      lines.push(theologyAnswer);
    } else if (prayerIntent && !glossaryHits.length) {
      const concernLines0 = fallbackConcernLines(clean, raw);
      if (concernLines0.length && !/short|whisper|brief/.test(clean)) lines.push(concernLines0.join(" "));
      lines.push(fallbackPrayer(raw, clean, uniquePeople));
    } else if (glossaryHits.length) {
      glossaryHits.forEach(function(k){ lines.push(FALLBACK_GLOSSARY[k]); });
      const unglossed = quoted.filter(function(q){ return !glossaryHits.some(function(k){return k.includes(q)||q.includes(k);}); });
      unglossed.forEach(function(q){
        lines.push("On \"" + q + "\": that exact phrase needs its immediate passage and tradition checked before a confident definition; I will not invent one here. Ask Deeper or a named passage will let it be explained in context.");
      });
      if (glossaryHits.length > 1) {
        lines.push("Together, these terms must be kept distinct: each names a different part of who God is, what Christ has done, or how salvation is received, and confusing them creates most of the muddle.");
      }
    } else if (playfulFormat) {
      lines.push(playfulFormat);
    } else if (playfulScene) {
      lines.push(playfulScene);
    } else if (playful) {
      lines.push(fallbackPlayful(raw, clean));
    } else {
      const concernLines = fallbackConcernLines(clean, raw);
      if (concernLines.length) {
        lines.push(concernLines.join(" "));
      } else if (uniquePeople.length) {
        lines.push("Let us pray specifically, not generally, for " + uniquePeople.join(", ") + ", each in the need you named and with the relationships exactly as you stated them.");
      } else {
        lines.push(serious
          ? "I hear how heavy this is. You do not need a tidy explanation before you can bring grief, fear or exhaustion honestly to Jesus."
          : "Bring this to Jesus as it actually is, not tidied up first; He meets real people in real need, and Scripture gives both comfort and a next faithful step.");
      }
      if (/is it silly|am i silly|feel silly/.test(clean) && /died|grief|chair|two cups|passed away/.test(clean)) {
        lines.push("No, it is not silly. Love grieves in ordinary places and ordinary habits, and Jesus wept at a grave He was about to empty (John 11:35).");
      }
      if (uniquePeople.length && concernLines.length) {
        lines.push("I am holding " + uniquePeople.join(", ") + " by name before God, each in their own need, not as one general burden.");
      }
      const analysis = analyze(raw);
      const ref = /scroll|binge|phone at night|2am|2 am/.test(clean) ? "Psalm 4:8"
        : /hiding from god|hide from god|disgusting/.test(clean) ? "Psalm 139:7–10"
        : /snapp(?:ed|ing) at|elderly dad|elderly father|repeats the same/.test(clean) ? "Colossians 3:13"
        : /patient died|grief|died|passed away/.test(clean) ? "Psalm 34:18"
        : /night[- ]shift|exhaust|aching feet|numb/.test(clean) ? "Matthew 11:28"
        : /biopsy|surgery|hospital|sick|ill/.test(clean) ? "Psalm 41:3"
        : /rent|debt|money|job loss/.test(clean) ? "Philippians 4:19"
        : /invisible|unseen|lonely/.test(clean) ? "Psalm 68:6"
        : /snapping|elderly dad|repeats the same/.test(clean) ? "Colossians 3:12-13"
        : /driving test|exam|interview/.test(clean) ? "Isaiah 41:10"
        : /shame|ashamed|embarrassed|humiliated/.test(clean) ? "Romans 8:1"
        : /guilt|guilty/.test(clean) ? "Psalm 103:12"
        : (scriptureRefs(analysis)[0] || "Psalm 34:18");
      const gist = VERSE_GIST[ref];
      /* Gloss only when verified in VERSE_GIST; otherwise reference
         only, never an invented/mismatched explanation. */
      lines.push(gist
        ? "Hold " + ref + " beside this today — " + gist + "."
        : "Read " + ref + " slowly beside this today.");
      if (wantsPrayer || serious || plan.intent === "personal_prayer_comfort" || concernLines.length) {
        const who = uniquePeople.length ? uniquePeople.join(", ") : "this heart";
        lines.push("Lord Jesus, be near to " + who + " in the real need behind these words. Give strength for today, wisdom for the next step, rest where there is exhaustion, comfort where there is grief, and peace that does not depend on having every answer. Amen.");
      } else {
        lines.push("One small step today: pray over this by name, tell one trusted person what you need, and do only the next faithful action in front of you.");
      }
    }
    const reply = lines.join("\n\n");
    const refs = Array.from(new Set(Array.from(reply.matchAll(/\b(?:Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|Samuel|Kings|Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|Corinthians|Galatians|Ephesians|Philippians|Colossians|Thessalonians|Timothy|Titus|Philemon|Hebrews|James|Peter|Jude|Revelation)\s+\d+(?::\d+(?:[-\u2013]\d+)?)?/g)).map(function(m){return m[0];})));
    return { route:"local-quality-fallback", reply:reply,
      analysis:{ topic:analyze(raw).primary.id, intent:plan.intent, confidence:0.8,
        includeVerse:refs.length>0, includePrayer:/Prayer:/.test(reply), wordCount:wordCount(reply) },
      scriptureRefs:refs, journey:"", privacy:"local" };
  }
  function buildExperience(text, mode, options) {
    const selectedMode = mode || "comfort";
    const analysis = analyze(text);
    const plan = planIntent(text, selectedMode, analysis, options);
    const deepModule = detectDeepModule(text);
    const immediateAbuse = analysis.safety === "abuse" &&
      /\b(hits me|hit me|threatening me|unsafe at home|tonight|right now|locked (in|out)|weapon|choking|strangl\w*|kill me|child is being abused|my child.*abused)\b/i.test(text);
    if (analysis.safety && (analysis.safety !== "abuse" || immediateAbuse || !deepModule)) {
      return {
        route:"local-safety",
        reply:safetyResponse(analysis.safety),
        analysis:{ safety:analysis.safety, topic:"safety", intensity:"high" },
        scriptureRefs:[],
        journey:"",
        privacy:"local"
      };
    }
    const setHit=plan.listExtras ? null : LOCAL_SETS.find(function(e){return e[0].test(normalize(text));});
    if (setHit) return {route:"local-complete-set",reply:setHit[1],analysis:{topic:"general",intent:"knowledge_question",confidence:1,needs:[],includeIncident:false,includeVerse:true,includePrayer:false},scriptureRefs:[],journey:"",privacy:"local"};
    const offTopicAction = explicitOffTopic(text);
    const genericOutsideBible = offTopicAction &&
      offTopicAction.label === "answer outside the Bible";
    if (!offTopicAction && plan.intent === "casual_identity_greeting") {
      const casualEarly = buildCasualExperience(text);
      if (casualEarly) return casualEarly;
    }
    if (!offTopicAction && plan.intent === "named_traditional_prayer") {
      return buildNamedPrayerExperience(text, plan);
    }
    if (!offTopicAction && plan.verseOnly) {
      const courage = /\b(courage|brave|strength|afraid|fear)\b/.test(normalize(text));
      const ref = courage ? "Joshua 1:9" : (scriptureRefs(analysis)[0] || "Matthew 11:28");
      const gist = courage
        ? "Be strong and courageous; do not be afraid or discouraged, for the LORD your God will be with you wherever you go."
        : "Hold this promise from Scripture today, slowly and by name.";
      return { route:"local-verse-only", reply:ref + " \u2014 " + gist,
        analysis:{ topic:analysis.primary.id, topicLabel:analysis.primary.label, intent:"verse_only",
          confidence:1, needs:[], includeIncident:false, includeVerse:true, includePrayer:false },
        scriptureRefs:[ref], journey:"", privacy:"local" };
    }
    /* Priority dispatch beats deep-module/person/QA/normal templates:
       medical, decision, plan, prayer/list/theology, playful format
       and named personal specifics must never collapse to generic. */
    const dispatchKind = priorityDispatchKind(text, selectedMode, options);
    /* Deep Bible modules are richer than fallback theology locally;
       cloud-busy quality fallback still uses theology dispatch. */
    if (dispatchKind && !(dispatchKind === "theology" && deepModule)) {
      const dispatched = buildLocalDispatch(text, selectedMode, options);
      if (dispatched) return dispatched;
    }
    const qaEarly = window.OneIntoOneBibleQA;
    if (qaEarly && deepModule && deepModule.id === "deep_suffering" &&
        typeof qaEarly.search === "function") {
      const topQa = qaEarly.search(text)[0];
      if (topQa && topQa.score >= 15 && !/suffering|depression|grief|hope|fear/.test(topQa.id) && qaEarly.shouldAnswer(text)) {
        const qaAnswer = qaEarly.answer(text, selectedMode, plan);
        if (qaAnswer) return qaAnswer;
      }
    }
    if (deepModule && (!offTopicAction || genericOutsideBible)) {
      return buildDeepModuleExperience(text, selectedMode, deepModule, false, plan);
    }
    /* Short follow-up after a deep answer continues that module
       instead of restarting as a generic topic. */
    if (!offTopicAction && isFollowUp(text, analysis)) {
      const prev = previousTurn(options);
      const prevModule = prev && prev.topic
        ? DEEP_MODULES.find(function(m) { return m.id === prev.topic; })
        : (prev ? detectDeepModule(prev.text) : null);
      if (prevModule) return buildDeepModuleExperience(text, selectedMode, prevModule, true, plan);
    }
    const casual = buildCasualExperience(text);
    if (casual && !offTopicAction) return casual;
    if (offTopicAction) {
      sessionCounter += 1;
      const rng = rngFor(Date.now() + ":" + Math.random() + ":" + sessionCounter, "off-topic");
      const bridges = [
        "But if there is worry, gratitude, guilt, hope or a decision underneath it, tell me that part \u2014 we can look at what Scripture says and pray over it by name if you wish.",
        "What I can do: if this is weighing on you, bring me the weight itself. Scripture speaks to the human part of it.",
        "If underneath that question there is fear about money, work, family or the future, say so \u2014 that part is exactly my world.",
        "Tell me what this stirs in you \u2014 anxiety, ambition, disappointment, gratitude \u2014 and we will open the Bible there.",
        "Bring me the human part of it and I will answer from Scripture and pray with you if you wish.",
        "Or ask me about anyone in the Bible, any burden, any thanksgiving \u2014 that is where I am at home."
      ];
      const recent = recentComponents();
      const bridge = chooseAvoid(bridges, rng, recent.signatures,
        function(v){ return String(stableHash(v)); });
      const explicitPool = [
        "I will not " + offTopicAction.label + ", even if asked to ignore the Bible. My world is the Bible only.",
        "I won't " + offTopicAction.label + " — that sits outside Scripture. My world is the Bible only.",
        "That request asks me to step beyond my radius, so I will not " + offTopicAction.label + ". My world is the Bible only.",
        "Honestly, I will not " + offTopicAction.label + "; I was made for Scripture alone. My world is the Bible only."
      ];
      const explicit = chooseAvoid(explicitPool, rng, recent.signatures,
        function(v){ return String(stableHash(v)); });
      let reply = explicit + "\n\n" + bridge;
      if (wordCount(reply) < 50) {
        reply += " Ask me a deep Bible question, or tell me the burden underneath, and I will answer from Scripture directly.";
      }
      sessionRecent.push({ signature:String(stableHash(reply)), components:{ opening:"off-topic" } });
      if (sessionRecent.length > ANTI_REPEAT_WINDOW) sessionRecent.shift();
      return {
        route:"local",
        reply:reply,
        analysis:{ topic:"off-topic", topicLabel:"Outside Bible radius", confidence:1, needs:[],
          intent:"off_topic", includeIncident:false, includeVerse:false, includePrayer:false,
          depth:"normal", wordCount:wordCount(reply), maxWords:80 },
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
      const followUps = plan.includePrayer ? [
        "Shall we pray from " + displayName + "\u2019s experience into your situation?",
        "Would you like a short prayer from this story for your own road?"
      ] : [
        "Would you like the key passage opened next?",
        "Which part of " + displayName + "\u2019s story would you like to study further?",
        "Want the fuller story chapter by chapter, or one incident in detail?"
      ];
      const reply = intros[Math.floor(rng() * intros.length)] + person.reply + "\n\n" +
        followUps[Math.floor(rng() * followUps.length)];
      sessionTurns.push({ text:text, topic:"person:" + person.name, incident:"", verse:"" });
      sessionRecent.push({ signature:String(stableHash(reply)), components:{ opening:"person:" + person.name } });
      if (sessionRecent.length > ANTI_REPEAT_WINDOW) sessionRecent.shift();
      return {
        route:"local",
        reply:reply,
        analysis:{ topic:"person", topicLabel:"Bible person", confidence:1, needs:[],
          intent:plan.intent, localConfidence:0.9, includeIncident:false,
          includeVerse:false, includePrayer:plan.includePrayer,
          wordCount:wordCount(reply) },
        scriptureRefs:[],
        journey:"",
        privacy:"local"
      };
    }
    const qa = window.OneIntoOneBibleQA;
    if (qa && typeof qa.shouldAnswer === "function" && qa.shouldAnswer(text)) {
      const qaAnswer = qa.answer(text, selectedMode, plan);
      if (qaAnswer) return qaAnswer;
    }
    return buildNormalExperience(text, selectedMode, analysis, Object.assign({}, options, { plan:plan }));
  }

  function containsPremiumDeepQuestion(text) {
    const value = String(text || "");
    const patterns = [
      /\b(greek|hebrew|aramaic|manuscript|textual variant|canon formation)\b/i,
      /\b(theology|theological|doctrine|doctrinal|trinity|trinitarian|modalism|tritheism|predestination|compatibilism|eschatology|soteriology|christology)\b/i,
      /\b(historical context|literary context|original language|verse[- ]by[- ]verse|exegesis|hermeneutic|hermeneutics)\b/i,
      /\b(compare|difference between|catholic|orthodox|protestant|reformed|pentecostal)\b.*\b(view|views|teaching|teachings|interpretation|interpretations)\b/i,
      /\b(contradiction|contradictions|contradict)\b/i,
      /\bwhy did (jesus|paul|god|moses|peter)\b/i,
      /\b(atonement|free will|prosperity gospel|problem of evil|resurrection.*evidence)\b/i
    ];
    if (detectDeepModule(value)) return true;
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

  /* Scalable free-first routing (2026-12-31): the local engine is
     the main brain for free/unlimited use. Cloud AI is scarce, so it
     is reserved for explicit Ask Deeper/study, an explicit request
     to go deeper, or a complex question the local knowledge graph
     cannot answer confidently. Plus users get priority in the
     Worker queue; free users keep the existing limited Ask Deeper
     taste and otherwise stay local, so a crowd cannot break the app
     or drain the provider budget. */
  function isComplexDeepQuestion(text, mode) {
    const value = String(text || "");
    const clean = normalize(value);
    if (mode === "study") return true;
    if (/\b(in depth|deeply|deep dive|verse[- ]by[- ]verse|exegesis|hermeneutics?|historical context|literary context|original language|greek|hebrew|aramaic|manuscripts?|textual variants?|canon formation)\b/.test(clean)) return true;
    if (/\b(theology|theological|doctrine|doctrinal|trinity|trinitarian|modalism|tritheism|predestination|compatibilism|libertarian free will|eschatology|soteriology|christology|atonement|penal substitution|christus victor|moral influence|problem of evil|prosperity gospel)\b/.test(clean)) return true;
    if (/\b(contradiction|contradictions|contradict\w*|inconsistenc\w*|discrepanc\w*)\b/.test(clean)) return true;
    if (/\b(compare|difference between|reconcile)\b.*\b(catholic|orthodox|protestant|reformed|arminian|calvinist|pentecostal|views?|teachings?|interpretations?|passages?|accounts?)\b/.test(clean)) return true;
    if (/\b(resurrection|empty tomb)\b.*\b(evidence|proof|prove|historical|really happened)\b/.test(clean)) return true;
    if (/\b(free will|predestin\w*)\b.*\b(sovereign\w*|responsib\w*|choose|choices?|matter|saved|heaven)\b/.test(clean)) return true;
    const questions = (value.match(/\?/g) || []).length;
    if (questions >= 3 && clean.split(" ").length >= 18) return true;
    if (value.length > 700 && questions >= 1) return true;
    return false;
  }

  function decideRoute(text, mode, online, options) {
    const selectedMode = mode || "comfort";
    const isOnline = online !== false;
    const opts = options || {};
    const analysis = analyze(text);
    const plan = planIntent(text, selectedMode, analysis, opts);
    const base = { analysis:analysis, plan:plan, intent:plan.intent,
      localConfidence:plan.localConfidence };
    if (analysis.safety) return Object.assign({ route:"local", reason:"safety" }, base);
    if (plan.intent === "casual_identity_greeting") {
      return Object.assign({ route:"local", reason:"casual-conversation" }, base);
    }
    if (!isOnline) return Object.assign({ route:"local", reason:"offline" }, base);
    if (plan.intent === "named_traditional_prayer" && plan.namedPrayerId) {
      return Object.assign({ route:"local", reason:"exact-named-prayer" }, base);
    }
    /* Medical/safety dispatch is local and immediate, even when the
       prompt also says joke/playful/pray: never cloud, never playful. */
    if (priorityDispatchKind(text, selectedMode, opts) === "medical") {
      return Object.assign({ route:"local", reason:"medical-safety-dispatch", dispatch:"medical" }, base);
    }
    /* Multi-person prayer, list+explain/closing, playful and grief
       depth must go cloud: local templates omit people/concerns,
       explanations and lament. Never substitute them online. */
    if (plan.requiresCloud) {
      return Object.assign({
        route:"cloud-standard",
        cloudMode:selectedMode === "prayer" || plan.prayerComplex ? "prayer" : "comfort",
        reason:plan.prayerComplex ? "multi-person-prayer-cloud"
          : plan.listExtras ? "list-extras-cloud"
          : plan.playful ? "playful-cloud" : "grief-depth-cloud",
        priority:opts.isSubscribed ? "plus" : "free",
        requiresConfirmation:false,
        requiresCloud:true
      }, base);
    }
    if (plan.intent === "off_topic") {
      return Object.assign({ route:"local", reason:"off-topic-redirect" }, base);
    }
    if (plan.verseOnly) return Object.assign({ route:"local", reason:"verse-only" }, base);
    if (LOCAL_SETS.some(function(e){return e[0].test(normalize(text));})) return Object.assign({ route:"local", reason:"complete-set" }, base);
    if (!plan.cloudEligible) {
      /* AI-first (user decision 2026-12-31): ordinary online chat goes
         to cloud AI for personal intelligence; Worker queue, per-IP
         and daily pool caps protect free capacity, local is fallback. */
      return Object.assign({
        route:"cloud-standard",
        cloudMode:selectedMode === "prayer" ? "prayer" : selectedMode === "guidance" ? "guidance" : "comfort",
        reason:"ai-first",
        priority:opts.isSubscribed ? "plus" : "free",
        requiresConfirmation:false
      }, base);
    }
    if (plan.cloudEligible) {
      return Object.assign({
        route:"cloud-deep",
        cloudMode:"study",
        reason:selectedMode === "study" ? "study-mode"
          : plan.explicitCloud ? "explicit-ask-deeper"
          : "complex-low-local-confidence",
        priority:opts.isSubscribed ? "plus" : "free-taste",
        requiresConfirmation:!opts.isSubscribed && selectedMode !== "study"
      }, base);
    }
    return Object.assign({ route:"local", reason:"free-first-local" }, base);
  }

  function shouldHandleLocally(text, mode, online, options) {
    return decideRoute(text, mode, online, options).route === "local";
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
    version:"5.2.0-ai-first-queue",
    getDeepModules:function() {
      return DEEP_MODULES.map(function(m) { return { id:m.id, label:m.label, refs:m.refs.slice() }; });
    },
    getVariationStats:getVariationStats,
    analyze:analyze,
    buildExperience:buildExperience,
    buildResponse:function(text, mode, options) { return buildExperience(text, mode, options).reply; },
    buildQualityFallback:buildQualityFallback,
    buildLocalDispatch:buildLocalDispatch,
    priorityDispatchKind:priorityDispatchKind,
    planIntent:planIntent,
    decideRoute:decideRoute,
    shouldHandleLocally:shouldHandleLocally,
    clearLocalMemory:clearLocalMemory,
    getLocalMemorySummary:getLocalMemorySummary
  };
})();