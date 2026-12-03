# OpenTerm design system

The visual language for OpenTerm's redesign: glass panels floating over an edge-to-edge chart. It
holds the tokens, the component classes, a guideline per component and the rules for layout,
theming, motion, performance, charts, the AI Agent panel and sending orders.

## Status

This is the target design, not a description of the app as it is today.

- The app's interface still uses its own variables and classes in `src/styles.css`. Nothing in `src/`
  reads `tokens.css` or `components.css` yet. [Adoption](adoption.md) maps one set of names to the
  other and gives the order to move in.
- The [design principles](../development/design-principles.md) govern product decisions: honest
  about money, safe with credentials, clear about what runs where, accessible. They name this layout
  as the direction: MetaTrader 5's vocabulary and workflow stay, and the chart fills the window with
  the panels floating over it.
- The principles keep buy and sell in their conventional colours, and the app's default today is blue
  for rising and red for falling. That is the Blue / red palette here. The default in these files is
  Green / red, so choose the default when adopting; see [Theming](theming.md).
- Some colour pairs miss the 4.5:1 contrast target on some themes. They are listed in
  [Accessibility](accessibility.md) with values that would pass.

## What is here

| File | What it is |
| --- | --- |
| `tokens.json` | The source of every colour, shadow, size, radius and font, for eight themes. |
| `tokens.css` | The same values as CSS custom properties. Generated; do not edit it by hand. |
| `build-tokens.mjs` | Writes `tokens.css` from `tokens.json`. |
| `components.css` | The component classes, written against the tokens. |
| `components/<Name>/README.md` | When to use a component, what you provide, what to do and not do. |
| `components/<Name>/preview.html` | A live example of the component and its states. |
| `index.html` | Every preview on one page, with theme, candle, corner and panel switches. |
| `preview.js` | Lets a preview take its theme from the address, so `index.html` can switch it. |

| Section | Covers |
| --- | --- |
| [Layout](layout.md) | The window, the three workspace modes, workspaces, panel sizes and resizing, listings people can tune, popovers. |
| [Theming](theming.md) | How appearance is stored and applied, the eight themes, accents and the contrast guard, candle palettes, corners, typeface. |
| [Motion](motion.md) | Durations, curves, the layout glide, inertia, what never animates, reduced motion. |
| [Performance](performance.md) | Frame and blur budgets, and the rules that keep panning and replay smooth. |
| [Charts](charts.md) | Pan, zoom, scale dragging, hit testing, drawings, draggable order lines, overlays. |
| [Agent](agent.md) | The AI Agent panel as the single console: states, reply order, questions, watches, honesty rules. |
| [Sending orders](trading.md) | What asks before it sends, the path of a request, the unknown outcome, account states, return codes and wording. |
| [Accounts and sign-in](accounts.md) | The sign-in form for each of the four platforms, what happens to every secret, cTrader's three steps, saved accounts. |
| [Settings, sync and updates](settings.md) | The Settings page, every step of Sync Across Computers, connection, the eight update states, About and the status line. |
| [Brand](brand.md) | The name, the mark, the app icon, the wordmark, brand colours, the asset files and the identifiers that keep the old name. |
| [Accessibility](accessibility.md) | Contrast results per theme with the pairs that fall short, keyboard, motion and colour-blind rules. |
| [Adoption](adoption.md) | How these tokens map to the variables in `src/styles.css`, and the order to adopt them in. |
| [Feature coverage](coverage.md) | Every feature the app has, whether the redesign draws it, and what to design first. |

To see the components, open `index.html` in a browser. To change a value, edit `tokens.json` and run:

```sh
node docs/design-system/build-tokens.mjs
```

## Components

