# Um restaurante só — Plan 1 (phases 0, 1, 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A test restaurant (today's demo) saves the bookings made in its chat on the real booking engine, never sends a message to a stranger, and has a proven way to take a browser call through one shared test agent.

**Architecture:** A database trigger marks every booking of an `is_demo` restaurant as `is_test`. One helper module (`test-mode.js`) answers "is this restaurant in test mode?" and "may this message go to this phone?", and every guest-facing sender and cron asks it. The demo web chat becomes a `web` channel in front of the real WhatsApp engine (`processWithAI`). The shared voice test agent is built as a thin slice that does nothing until two environment variables exist.

**Tech Stack:** Node 22 on one Vercel function (`api/_app`), Supabase Postgres, React 19 + Vite (`client/`), Jest and Vitest, ElevenLabs conversational agents (`@elevenlabs/react` 0.15), Meta WhatsApp Cloud API.

**Spec:** `.claude/plans/2026-12-19-um-restaurante-so/README.md` (read it first; this plan covers its phases 0, 1 and 2). Phases 3 to 6 get their own plan after Part A reports its result.

## Global Constraints

- Read and branch from `origin/main`. Line numbers in this plan are from `005ada3a`.
- New backend routes live in `api/_app/` and are registered in the routes file, as `api/_app/demo-chat.js` is. One Vercel function; no file directly under `api/`.
- No preview builds. A pull request merges when its own checks pass and `gh pr checks` shows nothing pending. Production is promoted by hand after main is green.
- Every query is scoped by `restaurant_id`.
- Logging uses `createSecureLogger`. Never log a phone number, a demo token or a secret.
- A migration is applied to production only with Stefano's OK. `npm run audit:migrations` (the Live Smoke job) compares every SQL function in `supabase/migrations` with production, so apply the file itself, never a hand copy. Migration file names follow `YYYYMMDDHHMMSS_nome.sql`.
- Commit messages in Portuguese, in the repository's style (`fix(área): …`, `feat(área): …`).
- New UI follows `DESIGN.md` (Liquid Glass v2): a state has its own colour (never burgundy or `rose-600`), no cold colours, no `font-bold` on `font-serif`, no emoji as icons. Strings in PT, EN and ES.
- Test commands: `npx jest api/_app/__tests__/<file>.test.js --forceExit`; `cd client && npx vitest run <path>`; full suites before each pull request.
- Model behaviour (does the AI book, does it read back) is proved by a real walkthrough, not by mocks.

## Review Focus

1. A visitor types a stranger's number in "No meu WhatsApp" and then books in the chat. Expected: the stranger gets at most the one existing first template; no confirmation. Pinned in Task 6.
2. The same chat message is sent twice (double click, retry). Expected: one booking. Pinned in Task 8.
3. A phone stored with and without the Brazilian ninth digit, or with spaces. Expected: the verified-phone comparison still matches. Pinned in Task 4.
4. A demo token of an expired or deleted restaurant, or a token of a real restaurant, reaches the new endpoints. Expected: 404, nothing written, no agent session issued. Pinned in Tasks 1 and 8.
5. The test agent's tool call arrives with a valid secret but a token of a real (non-test) restaurant. Expected: refused. Pinned in Task 2.

---

## File map

| File | Responsibility |
|---|---|
| `api/_app/_lib/test-mode.js` (new) | `isTestRestaurant`, `verifiedTestPhone`, `guestSendAllowed`, `placeholderPhone` |
| `supabase/migrations/20261220120000_reservas_de_teste.sql` (new) | `is_test`, `is_seed`, trigger, test-phone columns |
| `api/_app/demo-web-chat.js` (new) | Web chat of a test restaurant on the real engine |
| `api/_app/demo-voice-session.js` (new) | Signed URL + overrides for the shared test agent |
| `api/_app/_lib/voice-test-agent.js` (new) | Authenticate and resolve a test-agent tool call |
| `api/_app/_lib/channels/receiver-identity.js` | Accept provider `web` |
| `api/_app/elevenlabs-webhook.js` | Branch for the test agent |
| `api/_app/_lib/usage-tracking.js` | No usage in test mode |
| `api/_app/_lib/channels/message-processor.js` | Mark the test phone as verified on reply |
| `api/_app/demo-send-whatsapp.js` | Store the typed phone as unverified |
| Senders' callers and crons (Tasks 5, 6) | Ask `test-mode.js` before sending |
| `client/src/components/voice/useVoiceAgent.ts` | Optional session source for the test agent |
| `client/src/components/demo/DemoWhatsAppSim.tsx`, `DemoDashboard.tsx`, reservations list | New endpoint, "teste" / "exemplo" labels, flagged call button |

