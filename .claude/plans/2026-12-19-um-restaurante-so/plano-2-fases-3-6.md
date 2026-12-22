# Um restaurante só — Plan 2 (phases 3, 4, 5, 6) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every visitor can call the receptionist from the demo, and "Ficar com ela" turns that same test restaurant into the owner's real one, with no second row and no test data left.

**Architecture:** One SQL function, `promote_test_restaurant`, does the whole change of state in one transaction: it patches the row, replaces the example tables, deletes the test data and creates the setup steps. `POST /api/demo/promote` validates the confirmation sheet, builds a small patch, calls the function and then runs the setup steps that sign-up already uses. Phase 3 opens the voice door before it; phases 5 and 6 add the cards before the tests and the checklist after the promotion.

**Tech Stack:** Node 22 on one Vercel function (`api/_app`), Supabase Postgres, React 19 + Vite (`client/`), Jest and Vitest, ElevenLabs conversational agents, Meta WhatsApp Cloud API, PostHog.

**Spec:** `.claude/plans/2026-12-19-um-restaurante-so/README.md`. Its section 10 wins over sections 5 to 9 where they differ. Plan 1 (phases 0 to 2) is live.

## Global Constraints

- Branch from `origin/main`. File facts in this plan were read at `ffe65682`.
- Backend code lives in `api/_app/`. A new route needs an entry in `api/_app/routes.js` and, for a `/api/demo/…` address, a pattern in `api/_app/router.js`. No file directly under `api/`.
- One pull request per part (A to D), plus one later pull request (part E). No preview builds. Merge when the pull request's own checks pass and `gh pr checks` shows nothing pending. Production is promoted by hand after main is green.
- **A migration reaches production only with Stefano's OK, given for that migration.** Apply the file itself. The pull request that calls a new SQL function is not merged before the function is in production and `npm run audit:migrations` passes.
- A new SQL function uses `SET search_path TO ''` and is executable by `service_role` only, as `create_onboarding_restaurant` is.
- Every query is scoped by restaurant. `whatsapp_sessions` of a web chat and `agent_conversations` use other keys: see Task 5.
- Logging uses `createSecureLogger`. Never log a phone number, a demo token, a code or a secret.
- `is_demo` keeps its name. The rule "one real restaurant per user" stays.
- UI follows `DESIGN.md` (Liquid Glass v2): state colours are emerald, amber and red, never burgundy; no cold colours; no `font-bold` on `font-serif`; no emoji as icons. Strings in PT, EN and ES.
- Commit messages in Portuguese, in the repository's style.
- Tests: `npx jest api/_app/__tests__/<file>.test.js --forceExit`; `cd client && npx vitest run <path>`; full suites before each pull request.
- Unit tests mock the database, and a mocked test once hid a constraint that broke production. So each SQL function has a proof script that runs on a real database inside `BEGIN … ROLLBACK`.

## Review Focus

1. The owner double-clicks "confirm", or the connection drops and the page retries. Expected: one restaurant, and the second answer leads to the panel. Pinned in Tasks 5, 7 and 8.
2. The confirmation sheet sends its own default values (largest group 12, 30 days ahead). Expected: the values the test restaurant already holds survive. Pinned in Task 7.
3. A chat answer is still being written when the owner confirms. Expected: no test booking appears in the real panel. Pinned in Task 7.
4. A forwarded preview link: a stranger types the lead's phone, and the lead answers "quem é?". Expected: the stranger cannot take the restaurant. Pinned in Tasks 4 and 6.
5. The visitor comes back on day 8. Expected: the page loads with their bookings and "Ficar com ela"; only the tests are closed. Pinned in Task 8.

## Calls made in this plan (Stefano can overrule each)

1. **A cap on the cost of voice tests:** 100 demo calls a day in total, on top of 10 per demo. With the 180-second limit, the worst day is 300 minutes. The number is one constant.
2. **The phone is verified by a code**, not by any reply. The page shows four digits and the visitor sends them from their WhatsApp. This closes open decision 1 of the design, and phase 4 needs it, because the verified phone now decides who may keep a preview.
3. **The example tables are never kept.** The owner confirms a layout on the sheet, and it replaces the eight example tables. Until phase 5 nothing in the demo changes tables, so nothing is lost.
4. **No new column for the prospecting lead.** The server already writes `scraped_data.prospect_lead_id` on every preview and strips it from anything a browser sends. The design asked for a column; this field does the same job.
5. **What promotion deletes.** The design names bookings, chat, WhatsApp and call logs, usage and guest memories. Task 5 also deletes the other rows a test can leave: waiting list, service records, customer scores and notes, consents, alerts, briefings, push subscriptions, message queues and the automatic summary of the bookings. It keeps the knowledge about the restaurant. A read of production on 21 December found no demo rows in most of these tables.
6. **No demo token in analytics.** The link now gives the right to keep the restaurant, so PostHog must not receive it.