| Group | Component | Summary |
| --- | --- | --- |
| Surfaces | [Callout](components/Callout/README.md) | A message that belongs to one part of a form and stays while it is true: `.callout`, with `.is-warn` (orange), `.is-bad` (red) or `.is-plain`. |
| Surfaces | [Card](components/Card/README.md) | A quiet inset block that groups content on a panel or a page: `.card` for plain groups, `.acard` when it carries its own 12px padding. |
| Surfaces | [Glass Panel](components/GlassPanel/README.md) | A translucent panel that floats over the chart, in two weights: `.glass` for panels and bars, `.glass-s` for small floating controls. |
| Surfaces | [Menu](components/Menu/README.md) | An opaque popover for choices and settings that open from a control: `.menu`, entering with `.pop`. |
| Surfaces | [Resize Handle](components/ResizeHandle/README.md) | The edge of a panel the person can drag to make it wider or narrower: `.grip`, a 12px strip in the gap beside the panel. |
| Navigation | [Step Trail](components/StepTrail/README.md) | Where the person is in a flow that takes more than one screen: `.trail`, a line of numbered step names with the current one in `label`. |
| Navigation | [Workspace Menu](components/WorkspaceMenu/README.md) | The one place workspaces are seen and managed: a `.menu` that lists every workspace with a live thumbnail and turns into a manage view for one of them. There is no separate page for workspaces. |
| Navigation | [Workspace Tabs](components/WorkspaceTabs/README.md) | The strip of open workspaces in the top bar, in the modes that have a top bar (Analysis and Backtest): one `.wtab` per workspace, in a `role="tablist"`. Trade mode has no top bar, so it uses the Workspace menu instead. |
| Actions | [Button](components/Button/README.md) | The labelled action button: `.btn` with `.is-primary`, `.is-quiet` or `.is-danger`. |
| Actions | [Chip](components/Chip/README.md) | One of a small set of exclusive choices shown side by side: `.chip`, inverted with `.is-on`. |
| Actions | [Pill](components/Pill/README.md) | A filled, rounded control for secondary actions that sit in a row of content: `.pill`, with `.is-primary` for the one that continues. |
| Actions | [Toolbar Button](components/ToolbarButton/README.md) | A compact button for bars and toolbars: `.tbtn`, with `.is-on` for the pressed state. |
| Selection | [List Options](components/ListOptions/README.md) | A small menu on a list or a set of cards that lets the person choose what each row shows: a trigger button with the sliders icon, opening a `.menu` of `.swrow` switches. |
| Selection | [Radio Option](components/RadioOption/README.md) | One of several exclusive options that each need a line of their own: an `.opt` row with a `.radio`. |
| Selection | [Row](components/Row/README.md) | A line in a list that can be hovered, selected or pressed: `.row`, with `.is-sel` for the current one. |
| Selection | [Segmented Control](components/SegmentedControl/README.md) | Two to five exclusive options in one track, with a thumb that springs to the selection: `.segs`, `.seg`, `.thumb`. |
| Selection | [Switch](components/Switch/README.md) | An on or off setting that takes effect at once: a `.swrow` button holding a label and a `.sw`. |
| Input | [Composer](components/Composer/README.md) | The message box of the agent panel: a `.composer` holding a textarea, context tags and the round `.send` button. |
| Input | [Field](components/Field/README.md) | Text entry in two forms: `.inp` for a single field with a caption above it, and `.group` of `.field` rows for a form. |
| Input | [Hue Slider](components/HueSlider/README.md) | A range input over the hue wheel for a custom accent: `input.hue`. |
| Data | [Kbd](components/Kbd/README.md) | A keyboard shortcut shown beside the action it triggers: `.kbd`. |
| Data | [Key Value](components/KeyValue/README.md) | A label on the left and its value on the right, on one baseline: `.kv`. |
| Data | [Progress](components/Progress/README.md) | A thin track showing how far through a period a run is, with optional `.knob` marks for events along it: `.prog`. |
| Data | [Secret Code](components/SecretCode/README.md) | A code or a set of words the person has to read, copy or compare: `.secret` for codes in the mono face, `.secret.is-words` for words. |
| Data | [Stat](components/Stat/README.md) | A small figure with its label above it, set in a grid: `.stat` inside a `<dl>`. |
| Data | [Tag](components/Tag/README.md) | A short status or category label: `.tag`, tinted with `.is-up`, `.is-down`, `.is-warn` or `.is-accent`. |
| Chart | [Candles](components/Candles/README.md) | Price bars drawn as four SVG paths, one per colour and part: `.w-up`, `.w-dn`, `.b-up`, `.b-dn`, or `.h-up` for hollow rising bodies. |
| Chart | [Chart Cell](components/ChartCell/README.md) | One chart in a multi-chart layout, with the marks the agent and a backtest put on it: `.cell`, `.cellin`, `.plot`, and the overlays `.zone`, `.wline` with `.wtag`, `.tline`, `.tmark` and `.scan`. |
| Trading | [Account Cover](components/AccountCover/README.md) | What the trading panel shows when there is no signed-in account behind it: `.cover` over the panel's content, under its tabs. It has three states: not logged in, signing in, and sign-in failed. |
| Trading | [Confirm Dialog](components/ConfirmDialog/README.md) | The question asked before an action that sends several orders at once or removes something that cannot be brought back: `.scrim` with a `.glass.sheetc` on it, `role="alertdialog"`. |
| Trading | [Leverage Field](components/LeverageField/README.md) | Leverage on a crypto order: a `.nrow` with two `.nudge` buttons, a hint, and the Suggest and Set buttons. It takes the place of the commission note on the order ticket when the instrument trades on an exchange. |
| Trading | [Order Result](components/OrderResult/README.md) | What the order ticket shows after its button is pressed: `.result`, in the place where the button was. The ticket stays open with its numbers visible until the person has read the answer. |
| Trading | [Outcome Banner](components/OutcomeBanner/README.md) | Shown when a request was sent and no answer came back: `.glass.banner` with `role="alert"`, centred over the visible chart, under the toolbar. It is the one message in the app that must not be missed or misread. |
| Trading | [Trade Activity](components/TradeActivity/README.md) | One line saying what was just sent to the broker and what came back: `.glass-s.act` with `role="status"`. It sits at the bottom left of the chart, above the notice chip when both show. |
| Agent | [Agent Card](components/AgentCard/README.md) | A structured block inside an agent reply, built on `.acard`, in four variants: the strategy card, the question, the run setup and the run report. |
| Agent | [Orb](components/Orb/README.md) | The agent's presence mark in the panel header. Its motion says what the agent is doing: `.orb` with `.is-off`, `.is-thinking`, `.is-playing` or `.is-asking`. |
| Agent | [Run Bar](components/RunBar/README.md) | The summary and controls of the backtest the agent is driving, pinned above the conversation: `.runbar` with a state tag, progress, stats, an equity line and the transport. |
| Agent | [Step List](components/StepList/README.md) | What the agent did in a turn, one line per tool call: `.step` rows with a `.mark` that is grey when queued, `orange` and blinking when running, and `good` when done. |
| Agent | [Suggestion Tiles](components/SuggestionTiles/README.md) | The empty state of the agent panel: `.cap-tile` buttons that show what the agent can do, and `.sugg` rows with complete prompts to try. |
| Agent | [Thinking Block](components/ThinkingBlock/README.md) | The agent's reasoning for a turn: a `.step` row that says how long it thought, opening to a `.think` block that streams with a `.caret`. |
| Agent | [Wake Tags](components/WakeTags/README.md) | The line at the top of a wake card that says why the agent was woken and what the watch read at that moment: an `.is-accent` tag for the reason, then neutral tags holding a name in `code` and its value. |
| Theming | [Theme Tile](components/ThemeTile/README.md) | A thumbnail button for one theme, showing its ground, panel, text and candle colours: `.skin`, with `.is-on` for the current theme. |