---

# Part A — Phase 0: the shared test agent, as a thin slice (one pull request)

Nothing in Part A changes behaviour until `ELEVENLABS_TEST_AGENT_ID` and `ELEVENLABS_TEST_TOOL_SECRET` exist on Vercel.

### Task 1: Session endpoint for the test agent

**Files:**
- Create: `api/_app/demo-voice-session.js`, `api/_app/__tests__/demo-voice-session.test.js`
- Modify: the routes file (register `GET /api/demo/voice-session`); `api/_app/_lib/rate-limit.js` (new key `demo-voice`: 3 per 60 s)

**Interfaces:**
- Produces: `GET /api/demo/voice-session?token=<demo_token>` → `200 { signed_url, overrides: { agent: { prompt: { prompt }, firstMessage, language } }, dynamic_variables: { secret__test_token } }`. `404` when the token matches no row with `is_demo = true` and `demo_expires_at` in the future. `503` when either env var is missing.
- Consumes: `buildPersonaPrompt(config, { channel: 'voice' })` and `buildFirstMessage(config)` from `api/_app/_lib/persona-prompt-builder.js`; the ElevenLabs `get_signed_url` call as in `api/_app/elevenlabs-signed-url.js:82`.

- [ ] **Step 1: Write the failing tests** (mock `../_lib/supabase` and global `fetch`, as `demo-chat-recepcionista.test.js` does)

```js
test('503 when the test agent is not configured', …)            // env unset → 503, no fetch
test('404 for an unknown, expired or real-restaurant token', …) // three cases, no fetch
test('returns signed url, prompt override and the secret token variable', async () => {
  // demo row { id:'d1', is_demo:true, demo_token:'tok', restaurant_name:'Cantina', agent_language:'pt-BR' }
  expect(body.signed_url).toBe('wss://signed');
  expect(body.overrides.agent.prompt.prompt).toContain('Cantina');
  expect(body.overrides.agent.language).toBe('pt');
  expect(body.dynamic_variables).toEqual({ secret__test_token: 'tok' });
});
test('never returns the restaurant id or the tool secret', …)
```

- [ ] **Step 2: Run** `npx jest api/_app/__tests__/demo-voice-session.test.js --forceExit` — expect FAIL (module not found).
- [ ] **Step 3: Implement** `module.exports = async (req, res)` in `api/_app/demo-voice-session.js`. Language sent to ElevenLabs is the two-letter code (`pt-BR` → `pt`). Call length cap is set on the agent itself (Task 3), not here.
- [ ] **Step 4: Run the test file** — expect PASS.
- [ ] **Step 5: Commit** `feat(demo-voz): sessão do agente de teste compartilhado (inerte sem env)`.

### Task 2: The webhook accepts the test agent, for test restaurants only

**Files:**
- Create: `api/_app/_lib/voice-test-agent.js`, `api/_app/__tests__/voice-test-agent.test.js`
- Modify: `api/_app/elevenlabs-webhook.js` (before the per-restaurant secret check near line 81)

**Interfaces:**
- Produces: `isTestAgentAuth(req): boolean` — true only when `ELEVENLABS_TEST_TOOL_SECRET` has 32+ characters, differs from `CRON_SECRET`, `ELEVENLABS_WEBHOOK_SECRET` and `ELEVENLABS_SHARED_TOOL_SECRET`, and equals the Bearer token (`bearerEquals` from `_lib/secure-compare`). `resolveTestRestaurant(req): Promise<object>` — reads header `x-test-token`, loads the row by `demo_token` with `is_demo = true` and unexpired, throws `Error('Test restaurant not found')` otherwise.
- Consumes: nothing from Task 1.