---

## File map

| File | Responsibility |
|---|---|
| `client/src/components/demo/TesteAgora.tsx` (new) | The three doors: chat, call, own WhatsApp |
| `supabase/migrations/<ts>_promover_restaurante_de_teste.sql` (new) | `promote_test_restaurant`, `demo_test_code` |
| `supabase/migrations/<ts>_cartoes_do_teste.sql` (new) | `confirm_test_restaurant`, `demo_cards_confirmed_at` |
| `scripts/prova-promocao.cjs`, `scripts/prova-cartoes.cjs` (new) | Proof of each SQL function, rolled back |
| `api/_app/_lib/onboarding-input.js` (new) | Validation, tables, greetings and live progress, shared by sign-up and promotion |
| `api/_app/_lib/promotion-patch.js` (new) | Which fields a promotion may change |
| `api/_app/_lib/preview-owner.js` (new) | Who may keep a prospecting preview |
| `api/_app/demo-promote.js` (new) | `POST /api/demo/promote` |
| `api/_app/demo-confirm-cards.js` (new) | `POST /api/demo/confirm-cards` |
| `client/src/components/demo/CartoesDeConfirmacao.tsx` (new) | The four cards |
| `client/src/components/dashboard/ParaAtenderDeVerdade.tsx` (new) | The two-item checklist |
| `api/_app/onboarding/complete.js`, `api/_app/demo/index.js`, `api/_app/_lib/test-mode.js`, `client/src/pages/{DemoDashboard,Onboarding,Welcome,Dashboard}.tsx` | Changed as each task says |

---

# Part A — Phase 3: "Ligar" for every visitor (one pull request)

**Gate before this part is merged:** one real spoken call on a demo with `?ligar=1`, by a person. Only text mode is proven today. Pass = the caller hears the restaurant's name, a booking is read back and, after the yes, it appears on the panel with "teste". If the audio fails, stop and use the fallback of design section 5.5.

### Task 1: The voice door is safe to open

**Files:**
- Modify: `api/_app/_services/conversationLogger.js` (start of `ingestCompletedConversation`), `api/_app/demo-voice-session.js`, `api/_app/_lib/rate-limit.js`
- Test: `api/_app/__tests__/demo-voice-session.test.js`, `api/_app/__tests__/conversation-logger-test-agent.test.js` (new)

**Interfaces:**
- Produces: rate-limit key `demo_voice_test_global` (24 h, 100). Refusals of `GET /api/demo/voice-session` carry `code`: `DEMO_NOT_FOUND` (404), `DEMO_LIMIT` (429), `RATE_LIMIT` (429), `GLOBAL_LIMIT` (503), `UNAVAILABLE` (502 and 503).

By the code, the end-of-call event of the test agent finds no restaurant, throws, and `elevenlabs-post-call.js` answers 500. Repeated 5xx answers can make ElevenLabs stop delivering these events for the real agents too. The logs of 21 December do not show this error, so it is a risk to close, not a fault seen.

- [ ] **Step 1: Write the failing tests**

```js
test('test agent event is acknowledged and writes nothing', async () => {
  process.env.ELEVENLABS_TEST_AGENT_ID = 'agent_test';
  expect(await ingestCompletedConversation({ conversation_id: 'c1', agent_id: 'agent_test', status: 'done' }))
    .toEqual({ ingested: false, reason: 'test_agent' });   // and no database call
});
test('the total daily cap answers 503 GLOBAL_LIMIT and never calls ElevenLabs', …)
test('the per-demo cap answers 429 DEMO_LIMIT and does not use up the total cap', …)
```

- [ ] **Step 2: Run both files** — expect FAIL.
- [ ] **Step 3: Implement.** Check the total cap after the per-demo cap and before the `fetch`, with `checkRateLimit('voice-test-global', 'demo_voice_test_global')`; log an error when it trips, as `demo-send-whatsapp.js:145` does.
- [ ] **Step 4: Run both files** — expect PASS. **Step 5: Commit** `fix(demo-voz): teto diário total e evento de fim de chamada do agente de teste`.

