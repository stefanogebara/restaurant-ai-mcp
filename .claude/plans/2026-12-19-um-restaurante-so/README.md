# Um restaurante só — the demo is the onboarding

**Date:** 2026-12-19 · **Succeeds:** `.claude/plans/2026-08-24-onboarding-do-aha/` (it finishes that plan's open slice 5.6, "promoção atômica")
**Status:** design, waiting for Stefano's approval. Nothing is built.
**Code base read:** `origin/main` at `28e12c87`.

## 1. Intent and why

A visitor creates a restaurant in **test mode** without a login. They test the AI receptionist by chat, by a browser call and on their own WhatsApp. When they choose to keep it, they log in, and **the same restaurant becomes the real one**. Connecting the real phone and WhatsApp numbers is the last step.

Why now:

- The audit of 16 November 2026 found no real owner on the platform. The work that matters is the path to the first paying owner, not more features.
- On a call with Wonderful AI (December 2026), their agent builder went from a one-line description to a working product that could be tested by chat and test calls, with real numbers "later". Seatable has every part of that path, but in two separate flows.
- Today the demo and the onboarding are **two rows** in `restaurant.restaurant_config`. Sign-up creates a second restaurant and copies some fields (`api/_app/onboarding/complete.js:341-357, 676-690`). Test bookings and edits are lost. That copy step already caused a bug (#57: it overwrote edited settings and moved example data into the real panel).
- Each flow lacks what the other has. The demo has chat but no voice, and its chat booking is not saved (`api/_app/demo-chat.js:334-348` parses a `[[BOOKED|…]]` marker and writes nothing). The onboarding has a browser call (`TalkToReceptionist.tsx`) but no chat, and it needs a login, a phone and an e-mail first.

## 2. Goals, non-goals, anti-goals

**Goals**

1. One row per restaurant from the first minute to the paying account.
2. In test mode the visitor uses the **same engines** a real restaurant uses, so what they test is what they get.
3. A booking made in a test is saved and shown on the panel, marked as a test.
4. A browser call to the receptionist works in test mode, before login.
5. Login is asked once, at "Ficar com ela".
6. After promotion, a short checklist leads to the real phone and WhatsApp numbers.
7. The funnel is measured step by step.

**Non-goals**

- Simulated guest calls before go-live (idea 2 of the strategy memo). Separate project.
- New pricing. Promotion gives the same plan the onboarding gives today.
- A chat-style onboarding. Stefano decided on 25 August 2026 that the owner will not type long answers; the onboarding is a confirmation sheet (`FolhaDeConfirmacao.tsx`). This design keeps that.
- Removing `/onboarding` for a logged-in user who has no demo.
- Redesigning the panel or the menu.

**Anti-goals** (the change fails if any of these happens, even if the flow works)

- A message from a test reaches a person who is not the visitor. On 27 November 2026 a test booking sent a WhatsApp confirmation to a stranger.
- An anonymous visitor can run up cost without limit (LLM calls, ElevenLabs minutes, agents created).
- A second restaurant row appears for the same owner.
- The owner's edits or confirmed settings are lost at promotion.
- Example (seed) bookings or test bookings appear in the real panel after promotion (lesson of #57).

## 3. What exists today (facts, with files)

- Demo creation: `api/_app/demo/index.js:128` (`handleCreate`), no auth. Row with `is_demo true`, `demo_token`, `demo_expires_at` +7 days, `is_active true`, `onboarding_completed true`. Seed tables and seed bookings from `api/_app/_lib/demo-seeds.js`.
- Demo chat: `api/_app/demo-chat.js`, its own prompt on the fast model, no tools, no DB write.
- Real WhatsApp engine: `processWithAI` in `api/_app/_services/whatsapp/conversation.js:404`, with tools in `reservation-tools.js`. It reads all config from `restaurant_config`, so it already works for a demo row (see the header of `api/_app/_lib/demo-whatsapp-link.js`).
- WhatsApp test from the demo: `TestarNoMeuWhatsApp.tsx` → `api/_app/demo-send-whatsapp.js` → `vincularTelefoneAoDemo` binds the owner's phone to the demo.
- Voice in the demo: none. `/live-demo` uses one shared agent from an env var.
- Voice in onboarding: a per-restaurant ElevenLabs agent, created in `complete.js` setup steps (`whatsapp_registry`, `voice_agent`, `knowledge_base`, `subscription`; recovery in `api/_app/_services/onboardingRecovery.js`).
- Voice tools: `api/_app/elevenlabs-webhook.js`. `create_reservation` goes through the server read-back gate (`api/_app/_lib/phone-readback.js`, #383).
- Shared-line binding: `api/_app/_lib/shared-voice-binding.js` (bound by called number and conversation id; not usable for a browser call, which has no called number).
- Cleanup: `api/_app/_crons/cleanup-expired-demos.js`, with the ownership guard of #77 and the tables-and-agent rule of #352.
- Conversion: `POST /api/demo/convert` only stamps `demo_converted_at`.
- Real numbers: already after onboarding, in Voice Settings (`PhoneIntegrationPanel`) and WhatsApp Settings.
- Outbound prospecting sends `/demo/:token` links to restaurants. Those links must keep working without login.

## 4. Approaches considered

| | A. One restaurant (chosen) | B. Shorter bridge | C. Login first |
|---|---|---|---|
| What | The demo row is the restaurant in test mode; login promotes the same row | Keep two rows; add call and saved bookings to the demo; copy more at sign-up | Remove the anonymous demo; login, then onboarding in test mode |
| Gain | No copy step; nothing lost; one flow | Smallest change | Simplest code |
| Cost | Largest change: creation, chat, sign-up, cleanup | The copy step stays, with its bug class | Login wall before any value; breaks prospecting links |

Stefano chose **A** on 19 December 2026. It is also the direction he set on 24 August ("promoção em vez de ponte").

## 5. The design

### 5.1 States of a restaurant

`is_demo = true` now means **test mode**. The column keeps its name (about 20 files read it). A restaurant is in exactly one state:

| State | `is_demo` | Owner | Reachable by guests |
|---|---|---|---|
| Test | true | none (token only) | no |
| Real, numbers not connected | false | Google account | booking page and widget only |
| Real, live | false | Google account | phone, WhatsApp, page |

### 5.2 What the visitor sees

1. **"Qual é a sua casa?"** Google search, pick the match (as today).
2. **Confirmation cards.** Three or four cards, each pre-filled from the research, each confirmed with one tap or corrected: opening hours, tables and seats (a default layout, with "mais mesas / menos mesas"), largest group, tone of voice (the existing style choices). No free-text typing is required. *(My proposal. The exact cards are the builder's call within "tap to confirm, typing is the exception".)*
3. **"Teste agora"**, three doors on one screen:
   - **Chat** with the receptionist.
   - **Ligar** — a call from the browser.
   - **No meu WhatsApp** — the existing test on the visitor's own phone.
4. **The panel** shows the bookings made in the tests, with a "teste" label, next to the example bookings (labelled "exemplo").
5. **"Ficar com ela"** → Google login → the confirmation sheet, pre-filled from the same row (phone, e-mail from the Google account, country) → confirm.
6. **"Para atender de verdade"**: a two-item checklist on the panel: connect the phone number, connect WhatsApp. Each item opens the existing settings panel.

### 5.3 Test bookings are saved and marked

- New column `reservations.is_test boolean not null default false`.
- The database layer sets `is_test = true` for every booking created while the restaurant has `is_demo = true`. The caller cannot set or clear it.
- Example bookings from `demo-seeds.js` get the same flag plus the existing seed marker, so the panel can label "exemplo" and "teste" separately. *(If the seed rows have no marker today, the builder adds one.)*
- Every report, cron and outbound message skips `is_test` rows. A guard test fails if a query that feeds a guest message or a revenue number does not filter them. The builder lists the queries first; at least: reminders, late-reservation check, feedback, campaigns, churn and LTV, usage reporting to Stripe.

### 5.4 Chat in test mode uses the real engine

The web chat becomes one more channel in front of `processWithAI`, with a session keyed by the demo token. The `[[BOOKED|…]]` marker and the separate prompt in `demo-chat.js` go away once this ships. The guest tools (`create_reservation` and the rest) write real rows, which 5.3 marks as tests.

**Whose phone is on a web-chat booking.** The real engine takes the guest's phone from the session sender and refuses a booking without it (`reservation-tools.js:525-526`); that rule does not change. The web-chat adapter supplies the sender: the visitor's verified WhatsApp phone (5.6) when there is one, otherwise a reserved placeholder that is not a dialable number, one per token. The AI does not ask the visitor for a phone in the web chat, the same as on WhatsApp. Because of 5.6, nothing is ever sent to the placeholder.

Limits per token: a cap on messages per hour and per day, and the fast model. The builder sets the numbers from today's `demo-chat` rate limit.

### 5.5 Browser call in test mode: one shared test agent

**Decision:** no ElevenLabs agent is created for a test restaurant. One shared **test agent** serves all of them. At the start of each call the server supplies that restaurant's prompt, first message and language as conversation overrides, and a secret per-call variable that identifies the restaurant to the tool webhook.

- New endpoint (public, rate-limited): given a valid demo token, it returns a signed URL for the test agent plus the overrides, built with `buildPersonaPrompt(config, { channel: 'voice' })`.
- The tool webhook accepts the test agent only for restaurants with `is_demo = true`, resolved from the secret variable. It fails closed for anything else. It never trusts a restaurant id sent by the model.
- The server read-back gate applies as on every voice path.
- Limits: call length cap and calls per token per day.

**This is the one unproven part.** It depends on two ElevenLabs features working together in a signed-URL web session: per-conversation overrides of prompt and first message, and a secret dynamic variable sent only in tool headers. **Phase 0 is a spike that proves or disproves it** with a real browser call against two different test restaurants.

**Fallback if the spike fails:** create a per-restaurant agent lazily, on the first click on "Ligar" (not at demo creation), and let the cleanup cron delete it (it already deletes agents, #352). This costs agents and tools on the ElevenLabs account, where rate limits (429) and leftovers have been a problem, so it is the second choice.

At promotion the restaurant gets its own agent, as onboarding does today.

**Result of the spike (21/12/2026): the shared test agent works.** The proof ran in text mode (`scripts/e2e-demo/voz-teste.mjs`) over the same signed WebSocket and the same overrides as the browser button. No spoken call has been made yet, so the audio path is not proven.

| Pass condition | Result |
|---|---|
| (a) Each call greets with its own restaurant | Pass. "Obrigado por ligar para Zebrallina Kftz 9931" and "… para Bráz Pizzaria - Pinheiros", each with its own opening hours. |
| (b) The tools resolve the matching restaurant | Pass. The webhook loaded restaurant 5e432e2f (Zebrallina) for the Zebrallina call and 7cb37c87 (Bráz) for the Bráz call. Bráz's `check_availability` returned real availability for 22/12 at 20:00. |
| (c) `create_reservation` returns the read-back | Pass. Zebrallina's call read back name, party, date, time and phone, then waited for a yes. No booking was written, because the script stops before the second yes. |
| (d) Without the secret variable the call fails | Pass, at ElevenLabs. The tool call never leaves ElevenLabs: "Missing required dynamic variable: secret__test_token". The webhook's own refusal (404 without a valid token) is covered by unit tests, not by a live request. |

Faults found and fixed on the way:

- The tool secret pasted on Vercel ended with a line break (`openssl … | pbcopy`). ElevenLabs cannot send such a header and failed every tool call in 2 to 5 ms. Fixed in #410: the server trims the secret. Generate it with `openssl rand -hex 32 | tr -d '\n' | pbcopy`.
- A test restaurant is seeded with a generic English greeting. The demo call now uses the restaurant's name in its language (#410).
- ElevenLabs removed the `elevenlabs` speech-recognition provider on 21/12/2026 and refuses an agent update that sends it. Fixed in #411 for the test agent and for new restaurant agents.

The tool secret lives in an ElevenLabs workspace secret (`seatable_test_tool_authorization`, value `Bearer <secret>`), and each tool header holds only `{ "secret_id": ... }` (#412). Checked 21/12/2026 on a live call: the tool authenticates, and the call history shows the header as "REDACTED". ElevenLabs sends the stored value unchanged, so the stored value keeps the `Bearer ` prefix. Test conversations from before #412 (21/12, 13:15 to 14:40 UTC) still show the header value in their history.

### 5.6 No message leaves a test to a stranger

In test mode, outbound WhatsApp (confirmation, reminder, any template) is sent **only** to the visitor's **verified** phone. A phone is verified when it has **replied** to the first test message of "No meu WhatsApp". Typing a number is not enough: today `demo-send-whatsapp.js:229-236` binds the number as soon as the template is sent, and that changes. The first template to a typed number stays as it is today (one message, rate-limited); until that phone replies, the panel shows "responda no WhatsApp para continuar o teste" and nothing else is sent. For any other number, the send is suppressed, and the panel shows "em produção, a confirmação iria para (número)". E-mail confirmations to guests are suppressed the same way. This rule lives in one place in the send path and has its own test.

### 5.7 Promotion

`POST /api/demo/promote` (login required) replaces the role of `convert`:

1. Validate the token; the row must be `is_demo = true` and still exist. **Expiry does not block promotion.** After day 7 the three test doors close, but the page still loads with the visitor's test history and "Ficar com ela", until the cleanup cron removes the row (about day 37). This keeps today's rule that sign-up works on day 8 (`complete.js:337-339`) and avoids a second row.
2. If the account already owns a real restaurant, stop with a clear message (the unique rule "one real restaurant per user" stays).
   **Who may promote** (decided by Stefano, 20 December 2026):
   - A test restaurant the visitor made themselves: whoever holds the link.
   - A test restaurant made by the prospecting agent (`criarPreviaDemo`, `api/_app/_lib/prospecting/prospect-demo.js:259`): **only the lead's phone.** "Ficar com ela" works only when the verified phone of 5.6 is the WhatsApp number the agent wrote to for that lead. A forwarded link can be tested but cannot take the restaurant.
   - Today such a row is tied to its lead only by a placeholder e-mail (`previa+<lead id prefix>@seatable.one`). The row gets an explicit `prospect_lead_id` at creation, and the check reads the lead's contacted number from `prospect_leads` (the builder confirms which column holds the number the agent actually wrote to; `phone` can be a landline).
   - If the phones do not match, or the lead has no usable mobile, the page offers "Criar a minha": a new self-made test restaurant from the same Google place. The preview row stays as it is for the lead.
   - The fixed preview (no row, no token; `prospect-demo.js:240`) stays outside this flow.
3. Take the missing required fields from the confirmation sheet (phone, e-mail, country).
4. One database function, atomic: set the owner, `is_demo = false`, a real slug, clear the demo token and expiry, delete every test artefact of this restaurant (see below), and keep the tables and every confirmed setting.
5. Then run the existing setup steps against the same row, with the existing scorecard and recovery: WhatsApp registry, own voice agent, knowledge base, subscription.
6. The response is the same live progress the onboarding shows today (SSE), ending in the panel with the checklist of 5.2 step 6.

**Test artefacts.** In test mode no usage is tracked or billed (`reservation-tools.js:601`, `elevenlabs-webhook.js:650` skip `is_demo` restaurants), and no customer record (history, LTV, guest memory) is written for an `is_test` booking. At promotion the function deletes, for that one restaurant only: `is_test` bookings, seed bookings, and the chat, WhatsApp and call logs made in test mode. The builder traces the full list of tables these paths write to before phase 4 and adds it to this file. This deletion is product behaviour, approved with this document.

`/api/demo/convert` and the copy code in `complete.js` stay until the last pre-change demo has expired (37 days after release), then they are removed in their own pull request.

### 5.8 Measurement

Events, one per step: restaurant created → cards confirmed → first chat booking → first call → WhatsApp test → login → promoted → phone connected → WhatsApp connected. The analytics client is already loaded on the site. The numbers to watch are created→first test and first test→promoted.

## 6. Constraints

- Vercel spend rules: one function, no preview builds, batch merges. New routes go in `api/_app` and the routes file.
- Voice and prompt changes reach ElevenLabs agents only after promotion on Vercel and a sync.
- Multi-tenant rule: every query is scoped by `restaurant_id`; a test restaurant must never appear in a guest's restaurant selection.
- Design system: `DESIGN.md` (Liquid Glass v2) and its checklist for any new screen.
- Tests first. Model behaviour (does the AI book, does it read back) is checked by a real walkthrough, not by mocks: update the two scripts in `scripts/e2e-demo/`.
- Portuguese first; the cards and labels also need EN and ES strings.

## 7. Phases (each one is a separate, shippable pull request)

| # | Phase | Done when |
|---|---|---|
| 0 | Spike: shared test agent | A browser call reaches two different test restaurants with the right prompt, and a tool call resolves the right restaurant. Result written into this file. |
| 1 | Test bookings | `is_test` exists; the web chat runs on `processWithAI`; a chat booking shows on the demo panel with "teste"; no guest message or report counts it. |
| 2 | No message to a stranger | The single send rule of 5.6 with its test. Ships with or before phase 1. |
| 3 | Browser call in the demo | "Ligar" works before login, with limits. |
| 4 | Promotion | Login promotes the same row; a guard test proves no second row and no test data in the real panel; a prospecting preview is refused for any phone but the lead's. |
| 5 | Confirmation cards | The cards of 5.2 step 2 write to the row. |
| 6 | Checklist and clean-up | The two-item checklist; funnel events; later, removal of `convert` and the copy code. |

Phase 4 is the centre. Phases 1 to 3 already improve the demo if the work stops there.

## 8. Left to the builder

- The exact cards and their copy.
- Rate-limit numbers.
- Where the "teste" and "exemplo" labels sit on the panel.
- The name and shape of the new endpoints and the database function.
- Whether the seed bookings need a new marker.

## 9. Calls made by the designer (Stefano can overrule each)

1. Test and example bookings, and the chat and call logs of the tests, are deleted at promotion, not hidden. No usage is tracked in test mode.
7. A phone counts as the visitor's only after it replies on WhatsApp.
8. A web-chat booking carries the verified phone or a non-dialable placeholder; the engine's phone rule does not change.
9. An expired test restaurant can still be promoted until the cleanup removes it; only the test doors close.

**Decided by Stefano:** approach A (19 December); a prospecting preview can be kept only by the lead's phone (20 December).
2. Login comes after the tests, at "Ficar com ela".
3. The shared test agent is the first choice; a lazy per-restaurant agent is the fallback.
4. The column `is_demo` keeps its name.
5. The "questions" are tap-to-confirm cards, not a chat (follows the decision of 25 August).
6. Promotion gives the plan that onboarding gives today.

## 10. What changed while building Plan 1 (20 December 2026)

Plan 1 (phases 0, 1 and 2) is built on branches `claude/um-restaurante-parte-a` (merged, #387) and `claude/um-restaurante-parte-c` (parts B and C). These points differ from the sections above, and they win where they differ:

- **5.3, who skips test bookings.** Scheduled jobs and every outbound message skip them. The test restaurant's own panel shows them. A real restaurant never has test bookings, so its numbers need no filter.
- **5.4, the web channel.** The receiver is `web:<restaurant id>`, not the bare word `web`, so two test restaurants never share a chat session. After a booking the web chat always shows "Em produção, a confirmação iria para o WhatsApp do cliente." and sends nothing, also when the visitor's phone is verified. The visitor gets a real confirmation when they book on WhatsApp itself.
- **5.5, limits of the voice test.** 3 sessions a minute per IP and 10 a day per demo. The call length cap is set on the agent, by hand, when it is created. The agent must have no call-transfer tool.
- **5.6, who is "not the visitor".** The rule also covers messages to the restaurant's "owner" contact, because in a test restaurant that contact is not the visitor's. A phone is verified by its first text reply that is not an opt-out word (STOP, PARAR, UNSUBSCRIBE) and not another keyword. The WhatsApp test now requires the demo's link token.
- **5.7, usage.** "No usage is tracked in test mode" is best effort: billing for real restaurants starts at once and never waits for the test-mode lookup. The promotion step must also delete, for that restaurant: usage rows, web and WhatsApp chat sessions with their history, and guest memories from test conversations.
- **When the check itself fails** (a database error), the message is not sent, nothing is marked as a test, and jobs that keep a queue try again later.

**Plan 2** (`plano-2-fases-3-6.md`, phases 3 to 6) was written on 21 December 2026 and waits for Stefano's approval. It proposes an answer to open decisions 1 and 5 (the voice part) below, and lists the tables whose test data a promotion deletes (section 5.7).

**Open decisions for Stefano**

1. Verify the visitor's phone by a short code shown on the demo page, in place of "any reply". Today a stranger who answers the unexpected first message becomes verified. The final review recommends the code.
2. The fixed prospecting preview (no demo behind it) no longer shows "Ver no seu próprio WhatsApp", because that test now needs a demo token.
3. The welcome and nurture e-mails of a demo go to an address the visitor typed, which nobody verifies. This is older than this work.
4. Opt-out words: adding SAIR is safe. CANCELAR must not be added; it is a booking word.
5. There is no global cap on what many demos from many IPs can cost. Per demo: 150 chat messages and 10 voice sessions a day.