In the webhook, when `isTestAgentAuth(req)`:
- allow only actions `get_current_datetime`, `check_availability`, `create_reservation`, `get_wait_time`; anything else → `403`;
- any `restaurant_id` in query or body that differs from the resolved row → `403`;
- set `req.restaurant`, `authenticatedRestaurantId`, and `req.voiceBookingContext = { conversationId }` from header `x-conversation-id` when it matches `/^[A-Za-z0-9_-]{6,128}$/`;
- `create_reservation` keeps the read-back gate of `_lib/phone-readback.js`; the caller's spoken phone is accepted (there is no caller ID in a browser call). Task 6 stops any confirmation to it.

- [ ] **Step 1: Write the failing tests**

```js
test('no secret configured → never authenticates', …)
test('a secret equal to another configured secret → never authenticates', …)
test('valid secret + token of a test restaurant → resolves that restaurant', …)
test('valid secret + token of a REAL restaurant → throws', …)          // Review Focus 5
test('valid secret + expired test restaurant → throws', …)
// in elevenlabs-webhook.test.js:
test('test agent: lookup_reservation is refused with 403', …)
test('test agent: a restaurant_id for another restaurant is refused with 403', …)
test('test agent: create_reservation returns the server read-back first', …)
```

- [ ] **Step 2: Run both files** — expect FAIL.
- [ ] **Step 3: Implement** the two functions and the webhook branch.
- [ ] **Step 4: Run** both files, then `npx jest --forceExit` — expect PASS.
- [ ] **Step 5: Commit** `feat(demo-voz): webhook aceita o agente de teste só para restaurante de teste`.

### Task 3: Flagged call button, then the real proof

**Files:**
- Modify: `client/src/components/voice/useVoiceAgent.ts`, `client/src/pages/DemoDashboard.tsx`
- Test: `client/src/components/voice/__tests__/useVoiceAgent.test.ts` (create if missing)

**Interfaces:**
- Produces: `UseVoiceAgentOptions` gains optional `sessionSource?: () => Promise<{ signed_url: string; overrides?: object; dynamic_variables?: Record<string,string> }>`. When present, the hook calls it instead of `/api/elevenlabs-signed-url` and passes `overrides` and `dynamicVariables` to `conversation.startSession`.
- `DemoDashboard` renders the existing `TalkToReceptionist`-style button only when the URL has `?ligar=1`, with `sessionSource` fetching `/api/demo/voice-session?token=…`.

- [ ] **Step 1: Failing test** — with `sessionSource` returning `{ signed_url:'wss://x', overrides:{a:1}, dynamic_variables:{secret__test_token:'t'} }`, `startSession` is called with `{ signedUrl:'wss://x', connectionType:'websocket', overrides:{a:1}, dynamicVariables:{secret__test_token:'t'} }` and `authFetch` is not called.
- [ ] **Step 2: Run** `cd client && npx vitest run src/components/voice/__tests__/useVoiceAgent.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file and `cd client && npx vitest run` — PASS.
- [ ] **Step 5: Commit**, open the Part A pull request, merge on green, promote main.
- [ ] **Step 6 (needs Stefano, in the ElevenLabs dashboard):** create the agent "Seatable — teste". Enable overrides for system prompt, first message and language (Security tab). Add the four webhook tools with the same schemas as `buildToolDefinitions` in `api/_app/_services/elevenlabsAgentService.js:653`, URL `https://seatable.one/api/elevenlabs-webhook?action=<name>`, headers `Authorization: Bearer <secret>` and `x-test-token: {{secret__test_token}}`. Set max call duration 180 s. Put the agent id and the secret on Vercel as `ELEVENLABS_TEST_AGENT_ID` and `ELEVENLABS_TEST_TOOL_SECRET` (Sensitive), then promote again.
- [ ] **Step 7: The proof.** Create two demos from different restaurants. On each, open `/demo/<token>?ligar=1`, call, and ask "qual é o nome do restaurante e que horas vocês abrem?" and then for a table tomorrow at 20:00.

Pass when all four hold: (a) each call greets with its own restaurant's name; (b) `check_availability` in the Vercel logs resolves the matching restaurant id for each call; (c) `create_reservation` returns the read-back; (d) a call with the secret variable removed is refused by the webhook.