### Task 2: Three doors, "Teste agora"

**Files:**
- Create: `client/src/components/demo/TesteAgora.tsx`, `client/src/components/demo/__tests__/TesteAgora.test.tsx`
- Modify: `client/src/components/demo/DemoCallButton.tsx` (drop the `enabled` prop and `?ligar=1`), `client/src/components/voice/useVoiceAgent.ts`, `client/src/components/onboarding/folha/TalkToReceptionist.tsx`, `client/src/pages/DemoDashboard.tsx` (near line 376)

**Interfaces:**
- Produces: `TesteAgora({ demoToken, restaurantId, restaurantName, lang, closed, onOpenChat })`. `closed: boolean` shows the doors as closed, with "O teste terminou. Fique com ela para continuar." Phase 4 passes it for an expired demo; part A passes `false`.
- Produces: `VoiceSessionError extends Error { code: string }`, thrown by the session source of `DemoCallButton`; `useVoiceAgent` exposes `errorCode: string | null`.

- [ ] **Step 1: Write the failing tests**

```tsx
it('shows chat, call and WhatsApp for a token demo, without ?ligar=1', …)
it('shows no door for a demo without a token', …)
it.each([['DEMO_LIMIT', /limite de hoje/i], ['RATE_LIMIT', /um minuto/i], ['GLOBAL_LIMIT', /mais tarde/i],
  ['DEMO_NOT_FOUND', /venceu/i], ['UNAVAILABLE', /mais tarde/i]])('says why the call did not start: %s', …)
it('a refused microphone says how to allow it', …)
it('closed: no door can be used and the reason is on the screen', …)
```

- [ ] **Step 2: Run them** — expect FAIL. **Step 3: Implement.** The chat door reopens `ConversaPrimeiro`; the WhatsApp door is `TestarNoMeuWhatsApp`, unchanged. After a call that ended with a booking, refresh the demo session, so the booking appears.
- [ ] **Step 4: Run them, then check the page** at 390 px and 1440 px in the browser. **Step 5: Commit** `feat(demo): as três portas do teste, com a ligação para todos`.

**Part A done when:** the full suites pass, the spoken call passed, and `scripts/e2e-demo/voz-teste.mjs` passes on production after the promotion on Vercel.

---

# Part B — Phase 4: promotion of the same row (one pull request)

Order: Tasks 3 to 8, then **stop for Stefano's OK on the migration**, apply it, then merge.

### Task 3: Shared sign-up code leaves `complete.js`

**Files:**
- Create: `api/_app/_lib/onboarding-input.js`, `api/_app/__tests__/onboarding-input.test.js`
- Modify: `api/_app/onboarding/complete.js`

**Interfaces (moved, behaviour unchanged):**
- `parseOnboardingInput(body) → { errors: FieldError[] } | { input }`; `input` holds the trimmed, checked fields, `countryIso` and `businessHours`
- `buildTables(areas) → Array<table row without restaurant_id>` (four default tables when empty)
- `voiceMessages(restaurantName, language) → { greeting, farewell, locale }`
- `generateUniqueSlug(name, client) → Promise<string>`
- `setupProgress(req, res)`; `runSetupSteps({ restaurantId, userId, progress }) → Promise<setup>`

- [ ] **Step 1: Run** `npx jest api/_app/__tests__/onboarding-complete.test.js --forceExit` and note the count.
- [ ] **Step 2: Write tests for the new module.** They must pin: `@demo.seatable.one` refused as e-mail; an unsupported country refused; no areas gives 4 tables of 4 seats; `voiceMessages('Cantina','pt').greeting` contains "Cantina".
- [ ] **Step 3: Move the code.** No rule changes in this task. `complete.js` imports it all.
- [ ] **Step 4: Run both files** — the old count still passes, with no edit to the old test file. **Step 5: Commit** `refactor(onboarding): validação e etapas viram módulo compartilhado`.

### Task 4: The phone is verified by a code

**Files:**
- Modify: `api/_app/demo-send-whatsapp.js`, `api/_app/_lib/test-mode.js`, `api/_app/_lib/channels/message-processor.js` (near line 492), `client/src/components/demo/TestarNoMeuWhatsApp.tsx`
- Test: `demo-phone-verify.test.js`, `test-mode.test.js`, `TestarNoMeuWhatsApp` tests
- The column `demo_test_code text` comes with the migration of Task 5.

