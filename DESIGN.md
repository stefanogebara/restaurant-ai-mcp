# Seatable Design System

Single source of truth for visual + brand decisions across the product, marketing, and AI-generated assets. When CLAUDE.md, Tailwind config, and this file disagree, **this file wins** — update the others to match.

---

## Table of contents

1. [Product UI — "Warm Glass"](#product-ui--warm-glass)
   - [Typography](#typography)
   - [Color palette](#color-palette)
   - [Glass surface tiers](#glass-surface-tiers)
   - [Shape language](#shape-language)
   - [WCAG contrast rules](#wcag-contrast-rules)
2. [Liquid Glass v2](#liquid-glass-v2-2026-08-18) — a camada vigente
3. [Brand illustrations](#brand-illustrations)
   - [Style anchors](#style-anchors)
   - [Color palette (warm)](#color-palette-warm)
   - [Key visual elements](#key-visual-elements)
   - [Reference images](#reference-images)
   - [AI Studio prompt template](#ai-studio-prompt-template)
4. [Social posts](#social-posts)
   - [Layout system](#layout-system)
   - [Content types](#content-types)
   - [Overlay opacity rules](#overlay-opacity-rules)
5. [Source-of-truth checklist when shipping a new surface](#source-of-truth-checklist)

---

## Product UI — "Warm Glass"

The in-app dashboard, host views, landing page, and customer booking portal all share one design language. Goal: **calm, premium, restaurant-soft, with quiet depth**. Not Stripe-clinical, not Airbnb-playful, not Vision-Pro-aggressive — **iOS 26 Control Center over a warm wallpaper** is the closest reference.

Inspired by TwinMe's dark glass system, adapted for light mode to preserve Seatable's warm restaurant identity and meet customer-facing accessibility.

### Typography

Since 21 Dec 2026 Seatable uses the same fonts as Presence. Every font goes through
three variables in `client/src/index.css`; Tailwind's `font-sans`, `font-serif` and
`font-mono` only point at them. Never write a font name anywhere else:
`client/src/test/__tests__/fontesPresence.test.ts` fails if one comes back.

- **Body (`--font-body`, `font-sans`)**: Helvetica Neue, the system font, never served.
  Where a device has none (Android, Windows) the body is Geist, served from
  `client/public/fonts/`. Geist comes before Helvetica and Arial because Android maps
  those two names to Roboto.
- **Headings (`--font-display`, `font-serif`)**: Coconat (SIL OFL, served from
  `client/public/fonts/`), served in the same three cuts as Presence: Regular 400,
  Demi 500 and Bold 700. Titles stay at 400. No `h1`–`h6` and no `font-serif`
  element carries a weight class (`font-medium`, `font-semibold`, `font-bold`…), and
  the base heading rule fixes weight 400 so a title never inherits a bold parent.
  The guard test fails on a weight class in a title. Coconat has no italic, and
  `font-synthesis: none` keeps `italic` on a title upright, so do not use it there.
- **Code / mono (`--font-mono`, `font-mono`)**: Geist Mono.
- **Section headings**: `text-4xl sm:text-[48px]` (36 px mobile, 48 px desktop)
- **Subtitles**: `text-lg` (18 px)
- **Body**: `text-sm` (14 px) or `text-base` (16 px)
- **Never** mix font sizes within the same hierarchy level on the same surface.
- **The "Hoje" page (1 Jan 2027)**: two families only. Coconat is for the page title and
  the large numerals; everything else is the body font. Mono stays for what is read digit
  by digit (phones, codes, the hour ruler). Two label styles, both in
  `client/src/components/dashboard/typeTokens.ts`: `SECTION_TITLE` names a block and
  `CAPTION` sits under a number or beside the title. Body text uses weights 400 and 500;
  600 belongs to the section title. Inside `.dashboard` an `h1` is Coconat like on every
  page, and `h2`–`h4` are body text unless they carry `font-serif`. Guard:
  `client/src/test/__tests__/hojeUmaVoz.test.ts`.

(Typography is intentionally unchanged from Nordic Clean — Seatable's restaurant-soft tone stays. We don't swap to Geist like TwinMe does because Seatable's positioning is hospitality, not tech.)

### Page background — warm orbs

Pages **never** use a flat fill. The body has four overlapping radial gradients with warm tones over a `#FAFAF9` warm-white base:

```css
body {
  background-color: #FAFAF9;
  background-image:
    radial-gradient(ellipse 65% 45% at 12% 18%, rgba(217, 119, 6, 0.18) 0%, transparent 60%),
    radial-gradient(ellipse 55% 40% at 88% 22%, rgba(245, 158, 11, 0.15) 0%, transparent 60%),
    radial-gradient(ellipse 75% 50% at 50% 95%, rgba(159, 18, 57, 0.12) 0%, transparent 65%),
    radial-gradient(ellipse 45% 35% at 90% 80%, rgba(120, 53, 15, 0.10) 0%, transparent 55%);
  background-attachment: fixed;
}
```

Orb opacities tuned so the warm hues are clearly visible on first glance — the original 6 %–10 % range read as flat white in practice (glass surfaces refract nothing), so the spec was lifted to 10 %–18 % after a 2026-06-05 visual review.

### Color palette

| Token | Value | Usage |
|---|---|---|
| **Page base** | `#FAFAF9` warm-white | Anchor color of the body gradient |
| **Primary accent** | `#9F1239` burgundy | CTAs, links, highlights — unchanged |
| **Text primary** | `#1C1917` deep charcoal | Headings, body text on glass |
| **Text secondary** | `#706A65` muted stone | Captions, placeholders (WCAG-compliant) |
| **Glass card** | `rgba(255, 255, 255, 0.62)` | Flow-level card / panel fill |
| **Glass panel** | `rgba(255, 255, 255, 0.55)` | Larger surface (sidebar inner, dashboards) |
| **Glass modal** | `rgba(255, 255, 255, 0.78)` | Elevated modals/dropdowns (more opaque for legibility) |
| **Glass subtle** | `rgba(255, 255, 255, 0.40)` | Secondary surfaces, chips |
| **Glass border** | `rgba(255, 255, 255, 0.70)` | Soft white edge on glass cards |
| **Glass border subtle** | `rgba(28, 25, 23, 0.06)` | Dark fine line on the warm side of glass |
| **Glass border input** | `rgba(28, 25, 23, 0.12)` | Form input boxes — 2× the subtle border so the input outline registers against the gradient (subtle = 6 %, input = 12 %). Use on `<input>` / `<select>` / `<textarea>` chrome. |

Status colours are **semantic-only**:
- Emerald `bg-emerald-500` = positive trends, online dots
- Amber `bg-amber-500` = warnings, pending states
- Red `bg-red-500` = errors, disconnected states

Never use brand burgundy for status — burgundy is for action.

### Glass surface tiers

| Element | Background | Backdrop blur | Border | Shadow | Radius |
|---|---|---|---|---|---|
| Flow card | `rgba(255,255,255,0.62)` | 18 px | `rgba(255,255,255,0.70)` 1 px | `0 1px 2px rgba(28,25,23,0.04), 0 8px 24px rgba(28,25,23,0.04)` | 16 px |
| Flow panel (larger) | `rgba(255,255,255,0.55)` | 24 px | `rgba(255,255,255,0.65)` 1 px | same as flow card | 20 px |
| Elevated modal / dialog | `rgba(255,255,255,0.78)` | 32 px | `rgba(255,255,255,0.80)` 1 px | `0 4px 12px rgba(28,25,23,0.08), 0 24px 48px rgba(28,25,23,0.10)` | 20 px |
| Floating navbar | `rgba(255,255,255,0.70)` | 16 px | `rgba(28,25,23,0.06)` 1 px | `0 1px 2px rgba(28,25,23,0.04)` | 24 px |
| Suggestion chip | `rgba(255,255,255,0.55)` | 12 px | `rgba(255,255,255,0.65)` 1 px | none | 46 px |
| Primary CTA (filled pill) | `bg-burgundy` solid `#9F1239` | none | none | none | 100 px |

Notes:
- Soft drop shadows replace the Nordic Clean "borders only" rule. The blur reads as glass depth; the shadow grounds the surface above the gradient. Together they replace the flat 1-px border look.
- Modals are more opaque (0.78) than flow cards (0.62) intentionally — readable form fields and dense content shouldn't fight a 50%+ translucent base.
- The dual-border pattern (warm white outside + faint dark inside) is fine for cards over busy gradient regions; for cards on quieter gradient regions, the warm border alone is enough.

### Shape language

- Pills for actions: primary CTAs `rounded-[100px]` (`rounded-full` is fine in Tailwind)
- Chips / suggestions: `rounded-[46px]` (intentionally not `rounded-full` — the 46 px reads as designed, not lazy)
- Cards: `rounded-2xl` (16 px) for flow, `rounded-[20px]` for larger panels
- Modals: `rounded-[20px]`
- Input fields: `rounded-lg` (8 px) — tight enough to feel input-y, not pill-y

### WCAG contrast rules

- Normal text (< 18 px): minimum **4.5:1** contrast ratio
- Large text (≥ 18 px bold or ≥ 24 px regular): minimum **3:1** contrast ratio
- Critical: text on glass must clear contrast **against the gradient bg at its darkest orb**, not against pure white. The warm orbs sit at ≤ 18 % opacity so headroom is comfortable, but verify with WebAIM Contrast Checker for borderline cases (e.g. amber text on amber-orb region).
- Never use opacity below 0.5 for readable text (`text-deep-charcoal/50` minimum on glass)

### Reduced-motion + low-end perf

- `@media (prefers-reduced-motion: reduce)` disables backdrop-blur transitions but keeps the static blur — the blur is structural, the animation is decoration.
- For lists with ≥ 20 glass items (e.g. long reservation lists), nest a single glass panel around the list and remove per-row blur — backdrop-blur is GPU-expensive when stacked.

---

## Brand illustrations

Used for landing-page hero, marketing assets, social backgrounds, blog post headers. Distinct from product UI — these add **warmth** to the otherwise-clean white interface.

### Style anchors

> Flat vector editorial illustration with depth, ambient lighting, and subtle shadows. **Monocle magazine meets restaurant ambiance.**

### Color palette (warm)

| Token | Value | Role |
|---|---|---|
| Burgundy / wine | `#9F1239` | Primary brand accent (matches UI primary) |
| Warm amber | `#D97706` | Window light, candle glow |
| Golden amber | `#F59E0B` | Pendant lamps, string lights, accent highlights |
| Cream / off-white | `#F5F0EB` | Backgrounds, text areas |
| Warm brown | `#78350F`, `#92400E` | Wood, leather, mid-tones |
| Deep charcoal | `#1C1917` | Dark variants, silhouettes |

### Key visual elements

- Warm golden lighting from windows, pendant lamps, candles, string lights
- Stylized simplified human figures — **no detailed faces** (preserves character without aging the asset or implying specific demographics)
- Clean lines, flat colors with subtle gradients and ambient shadows
- Restaurant scenes: interiors, exteriors, terraces, bars, kitchens
- European bistro / sophisticated dining atmosphere
- Perspective depth with foreground / background elements

### Reference images

Always attach **3 of these** to AI-generation prompts as style anchors. Live at `~/seatable-ads/output/insta-final/`:

- `illust-night.png` — night exterior with warm window glow
- `illust-rooftop.png` — rooftop dining at sunset
- `illust-bar.png` — warm bar interior
- `illust-interior.png` — classic restaurant dining room
- `illust-terrace.png` — garden terrace with string lights

### AI Studio prompt template

```
[Attach 3 reference images from ~/seatable-ads/output/insta-final/]

These images show my exact illustration style. Create a NEW illustration in
the EXACT SAME STYLE.

Match: flat vector editorial look, warm color palette (burgundy, amber,
golden orange, cream, warm browns), stylized simplified figures, clean
lines, flat colors with subtle gradients and ambient shadows, depth with
perspective, warm golden lighting.

NEW SCENE: [describe scene here]

Square 1:1. No text. No logos.
```

The generator script lives at `~/seatable-ads/output/insta-final/generate-100-v4.js` — see it for the exact API call shape.

---

## Social posts

Instagram-first; the layout system carries over to LinkedIn / Twitter cards by cropping.

### Layout system

- **Aspect**: Square 1:1
- **Typography**: Coconat (headlines), Helvetica Neue with Geist (body)
- **Brand marks**:
  - `S.` logo with burgundy dot — **top-left**
  - `seatable.one` watermark — **bottom-right**
- Key words rendered in **burgundy italic** for emphasis
- Semi-transparent overlay between background illustration and text for readability — see opacity rules below

### Content types

Four templates, picked per content goal:

| Type | When to use | Example |
|---|---|---|
| **stat** | Single number, claim-of-impact | "73 % fewer no-shows" |
| **headline** | One-line marketing copy | "AI that actually understands restaurants." |
| **quote** | Customer testimonial pulled verbatim | "We sold out every Friday in Q1." |
| **cta** | Specific ask with link | "Demo it free at seatable.one" |

### Overlay opacity rules

- **Dark background illustration**: white text with **dark gradient overlay** (text always reads)
- **Light background illustration**: overlay opacity **0.45–0.55 minimum** at midpoint (so cream-on-cream stays readable)

---

### `ocre` — the prediction colour

| token | value | contrast on `#FAFAF9` |
|---|---|---|
| `ocre-600` (DEFAULT) | `#7A6A18` | 5.15:1 — AA, and better than amber itself (4.81) |

Added 26 Aug 2026 for the 63 `violet` usages that marked model output. The
system had a colour for **action** (burgundy) and for **status** (emerald /
amber / red), and none for **prediction** — so every screen reached for the
industry's purple. Nobody disobeyed; the token was missing.

Why olive and not orange: the attention amber is `#B45309`, hue 26°. This ochre
is 48° — **24° of separation**, enough that a forecast never reads as an alert.
The choice was measured, not eyeballed.

Full scale (50–900) lives in `client/tailwind.config.js`.

## Source-of-truth checklist

When shipping a new UI surface, design asset, or social post, check:

- [ ] Uses tokens from this file's tables, not raw hex codes elsewhere
- [ ] Borders not shadows on flow-level cards
- [ ] Burgundy reserved for action — semantic colours for status. **Rose/crimson counts as burgundy**: a "confirmed" badge in `rose-600` is the same violation wearing a different name
- [ ] Nothing cool in a warm system — no `violet-*`, `blue-*`, `slate-*`, `gray-*`, and none of the Tailwind cool greys as raw hex (`#111827` / `#6B7280` / `#9CA3AF` / `#E5E7EB`)
- [ ] **Information is not a colour.** Notices, counts and stat tiles live on the canvas — `soft-gray` / `border-gray` / `stone-*`, separated by hairline and spacing. Colouring plain content is decorating data. The ones that *are* status take the semantic colour: see `CustomerTierBadge`, where the "new" badge was blue and became emerald because a new guest is a person, not a system state
- [ ] **Prediction is `ocre`, never burgundy.** Anything the model produced — weekly forecast, customer DNA, ML ROI, confidence bars — carries `ocre-600`. It used to be `violet` because "AI = purple" is an industry convention this brand never adopted. Burgundy is out of bounds: spending the action colour on a forecast is deviation #1 wearing another name
- [ ] Icons are inline stroke SVG (`ThiingsIcon`), never emoji or a text glyph — emoji doesn't inherit `currentColor` and renders differently per OS. Emoji is allowed only as *illustration* (a low-opacity watermark), never as an icon
- [ ] Section labels use the one token: `text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-stone`
- [ ] No weight class (`font-medium`, `font-semibold`, `font-bold`) on a title or `font-serif` — titles stay at Coconat 400; the guard test fails otherwise
- [ ] WCAG contrast met (use the WebAIM Contrast Checker for borderline cases)
- [ ] Page background is `#FAFAF9`, never pure `#FFFFFF`. **Exception (2026-12-24): the app shell.** Any screen with the sidebar (the signed-in panel and the demo) is flat `#FFFFFF`, the same white as the sidebar, with no orb gradient; see "Painel branco e moldura única"
- [ ] A signed-in page wraps its content in `.page-frame` (never its own padding, `mx-auto` or `mt-14`). A narrow page adds `max-w-4xl` or `max-w-5xl` and stays left-aligned
- [ ] No mixed font sizes within the same hierarchy level
- [ ] If illustration: 3 references attached + warm palette
- [ ] If social post: `S.` mark top-left, `seatable.one` watermark bottom-right

When this file changes, update:
- `client/tailwind.config.*` (token names)
- Any component that hardcodes the old token
- `CLAUDE.md`'s pointer at the top

---

## Liquid Glass v2 (2026-08-18)

Evolução do Warm Glass, estreada na página do Manager AI e estendida à
plataforma. Três princípios, nesta ordem:

1. **Vidro é para objetos, não para conteúdo.** Cápsulas de vidro flutuantes
   (destacadas das bordas, raio 24–28 px, máscara de gradiente onde o conteúdo
   rola por baixo) servem a: sidebar, headers de página, composer/inputs de
   ação, gráficos, modais e controles. Prosa, listas e métricas vivem DIRETO
   no canvas — separadas por fio de tinta (`.hairline`, 6% de tinta) e
   espaçamento, nunca por caixa. Um card só se justifica quando agrupa um
   objeto interativo denso (planta de mesas, formulário, gráfico).
2. **Espaçamento faz o trabalho da borda.** Seções: `mb-12 sm:mb-20`; faixas
   de métricas: `py-7 sm:py-9` entre fios de tinta; listas: linhas com
   `py-4` + divisores hairline. Nunca compensar falta de caixa com borda.
3. **Tipografia padronizada (o "body" do Manager AI):** corpo em Helvetica Neue (Geist onde não há)
   `text-[15px]` sobre o canvas; rótulos uppercase 11–12 px `tracking-[0.14em]`
   em muted-stone; números de destaque e títulos de página em Coconat
   400 (30–38 px para métricas, `text-3xl sm:text-4xl` para h1) —
   nunca `font-bold` no serif (a fonte não tem bold; o synthesis está
   bloqueado). Nada de `stone-*` cru: tokens `deep-charcoal` / `muted-stone`.

Utilities: `.liquid-capsule` (cápsula 0.78/blur 24/raio 24) e `.hairline`
em `index.css`. A sidebar em desktop é **integrada à borda esquerda**
(desde 23/12/2026, a pedido do Stefano: antes era uma cápsula escura
flutuante): clara (`bg-white/60` + blur), reta, altura inteira, separada do
conteúdo por um fio (`border-r border-deep-charcoal/[0.08]`), sem sombra e
sem margem. Recolhe para um trilho de ícones. O conteúdo compensa com
`lg:ml-[244px]` / recolhida `lg:ml-20`. Item ativo em tinta
(`deep-charcoal`), não em burgundy: burgundy é ação. As duas cópias
(`layout/Sidebar.tsx` e `demo/DemoSidebar.tsx`) andam juntas, presas por
`demoAlinhado.test.ts`.

Referência viva: `client/src/pages/ManagerAIChatPage.tsx` (cápsulas, máscara
de rolagem, chain-of-thought, prosa sem card) e a faixa de métricas do
`Dashboard.tsx`.

### Cobertura (concluída em 2026-08-25)

Toda superfície do produto passou pela reforma:

| Superfície | Onde |
|---|---|
| Manager AI | `ManagerAIChatPage.tsx` — a referência viva |
| Dashboard | "Palco + Modo Serviço": salão ilustrado como herói, régua de raias, tema noturno |
| A Partitura | `ServiceScorePage.tsx` — as raias por mesa na página inteira |
| Mesas | `TableConfigPage.tsx` — planta espacial clicável |
| Análises | gráficos em cápsula, métricas direto no canvas |
| Clientes / CRM | tokens quentes, chips, serif |
| Voice / WhatsApp | + o token de título de seção da plataforma |
| Onboarding | os 6 passos e os painéis auxiliares |
| Reserva pública | `/book/:slug`, confirmação, depósito |

### Modo Serviço

Tema escuro automático das 18h às 6h, com toggle manual cujo override em
`localStorage` se auto-limpa quando volta a coincidir com o relógio. A camada
CSS `.service-mode` re-tematiza componentes existentes; componentes novos
recebem uma prop `night`.

### Os quatro desvios que reapareceram em toda tela

Não foram achados isolados — cada um apareceu em quatro ou mais superfícies
independentes, o que os torna o material de revisão de qualquer tela nova:

1. **Cor de ação usada como estado.** Burgundy (e seu disfarce, `rose-600`)
   pintando "confirmado", "positivo", "neutro". Estado tem cor própria:
   esmeralda positivo, âmbar pendente, vermelho erro.
2. **Cor fria num sistema quente.** `violet` no passo de depósito, os cinzas
   azulados do Tailwind como hex cru, `blue` em ícones.
3. **Peso em título.** Títulos ficam na Coconat 400. A Demi e a Bold existem,
   mas nenhum título leva classe de peso — o guarda de teste falha.
4. **Emoji no lugar de ícone.** Não herda cor, muda de forma a cada sistema
   operacional.

### O que está travado por teste

A reforma colapsou três fontes de verdade que tinham se duplicado em silêncio.
Cada uma tem hoje um teste que falha se alguém re-bifurcar:

- `components/floor-plan/__tests__/paletteConsistency.test.ts` — a paleta de
  mesas existia em três cópias divergentes (editor, grid, dashboard).
- `components/booking/__tests__/warmPalette.test.ts` — 83 asserções sobre
  reserva + onboarding, uma por desvio que existiu de verdade.
- `utils/colors.ts` — `mutedStone` tinha dois valores sob o mesmo nome
  (`#A8A29E` no util, `#706A65` no Tailwind). Sobrou o do token.

A régua compacta do dashboard e a Partitura de página inteira compartilham
`hooks/useServiceTimeline.ts`: desenham diferente, mas não podem discordar
sobre quem ocupa qual mesa até que horas.

---

## Painel branco e moldura única (2026-12-24)

Decisão do Stefano: **barra lateral e página são o mesmo branco** (`#FFFFFF`). Vale para toda tela com a barra lateral (`body:has(.app-sidebar)`): o painel logado e a demo. As páginas públicas continuam com a base quente e a camada fotográfica. O Modo Serviço (18h–6h) continua vencendo no Painel.

**Moldura única (`.page-frame`, em `client/src/index.css`).** Medido em produção antes da mudança: o título de cada página começava em 268, 276, 284, 326, 398, 462, 534, 558 ou 595 px, e a tela pulava a cada aba. Agora:

- toda página logada envolve o conteúdo em `.page-frame`: mesma borda esquerda das abas de seção (284 px com a barra aberta) e mesma altura do título (99 px com abas);
- página estreita (formulário) soma `max-w-4xl` ou `max-w-5xl` e fica **à esquerda**, nunca centrada com `mx-auto`;
- nada de `mt-14` / `pt-20` / `pl-12` "para o telefone": eram sobra de um menu flutuante que não existe mais; no telefone a navegação é a barra de baixo;
- título de página: `font-serif text-3xl sm:text-4xl text-deep-charcoal tracking-tight`, direto no canvas (nunca dentro de um card, nunca com botão "voltar" acima: as abas de seção já são o caminho).

## Camada fotográfica das páginas públicas (2026-12-20)

A página inicial (`client/src/landing/glass/`) estreou uma camada nova por cima do
Liquid Glass v2: foto e filme escuros, quentes, com títulos em Coconat
direto sobre a imagem e vidro de verdade (WebGL) só nos objetos. Ela vale para as
páginas que o visitante vê antes de entrar, não para o painel.

- **Uma marca.** `components/site/Wordmark.tsx`: "seatable" em serif com o ponto
  em burgundy. É a mesma da sidebar, do login e da reserva pública. Não reescrever
  a marca à mão, nem trocar por ponto redondo ou fonte sem serifa.
- **Uma barra.** `components/site/SiteNav.tsx`: a cápsula flutuante com Produto,
  Planos, Entrar e a ação "Ver meu restaurante". `tone="dark"` sobre foto (início,
  404); `tone="light"` sobre o canvas creme (planos, calculadora, termos,
  privacidade), que é a "Floating navbar" da tabela de tiers. Toda página pública
  nova usa esta barra e o espaçador `SITE_NAV_OFFSET`.
- **Fotos só da casa.** As imagens vivem em `public/images/landing-glass/` e se
  reaproveitam: o salão às 20h32 no login, a mesa vazia no 404. Imagem nova ganha
  nome de arquivo novo, porque o service worker guarda em cache pelo nome.
- **A barra conforme o papel da página** (21/12/2026). Páginas de venda (início,
  planos, calculadora, termos, criar a demo, demo de voz) usam a `SiteNav`; em
  `/demo/setup` o botão "Ver meu restaurante" some, porque levaria à própria
  página. A prévia do prospect (`/previa`) tem um gesto só, voltar ao WhatsApp,
  e mostra só a marca. A reserva (`/book/:slug`) é do restaurante e pode ser
  embutida no site dele: marca pequena e "contate o restaurante", nunca a
  barra de venda da Seatable.
- **Seleção tem dois padrões.** Item escolhido numa grade de opções (data,
  horário, pessoas) é quase-preto cheio; controle segmentado (duas ou três abas
  numa pílula) usa o polegar branco. Burgundy nunca marca seleção.
- **O WebGL fica na página inicial.** Nas outras páginas o vidro é o CSS de
  sempre (`.liquid-capsule`, `components/common/glass/`).

## Rebrand changelog

### 2026-08-25 — Liquid Glass v2 fully shipped

Segunda geração: o Warm Glass v1 tinha envidraçado *tudo*, inclusive prosa e
listas, e o resultado era uma parede de caixas translúcidas. O v2 devolve o
vidro aos objetos e põe o conteúdo direto no canvas. Estreou no Manager AI
(`bca97a8`) e foi estendido superfície por superfície.

**Fundação** (`6520038`, `1611818`): as três regras, `.liquid-capsule` e
`.hairline` em `index.css`, StatsBar sem cards, títulos serif na plataforma.

**Dashboard — "Palco + Modo Serviço"** (#27, `038786f`): o salão ilustrado
vira o herói da página, com régua de raias por mesa abaixo. Tema noturno
automático 18h–6h. Aqui a paleta de mesas foi unificada — existiam três
cópias divergentes, e a mesma mesa era esmeralda num lugar e burgundy noutro.

**Análises** (#31, `58fcf0a`): gráficos em cápsula, métricas no canvas,
`ChartPanel` como casca compartilhada. Corrigiu `mutedStone` em
`utils/colors.ts`, que discordava do token Tailwind de mesmo nome.

**Clientes / CRM** (#32, `c91026a`) e **Voice / WhatsApp** (#33, `61d38d1`),
este último introduzindo o token único de título de seção — a mesma classe
estava escrita à mão em ~40 lugares.

**A Partitura** (#48, `9ffe04a`): as raias por mesa ocupando a página inteira,
em `/host-dashboard/service`. A conta saiu para `hooks/useServiceTimeline.ts`
antes da tela existir, para que a régua compacta e a página não pudessem
divergir sobre os fatos.

**Mesas** (#50, `e7d84d3`): planta espacial clicável reaproveitando o
`FloorPlanView`. Nenhuma mudança de API foi precisa — o endpoint já mandava
`shape` e `position_x/y`; só a interface TypeScript não os declarava.

**Onboarding + reserva pública** (#54, `d0f110a`): as duas últimas superfícies,
e as que mais tinham acumulado desvio. Um painel inteiro na paleta cinza-fria
do Tailwind, o passo de depósito em violeta, "reserva confirmada" em rose,
três burgundies conviventes, 10 títulos pedindo bold num serif sem bold e 17
emojis fazendo trabalho de ícone.

**Limpeza no caminho**: `DashboardV2`, `SettingsV2`, `SofiaV2`,
`ActivityFeedWidget` e `api/activity-feed.js` — código morto que a reforma
tornou visível.

### 2026-06-05 — Warm Glass v1 fully shipped

Multi-phase migration from Nordic Clean (hard 1-px borders + flat fills) to the warm-glass light-mode system documented above. ~250 component + page files converted across 10 deploys.

**Foundation (`139bbd51`)**: this DESIGN.md + Tailwind tokens (`bg-glass-*`, `border-glass-*`, `backdrop-blur-glass-*`, `shadow-glass-*`) + body 4-orb radial gradient + 4 utility classes (`.glass-card` / `.glass-panel` / `.glass-modal` / `.glass-pill`) + 4 React primitives at `client/src/components/common/glass/`.

**Phases 2A–2F (~30 commits)**: landing page, host dashboard + 5 panels, manager AI, customer CRM, demo dashboard, and all 7 settings tabs. `DashboardLayout` dropped its `bg-soft-gray` flex shell so every authenticated page exposes the body gradient automatically.

**Phase 3 (`4799f941`)**: 8 customer-facing surfaces — BookingPage, CustomerPortal, EventBookingPage, JoinPage, BookingConfirmation, Welcome, Onboarding, Login.

**Phase 4 (`464c70e2`)**: 6 remaining product pages — Insights, FloorPlanEditor, CallTrackingDashboard, CouponsPage, EventsPage, NotFound.

**Phase 5 Tier 1–2 (5 commits, ~101 files)**: leverage primitives (`common/Modal`, `common/ConfirmModal`, `common/Skeleton`), 8 host modals, 2 CRM drawers, the entire `voice/` folder, 21 settings-internal panels, the host customer + LTV + table cluster (23 files), then analytics / insights / call-tracking / campaigns / floor-plan / events folders (32 files).

**Phase 6 (`ad760b3c`)**: onboarding wizard, demo internals, calculator, booking forms, OnboardingSuccessModal. 37 files. (`DemoVoiceAgent` + `DemoWhatsAppSim` intentionally kept solid white — they mimic real WhatsApp/voice UIs and the realism is the point. `seo/*` pages kept their own marketing aesthetic.)

**Encoding recovery (`36da9e84`)**: a PowerShell mass-replace in Phase 5/6 round-tripped 45 files through cp1252, mangling PT-BR accents (`Previsão` → `PrevisÃ£o`) and breaking LocationSelector's `[̀-ͯ]` regex. Python `text.encode('cp1252').decode('utf-8')` reverse-fix repaired 42 files; 3 were restored from earlier clean commits then re-converted via Edit. Lesson captured in `tasks/lessons.md` — future mass-replace passes use Python or Edit, never PowerShell.

**Visual review round 2 (`5e5ac883`)**: orb opacities lifted from 0.06–0.10 to 0.10–0.18 (gradient was invisible against `#FAFAF9`, glass surfaces refracted nothing). `shadow-glass-card` second drop doubled from 0.04 to 0.08 so cards lift off the background. DemoAIInsightsBar migrated to `.glass-card` (was missed in Phase 6).

**Visual review round 3 (`d03cc0d2` retried as `c7218587`)**: new `glass-border-input` token at `rgba(28, 25, 23, 0.12)` — 2× `glass-border-dark`. Booking form inputs had been invisible (placeholder text floating with no box outline) once the gradient became visible in round 2. Swept across 66 files via a UTF-8-safe Python heuristic that only swaps when the className contains a form-input signal (`placeholder:` / `focus:ring-` / `focus:border-` / `resize-` / `appearance-none`).

**Plus** an unrelated security fix (`d2af0e7e`): `safeHttpUrl()` scheme guard on Instagram bio website href — Meta does not sanitise the bio website field, and a malicious IG account could set their bio to `javascript:...` and execute when a restaurant owner clicks it.

**Intentionally deferred**: `DemoVoiceAgent` + `DemoWhatsAppSim` (mimic real chat UIs), `seo/*` (independent marketing aesthetic), the inline-demo browser chrome on the landing page.

---

_Last sync: 2026-08-25 — Liquid Glass v2 concluído em toda a plataforma; cobertura, anti-padrões recorrentes e guardas de teste registrados._