- [ ] **Step 8: Write the result** into the spec's section 5.5 ("Phase 0 result, <date>: passed / failed because …"). If it fails, stop Part A there: the fallback in the spec (a per-restaurant agent on first click) is planned in Plan 2.

---

# Part B — Phase 1 data and Phase 2 safety (one pull request, merged before Part C)

### Task 4: `is_test`, `is_seed`, the trigger, and `test-mode.js`

**Files:**
- Create: `supabase/migrations/20261220120000_reservas_de_teste.sql`, `api/_app/_lib/test-mode.js`, `api/_app/__tests__/test-mode.test.js`, `scripts/test-reserva-de-teste.cjs`
- Modify: `api/_app/_lib/demo-seeds.js:76-90` (each seed row gets `is_seed: true`), `api/_app/__tests__/demo-seeds.test.js`, `api/_app/_lib/db/reservations.js:14` (add `is_test, is_seed` to the select list)

**Migration content (decisions):**
- `reservations.is_test boolean not null default false`, `reservations.is_seed boolean not null default false`.
- `restaurant.restaurant_config.demo_test_phone text`, `demo_test_phone_verified_at timestamptz`.
- Function `public.set_reservation_is_test()` + trigger `reservations_set_is_test` `BEFORE INSERT OR UPDATE OF is_test, restaurant_id`: sets `NEW.is_test` to the restaurant's `is_demo` (false when the restaurant is not found). A caller can neither set nor clear it.
- Backfill: `update reservations set is_test = true` for rows of `is_demo` restaurants.
- Index `reservations (restaurant_id) where is_test`.

**Interfaces (all in `test-mode.js`):**
- `isTestRestaurant(restaurantId: string): Promise<boolean>` — reads `is_demo`; in-memory cache of 60 s per id; `false` for an unknown id.
- `verifiedTestPhone(restaurantId): Promise<string|null>` — `demo_test_phone` only when `demo_test_phone_verified_at` is set.
- `samePhone(a, b): boolean` — digits only; for Brazilian numbers, equal with or without the ninth digit (same rule as `normalizePhone` in `api/_app/_services/reservationWhatsAppDelivery.js:6`).
- `guestSendAllowed(restaurantId, to: string): Promise<{ allowed: boolean, reason?: 'test_mode' }>` — `allowed: true` for a real restaurant; for a test restaurant only when `to` is the verified phone (`samePhone`). E-mail: `guestEmailAllowed(restaurantId): Promise<boolean>` — `false` for a test restaurant.
- `placeholderPhone(demoToken: string): string` — `'+5500'` followed by 9 digits taken from the SHA-256 of the token. Area code 00 does not exist in Brazil, so it cannot be dialled.
- `_resetCache()` for tests.

- [ ] **Step 1: Failing tests** (`test-mode.test.js`)