**Interfaces:**
- `POST /api/demo-send-whatsapp` → `data.code: "4821"` (four digits, from `crypto.randomInt`), stored with the phone. A new phone gets a new code; the same unverified phone keeps its code.
- `verifyTestPhoneOnReply(restaurantId, sender, text) → Promise<'verified' | 'not_a_code'>`. It verifies only when the text, without spaces, equals the stored code. The write stays conditional: still a demo, same phone, same code, still unverified.

- [ ] **Step 1: Write the failing tests**

```js
test('a reply that is not the code does not verify: "quem é?"', …)
test('the code from another phone does not verify', …)
test('" 48 21 " from the stored phone verifies once', …)
test('a message that is only the code gets a fixed answer and never reaches the AI', …)
test('a phone verified before this change stays verified', …)
```

- [ ] **Step 2: Run** — expect FAIL. **Step 3: Implement.** The page shows "Responda no WhatsApp com o código 4821". The fixed answer is "Pronto, este é o seu número de teste. Faça uma reserva por aqui." in the restaurant's language. A normal reply without the code still talks to the AI; only the confirmations wait for the code.
- [ ] **Step 4: Run** — expect PASS. **Step 5: Commit** `fix(teste-whatsapp): telefone só é do visitante com o código da página`.

### Task 5: The SQL function that promotes

**Files:**
- Create: `supabase/migrations/<ts>_promover_restaurante_de_teste.sql`, `scripts/prova-promocao.cjs`
- Modify: `scripts/schema-snapshot.json`

**Interfaces:**
- `public.promote_test_restaurant(p_token uuid, p_owner uuid, p_customer_email text, p_patch jsonb, p_tables jsonb) RETURNS jsonb`
  - `{"status":"promoted","restaurant_id":…}`
  - `{"status":"owner_has_restaurant"}` when `p_owner` already owns a row. Nothing changes.
  - `{"status":"not_found"}` when no row has this token and `is_demo = true`. **Expiry is not checked.**

Order inside the one transaction:

1. Take the owner lock that sign-up uses: `pg_advisory_xact_lock(hashtextextended(p_owner::text, 119))`. Then check the owner, then lock the row with `FOR UPDATE`.
2. Delete the test data of this restaurant. Each table is listed with its real key:

| Key | Tables |
|---|---|
| `restaurant_id`, first (it blocks the delete of bookings) | `public.guest_feedback` |
| `restaurant_id` | `public`: `reservations`, `service_records`, `waitlist`, `usage_tracking`, `guest_memories`, `manager_conversations`, `manager_alerts_log`, `briefings_log`, `manager_whatsapp_messages`, `reservation_whatsapp_messages`, `ml_interventions`, `customer_push_subscriptions`, `whatsapp_test_messages`, `whatsapp_inbound_replies`, `keypad_reservation_actions`, `upsell_messages_log`, `customer_consent`, `campaign_recipients`, `revenue_records`, `restaurant_wiki_pages`; `restaurant`: `customer_ltv`, `customer_notes`, `survey_responses`, `ai_generation_events`, `proactive_comms_queue` |
| `restaurant_id`, or `inbound_receiver = 'web:' ‖ id` | `public.whatsapp_sessions` (a web chat session has no `restaurant_id`) |
| `restaurant_info_id` | `public.agent_conversations` |
| `id` | `public.restaurant_registry` (the WhatsApp test leaves an inactive row, and the setup step does `ON CONFLICT DO NOTHING`, so the real restaurant would stay unreachable while the step says ok) |

`restaurant_wiki_pages` is a summary that a scheduled job writes from the bookings, so it is deleted and written again from real ones.

**KEEP list.** Knowledge about the restaurant: `manager_memory`, `restaurant.learning_interviews`, `restaurant_intelligence` (in `public` and in `restaurant`). Written by this function: `public.tables`, `public.onboarding_setup_steps`. Only a logged-in owner or a real provider can fill these, so a test has no row in them: `public`: `subscriptions`, `pos_menu_items`, `waha_events`, `stripe_deposit_routing_events`, `public_booking_deposits`, `hosted_reservation_deposits`, `referrals`; `restaurant`: `coupons`, `events`, `event_bookings`, `restaurant_members`, `voice_ab_tests`, `voice_experiments`, `retention_campaigns`, `campaign_automations`, `campaign_templates`, `automation_send_log`, `api_keys`, `webhook_subscriptions`, `pos_connections`, `stripe_connect_accounts`, `instagram_video_jobs`, `scheduled_instagram_posts`, `instagram_connections`, and the unused `restaurant.whatsapp_sessions` and `restaurant.reservations`.

