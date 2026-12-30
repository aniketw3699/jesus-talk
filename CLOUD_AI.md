# Cloud AI architecture: local main, scarce provider pool

There is **no legitimate unlimited free production API**. Every free
tier is capped by requests, tokens, neurons, rate, or data terms.
1into1 therefore runs **local-first**:

- Free/unlimited chat, prayer, guidance, Bible questions, journal,
  journeys, and Lay It Down run in the on-device engine.
- Cloud AI is scarce capacity for explicit **Ask Deeper**, an explicit
  request to go deeper, or a complex question the local knowledge
  graph cannot answer confidently.
- Existing Ask Deeper quotas stay: guest 1/day, signed-in free 5/day,
  Plus fair use (`PLUS_DAILY_FAIR_USE_LIMIT`, default 100/day).
- Plus requests get queue priority and a separate daily cloud pool.
  Free requests get a limited taste and a smaller daily pool.
- Shared non-private answers are cached, provider calls are queued
  with bounded concurrency, a circuit breaker sheds load, and every
  failure falls back to the local engine instead of breaking chat.
- **Never** create multiple accounts or keys to evade a provider
  limit. The pool accepts one key per provider; a 429 cools that
  provider down and may try a different provider.

Counters, queue, cache, and circuit breaker are in-memory per Worker
isolate. They protect the provider and shed load, but they are not an
exact global billing meter across isolates. Durable per-user Ask
Deeper quotas remain in Firestore.

## Provider pool (all optional, safe with none configured)

Default order is quality/privacy aware:

- **Plus / deep:** Groq → generic OpenAI-compatible → Cloudflare →
  OpenRouter → Gemini (last two non-private only).
- **Free taste:** Cloudflare → Groq → generic → OpenRouter → Gemini
  (last two non-private only).

`AI_PROVIDER_ORDER=cloudflare,groq,openrouter,gemini` can override
order, but privacy gates still apply.

### Groq (current)

```env
GROQ_API_KEY=<secret>
AI_MODELS=openai/gpt-oss-120b,openai/gpt-oss-20b
GROQ_DAILY_REQUEST_LIMIT=1000
```

120B is tried first for quality; 20B is only a fallback.

### Cloudflare Workers AI (later, needs binding + model choice)

Free allowance is about 10,000 Neurons/day, roughly a few hundred
short answers depending on model. This preparation does **not** add
the binding. To enable later, add an `ai` binding named `AI` in
Wrangler and configure models explicitly:

```env
CLOUDFLARE_AI_MODELS=@cf/<operator-chosen-model>
CLOUDFLARE_DAILY_REQUEST_LIMIT=500
```

### OpenRouter free models (non-private only by default)

Reported free limit is about 50 requests/day; the default guardrail
is 40/day. Free-model data policies vary, so only shared/general,
non-private questions are routed there unless an operator reviews
the chosen model and deliberately sets `OPENROUTER_ALLOW_PRIVATE=true`.

```env
OPENROUTER_API_KEY=<secret>
OPENROUTER_MODELS=<operator-chosen-free-model-id>
OPENROUTER_DAILY_REQUEST_LIMIT=40
```

### Gemini / Gemma free tier (avoid for private chat)

Reported free capacity can be high per day but is rate-limited
(about 30/minute), and free-tier data may be used to improve Google
products. It is therefore **disabled by default**, even if a key is
present. Enable only for clearly disclosed, non-private/general
questions:

```env
GEMINI_API_KEY=<secret>
GEMINI_MODELS=<operator-chosen-model-id>
GEMINI_ALLOW_NON_PRIVATE=true
GEMINI_DAILY_REQUEST_LIMIT=1000
GEMINI_RATE_LIMIT_PER_MINUTE=20
```

Do not enable Gemini until the privacy notice discloses this use.

### Generic OpenAI-compatible endpoint

```env
AI_BASE_URL=https://provider.example/v1
AI_API_KEY=<secret>
AI_MODELS=provider-model-id
```

When `AI_BASE_URL` is set, `AI_API_KEY` belongs to the generic
provider; Groq then requires `GROQ_API_KEY`. Without `AI_BASE_URL`,
`AI_API_KEY` keeps its legacy meaning as the Groq key.

## Guardrails

```env
FREE_STANDARD_DAILY_PER_IP=3
FREE_DAILY_CLOUD_LIMIT=200
PLUS_DAILY_CLOUD_LIMIT=2000
GLOBAL_DAILY_CLOUD_LIMIT=0
CLOUD_MAX_CONCURRENCY=4
CLOUD_MAX_QUEUE=24
CLOUD_QUEUE_WAIT_MS=2500
STANDARD_RATE_LIMIT_PER_MINUTE=12
```

`GLOBAL_DAILY_CLOUD_LIMIT=0` disables the optional global ceiling;
the free/Plus pools still apply. Paid/rented capacity should be
added only after enough paying users justify it.

## Secret handling

Never commit real API keys. Keep them only in Worker secrets /
hosting environment variables. This document and the code contain
no account creation, key creation, or deployment step.