```js
test('real restaurant: every send is allowed', …)
test('test restaurant, no verified phone: nothing is allowed', …)
test('test restaurant: only the verified phone is allowed', …)
test('typed but unverified phone is NOT allowed', …)                    // Review Focus 1
test.each([['+5511999002121','5511999002121'], ['+55 11 99900-2121','+551199002121']])
  ('samePhone treats %s and %s as one phone', …)                        // Review Focus 3
test('placeholderPhone is stable per token, differs between tokens, matches /^\+5500\d{9}$/', …)
test('guest e-mail is never allowed in test mode', …)
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** `test-mode.js` and the seed flag. **Step 4: Run** `test-mode` and `demo-seeds` tests — PASS.
- [ ] **Step 5: Write `scripts/test-reserva-de-teste.cjs`** on the pattern of `scripts/test-whatsapp-booking-rpc.cjs`: inside one transaction that is rolled back, insert a booking for an `is_demo` restaurant with `is_test: false` and assert it reads back `true`; insert one for a real restaurant with `is_test: true` and assert `false`; update `is_test` on the first and assert it stays `true`.
- [ ] **Step 6: Ask Stefano for the OK**, apply the migration to production, run the script (expect "3 de 3"), run `npm run audit:migrations` (expect no difference).
- [ ] **Step 7: Commit** `feat(teste): reserva de restaurante de teste nasce marcada (is_test) + regra de envio`.

### Task 5: No usage, no cron work, for test data

**Files:**
- Modify: `api/_app/_lib/usage-tracking.js:60` (`trackUsage`), `api/_app/_crons/send-reminders.js:123,316`, `api/_app/_crons/check-late-reservations.js:56,124`, `api/_app/_crons/update-churn-scores.js:66,125`, `api/_app/_crons/pre-reservation-upsell.js`, `api/_app/_crons/send-surveys.js`, `api/_app/_services/feedbackService.js` (their reservation queries)
- Create: `api/_app/__tests__/reservas-de-teste-guarda.test.js`

**Decision that narrows the spec's 5.3:** crons and outbound paths skip `is_test` rows. The panel, analytics and snapshot of the test restaurant itself **do** show them; that is what the visitor looks at. A real restaurant never has `is_test` rows (the trigger sets the flag only for `is_demo`, and promotion deletes them), so its numbers need no filter.

- [ ] **Step 1: Failing guard test** — a static test, in the style of `paletteConsistency.test.ts`: for every file under `api/_app/_crons/` and for `feedbackService.js` whose source contains `.from('reservations')`, the source must contain `.eq('is_test', false)`; a small allow-list with a written reason is permitted (`cleanup-expired-demos.js`). Plus: `trackUsage('demo-id', 'whatsapp_reservation')` writes nothing when `isTestRestaurant` is true.
- [ ] **Step 2: Run** — FAIL (lists each file). **Step 3: Add the filter** to each query and the early return in `trackUsage`. **Step 4: Run** the guard and `npx jest --forceExit` — PASS.
- [ ] **Step 5: Commit** `fix(teste): crons e uso ignoram reserva de teste`.

### Task 6: No message leaves a test to a stranger

**Files:**
- Modify (each call site asks `guestSendAllowed` / `guestEmailAllowed` first and skips the send with one `logger.info('Test mode: guest send suppressed')`): `api/_app/_lib/tool-handlers.js:433`, `api/_app/_services/whatsapp/reservation-tools.js:639,1089`, `api/_app/elevenlabs-webhook.js:679`, `api/_app/portal.js:671,699,709`, `api/_app/reservations.js:465,488,503,722,791`, `api/_app/_services/dashboard/reservation-actions.js:166`, `api/_app/waitlist.js:181`
- Create: `api/_app/__tests__/envio-em-modo-teste.test.js`

**Interfaces:**
- Consumes: Task 4's `guestSendAllowed`, `guestEmailAllowed`.
- Produces: in `tool-handlers.js` `createReservation`, a suppressed send makes `whatsappAccepted` false, so the voice reply does not promise a WhatsApp message. Tool results gain `test_mode: true` when a send was suppressed (Part C shows it on the panel).

Not changed: the reply of the AI to an inbound WhatsApp message (it answers the sender) and the first template of `demo-send-whatsapp.js` (the one allowed message to a typed number).

- [ ] **Step 1: Failing tests**

```js
test('voice booking in a test restaurant: no WhatsApp template to an unverified number', …)   // Review Focus 1
test('voice booking in a test restaurant: template IS sent to the verified phone', …)
test('booking page of a test restaurant: no guest e-mail, no guest WhatsApp', …)
test('real restaurant: sends exactly as before', …)
// static guard: every file under api/_app (tests and crons excluded) that calls
// sendTemplateMessage, sendWhatsAppMessage, sendReservationConfirmation or a
// send…Email to a guest contains "guestSendAllowed" or "guestEmailAllowed",
// or is in an allow-list with a reason (owner alerts, prospecting, campaigns
// that Task 5 already excludes by query).
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** at each call site. **Step 4: Run** the file and `npx jest --forceExit` — PASS.
- [ ] **Step 5: Commit** `fix(teste): nenhuma mensagem de teste sai para quem não é o visitante`.

### Task 7: A phone is the visitor's only after it replies