3. Replace `public.tables` with `p_tables`.
4. Update the row with `p_patch`, but only these keys, and raise an error for any other: `restaurant_name, restaurant_type, slug, city, country, timezone, phone, email, business_hours, table_configuration, agent_language, ai_config, ai_personality, metric_profile, restaurant_profile`.
5. Set `user_id = p_owner`, `is_demo = false`, `is_active = true`, `onboarding_completed = true`, `demo_converted_at = now()`. Clear `demo_token`, `demo_expires_at`, `demo_test_phone`, `demo_test_phone_verified_at`, `demo_test_code`, `demo_contact_email`, `demo_contact_name`.
6. Insert the four `onboarding_setup_steps` rows exactly as `create_onboarding_restaurant` does. The later step reads them with `INTO STRICT`.

Bookings are deleted before the flip on purpose: the `is_test` trigger does not run when `is_demo` changes.

- [ ] **Step 1: Write `scripts/prova-promocao.cjs`** in the form of `scripts/test-reserva-de-teste.cjs` (one transaction, rolled back). It creates two test restaurants, A and B, with rows in every table of the delete list and in `manager_memory`, promotes A, and checks:

```
ok - promoted: same id, is_demo false, owner set, token empty
ok - an expired test restaurant is promoted too
ok - a second call with the same token: not_found, still one row
ok - an owner who already has a restaurant: owner_has_restaurant, A unchanged
ok - scraped_data, reservation_settings, menu_url and website of A unchanged
ok - every table with a restaurant key is in the DELETE list or in the KEEP list
ok - no table of the DELETE list holds a row of A; manager_memory of A is still there
ok - no web chat session, voice log or registry row of A
ok - every row of B is still there
ok - a patch with "user_id" or "scraped_data" raises an error
ok - apply_onboarding_database_step works on A for both database steps, and the registry row is active
```

The script holds both lists. The sixth check reads all base tables with a `restaurant_id`, `restaurant_info_id` or `restaurant_config_id` column from `information_schema`, and fails when one is in neither list. So a table added later needs a decision. With `--sql` the script prints the single-connection checks as one SQL block that raises an error on a failure and always rolls back.

- [ ] **Step 2: Write the migration. Step 3: Run the proof** on a local or branch database with `PGHOST=… node scripts/prova-promocao.cjs` — every line `ok`. Two calls at the same time for the same owner need two connections; the script proves that only one returns `promoted`, on its own throwaway database, never on production.
- [ ] **Step 4: Commit** `feat(promocao): função única que torna real o restaurante de teste`. Do not apply it to production here.

### Task 6: Who may keep a preview

**Files:**
- Create: `api/_app/_lib/preview-owner.js`, `api/_app/__tests__/preview-owner.test.js`
- Modify: `api/_app/demo/index.js` (`handleSession`), `client/src/pages/DemoDashboard.tsx`

**Interfaces:**
- `canKeep(row) → Promise<{ allowed: true } | { allowed: false, reason: 'lead_phone_required' | 'lead_without_mobile' }>`. A row without `scraped_data.prospect_lead_id` and without a `previa+…@seatable.one` e-mail is self-made: allowed. Otherwise compare the verified test phone with `prospect_leads.whatsapp_phone` through `samePhone`. Never use `prospect_leads.phone`: it can be a landline.
- `GET /api/demo/session` returns `keep` with that shape.

- [ ] **Step 1: Write the failing tests**

```js
test('self-made: allowed', …)
test('preview + verified lead phone, with and without the ninth digit: allowed', …)
test('preview + lead phone typed but not verified: lead_phone_required', …)
test('preview + another verified phone: lead_phone_required', …)
test('lead missing or without whatsapp_phone: lead_without_mobile', …)
test('database error: refused, never allowed', …)
```

- [ ] **Step 2: Run** — expect FAIL. **Step 3: Implement.** On the page, `lead_phone_required` leads to the WhatsApp door, with the reason. Both reasons also offer "Criar a minha", which posts the same name, city and `scraped_data` to `/api/demo/create` (it strips the lead id) and opens the new test.
- [ ] **Step 4: Run** — expect PASS. **Step 5: Commit** `feat(promocao): prévia só fica com o telefone do lead`. No preview exists today and their creation is off, so there is no live check to do.

### Task 7: `POST /api/demo/promote`