## How to build with it

OpenTerm is a desktop trading terminal. The chart is the product, so the chart fills the window and everything else floats over it as glass. Build every new feature from the tokens and component classes here. Read the section that matches your work before you start: Layout, Theming, Motion, Performance, Charts, Agent, Sending orders, Accounts and sign-in, Settings, Brand, Accessibility, Adoption.

### Principles

1. **The chart runs edge to edge.** Paint `bg` once, behind the chart. Never box the chart in a frame, a card or a margin. Panels, bars and toolbars float over it.
2. **Chrome is glass, and there is little of it.** A floating surface is `.glass` or `.glass-s` with its `glass-edge` shadow. It sits `panel-inset` (10px) from the window edge. If a feature can live in an existing panel, it does not get a new one.
3. **One accent.** `accent` marks the one action that moves things forward and the person's own messages. `accent-ink` marks what the agent put on the chart. Nothing else is accent coloured.
4. **Colour means direction or state, and nothing else.** `up` and `down` are price direction and trade outcome. `orange` is waiting or warning. `good` is on, done or connected. If a thing is none of these, it is `label` or `label2`.
5. **Numbers hold still.** Figures are tabular (`"tnum" 1` on `.a5`). A price that changes must not move the text beside it. Values sit on the right of a row, to the instrument's digits.
6. **Motion explains a change.** A thumb springs to the option you picked. A panel slides from where it lives. Charts glide to a new arrangement. Nothing moves to decorate. See Motion.
7. **The agent works in the open.** Everything the agent thinks, does and decides appears in its panel, and every mark it leaves on the chart carries a name. Nothing happens on another page. See Agent.
8. **Fast is a feature.** Panning holds 60 frames a second. Blur is budgeted and can be switched off. See Performance.
9. **Nothing about money is guessed.** A request to the broker shows as out until the broker answers. An answer that never came is reported as unknown, never as failed, and is never sent again automatically. See Sending orders.

### Using the system

- Wrap a surface in an element with class `a5`. It sets the font (`font-sans`), 13px text, tabular figures, `label` on `bg`, and the corner scale `--rs`.
- Set the theme with `data-theme` on the root element: `dark`, `midnight`, `tokyo`, `nord`, `mocha`, `contrast`, `light` or `paper`. The other choices are attributes on the same element: `data-up` (`green`, `blue`, `safe`), `data-corners` (`sharp`, `round`, `soft`), `data-glass` (`glass`, `solid`), `data-font` (`system`, `inter`, `geist`, `plex`, `rounded`), `data-grid` (`on`, `off`) and `data-motion` (`full`, `reduced`). Theming has the full model.
- Take every colour from a token. Do not write a hex value in a component. Text on a fill uses its `on-` token: `on-accent` on `accent`, `on-accent-ink` on `accent-ink`, `on-signal` on `up`, `down` and `orange`.
- Take every radius from a `radius-` token and multiply it by the corner scale: `border-radius: calc(var(--radius-card) * var(--rs))`. Circles and `radius-pill` are not scaled.
- Add `.tap` to anything pressable. It gives the 160ms press feedback.
- Keyboard focus is a 2px `focus` outline at a 2px offset. Do not remove it and do not restyle it per component.