**Files:**
- Modify: `api/_app/demo-send-whatsapp.js` (after the template send, near line 233), `api/_app/_lib/channels/message-processor.js` (the demo branch near lines 196-208)
- Test: `api/_app/__tests__/demo-whatsapp-test.test.js`, `api/_app/__tests__/whatsapp-flow.test.js` (or the message-processor test that covers the demo branch)

**Decisions:**
- `demo-send-whatsapp.js` keeps binding the session as today (the reply must reach the demo) and also writes `demo_test_phone = <typed phone>`, `demo_test_phone_verified_at = null`. Typing a new number clears the old verification.
- `message-processor.js`: when an inbound message resolves to a session bound to an `is_demo` restaurant and `samePhone(sender, demo_test_phone)`, set `demo_test_phone_verified_at = now()` if it is null, and call `_resetCache` for that id.
- The response of `demo-send-whatsapp` gains `verified: false`; `GET /api/demo/session` gains `test_phone_verified: boolean`.

- [ ] **Step 1: Failing tests**

```js
test('sending the test stores the phone as unverified', …)
test('typing another number clears a previous verification', …)
test('an inbound reply from that phone marks it verified, once', …)
test('an inbound message from a different phone does not verify', …)
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** both files and `npx jest --forceExit` — PASS.
- [ ] **Step 5: Commit**, run both full suites, open the Part B pull request, merge on green, promote main.

---

# Part C — Phase 1: the chat on the real engine (one pull request)

### Task 8: `demo-web-chat` endpoint

**Files:**
- Create: `api/_app/demo-web-chat.js`, `api/_app/__tests__/demo-web-chat.test.js`
- Modify: `api/_app/_lib/channels/receiver-identity.js:5-15` (`normalizedReceiver`: provider `web` accepts only the literal receiver `'web'`), its test, the routes file, `api/_app/_lib/rate-limit.js` (key `demo-web-chat`: 10 per 60 s, the same as `chat`)

**Interfaces:**
- Produces: `POST /api/demo/web-chat` body `{ token: string, message: string (1..500), message_id: string (UUID from the client) }` → `200 { reply: string, booking: null | { reservation_id, date, time, party_size, customer_name }, test_mode_notice: null | string }`. `404` for a token that is not an unexpired test restaurant. `429` over the minute limit or over 150 messages per token per day (counter in Redis via `createRedisClient`, in memory without Redis).
- Consumes: `processWithAI(userMessage, session, conversationHistory, inboundContext)` (`conversation.js:404`); `getOrCreateSession(senderPhone, conversationId, scope)`, `setSessionRestaurant`, `updateSessionConversationHistory` (`whatsapp-sessions.js`); `inboundIdentity('web', 'web', phone)`; `bookingExternalId` (`booking-intent.js:11`); Task 4's `verifiedTestPhone`, `placeholderPhone`.

**How a request runs:**
1. Load the test restaurant by token.
2. `senderPhone = (await verifiedTestPhone(id)) || placeholderPhone(token)`.
3. Session: `getOrCreateSession(senderPhone, 'web:' + id, inboundIdentity('web','web',senderPhone))`, bound with `setSessionRestaurant`; set `session.inbound_provider = 'web'`, `session.inbound_receiver = 'web'`.
4. `inboundContext = { providerName: 'web', receiver: 'web', messageId: message_id, timezone, language, reservationSettings, averageDiningDurationMinutes }` from the restaurant config, as `message-processor.js` builds it.
5. `reply = await processWithAI(message, session, session.conversation_history, inboundContext)`; store the history as the WhatsApp path does.
6. `booking`: look up `reservations` by `restaurant_id` and `external_id = bookingExternalId(inboundContext, id)`; return it when found.
7. `test_mode_notice`: when a booking was made and the phone is the placeholder, the localized line "em produção, a confirmação iria para o WhatsApp do cliente".

When the visitor verifies a phone in the middle of a chat, the sender changes from the placeholder to that phone, so a new session starts and the chat history begins again. That is accepted; the bookings already made stay on the panel.

`reservation-tools.js` needs no change: its provider check (lines 536-541) covers only `meta` and `twilio`, and `bookingExternalId` accepts any non-empty provider.

- [ ] **Step 1: Failing tests** (mock `processWithAI`, sessions and supabase)

```js
test('404 for unknown, expired, or real-restaurant token', …)              // Review Focus 4
test('uses the placeholder phone when no phone is verified', …)
test('uses the verified phone when there is one', …)
test('passes provider web, receiver web and the client message id to the engine', …)
test('returns the booking the engine created for this message', …)
test('the same message_id twice yields one booking lookup key', async () => {
  // both calls → same external id → engine idempotency returns one row     // Review Focus 2
});
test('429 after 150 messages in a day for one token', …)
test('inboundIdentity accepts web/web and rejects web with another receiver', …)
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** the files and `npx jest --forceExit` — PASS.
- [ ] **Step 5: Commit** `feat(demo): o chat do demo roda no motor real e a reserva é salva`.