**Files:**
- Create: `api/_app/demo-promote.js`, `api/_app/_lib/promotion-patch.js`, `api/_app/__tests__/demo-promote.test.js`, `api/_app/__tests__/promotion-patch.test.js`
- Modify: `api/_app/routes.js`, `api/_app/router.js`, `api/_app/_lib/rate-limit.js` (`demo_promote`: 10 per hour), `api/_app/_lib/test-mode.js`, `api/_app/_services/whatsapp/reservation-tools.js`

**Interfaces:**
- Consumes: Task 3, Task 5, `canKeep` of Task 6.
- `POST /api/demo/promote`, login required, body = the body of `/api/onboarding/complete`, with `demo_token`. Success is the same JSON or live progress as sign-up.
- Refusals: 400 (field errors, as sign-up); 403 `{ code: 'lead_phone_required' | 'lead_without_mobile' }`; 404 `{ code: 'demo_not_found' }`; 409 `restaurant_already_exists`, as sign-up.
- `buildPromotionPatch(row, input) → patch`.
- `isTestRestaurant(id, { fresh: true })` skips the cache.

What the patch may change:

| Field | Rule |
|---|---|
| name, phone, e-mail, country, city, hours | From the sheet |
| `timezone` | The row's; a new one only when country or city changed |
| `reservation_settings`, `scraped_data`, `menu_url`, `website` | **Never touched.** The sheet does not show them |
| `ai_personality` | Only when the owner chose a voice on the sheet |
| `agent_language` | The row's, unless a voice in another language was chosen |
| `ai_config` | The row's, with a new greeting, farewell, locale and transfer phone (the example greeting is generic English) |
| `restaurant_profile` | Built from the research only when empty |
| `metric_profile` | The row's, plus plan and tax data |
| `restaurant_type` | The row's, unless the sheet holds a valid type. An empty value never becomes `other` |
| `slug` | A new one from the name |

- [ ] **Step 1: Write the failing tests**

```js
test('sheet defaults do not overwrite the row', () => {
  const patch = buildPromotionPatch(rowWithMaxParty8, { ...input, advance_booking_days: 30 });
  expect(patch).not.toHaveProperty('reservation_settings');
  expect(patch).not.toHaveProperty('scraped_data');
});
test('the greeting names the restaurant, in its language', …)
test('401 without login; 404 for an unknown token and for a real restaurant', …)
test('an expired demo is promoted', …)
test('409 with the existing restaurant when the owner already has one', …)
test('setup steps run with the SAME id and the progress events match sign-up', …)
test('a failed voice step still answers success, with the step marked as failed', …)
test('chat tool create_reservation writes nothing for a web session whose restaurant is no longer a test', …)
test('a cached "is a test" answer lives 5 seconds, "is real" 60 seconds', …)
```

- [ ] **Step 2: Run** — expect FAIL. **Step 3: Implement.** The 5-second rule matters because another server instance can still think the new real restaurant is a test, and then it would hold back guest messages. The web-chat check reads `{ fresh: true }` right before the write.
- [ ] **Step 4: Run** — expect PASS. **Step 5: Commit** `feat(promocao): Ficar com ela promove o mesmo restaurante`.

### Task 8: The page before and after login

**Files:**
- Modify: `api/_app/demo/index.js` (`handleSession`), `client/src/pages/DemoDashboard.tsx`, `client/src/hooks/useDemoSession.ts`, `client/src/pages/Onboarding.tsx` (submit, near line 445), `client/src/pages/Welcome.tsx`, `client/src/lib/analytics.ts`, `client/src/lib/sentry.ts`, `api/_app/_crons/cleanup-expired-demos.js`
- Test: `demo.test.js`, `cron-cleanup-expired-demos.test.js`, the page tests

**Interfaces:**
- `GET /api/demo/session` filters on `is_demo = true`, not on expiry, and returns `expired: boolean`; `daysLeft` is never below 0.

- [ ] **Step 1: Write the failing tests**

```
session: an expired demo loads with its bookings and expired: true
session: the token of a real restaurant gives 404
DemoDashboard: expired → doors closed, "Ficar com ela" works
Onboarding: with a demo token, posts to /api/demo/promote and never to /api/demo/convert
Onboarding: 404 demo_not_found → one post to /api/onboarding/complete without the token
Onboarding: 409, or a lost connection after the save → opens the existing restaurant
Onboarding: 403 → shows the reason and "Criar a minha"; it creates nothing by itself
Welcome: an owner who already has a restaurant sees that the test was not kept
analytics: /demo/<token> and ?token=… reach PostHog and Sentry (events and breadcrumbs) as /demo/:token and token=redacted
cleanup: a row that became real during the run is not deleted, and neither is its data
```

