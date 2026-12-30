(() => {
  "use strict";

  const DATA = window.ONEINTOONE_SCRIPTURE_DATA;
  const MEMORY_KEY = "oneintoone_local_memory_v1";
  const MAX_MEMORY_ITEMS = 18;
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
    return items[(seed + (offset || 0)) % items.length];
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
    for (const entry of Object.entries(DATA.safetyPatterns)) {
      const type = entry[0];
      const patterns = entry[1];
      if (patterns.some(function(pattern) { return pattern.test(text); })) return type;
    }
    return null;
  }

  function safetyResponse(type) {
    if (type === "selfHarm") {
      return [
        "Your immediate safety matters more than continuing a prayer exercise right now.",
        "If you might act on thoughts of harming yourself, contact local emergency services or a crisis service now, or go to the nearest emergency department. If possible, stay with someone you trust and move away from anything you could use to hurt yourself.",
        "Prayer can stay beside that support, but it should not replace immediate human help."
      ].join("\n\n");
    }
    if (type === "violence") {
      return [
        "Do not act on an urge to hurt someone.",
        "Create distance from the person and from any weapon or object you could use to cause harm. If someone may be in immediate danger, contact local emergency services or another responsible person who can intervene now.",
        "You can return to prayer after immediate safety is protected."
      ].join("\n\n");
    }
    return [
      "If someone is hurting, threatening, or controlling you, your safety comes first.",
      "Move to a safer place if you can, contact someone you trust, and use local emergency or domestic-violence support if there is immediate danger.",
      "Prayer can support you, but you do not have to remain in danger to prove faith, patience, or forgiveness."
    ].join("\n\n");
  }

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
    const emotion = detectEmotion(clean);
    const intensity = detectIntensity(clean);
    const confidence = scored.length ? Math.min(1, firstScore / 4) : 0.15;

    return {
      safety:safety,
      clean:clean,
      primary:primary,
      secondary:secondary,
      emotion:emotion.id,
      intensity:intensity.level,
      confidence:confidence,
      matchedTerms:scored[0] ? scored[0].matched : [],
      needs:[].concat(primary.need || [])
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
    "Psalm 55:22":"casting your burden on the LORD, who will sustain you"
  };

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
    [/\b(rent|emi|loan|debt|mortgage|bills?|salary)\b[^.?!]*/i, "this money pressure"],
    [/\b(surgery|operation|hospital|diagnosis|treatment|chemo\w*)\b[^.?!]*/i, "this hospital and surgery situation"],
    [/\b(my )?(mother|mom|father|dad|parents?|son|daughter|child|children|brother|sister|husband|wife|partner)\b[^.?!]*/i, null],
    [/\b(breakup|broke up|divorce|separation)\b[^.?!]*/i, "this breakup"],
    [/\b(lost my job|fired|laid off|unemployed)\b[^.?!]*/i, "losing your job"],
    [/\b(funeral|passed away|died|death)\b[^.?!]*/i, "this loss"],
    [/\b(can'?t sleep|insomnia|awake all night|nightmare)\b[^.?!]*/i, "these sleepless nights"],
    [/\b(addiction|drinking|gambling|porn\w*|smoking|relapse)\b[^.?!]*/i, "this habit you keep returning to"],
    [/\b(tomorrow|tonight|next week|this week)\b/i, null]
  ];

  function extractDetails(text) {
    const details = [];
    const when = String(text).match(/\b(tomorrow morning|tomorrow|tonight|this evening|next week|this week|today)\b/i);
    for (const pair of DETAIL_PATTERNS) {
      const match = String(text).match(pair[0]);
      if (!match) continue;
      let label = pair[1];
      if (!label) {
        const word = match[0].toLowerCase().replace(/^(my)\s+/, "");
        if (/^(tomorrow|tonight|next|this|today)/.test(word)) continue;
        const fw = word.split(/\s+/)[0]; label = (fw==="wife"||fw==="husband"||fw==="partner") ? "things between you and your " + fw : "your " + fw;
      }
      if (when && /presentation|interview|exam|surgery/.test(label) && !label.includes(when[0].toLowerCase())) {
        label = label + " " + when[0].toLowerCase();
      }
      if (!details.includes(label)) details.push(label);
      if (details.length >= 2) break;
    }
    return details;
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

  function buildCasualExperience(text) {
    const clean = normalize(text);
    let reply = "";

    if (/^(hi|hello|hey|hiya|good morning|good afternoon|good evening|shalom|peace)( there)?$/.test(clean)) {
      reply = "Hello. I’m here with you. We can talk, pray, or open Scripture together—whatever feels most helpful right now.";
    } else if (/^(how are you|how are you doing|how is it going|hows it going|how have you been)$/.test(clean)) {
      reply = "I’m here and ready to listen. What’s on your mind today?";
    } else if (/^(who are you|what are you|what is this|what can you do|tell me about yourself)$/.test(clean)) {
      reply = "I’m 1into1 with Jesus, a Scripture-guided Christian companion—not Jesus himself. I can listen, help you pray, explore the Bible, or talk through what you’re carrying.";
    } else if (/^(thanks|thank you|thank you so much|thanks a lot|appreciate it)$/.test(clean)) {
      reply = "You’re welcome. I’m here whenever you want to talk, pray, or look at Scripture together.";
    } else if (/^(bye|goodbye|good night|see you|see you later|talk later)$/.test(clean)) {
      reply = "Take care. When you come back, we can continue from here.";
    } else if (/^(can we talk|i want to talk|i just want to talk|talk to me|can i talk to you)$/.test(clean)) {
      reply = "Of course. You don’t have to turn everything into a prayer immediately. Tell me what’s on your mind, and we can take it from there.";
    } else if (/\b(fuck you|fuck off|go away|i hate you|i dont like you|i don't like you|you are stupid|youre stupid|you're stupid|idiot)\b/.test(clean)) {
      reply = "I hear that you’re frustrated. I won’t argue with you or force this into a prayer. If something in my response felt wrong, tell me what missed the mark and I’ll try to respond more clearly within the Christian and Scripture-focused space.";
    } else {
      return null;
    }

    return {
      route:"local-conversation",
      reply:reply,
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
      detail:(extra && extra.detail) || ""
    });
    saveMemory(memory);
  }

  function scriptureRefs(analysis, seed, avoidRef) {
    const pool = [];
    const all = [].concat(analysis.primary.verses || [],
      analysis.secondary && Array.isArray(analysis.secondary.verses) ? analysis.secondary.verses : []);
    for (const ref of all) if (!pool.includes(ref)) pool.push(ref);
    if (!pool.length) return ["Matthew 11:28"];
    const start = Math.abs(seed || 0) % pool.length;
    const rotated = pool.slice(start).concat(pool.slice(0, start));
    if (avoidRef && rotated[0] === avoidRef && rotated.length > 1) rotated.push(rotated.shift());
    const refs = [rotated[0]];
    const otherTestament = rotated.find(function(ref){ return isOldTestament(ref) !== isOldTestament(refs[0]); });
    if (otherTestament) refs.push(otherTestament);
    for (const ref of rotated) {
      if (refs.length >= 3) break;
      if (!refs.includes(ref)) refs.push(ref);
    }
    return refs;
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
    const turnNumber = sessionTurns.length + ((options && options.history) ? options.history.length : 0);
    const seed = stableHash(normalize(text) + "|" + String(mode || "comfort") + "|" + turnNumber);
    const details = extractDetails(text);
    const prevDetails = prev ? extractDetails(prev.text) : [];
    const detail = details[0] || (followUp ? prevDetails[0] : "") || "";
    const prevRelated = followUp && (prevTopic === topic.id || (effective.secondary && prevTopic === effective.secondary.id));
    const secondDetail = details[1] || (prevRelated && prevDetails[0] !== detail ? prevDetails[0] : "") || "";
    const echo = userEcho(text);
    const lastMemory = loadMemory().slice(-1)[0] || {};
    const refs = scriptureRefs(effective, seed, lastMemory.verse || "");
    const incidentSet = INCIDENTS[topic.id] || INCIDENTS.general;
    /* Alternate testament by turn so consecutive answers never repeat
       the same incident; the other testament still appears as an echo. */
    const useOldFirst = (seed + turnNumber) % 2 === 0;
    const mainIncident = useOldFirst ? incidentSet.ot : incidentSet.nt;
    const echoIncident = useOldFirst ? incidentSet.nt : incidentSet.ot;
    if (lastMemory.incident === mainIncident.ref) {
      /* swap to the other testament rather than repeating last turn */
    }
    const incident = lastMemory.incident === mainIncident.ref ? echoIncident : mainIncident;
    const otherIncident = incident === mainIncident ? echoIncident : mainIncident;
    const acknowledgment = pick(topic.acknowledgements, seed, turnNumber);
    const reflection = pick(topic.reflections, seed, turnNumber + 1);
    const basePrayer = pick(topic.prayers, seed, turnNumber + 2);
    const step = pick(topic.steps, seed, turnNumber + 3);
    const continuity = getContinuityNote(effective);
    const verseGist = VERSE_GIST[refs[0]] || "God meeting His people in this kind of moment";
    const personal = detail
      ? "You mentioned " + detail + (secondDetail ? ", and also " + secondDetail : "") + ". That is the real thing we are bringing to God here — not a general worry."
      : (echo ? "I hear you: \u201C" + echo + "\u201D Let us stay with exactly that, inside what Scripture says." : acknowledgment);
    const followNote = followUp
      ? "This connects to what you shared just before, so we will not start again from zero."
      : "";
    const prayer = detail
      ? basePrayer + " Especially, Lord, walk with me through " + detail + " — give what is needed there, in Your way and time."
      : basePrayer;
    const incidentPara = "Think of " + incident.who + " (" + incident.ref + "). " + incident.story;
    const echoPara = "The " + (isOldTestament(otherIncident.ref) ? "Old" : "New") + " Testament echoes it in " + otherIncident.who + " (" + otherIncident.ref + ").";
    const versePara = refs[0] + " speaks of " + verseGist + ". Read it slowly in the Bible reader and let those words, not the loudest fear, have the last say tonight.";
    const question = detail
      ? "Would you like us to pray once more, specifically for " + detail + ", or look together at " + refs[0] + "?"
      : "Which part of this feels heaviest right now — we can pray over that part by name.";

    let paragraphs;
    const template = (seed + turnNumber) % 4;
    if (mode === "prayer") {
      paragraphs = [personal, "A prayer for this: " + prayer, incidentPara, versePara, "After the prayer: " + step];
    } else if (mode === "study") {
      paragraphs = [personal, incidentPara, echoPara, versePara, reflection,
        "More Scripture: " + refs.join(" · ") + ". Compare how God acts in both testaments here — the pattern is the teaching."];
    } else if (template === 0) {
      paragraphs = [personal, followNote, incidentPara, versePara, reflection, "Prayer: " + prayer, "One small step: " + step, question];
    } else if (template === 1) {
      paragraphs = [incidentPara, personal, echoPara, reflection, "Prayer: " + prayer, question];
    } else if (template === 2) {
      paragraphs = [personal, versePara, incidentPara, "One small step: " + step, "Prayer: " + prayer, question];
    } else {
      paragraphs = [followNote || acknowledgment, personal, incidentPara, reflection, versePara, "Prayer: " + prayer, question];
    }
    if (effective.secondary && effective.secondary.id !== topic.id && mode !== "study") {
      const secondaryReflection = pick(effective.secondary.reflections, seed, turnNumber + 5);
      if (secondaryReflection) {
        paragraphs.splice(Math.min(3, paragraphs.length), 0,
          "This also touches " + String(effective.secondary.label || "another part of life").toLowerCase() + ". " + secondaryReflection);
      }
    }
    if (continuity && !followUp) paragraphs.splice(Math.min(3, paragraphs.length), 0, continuity);
    if (effective.intensity === "high" && /panic|terrified|desperate|overwhelmed|emergency|cant cope|can't cope/i.test(text) && mode !== "study") {
      paragraphs.push("Because this feels especially intense, keep the next action small and concrete. If you are in immediate danger or need urgent medical help, seek local emergency support rather than relying on this app.");
    }

    remember(effective, { incident:incident.ref, verse:refs[0], detail:detail });
    sessionTurns.push({ text:text, topic:topic.id, incident:incident.ref, verse:refs[0] });
    if (sessionTurns.length > 12) sessionTurns.shift();

    return {
      route:"local",
      reply:paragraphs.filter(Boolean).join("\n\n"),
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
        incident:incident.ref
      },
      scriptureRefs:refs,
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
      const seed = stableHash(normalize(text) + sessionTurns.length);
      const redirects = [
        "That is outside my world. I live inside the Bible — Old and New Testament — so I will not pretend to answer that well.",
        "I am made for one radius only: Scripture. That question belongs elsewhere, and I would rather be honest than invent an answer.",
        "My world is the Bible only, so I cannot help with that one directly."
      ];
      return {
        route:"local",
        reply: pick(redirects, seed, 0) + "\n\nBut if there is worry, gratitude, guilt, hope or a decision underneath it, tell me that part — there is a Bible incident and a verse for that, and we can pray over it by name.",
        analysis:{ topic:"off-topic", topicLabel:"Outside Bible radius", confidence:1, needs:[] },
        scriptureRefs:[],
        journey:"",
        privacy:"local"
      };
    }
    const person = personAnswer(text);
    if (person) {
      sessionTurns.push({ text:text, topic:"person:" + person.name, incident:"", verse:"" });
      return {
        route:"local",
        reply: person.reply + "\n\nWould you like the passage itself opened, or shall we see what " + person.name.charAt(0).toUpperCase() + person.name.slice(1) + "'s story says to what you are carrying today?",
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

  window.OneIntoOneOffline = {
    version:"3.0.0-bible-only-local",
    analyze:analyze,
    buildExperience:buildExperience,
    buildResponse:function(text, mode, options) { return buildExperience(text, mode, options).reply; },
    decideRoute:decideRoute,
    shouldHandleLocally:shouldHandleLocally,
    clearLocalMemory:clearLocalMemory,
    getLocalMemorySummary:getLocalMemorySummary
  };
})();