### Task 9: The demo chat uses it, and the panel labels the bookings

**Files:**
- Modify: `client/src/components/demo/DemoWhatsAppSim.tsx:107-123`, `client/src/components/demo/ConversaPrimeiro.tsx`, the reservations list used by `DemoDashboard.tsx`, the reservation type, i18n files (PT, EN, ES)
- Test: `client/src/components/demo/__tests__/ConversaPrimeiro.test.tsx`, the list's test

**Decisions:**
- With a demo token and `persona: 'recepcionista'`, `DemoWhatsAppSim` posts to `/api/demo/web-chat` with a fresh `message_id` (`crypto.randomUUID()`) per message and no client-side history. Preset demos (`preset_key`, no row) and the manager chat stay on `/api/demo-chat`.
- `onBooking` receives `{ date, time, partySize, name }` mapped from the new `booking`, so `ConversaPrimeiro`'s payoff is unchanged. After a booking, the dashboard refetches its reservations.
- Rows with `is_seed` show a chip "exemplo"; rows with `is_test` and not `is_seed` show "teste". Chip colour per `DESIGN.md` (a neutral state, not the action colour).
- `test_mode_notice`, when present, shows as one muted line under the AI's reply.
- The `recepcionista` branch and the `[[BOOKED|…]]` marker in `api/_app/demo-chat.js` are removed only if no preset uses them; otherwise they stay for presets. Check `preset_key` handling before deleting.

- [ ] **Step 1: Failing tests** — token demo posts to `/api/demo/web-chat` with a `message_id`; preset demo still posts to `/api/demo-chat`; a returned booking triggers the payoff; a row with `is_test` renders "teste" and one with `is_seed` renders "exemplo".
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `cd client && npx vitest run` — PASS.
- [ ] **Step 5: Commit** `feat(demo): reserva do teste aparece no painel com etiqueta`.

### Task 10: Real walkthrough

**Files:**
- Modify: `scripts/e2e-demo/funnel.mjs`, `scripts/e2e-demo/restaurante-novo.mjs`, `scripts/e2e-demo/README.md`

- [ ] **Step 1:** Update both scripts: after the chat books, assert that the reservation exists in the panel with the "teste" chip, on the date the visitor asked for, and that a second identical send makes no second row.
- [ ] **Step 2:** Run both full suites, open the Part C pull request, merge on green, promote main.
- [ ] **Step 3:** Run both scripts against production (they create a real demo and spend LLM calls; see the README). Expected: all steps green.
- [ ] **Step 4 (with Stefano's phone):** on a fresh demo, type his mobile in "No meu WhatsApp", book in the web chat **before** replying → no confirmation arrives, and the chat shows the "Em produção…" line. Reply on WhatsApp with a normal sentence, then book **in that WhatsApp conversation** → the booking appears on the panel with "teste" and the confirmation arrives on his phone only. *(Reworded 20/12: the web chat never sends; see README section 10.)* Also check: a tap on the template's quick-reply button alone does not verify the phone.
- [ ] **Step 5:** Record the results in the spec (`README.md`, a "Phase 1 and 2 result" line) and in project memory.

---

## What Plan 2 will cover

Phase 3 (the "Ligar" door for every visitor, or the fallback), phase 4 (promotion of the same row, including the list of tables that test mode writes to), phase 5 (confirmation cards) and phase 6 (checklist, funnel events, removal of `convert`). It is written after Part A's result and Part C's walkthrough.