- [ ] **Step 2: Run** — expect FAIL. **Step 3: Implement.** The sheet is filled from the row, as today. Remove `demo_token` from `trackDemoCompleted`. The cleanup reads the row again right before the first delete and adds `is_demo = true` to the last one.
- [ ] **Step 4: Run the full suites** — expect PASS. **Step 5: Commit** `feat(promocao): demo vencido ainda pode ficar; cadastro usa a promoção`.

### Task 9: Release of part B

- [ ] **Step 1: Ask Stefano for the OK on the migration**, in plain words: one new column and one new function; no existing row changes.
- [ ] **Step 2:** Apply the file. Run `npm run audit:migrations` and `node scripts/prova-promocao.cjs` (without its two-connection check) against production. Without direct database access, run the block that `--sql` prints through the Supabase connector. It writes only inside a transaction that is rolled back, so it leaves no row. Say this when you ask for the OK.
- [ ] **Step 3:** Merge, wait for a green main, promote on Vercel.
- [ ] **Step 4: Walk it once on production.** Create a new test restaurant, book in the chat and by voice, then keep it with a Google account that owns no restaurant. **Stefano signs in; the agent does not.** Pass = same id before and after, no test or example booking on the real panel, all four setup steps ok, and the booking page opens.
- [ ] **Step 5:** Extend `scripts/e2e-demo/restaurante-novo.mjs` up to the login screen. Ask Stefano before deleting the restaurant of the walkthrough.

---

# Part C — Phase 5: confirmation cards (one pull request)

### Task 10: The cards write to the row

**Files:**
- Create: `supabase/migrations/<ts>_cartoes_do_teste.sql`, `scripts/prova-cartoes.cjs`, `api/_app/demo-confirm-cards.js`, `api/_app/__tests__/demo-confirm-cards.test.js`
- Modify: `api/_app/routes.js`, `api/_app/router.js`, `api/_app/_lib/rate-limit.js` (`demo-cards`: 10 per 60 s), `api/_app/demo/index.js`, `scripts/schema-snapshot.json`

**Interfaces:**
- `POST /api/demo/confirm-cards { token, business_hours, areas, max_party_size, voz_preset }` → `200 { success: true }`; 400 for a bad value; 404 for an unknown, expired or real restaurant.
- `public.confirm_test_restaurant(p_token uuid, p_hours jsonb, p_tables jsonb, p_max_party int, p_personality jsonb) RETURNS boolean`: one transaction, only where `is_demo` and not expired. It replaces the tables, sets `max_party_size` **inside** `reservation_settings`, and stamps the new column `demo_cards_confirmed_at`.
- `GET /api/demo/session` also returns `cards_confirmed: boolean`.

- [ ] **Step 1: Write the failing tests.** They pin: `max_party_size` from 1 to 50; at least one open day; the other keys of `reservation_settings` survive; an unknown `voz_preset` gives 400; the token of a real restaurant writes nothing.
- [ ] **Step 2: Run** — expect FAIL. **Step 3: Implement**, with `buildTables` and the hours check of Task 3.
- [ ] **Step 4:** Run the tests and the proof script. **Step 5: Commit** `feat(demo): cartões confirmados gravam no restaurante de teste`.

### Task 11: The cards on the screen

**Files:**
- Create: `client/src/components/demo/CartoesDeConfirmacao.tsx` and its test
- Modify: `client/src/pages/DemoDashboard.tsx`, `client/src/lib/demoPrefill.ts`

**Interfaces:**
- `CartoesDeConfirmacao({ session, onDone })`. Four cards, one at a time: hours (`HoursEditor`), tables ("mais mesas / menos mesas" over `proporMesas`, or four tables of four, declared as a starting layout), largest group (6, 8, 10, 12, 15, 20) and tone (`VozDaCasa`). Each has "Está certo" and "Ajustar".

- [ ] **Step 1: Write the failing tests**

```tsx
it('confirms all four cards with four taps and no typing', …)
it('sends once, at the end, and a failure keeps the answers and offers "Tentar de novo"', …)
it('"Pular" opens the chat and sends nothing', …)
it('is not shown for a preview, an expired demo, or after it was confirmed', …)
it('the sign-up sheet opens with the confirmed tables and tone already accepted', …)
```