### Voice

Write the way the app already does: plain, second person, sentence case, and about what happens.

- Say what the thing does. "Blur the chart behind panels. Turn off for solid panels and less GPU work."
- Say what happens next. "Your message goes to the agent when it finishes this turn."
- Say what is wrong and how to fix it. "\"claude\" was not found. Install it, or enter its full path."
- Say what is and is not sent. "What you type and the chart data the agent reads are sent to OpenRouter. Your accounts, balances and positions are not."
- Name states as the person sees them: "Waiting for a setup", "Needs your answer", "Paused", "Finished". Not "idle", "blocked" or "awaiting input".
- Label buttons with the action: "Start run", "End run", "Forget key", "Reset to defaults", "See every trade".
- Empty states say what will appear and how to make it appear. "No watches yet. During a run the agent sets conditions here, and the app wakes it only when one comes true."
- Use sentence case everywhere, including titles and buttons. Use numerals. Write units with the number: `+2.0R`, `0.80 lots`, `3.1 pips`, `$0.42`, `25x`.
- Trading terms a trader uses are fine (stop, target, drawdown, sweep). Internal names are not (no tool names in sentences, no "venue", no "session id").
- No exclamation marks, no emoji, no "please", no "successfully". Do not apologise in an error.
- Mark anything simulated as simulated, in words, where the person is looking: "Simulated trades".

### Visual foundations

**Colour.** Eight themes share one set of names. `bg` is the ground. `glass`, `menu` and `solid` are surfaces. `card`, `card-hi` and `fill` are translucent steps on a surface. `label` and `label2` are the only text neutrals. Direction is `up` and `down` with their text forms `up-t` and `down-t` and tints `up-soft` and `down-soft`. Three candle palettes swap those six values and nothing else. The accent is three values that change together: `accent`, `accent-ink`, `accent-soft`.

**Type.** One family, the system UI face (`font-sans`), so the app feels native on each platform. Body is 13px at 1.38 line height with -0.006em tracking. Titles step 14, 15, 17, 20 and 24px at weight 700 with tighter tracking. Captions are 11.5px at weight 600 in `label2`. Marks on the chart are 10.5px at weight 700. Code, tool names and conditions use `font-mono` at 11.5px. Use the `text-` styles; do not add sizes between them. The person can switch the family to Inter, Geist, IBM Plex Sans or a rounded face; never set a family on a component.

**Space.** Spacing steps are 2, 4, 6, 8, 10, 12, 14, 16, 20 and 24px. Lay out with flex or grid and `gap`. Rows are padded 8px left and right, cards 12 to 14px, and floating panels sit 10px from the edge.

**Shape.** Radii grow with the size of the thing: 8 to 10px for controls, 12 to 16px for rows, menus and cards, 20 to 22px for panels. The person can scale all of them with the corner setting. Dots, switches and avatars stay round.

**Depth.** There are three levels: the chart, glass floating over it, and an opaque menu over the glass. Depth comes from `glass-edge`, `glass-edge-s` and `menu-shadow`. Cards inside a panel are flat fills with no shadow.

**Edges.** Use a 1px `sep` line only inside a surface, to divide content. Surfaces themselves have no border; their edge is part of the shadow token.

**States.** Hover is `card`. Selected is `card-hi`. Pressed is a scale to 0.97. Disabled is `alpha-disabled`. On is `good` for a switch and `label` on `bg` for a chip. Focus is the `focus` outline.

### Iconography

- Icons are inline SVG on a 16px grid, drawn with strokes: class `ic` gives `fill: none`, `stroke: currentColor`, a 1.6px stroke and round caps and joins. Use 2px strokes for chevrons and other glyphs under 12px.
- Size them 13 to 16px in controls. They take the text colour of their parent; an idle icon in a list is `label2`.
- Solid glyphs (play, pause, stop) are filled with `currentColor` and have no stroke.
- There is no icon font and no emoji. Do not use emoji as icons or as status marks.
- The agent's mark is a four-point spark (`M8 1.5l1.6 4.9 4.9 1.6-4.9 1.6L8 14.5l-1.6-4.9L1.5 8l4.9-1.6z`). Use it only for the agent.
- Every icon-only button has an `aria-label` and a `title`. Decorative icons are `aria-hidden`.
- There is no logo file in this system. Set the name "OpenTerm" in the text face until a mark is supplied; do not draw one.