- [ ] **Step 2: Run** — expect FAIL. **Step 3: Implement.** The cards come before `ConversaPrimeiro`. The last test avoids asking the owner twice: when `cards_confirmed` is true, the prefill maps the row's tables to `areas` and its tone to the chosen voice.
- [ ] **Step 4:** Run, then check at 390 px and 1440 px. **Step 5: Commit** `feat(demo): quatro cartões para confirmar com um toque`.

Release: the same order as Task 9, with its own OK for the migration. After release, one chat asks for a table larger than the confirmed limit; the AI must refuse it.

---

# Part D — Phase 6: checklist and measurement (one pull request)

### Task 12: "Para atender de verdade"

**Files:**
- Create: `client/src/components/dashboard/ParaAtenderDeVerdade.tsx` and its test
- Modify: `client/src/pages/Dashboard.tsx` (lines 74, 86 and 655)
- Delete: `client/src/components/dashboard/LaunchChecklistModal.tsx` and its strings

**Interfaces:**
- Consumes: `usePhoneIntegration`, `resolvePhoneSetupState`, `useWhatsAppProvision`. Links to `/host-dashboard/voice-settings` and `/host-dashboard/whatsapp`.
- Phone is done only at `shared_configured`. WhatsApp is done only when `estado === 'ativo' && roteamento_confirmado`. `pending`, `needs_review` and `aguardando_codigo` show "em andamento", in amber.

- [ ] **Step 1: Write the failing tests:** both missing; one done; both done → the card is gone; a status that did not load shows "não foi possível verificar", never "done"; "Agora não" hides it for this browser and restaurant; `?launch=1` shows it again; no item can be ticked by hand.
- [ ] **Step 2: Run** — expect FAIL. **Step 3: Implement. Step 4: Run** — expect PASS. **Step 5: Commit** `feat(painel): checklist do telefone e do WhatsApp pelo estado real`.

### Task 13: Funnel events

**Files:**
- Modify: `client/src/lib/analytics.ts` and the callers below; test in `client/src/lib/__tests__/analytics.test.ts`

**Interfaces:**
- `trackActivation(step: ActivationStep, props?: { via?: 'demo' | 'direct' })`, event name `activation`, with exactly these steps:

| Step | Sent when |
|---|---|
| `restaurant_created` | The demo was created |
| `cards_confirmed` | `confirm-cards` answered success |
| `first_chat_booking` | First chat booking of this demo in this browser |
| `first_call` | First call that connected |
| `whatsapp_test` | The test message was accepted |
| `login` | Return from Google with a pending demo |
| `promoted` | The promotion answered success |
| `phone_connected`, `whatsapp_connected` | The checklist first sees the item done |

- [ ] **Step 1: Write the failing tests:** each step is sent once per restaurant and browser; no event holds a token, phone, e-mail or restaurant name. **Step 2: Run** — expect FAIL. **Step 3: Implement. Step 4: Run** — expect PASS. **Step 5: Commit** `feat(funil): um evento por passo, da criação ao número real`.

After release, check in PostHog that one production walkthrough shows its events. The two numbers to watch are created → first test, and first test → promoted.

---

# Part E — Removal of the old bridge (later, its own pull request)

**Not before 37 days after part B is live**, when the last older demo is gone.

### Task 14: Remove `convert` and the copy code

- [ ] **Step 1:** Check in the production logs that `/api/demo/convert` had no request in 7 days.
- [ ] **Step 2:** Remove `handleConvert` and its route, the `demoKnowledge` blocks in `complete.js`, the calls in `Welcome.tsx`, and their tests. Keep `demo_converted_at`: the promotion writes it.
- [ ] **Step 3:** Run the full suites. **Step 4: Commit** `refactor(demo): sai a ponte antiga entre demo e cadastro`.

---

## Design coverage

| Design | Task |
|---|---|
| 5.2 steps 2, 3, 5, 6 | 10 and 11; 2; 7 and 8; 12 |
| 5.5 limits of the call | 1 |
| 5.6 who is the visitor | 4 |
| 5.7 promotion, previews, expiry, test data, removal | 5 and 7; 6; 8; 5; 14 |
| 5.8 measurement | 13 |

## Not in this plan

- The welcome and nurture e-mails of a demo go to an address nobody verified (open decision 3 of the design).
- The fixed prospecting preview without a demo has no WhatsApp box (open decision 2).
- Briefings of the Manager AI that WhatsApp accepts and does not deliver. This is a separate fault, found on 21 December 2026.
