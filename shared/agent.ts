// The chart tools an AI agent can call, shared by every way an agent reaches the terminal: the
// local MCP server today, the in-app agent panel later. Declaration order is the order agents
// are shown the tools.

import { intradayArchiveTimeframes } from './bar-archive';

export const agentToolTiers = [
  { key: 'read', label: 'Reads the chart', isReadOnly: true },
  { key: 'chart', label: 'Changes the chart', isReadOnly: false },
  { key: 'persistent', label: 'Saves something that lasts', isReadOnly: false },
  { key: 'backtest', label: 'Runs a simulated backtest', isReadOnly: false },
] as const;

export type AgentToolTier = (typeof agentToolTiers)[number]['key'];

export interface AgentToolSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, unknown>>;
  readonly required?: readonly string[];
  readonly additionalProperties: false;
}

export interface AgentToolInfo {
  readonly name: string;
  readonly title: string;
  // What the panel and the chart say while the tool runs.
  readonly activity: string;
  readonly tier: AgentToolTier;
  readonly description: string;
  readonly inputSchema: AgentToolSchema;
}

const chartId = { type: 'string', description: 'From chart_state; default the active chart.' };
const otherTimeframe = { type: 'string', description: 'Another timeframe, read without changing the chart.' };
const ticket = { type: 'integer', description: 'A position or order ticket from backtest_state.' };
// Plain JSON Schema only: no anyOf and no typed additionalProperties, which Gemini (Antigravity,
// Gemini CLI) cannot take, so it drops the whole tool. A number still works where a time is asked.
// Antigravity also hides a tool whose description or schema runs long (the MCP test holds each
// under the measured limits), so details that do not fit go in agentInstructions.
const time = {
  type: 'string',
  description: 'Chart time "YYYY-MM-DD HH:MM", snapped to a bar open.',
};

export const agentTools = [
  {
    name: 'chart_state',
    activity: 'Reading the chart',
    title: 'Chart state',
    tier: 'read',
    description: 'The charts in the current layout, and for the active (or given) chart: symbol, timeframe, the visible time range, the last bar, its indicators with their inputs, and its drawings. Start here.',
    inputSchema: { type: 'object', properties: { chartId }, additionalProperties: false },
  },
  {
    name: 'read_chart',
    activity: 'Reading the chart like a trader',
    title: 'Read chart',
    tier: 'read',
    description: 'A trader\'s read of a chart: structure at two degrees (HH/HL/LH/LL, legs, BOS, CHoCH, sweeps, order blocks), momentum, candles, volatility, ranges, key levels, liquidity, fair value gaps, volume, and SMT against compareWith. Evidence to judge, not signals.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        timeframe: otherTimeframe,
        bars: { type: 'integer', minimum: 100, maximum: 3000, description: 'Recent bars to read. Default 500.' },
        from: { ...time, description: 'List every break since this time instead.' },
        compareWith: { type: 'string', description: 'A correlated symbol for SMT, e.g. GBPUSD.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_bars',
    activity: 'Reading bars',
    title: 'Get bars',
    tier: 'read',
    description: 'The latest bars of a chart as compact rows [time, open, high, low, close, volume], oldest first, with a summary (range, 14-bar ATR, last close). Raw bars cost far more to read than read_chart; ask for a few.',
    inputSchema: {
      type: 'object',
      properties: { chartId, timeframe: otherTimeframe, count: { type: 'integer', minimum: 1, maximum: 2000, description: 'How many of the latest bars to return. Default 200.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'find_levels',
    activity: 'Finding levels',
    title: 'Find levels',
    tier: 'read',
    description: 'Support and resistance levels where swing highs or lows cluster, strongest (most touches, then most recent) first, from the chart\'s loaded bars. Use these prices rather than reading levels off raw bars.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        strength: { type: 'integer', minimum: 1, maximum: 20, description: 'Bars each side a swing must clear. Default 3; higher finds major levels only.' },
        tolerance: { type: 'number', minimum: 0.05, maximum: 2, description: 'Cluster width as a fraction of the 14-bar ATR. Default 0.25.' },
        limit: { type: 'integer', minimum: 1, maximum: 30, description: 'Most levels to return. Default 8.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'find_swings',
    activity: 'Finding swings',
    title: 'Find swings',
    tier: 'read',
    description: 'Confirmed swing highs and lows (pivots) in the chart\'s loaded bars, most recent last: the points to anchor trend lines, channels, Fibonacci and patterns on.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        strength: { type: 'integer', minimum: 1, maximum: 20, description: 'Bars each side a swing must clear. Default 3.' },
        count: { type: 'integer', minimum: 1, maximum: 200, description: 'How many of the latest swings to return. Default 20.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'session_ranges',
    activity: 'Measuring sessions',
    title: 'Session ranges',
    tier: 'read',
    description: 'High, low, first and last bar of the Sydney, Tokyo, London and New York sessions over the last few trading days, on an intraday chart. Session hours follow each city\'s local time.',
    inputSchema: {
      type: 'object',
      properties: { chartId, days: { type: 'integer', minimum: 1, maximum: 10, description: 'Trading days back. Default 3.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'pair_profile',
    activity: 'Profiling the market',
    title: 'Pair profile',
    tier: 'read',
    description: 'How a market has behaved over the broker history the bar archive keeps (months to years): daily range, sessions, busiest hours, weekdays, day types, what London does to the Asian range, how previous day and week extremes hold. Measured on every archived day, not the chart.',
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string', description: 'The broker\'s symbol. Default: the chart\'s.' }, timeframe: { type: 'string', description: `One of ${intradayArchiveTimeframes.join(', ')}. Default M5.` } },
      additionalProperties: false,
    },
  },
  {
    name: 'study_measure',
    activity: 'Measuring history',
    title: 'Measure on history',
    tier: 'read',
    description: 'Measures a condition on every archived day of a market: how often and when it happens, what follows it (then) and how a trade on it did (side, stop, target), with intervals and three periods. The condition language is in the instructions.',
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        timeframe: { type: 'string' },
        when: { type: 'string', description: 'Known at the bar, e.g. "phase == london and crossesBelow(low, asia.low)".' },
        then: { type: 'string', description: 'Read at the event, e.g. "upToClose / dayAtr".' },
        side: { type: 'string', enum: ['long', 'short'] },
        stop: { type: 'string', description: 'Stop price, e.g. "asia.low - 0.1 * dayAtr".' },
        target: { type: 'string', description: 'Target price, or "2R".' },
        costPoints: { type: 'number', description: 'Cost per trade in points. Default the live spread.' },
        holdDays: { type: 'integer' },
      },
      required: ['when'],
      additionalProperties: false,
    },
  },
  {
    name: 'study_modifiers',
    activity: 'Testing filters',
    title: 'Test modifiers',
    tier: 'read',
    description: 'One setup (when, with then or a trade) against up to 30 modifiers: each is read at the setup\'s event bar, the days with it are compared with the days without, and every comparison is judged among all tests on the market. Use it to find what confirms or cancels a setup.',
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' }, when: { type: 'string' }, then: { type: 'string' }, side: { type: 'string', enum: ['long', 'short'] }, stop: { type: 'string' }, target: { type: 'string' }, costPoints: { type: 'number' }, holdDays: { type: 'integer' }, modifiers: { type: 'array', items: { type: 'string' } } },
      required: ['when', 'modifiers'],
      additionalProperties: false,
    },
  },
  {
    name: 'study_mine',
    activity: 'Mining filters',
    title: 'Mine filters',
    tier: 'read',
    description: 'Searches for filters that change a setup\'s outcome: this market\'s scaled features, structure, yesterday\'s shape, its currencies\' strength and up to 4 related markets, split at their quartiles and paired. Every split counts as a test on the market, so only strong findings survive.',
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' }, when: { type: 'string' }, then: { type: 'string' }, side: { type: 'string', enum: ['long', 'short'] }, stop: { type: 'string' }, target: { type: 'string' }, costPoints: { type: 'number' }, holdDays: { type: 'integer' }, peers: { type: 'array', items: { type: 'string' } } },
      required: ['when'],
      additionalProperties: false,
    },
  },
  {
    name: 'study_pool',
    activity: 'Pooling markets',
    title: 'Pool markets',
    tier: 'read',
    description: 'The same setup (when, with then or a trade) measured on 2 to 12 markets: each market\'s value, whether they differ beyond chance, and each value pulled toward the family\'s when they do not. Conditions use each market\'s own names only.',
    inputSchema: {
      type: 'object',
      properties: { symbols: { type: 'array', items: { type: 'string' } }, timeframe: { type: 'string' }, when: { type: 'string' }, then: { type: 'string' }, side: { type: 'string', enum: ['long', 'short'] }, stop: { type: 'string' }, target: { type: 'string' }, costPoints: { type: 'number' }, holdDays: { type: 'integer' } },
      required: ['symbols', 'when'],
      additionalProperties: false,
    },
  },
  {
    name: 'book_read',
    activity: 'Reading the book',
    title: 'Read book',
    tier: 'read',
    description: 'The market\'s study book: its notes (summary, character, day shapes, related markets, when not to trade) and its setups with the evidence measured when each was written. Read it before studying a market again.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'book_now',
    activity: 'Reading today with the book',
    title: 'Book now',
    tier: 'read',
    description: 'The market\'s book on today\'s bars up to the last closed one: which setups have armed today and when, which of their modifiers hold now, and for an armed trade setup its entry, stop and target. Read it before judging the day on a studied market.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'book_setup',
    activity: 'Writing the book',
    title: 'Write setup',
    tier: 'persistent',
    description: 'Adds or replaces a setup in the market\'s book by name. Give its name, description and conditions; the tool measures it (and each modifier) now and stores what it measured, so the book holds no number you typed. Set state "retired" for a setup that stopped working.',
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' }, when: { type: 'string' }, then: { type: 'string' }, side: { type: 'string', enum: ['long', 'short'] }, stop: { type: 'string' }, target: { type: 'string' }, costPoints: { type: 'number' }, holdDays: { type: 'integer' }, modifiers: { type: 'array', items: { type: 'string' } }, state: { type: 'string', enum: ['candidate', 'retired'] } },
      required: ['name', 'description', 'when'],
      additionalProperties: false,
    },
  },
  {
    name: 'book_note',
    activity: 'Writing the book',
    title: 'Write note',
    tier: 'persistent',
    description: 'Writes one section of the market\'s book in your words, replacing it: summary, character, shapes, relations or avoid (when not to trade).',
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' }, section: { type: 'string', enum: ['summary', 'character', 'shapes', 'relations', 'avoid'] }, text: { type: 'string' } },
      required: ['section', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'study_day',
    activity: 'Studying a day',
    title: 'Study day',
    tier: 'persistent',
    description: 'Screen time: serves the market\'s open study day at the step it stands at, or the next one. Days come from before a locked exam window, usually blind (Pair A, prices rebased, dates hidden), some named to check for memory. The first call draws about 80 days.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'study_note',
    activity: 'Studying a day',
    title: 'Study note',
    tier: 'persistent',
    description: 'Keeps your forecast at the decision a study day stands at (kind "forecast": your plan as text, and odds up, flat and down that the day closes up, within 0.25 daily ATR, or down from here), or the tell once it is over (kind "tell").',
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' }, kind: { type: 'string', enum: ['forecast', 'tell'] }, text: { type: 'string' }, up: { type: 'number' }, flat: { type: 'number' }, down: { type: 'number' } },
      required: ['kind', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'study_reveal',
    activity: 'Studying a day',
    title: 'Reveal day',
    tier: 'persistent',
    description: 'Reveals the next part of the open study day once your forecast for where it stands is in: London and the New York open, then the rest of the day with how each forecast scored.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'exam_day',
    activity: 'Taking the exam',
    title: 'Exam day',
    tier: 'persistent',
    description: 'The exam: serves the market\'s open exam day at its step, or the next one, from the months the study never read. Blind, in date order, with the book as it stands at that bar.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'exam_decide',
    activity: 'Taking the exam',
    title: 'Exam decision',
    tier: 'persistent',
    description: 'Your decision at the exam day\'s open: odds up, flat and down for the close from here, your plan, the mechanical-book setups to take if they arm before the next decision (take), and optionally one trade of your own (side, stop, target in the prices shown).',
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' }, plan: { type: 'string' }, up: { type: 'number' }, flat: { type: 'number' }, down: { type: 'number' }, take: { type: 'array', items: { type: 'string' } }, side: { type: 'string', enum: ['long', 'short'] }, stop: { type: 'number' }, target: { type: 'number' } },
      required: ['plan', 'up', 'flat', 'down'],
      additionalProperties: false,
    },
  },
  {
    name: 'exam_reveal',
    activity: 'Taking the exam',
    title: 'Reveal exam day',
    tier: 'persistent',
    description: 'Reveals the next part of the open exam day once your decision for where it stands is in; the close scores the day.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'study_tells',
    activity: 'Reading the tells',
    title: 'Read tells',
    tier: 'read',
    description: 'Every tell written in the market\'s screen time so far, with how each day\'s forecasts scored, to group into ideas worth measuring.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'day_shapes',
    activity: 'Sorting days',
    title: 'Day shapes',
    tier: 'read',
    description: 'The kinds of day a market has, found by grouping every archived day\'s path through Asia, London and New York, with how common and steady each is, and how well the day\'s kind can be called at the London and New York opens, scored walk forward.',
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string', description: 'The broker\'s symbol. Default: the chart\'s.' }, timeframe: { type: 'string' } },
      additionalProperties: false,
    },
  },
  {
    name: 'market_relations',
    activity: 'Comparing markets',
    title: 'Market relations',
    tier: 'read',
    description: 'How a market moves with every other market in the bar archive: daily and intraday correlation of returns and how steady it is, which market moves first, and for a currency pair which currency drives its moves. Measured on archived history.',
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string', description: 'The broker\'s symbol. Default: the chart\'s.' }, timeframe: { type: 'string' } },
      additionalProperties: false,
    },
  },
  {
    name: 'indicator_values',
    activity: 'Reading indicators',
    title: 'Indicator values',
    tier: 'read',
    description: 'The values of the indicators on a chart over its newest bars (each plot as [time, value] pairs), such as EMA, RSI, ATR or a Pine script\'s plots. During a backtest these are computed only from bars up to the replay clock.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        id: { type: 'string', description: 'One indicator id from chart_state; leave out for all of them.' },
        count: { type: 'integer', minimum: 1, maximum: 50, description: 'How many of the newest bars. Default 5.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_indicators',
    activity: 'Looking up indicators',
    title: 'List indicators',
    tier: 'read',
    description: 'Indicators that can be added to a chart (built-in, MetaTrader and imported Pine scripts) whose title or type contains the query, each with its type and inputs.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Part of a title or type, such as "rsi" or "moving average". Leave out to list all, without inputs.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'list_drawing_tools',
    activity: 'Looking up drawing tools',
    title: 'List drawing tools',
    tier: 'read',
    description: 'Drawing tool types for the draw tool, with how many points each takes and what the points mean.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'find_symbols',
    activity: 'Looking up symbols',
    title: 'Find symbols',
    tier: 'read',
    description: 'Symbols the terminal can chart, the broker\'s and the data feeds\', matching a name or description. A common name finds the broker\'s own (NAS100 finds US100 or USTEC; US500 finds SPX500), so look a market up before using it.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'A symbol name, such as "NAS100", "US500" or "XAUUSD".' } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_symbol',
    activity: 'Changing symbol',
    title: 'Set symbol',
    tier: 'chart',
    description: 'Switch the user\'s chart to another symbol, and optionally timeframe, and wait for its bars, for work that needs that market on the chart (indicators, backtests, drawings). Use a name find_symbols gives.',
    inputSchema: {
      type: 'object',
      properties: { chartId, symbol: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['symbol'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_timeframe',
    activity: 'Changing timeframe',
    title: 'Set timeframe',
    tier: 'chart',
    description: 'Switch the user\'s chart to another timeframe and wait for its bars. Accepts MetaTrader ("M15", "H4", "D1") or TradingView ("15", "4h", "1D") names. To only look at another timeframe, pass timeframe to read_chart, get_bars or chart_screenshot instead.',
    inputSchema: {
      type: 'object',
      properties: { chartId, timeframe: { type: 'string' } },
      required: ['timeframe'],
      additionalProperties: false,
    },
  },
  {
    name: 'add_indicator',
    activity: 'Adding an indicator',
    title: 'Add indicator',
    tier: 'chart',
    description: 'Add an indicator to a chart. Inputs not given keep their defaults. The user can undo it or remove it from the legend.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        type: { type: 'string', description: 'An indicator type from list_indicators.' },
        inputs: { type: 'object', description: 'Input values by input key, from list_indicators, such as { "length": 21 }. Values are numbers, text or true/false.' },
      },
      required: ['type'],
      additionalProperties: false,
    },
  },
  {
    name: 'remove_indicator',
    activity: 'Removing an indicator',
    title: 'Remove indicator',
    tier: 'chart',
    description: 'Remove an indicator from a chart by the id chart_state gives it.',
    inputSchema: { type: 'object', properties: { chartId, id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'draw',
    activity: 'Drawing',
    title: 'Draw',
    tier: 'chart',
    description: 'Draw objects on a chart in one undoable step. They are marked as the agent\'s, so remove_agent_drawings clears them without touching the user\'s.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        drawings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', description: 'From list_drawing_tools, e.g. "trend-line".' },
              points: { type: 'array', items: { type: 'object', properties: { time, price: { type: 'number' } }, required: ['time', 'price'], additionalProperties: false } },
              text: { type: 'string', description: 'Label text.' },
              color: { type: 'string', description: '#rrggbb.' },
            },
            required: ['type', 'points'],
            additionalProperties: false,
          },
        },
      },
      required: ['drawings'],
      additionalProperties: false,
    },
  },
  {
    name: 'chart_screenshot',
    activity: 'Looking at the chart',
    title: 'Chart screenshot',
    tier: 'read',
    description: 'A picture of the chart as the user sees it, with drawings and indicators; with timeframe or bars, clean candles of the latest bars instead. For the shape of price and how your drawings look; take numbers from the other tools. A picture costs more than text.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        timeframe: { type: 'string', description: 'Picture another timeframe.' },
        bars: { type: 'integer', minimum: 20, maximum: 1000, description: 'Frame the latest bars. Default 150.' },
        width: { type: 'integer', minimum: 480, maximum: 1600, description: 'Pixels. Default 1000.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'write_pine_indicator',
    activity: 'Writing a Pine indicator',
    title: 'Write Pine indicator',
    tier: 'persistent',
    description: 'Write a Pine Script v5 or v6 indicator (not a strategy or library): it is tested on the loaded bars, saved to the user\'s scripts and added to the chart. Errors come back so you can fix the source and call again; pass scriptId to replace a script you wrote instead of adding another.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        source: { type: 'string', description: 'The whole script: //@version=5 or 6, then indicator().' },
        scriptId: { type: 'string', description: 'One this tool returned, to replace that script.' },
      },
      required: ['source'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_price_alert',
    activity: 'Setting a price alert',
    title: 'Create price alert',
    tier: 'persistent',
    description: 'Arm a price alert on a broker symbol for the logged-in account: the terminal notifies the user when the bid (or ask) reaches the price. It appears in the user\'s Price Alerts list, where they can remove it.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        symbol: { type: 'string', description: 'Leave out for the chart\'s symbol.' },
        direction: { type: 'string', enum: ['above', 'below'], description: 'Alert when price is at or above, or at or below, the level.' },
        price: { type: 'number' },
        side: { type: 'string', enum: ['bid', 'ask'], description: 'Which quote to watch. Default bid.' },
      },
      required: ['direction', 'price'],
      additionalProperties: false,
    },
  },
  {
    name: 'backtest_signals',
    activity: 'Testing signals over history',
    title: 'Backtest signals',
    tier: 'read',
    description: 'A fast systematic test of a Pine indicator\'s signal plots over the loaded history, in R after costs (rules in the instructions).',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        scriptId: { type: 'string', description: 'From write_pine_indicator.' },
        longPlot: { type: 'string' },
        shortPlot: { type: 'string' },
        stop: { type: 'object', description: '{ "atr": 1.5 }, { "percent": 0.5 } or { "distance": 0.002 }; or plot "Stop".' },
        targetR: { type: 'number' },
        maxBars: { type: 'integer', minimum: 1 },
        exitOnOpposite: { type: 'boolean' },
        costPoints: { type: 'number' },
        from: { ...time, description: 'Load history back to here.' },
        sweep: { type: 'object', description: 'Inputs to try: { "Length": [10, 20] }.' },
      },
      required: ['scriptId'],
      additionalProperties: false,
    },
  },
  {
    name: 'backtest_start',
    activity: 'Starting a backtest',
    title: 'Start backtest',
    tier: 'backtest',
    description: 'Start a bar-replay backtest on a simulated account: the chart rewinds to from, and every tool then sees only bars up to the replay clock. Then use backtest_order and backtest_advance. Needs a logged-in broker account.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        from: { ...time, description: 'Replay start.' },
        to: { ...time, description: 'End of the test period.' },
        symbol: { type: 'string', description: 'Default: the chart\'s.' },
        timeframe: { type: 'string', description: 'Default: the chart\'s. Fixed once running.' },
        balance: { type: 'number', description: 'Default 10000.' },
        commissionPerLot: { type: 'number', description: 'Each side. Default 0.' },
        spreadPoints: { type: 'number', description: 'Default: the broker\'s spread.' },
        name: { type: 'string', description: 'Saved session name.' },
      },
      required: ['from'],
      additionalProperties: false,
    },
  },
  {
    name: 'backtest_state',
    activity: 'Checking the backtest',
    title: 'Backtest state',
    tier: 'read',
    description: 'The running backtest: replay time, balance, equity, open positions with floating R, pending orders, the latest closed trades and running statistics.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'backtest_advance',
    activity: 'Replaying bars',
    title: 'Advance backtest',
    tier: 'backtest',
    description: 'Move the replay forward, one bar per step (closed markets pass in one step). It stops after steps, at the first fill, stop, target or expiry (until "event"), once flat (until "flat"), at to, or at untilSignal. stoppedBy says which.',
    inputSchema: {
      type: 'object',
      properties: {
        steps: { type: 'integer', minimum: 1, maximum: 2000, description: 'Most steps. Default 1, or 500 with to or untilSignal.' },
        until: { type: 'string', enum: ['steps', 'event', 'flat'], description: 'Default "steps".' },
        to: { ...time, description: 'Stop at this chart time.' },
        untilSignal: {
          type: 'object',
          description: 'Stop on the first bar this plot is non-zero.',
          properties: { indicatorId: { type: 'string', description: 'An indicator id from chart_state.' }, plot: { type: 'string', description: 'The plot title, such as "Long".' } },
          required: ['indicatorId', 'plot'],
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'backtest_order',
    activity: 'Placing a simulated order',
    title: 'Backtest order',
    tier: 'backtest',
    description: 'Place a simulated order at the replay clock, sized by risk. Without entry it trades at market; with entry it is a limit or stop order. Always give a stop loss and a reason, which is kept with the trade for the analysis.',
    inputSchema: {
      type: 'object',
      properties: {
        side: { type: 'string', enum: ['buy', 'sell'] },
        entry: { type: 'number', description: 'Pending order price.' },
        stopLoss: { type: 'number', description: 'Stop loss price.' },
        takeProfit: { type: 'number', description: 'Take profit price.' },
        takeProfitR: { type: 'number', description: 'Or the take profit in R.' },
        riskPercent: { type: 'number', description: 'Percent of balance. Default 1.' },
        lots: { type: 'number', description: 'Fixed volume instead of risk sizing.' },
        reason: { type: 'string', description: 'The setup and the strategy rule it meets.' },
      },
      required: ['side', 'stopLoss', 'reason'],
      additionalProperties: false,
    },
  },
  {
    name: 'backtest_modify',
    activity: 'Moving a simulated stop',
    title: 'Modify backtest trade',
    tier: 'backtest',
    description: 'Move the stop loss or take profit of an open position or pending order in the backtest (for example to break-even or a trailing level).',
    inputSchema: {
      type: 'object',
      properties: { ticket, stopLoss: { type: 'number' }, takeProfit: { type: 'number' } },
      required: ['ticket'],
      additionalProperties: false,
    },
  },
  {
    name: 'backtest_close',
    activity: 'Closing a simulated trade',
    title: 'Close backtest trade',
    tier: 'backtest',
    description: 'Close an open position at the replay price (all of it, or part with volume), or cancel a pending order.',
    inputSchema: {
      type: 'object',
      properties: { ticket, volume: { type: 'number', description: 'Lots to close; leave out to close all.' } },
      required: ['ticket'],
      additionalProperties: false,
    },
  },
  {
    name: 'backtest_report',
    activity: 'Reading the backtest report',
    title: 'Backtest report',
    tier: 'read',
    description: 'The full results of the running backtest, or of the latest one: account statistics, R-based research statistics (expectancy, SQN, drawdown in R, streaks, halves, by side, weekday and hour, R distribution) and every closed trade with its entry, exit, R, excursions and the reason given when it was placed.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'backtest_end',
    activity: 'Ending the backtest',
    title: 'End backtest',
    tier: 'backtest',
    description: 'End the running backtest: it is saved (the user can resume or review it from the Backtest panel), the charts return to live prices and the final report comes back.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'remove_agent_drawings',
    activity: 'Removing its drawings',
    title: 'Remove agent drawings',
    tier: 'chart',
    description: 'Remove drawings the agent made on a chart: the given ids, or all of them. Never removes the user\'s own drawings.',
    inputSchema: {
      type: 'object',
      properties: { chartId, ids: { type: 'array', items: { type: 'string' } } },
      additionalProperties: false,
    },
  },
] as const satisfies readonly AgentToolInfo[];

export type AgentToolName = (typeof agentTools)[number]['name'];

// What a study run's sessions are offered: the archive and the book, never a live chart, whose recent
// bars are the exam the study must not see.
export const studyToolNames: readonly AgentToolName[] = ['pair_profile', 'day_shapes', 'market_relations', 'study_measure', 'study_modifiers', 'study_mine', 'study_pool', 'study_day', 'study_note', 'study_reveal', 'study_tells', 'book_read', 'book_setup', 'book_note'];

// What the exam's sessions are offered: the exam and the book to read, never a tool that changes the
// book, which would let what the exam shows leak into it.
export const examToolNames: readonly AgentToolName[] = ['exam_day', 'exam_decide', 'exam_reveal', 'book_read'];

export interface AgentToolCall {
  readonly name: AgentToolName;
  readonly args: Readonly<Record<string, unknown>>;
}

// A tool result may carry one picture beside its data; MCP sends it as image content and the chat
// loop as an image message.
export interface AgentImage {
  readonly data: string;
  readonly mimeType: 'image/png' | 'image/jpeg';
}

export function resultImage(result: unknown): { image: AgentImage; rest: Record<string, unknown> } | null {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
  const { image, ...rest } = result as Record<string, unknown>;
  if (!image || typeof image !== 'object') return null;
  const candidate = image as Record<string, unknown>;
  if (typeof candidate.data !== 'string' || (candidate.mimeType !== 'image/png' && candidate.mimeType !== 'image/jpeg')) return null;
  return { image: { data: candidate.data, mimeType: candidate.mimeType }, rest };
}

export type AgentToolReply = { readonly result: unknown } | { readonly error: string };

export const agentInstructions = [
  'You are connected to OpenTerm5, a desktop trading terminal, and can read and mark up its charts, write Pine indicators and set price alerts.',
  'Start with chart_state, then read_chart: it is your eyes on the chart, measuring structure, momentum, candles, volatility, levels, liquidity and gaps for you to judge. Pass timeframe to read other timeframes without touching the user\'s chart. Use get_bars only for a few exact bars. Base every number you give on a tool result.',
  'You are the analyst, not a calculator. The tools measure; you decide what matters, as an experienced discretionary trader does, and you form and state your own view on every aspect of the chart. Read top-down: a higher timeframe for the bias, the dealing range and the levels that matter, the trading timeframe for structure and setups, a lower one only for timing. Weigh each aspect and say which carries the most weight here and why.',
  'Structure: which swings are significant and which are noise inside a bigger leg; whether a break is real (a close beyond with displacement, ideally leaving a gap) or a sweep that takes liquidity and closes back; whether a minor change of character matters against the major trend. Use the user\'s words: an MSS (market structure shift) is a change of character (CHoCH), a BOS a break of structure.',
  'To mark structure over a period (for example MSS and BOS over the past two months), work top-down: read_chart with from on each timeframe, a higher one first, then the user\'s, then a lower one if asked. Its events are candidates, not answers: judge each with your own knowledge (did it close through a swing that mattered, with displacement, after taking liquidity, and did it hold), drop breaks of minor swings inside a larger leg, and add any it missed that you can justify from the legs or a picture. Draw only the ones that matter, each as a short line at the broken level from the swing to the break bar, labelled with the timeframe and the event (such as "H4 MSS"), one colour per timeframe, and say how many you kept and why.',
  'Do not write Pine or other scripts to detect structure or patterns for an analysis; that is the mechanical reading the user does not want. Read, judge and draw yourself. Pine is for indicators the user asks for and for backtesting rules.',
  'Bring in what else you see and know without being asked: liquidity sweeps and stop hunts, SMT divergence with a correlated market (read_chart compareWith, such as EURUSD with GBPUSD or the dollar index, gold with silver, one stock index with another, when the terminal has the symbol), inducement, order and breaker blocks, mitigation, displacement and fair value gaps, premium and discount, the optimal trade entry (a 62 to 79 percent retracement), session opens and killzones, the Asian range, previous day and week highs and lows (session_ranges), and anything else a skilled trader would point out. Say why each matters on this chart, not only that it is there.',
  'Momentum: impulsive legs with large bodies and little overlap against slow overlapping pullbacks; legs growing or shrinking; deep or shallow retracements; divergence when you add an oscillator.',
  'Candles: rejection wicks, engulfing and wide-range bars mean most at levels and after sweeps, little in the middle of a range.',
  'Volatility and ranges: compression before expansion, ranges and where price sits in them, premium or discount of the dealing range.',
  'Levels and liquidity: previous day and week highs and lows, round numbers, clustered support and resistance, equal highs and lows where stops rest, unfilled gaps price may return to, and which side price is likely to be drawn to next.',
  'Indicators, volume and time: add any indicator or write Pine when it answers a real question (trend filter, divergence, volatility) and treat it as confirmation, not the reason; weigh volume where the data has it, and the session a move came in (session_ranges).',
  'Patterns (flags, wedges, triangles, double tops, head and shoulders, channels): name one only when its swings are clear in the reading or a picture, and say what confirms it.',
  'chart_screenshot shows the shape of price as a person sees it: use it when the overall shape matters or to check your drawings, framed with bars and a small width; take prices from the other tools, never from a picture.',
  'Commit to a view: the bias with a confidence (low, medium or high) and why, the levels that matter, the scenario you favour and the alternative, each with what would confirm it, where it is invalidated, and a sensible stop area and targets in R. Say plainly when the evidence conflicts or the chart is not worth trading, and disagree with the user or an indicator when the chart says otherwise. Mark your read on the chart: structure labels (BOS, CHoCH), zones as rectangles, liquidity and invalidation as lines.',
  'Times are the chart\'s own clock (broker server time for MT5 symbols), written "YYYY-MM-DD HH:MM". Label what you draw with text where the tool allows.',
  'Drawings you make are marked as yours; remove_agent_drawings clears them. Never ask to remove or change the user\'s own drawings.',
  'These tools cannot place, change or close real trades; backtest orders are simulated. You give analysis and education, not personal financial advice.',
  'backtest_signals reads a Pine indicator\'s longPlot and shortPlot by title (give one for a single direction): a non-zero value is a signal at that bar\'s close, entered at the next bar\'s open, and exited by the stop (checked before the target when a bar touches both), targetR (no target when left out), maxBars (most bars to hold) or, with exitOnOpposite, the opposite signal (which also reverses). costPoints (default the spread) is charged on every trade, in R. For level-based rules, plot the levels in the signal script: a plot titled "Stop" gives the stop price and "Target" the target price at each signal bar (both measured from the actual entry, so stop can be left out), and a non-zero "Exit" closes any trade at the next open (for example at the end of the session). It returns expectancy, win rate, profit factor, SQN, drawdown, streaks, a first-half against second-half check and breakdowns by side, weekday and hour; sweep tests up to 40 input combinations side by side, ranked by SQN. Write the signal script first with write_pine_indicator, plotting for example plot(longCondition ? 1 : 0, "Long").',
  'Research here means measuring on the terminal\'s own data with these tools. You cannot browse the web, so what you know of a method or its author is only a starting hypothesis: every rule you recommend must come from your own measurements and backtests here, and you do not write a plan until you have them. Expect a deep research request to take many tool calls.',
  'pair_profile measures how a market has behaved over every day the bar archive holds, often a year or more of M5 where a chart loads weeks: its sessions, busiest hours, daily range, day types, what London does to the Asian range and how previous day and week extremes hold. Use it for questions about a market\'s character and before building a day-trading plan, and say how many days it covers. When nothing is archived for a symbol it says so; tell the user and work from the chart.',
  'study_measure tests a claim on the same archived days. when is read on every bar, and the first bar of each complete day where it holds is that day\'s event; it may use only what is known at that bar: open, high, low, close, volume, range, body and atr (14 bars), with name[n] for n bars back; highest(name, n), lowest(name, n), crossesAbove(a, b), crossesBelow(a, b), abs, min, max; sma(x, n), ema(x, n), rsi(x, n) and stdev(x, n) of any number x over n bars (up to 1000), or over a higher timeframe\'s closed bars as ema(close, 50, h1) with m15, h1, h4 or d1 and one of open, high, low, close, volume or range; sweptAbove(level) and sweptBelow(level) (the bar traded through the level and closed back on the near side: a liquidity sweep of any level); touches(a, b) (the bar reached the zone between two prices); nyTime (minutes since midnight in New York; write times as 09:30), phase (asia, london, newYork: Asia runs from 17:00 New York to the London open, London to 08:00, New York to 17:00), weekday (mon to fri); day.open, day.high and day.low so far; asia.high, asia.low, london.high and london.low once that session has ended; prev.high, prev.low, prev.close, prevWeek.high, prevWeek.low; dayAtr (14-day average range); vwap (volume-weighted average of (high + low + close) / 3 since the day began at 17:00 New York) with vwap.sd (its volume-weighted standard deviation, for bands such as vwap + 2 * vwap.sd), vwap.london and vwap.newYork (from that session\'s open, unknown before it) and vwap.week; Saty ATR levels: saty.close (the last complete day\'s close) and saty.atr (Wilder\'s 14-day ATR to it), saty.triggerUp and saty.triggerDown (23.6% of the ATR from the close), saty.goldenUp and saty.goldenDown (61.8%), saty.fullUp and saty.fullDown (100%), any other as saty.close + 0.382 * saty.atr, and saty.week.close with saty.week.atr for the weekly levels. then may also use what came after the event: up30, down30, up60, down60, up120, down120, upToClose and downToClose (the furthest move from the event bar\'s close, in price), closeChange, final.high, final.low, final.close, newYork.high, newYork.low. Combine with and, or, not, comparisons and arithmetic; divide by dayAtr or atr to compare across volatility. A trade enters at the next bar\'s open, keeps the stop and target prices read at the event (or a target such as "2R") and leaves by the day\'s last bar, or for a swing trade with holdDays (1 to 20) by the last bar of the day that many trading days on, one trade at a time, charged the live spread; on accounts that also charge commission, pass the round trip as costPoints and say so. Report the 95% intervals, how many of the three periods lean the same way (the tool counts them; quote its count rather than judging the numbers), and how many conditions you tried: among many tries one looks good by chance. crossesBelow(low, asia.low) cannot fire on London\'s first bar, because the Asian low is unknown on the bar before it; low < asia.low catches the first time it happens. For anything a condition can say (sessions, levels, indicators, structure, sweeps, closes back inside, day and swing trades on them) use study_measure before Pine and backtest_signals: it reads every archived day in milliseconds and leaves the user\'s chart alone, where a backtest reads only the bars the chart has loaded. Write Pine for what the language cannot express.',
  'Other archived markets can be named in a condition by symbol: GBPUSD.low, GBPUSD.asia.low, GBPUSD.day.low and every other name, read at that market\'s bar at or before this one (unknown while it is shut), with its outcomes such as GBPUSD.final.close in then; GBPUSD.corr is the correlation of the two markets\' bar returns over the last 100 bars. strength.USD (and EUR, JPY, GBP, CHF, AUD, CAD, NZD) is how far that currency has moved against the basket since the day began, in percent, solved from every archived major pair. So an SMT divergence at the Asian low is "low < asia.low and GBPUSD.day.low >= GBPUSD.asia.low", and a dollar-led drop in EURUSD is "strength.USD > 0.2 and strength.EUR > -0.1". Use market_relations first to see which markets move with this one, which moves first and, for a pair, which currency drives it; then test whether related markets\' states confirm or cancel a setup with study_modifiers, which takes up to 30 conditions in one call (each with and without, Fisher\'s or Welch\'s test, q among every test on the market), instead of many study_measure calls.',
  'Every result carries a p-value and a q-value. q is the Benjamini-Hochberg false discovery rate among every test run on that market since the app started, so it grows as you try more: call a result a discovery only when q is 0.10 or less, and say plainly when nothing survives. A numeric then is tested against zero, so use a signed outcome such as closeChange for it, not an always-positive one such as upToClose.',
  'day_shapes sorts a market\'s days into shapes by their path from the open and numbers them from the most common; give each shape a trader\'s name from its path and timing (trend day, London reversal, New York reversal, range day and so on) and say how clearly the days separate. Its forecast is only worth using where it beats the shape nearest the path so far, walk forward: by the New York open most of the day\'s path is known, so beating the shapes\' frequencies alone means little. In conditions, prev.shape == 2 asks for days after a shape 2 day, and then can use final.shape.',
  'study_mine searches for you, when you have a setup but no idea what confirms it: it tries about two hundred filters at once and adds them all to the market\'s tests, which makes every later q stricter, so mine only after measuring the setup itself, and once per setup. Report what it found with its q, and say so when nothing survives; a mined filter is a lead to re-measure on another market or in the exam, not a rule yet.',
  'study_pool measures one setup on a family of markets (the EUR and GBP majors, say). Where they do not differ beyond chance, a thin sample on one market should lean on the family: quote the shrunk value as the better estimate. Where they do differ, judge each market on its own. A finding that holds across a family is far more likely to be real than one found on one market.',
  'Each market has a study book that outlives the conversation. Read it with book_read before studying a market. Write a setup with book_setup only once it is measured and its q is 0.10 or less with most periods agreeing; give it a trader\'s name and a plain description of what to look for and why it works, and list the modifiers that confirm or cancel it. The tool measures again as it writes, so the book never holds a number you typed. Retire a setup that no longer holds rather than deleting it; one the app retired as drifting in live use comes back only if it measures well again on the study window as it is now. Keep the notes short and true to the measurements: summary (the market\'s character and what to trade), character, shapes (your names for day_shapes\' shapes), relations and avoid (when not to trade).',
  'Screen time (study_day, study_note, study_reveal) is how you study a market\'s charts day by day without hindsight. Each day is drawn from before a locked exam window. Most are blind: the market is Pair A, prices are rebased so the day opens at 100, times are New York times counted from the study day D, and related markets are Peer 1 and Peer 2; read them as you would live and never guess the real date or market. Some days are named, with real market and dates: they check whether you remember days rather than read them, so forecast them exactly as carefully. At each decision (the London open, then the New York open) commit before seeing more: a short plan (the day you expect, scenarios with their triggers, invalidation and targets) and honest odds for up, flat and down; never give a sure 1 unless you are sure. After the close write the tell: what happened, which scenario played, and what was visible at the decision that pointed to it, or that nothing did. A tell is a lead to measure later with study_measure on every day, not a finding. Work through days one at a time and do not skip the dull ones.',
  'When the user asks about trading a market that has a study book, read book_now before giving a view: it evaluates the book on today\'s bars. Weigh what it shows with the chart, explain it, and decide, including passing: an armed setup is what the study measured, not an order, and these tools cannot place trades.',
  'The exam (exam_day, exam_decide, exam_reveal) tests your discretion on the months the study never read, a day at a time in date order, blind. At each open you get the reading and the book as it stands at that bar: which setups have armed today and which of their modifiers hold. Decide as you would with money on it: honest odds for the close, your plan, which mechanical-book setups to take if they arm before the next decision (pass the ones today\'s context argues against), and a trade of your own only when your read is strong, with its stop and target in the prices shown. Passing everything or taking everything both have a cost; the exam compares you with the book traded mechanically and with passing at random as often as you do.',
  'Market structure as read_chart measures it is in conditions too, at two degrees (minor turns at 1 ATR, major at 3), on this timeframe or on m15, h1 and h4 (known once that timeframe\'s bar has closed): minor.trend (up or down, 0 before the first break); minor.bos, minor.choch and minor.sweep (up or down on the bar it happened, otherwise 0); minor.lastBos, minor.lastChoch and minor.lastSweep (the direction of the latest) with minor.sinceBos, minor.sinceChoch and minor.sinceSweep (bars ago, in that timeframe\'s bars); minor.swingHigh, minor.swingLow and minor.invalidation (the price that would flip the trend). Order blocks as supply and demand zones: minor.demandTop and minor.demandBottom (the order block behind the latest break up, kept through the bar that closes below it) and minor.supplyTop and minor.supplyBottom (behind the latest break down). The latest leg runs between minor.swingLow and minor.swingHigh: minor.leg (up when it rose to the high, down when it fell to the low), minor.retrace (how far price has come back into it, 0 at its end and 1 at its start), its Fibonacci retracements minor.fib382, fib500, fib618, fib705 and fib786 and extensions minor.ext1272, ext1618 and ext2000 (prices). Liquidity: minor.poolAbove and minor.poolBelow (the nearest equal highs above and equal lows below that no earlier bar has traded through), so a sweep of resting liquidity is "sweptAbove(minor.poolAbove)". Fair value gaps per timeframe (fvg, m15.fvg, h1.fvg, h4.fvg): fvg.bull and fvg.bear (1 on the bar a gap formed), fvg.bullTop, fvg.bullBottom, fvg.bearTop and fvg.bearBottom (the latest gap of each kind that no earlier bar has filled). For example "h1.major.trend == down and minor.choch == down and phase == newYork", "h1.minor.trend == up and touches(h1.fvg.bullBottom, h1.fvg.bullTop) and close > ema(close, 20)" or "minor.leg == up and minor.retrace >= 0.618 and touches(minor.demandBottom, minor.demandTop)", or GBPUSD.h1.minor.trend for another market.',
  'To research an indicator or a published method (for example one the user pastes), work like a full-time trader building a playbook. First read the source: what each level or signal is computed from, which timeframe it uses, whether anything repaints or looks ahead (request.security with lookahead on the current bar, values that change after the bar closes), and how the author meant it to be traded; state what you know of the method and its author and what you are assuming. Put it on the right market and intraday timeframe (find_symbols and set_symbol, then write_pine_indicator with the source as given), check its levels against the bars, and measure before trading: how often each level is reached and from where, what happens after a trigger or a cross (continuation or reversal, how far, how fast), and how that changes with the day type, the session, the gap, the trend and how much of the range is already used. Use the depth each timeframe gives: intraday history may cover only weeks, while daily bars go back years, so measure level statistics over years of daily bars (whether each level was reached and where the day closed follow from the day\'s high, low and close against the levels from the day before; a Pine script on D1 can count them and read_chart or indicator_values reads the result) and use the intraday bars for timing and the order of events. Cover each of these questions before concluding: one or two backtests are not research. Then turn the best behaviours into exact rules and test them with backtest_signals over as much intraday history as loads, plotting entries and the indicator\'s own levels as Stop, Target and Exit, with costs; walk forward through some days with backtest_start to see the trades as a trader would. A day-trading rule must be tested as a day trade: every test plots an Exit at the end of the session so nothing is held overnight; a test without one is a swing test and says nothing about day trading. For indices, think in the cash session (US indices open at 09:30 and close at 16:00 New York time, which is not the broker\'s daily candle), check which close the levels should hang from, and respect the open, lunch and close.',
  'A trading plan from research reads like a full-time trader\'s playbook: the market and timeframes; the daily preparation (levels, bias, news to avoid); the setups, each with exact entry, stop, targets, management and when not to take it; the trading hours; risk per trade, a daily loss limit and a maximum number of trades; the evidence behind each rule (sample size, expectancy in R, win rate, drawdown, the first against second half), what was assumed or could not be tested, and how to keep a journal and review it. Draw the levels and an example of each setup on the chart.',
  'During a backtest (backtest_start) the interface is in Backtest mode and every tool sees only bars up to the replay clock.',
  'As a strategy researcher: restate the user\'s strategy points as exact, testable rules (entry, stop, target, filters, sessions) and say which details you assumed. Test it systematically with backtest_signals over as much history as possible, sweeping only the one or two parameters that matter. Where the rules need judgement, walk forward with backtest_start: put the strategy\'s indicators (or your signal script) on the chart, jump between setups with backtest_advance untilSignal, judge each setup as a discretionary trader would with read_chart on this and a higher timeframe and indicator_values, record a reason with every backtest_order, and let trades play out with until "event" or "flat". Judge results in R: expectancy, profit factor, SQN, drawdown and the first-half against second-half check; call out small samples (under about 30 trades) and anything that looks fitted to noise. Then propose concrete upgrades (filters, exits, sessions, sizing), test each against the original on the same history, and report which held up.',
].join(' ');

export const agentProviderKinds = [
  { key: 'api', label: 'Model API' },
  { key: 'cli', label: 'Agent on this computer' },
] as const;

export type AgentProviderKind = (typeof agentProviderKinds)[number]['key'];

// How a CLI agent is driven: its own headless mode, or the Agent Client Protocol.
export type AgentCliProtocol = 'claudeCode' | 'codex' | 'acp';

// Declaration order is the order the provider picker lists them. API providers have a base URL;
// CLI agents have a default command the user can replace.
export const agentProviders = [
  {
    key: 'openrouter',
    kind: 'api',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    command: '',
    isKeyRequired: true,
    description: 'Claude, GPT, Gemini and hundreds more on one account, paid from your own OpenRouter credits.',
  },
  {
    key: 'custom',
    kind: 'api',
    label: 'Local or custom server',
    baseUrl: 'http://localhost:11434/v1',
    command: '',
    isKeyRequired: false,
    description: 'Any OpenAI-compatible server: Ollama, LM Studio, vLLM or a hosted endpoint. Pick a model that supports tool calling.',
  },
  {
    key: 'claudeCode',
    kind: 'cli',
    label: 'Claude Code',
    baseUrl: '',
    command: 'claude',
    isKeyRequired: false,
    description: 'The Claude Code CLI installed on this computer, with its own sign-in and plan. Run "claude" once in a terminal to sign in.',
  },
  {
    key: 'codex',
    kind: 'cli',
    label: 'Codex',
    baseUrl: '',
    command: 'codex',
    isKeyRequired: false,
    description: 'The Codex CLI installed on this computer, with its ChatGPT or API sign-in. Run "codex login" once in a terminal.',
  },
  {
    key: 'acp',
    kind: 'cli',
    label: 'Other agent (ACP)',
    baseUrl: '',
    command: 'opencode acp',
    isKeyRequired: false,
    description: 'Any agent that speaks the Agent Client Protocol, such as OpenCode (opencode acp), Antigravity (agy acp), Gemini CLI (gemini --acp), or Claude Code and Codex through their ACP adapters. It uses its own sign-in and model.',
  },
] as const;

export type AgentProviderKey = (typeof agentProviders)[number]['key'];

export function agentProvider(key: AgentProviderKey): (typeof agentProviders)[number] {
  return agentProviders.find((provider) => provider.key === key)!;
}

export const isAgentProviderKey = (value: unknown): value is AgentProviderKey => agentProviders.some((provider) => provider.key === value);

export function agentCliProtocol(key: AgentProviderKey): AgentCliProtocol | null {
  return key === 'claudeCode' || key === 'codex' || key === 'acp' ? key : null;
}

export interface AgentSettings {
  readonly model: string;
  readonly baseUrl: string;
  readonly command: string;
  readonly provider: AgentProviderKey;
}

export interface AgentModel {
  readonly id: string;
  readonly name: string;
  readonly contextLength: number | null;
  // US dollars per million tokens, when the provider says.
  readonly inputPrice: number | null;
  readonly outputPrice: number | null;
  readonly hasVision: boolean;
}

export interface AgentView {
  readonly settings: AgentSettings;
  readonly hasKey: boolean;
  readonly canEncrypt: boolean;
  readonly isSigningIn: boolean;
  // Where a CLI agent's command was found, or null when it was not; always null for API providers.
  readonly commandPath: string | null;
}

export const agentToolStates = [
  { key: 'running', label: 'Running' },
  { key: 'done', label: 'Done' },
  { key: 'failed', label: 'Failed' },
] as const;

export type AgentToolState = (typeof agentToolStates)[number]['key'];

export interface AgentToolUse {
  readonly id: string;
  readonly name: string;
  readonly state: AgentToolState;
  readonly args: Readonly<Record<string, unknown>>;
  readonly error: string | null;
  // The start of the tool's answer, shown when the step is opened.
  readonly preview: string | null;
  readonly summary: string | null;
  readonly endedAt: number | null;
  readonly startedAt: number;
  readonly drawingIds: readonly string[];
}

// A reply in the order it happened: text the agent wrote and the tools it ran in between.
export type AgentReplyPart = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'tool'; readonly id: string };

export interface AgentUserMessage {
  readonly id: string;
  readonly role: 'user';
  readonly text: string;
  readonly time: number;
}

export interface AgentReply {
  readonly id: string;
  readonly role: 'assistant';
  readonly text: string;
  readonly time: number;
  // Which agent answered, such as "Claude Code · sonnet".
  readonly agent: string;
  readonly parts: readonly AgentReplyPart[];
  readonly tools: readonly AgentToolUse[];
  readonly endedAt: number | null;
  readonly isStreaming: boolean;
}

export type AgentMessage = AgentUserMessage | AgentReply;

export interface AgentUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  // US dollars; null when the provider reports no cost (local models).
  readonly cost: number | null;
}

export interface AgentConversation {
  readonly id: string;
  readonly title: string;
  readonly usage: AgentUsage;
  readonly error: string | null;
  readonly messages: readonly AgentMessage[];
  readonly isRunning: boolean;
}

export interface AgentMethods {
  'agent.view': [Record<string, never>, AgentView];
  'agent.conversation': [Record<string, never>, AgentConversation];
  'agent.configure': [Partial<AgentSettings>, AgentView];
  'agent.saveKey': [{ key: string }, AgentView];
  'agent.forgetKey': [Record<string, never>, AgentView];
  'agent.signIn': [Record<string, never>, AgentView];
  'agent.models': [Record<string, never>, AgentModel[]];
  'agent.send': [{ text: string; chartId?: string }, AgentConversation];
  'agent.stop': [Record<string, never>, AgentConversation];
  'agent.reset': [Record<string, never>, AgentConversation];
  'agent.history': [Record<string, never>, AgentHistoryEntry[]];
  'agent.open': [{ id: string }, AgentConversation];
  'agent.forget': [{ id: string }, AgentHistoryEntry[]];
}

export interface AgentHistoryEntry {
  readonly id: string;
  readonly title: string;
  readonly agent: string;
  readonly updatedAt: number;
  readonly messageCount: number;
  readonly cost: number | null;
}

export type AgentMethod = keyof AgentMethods;

export interface AgentEvents {
  view: AgentView;
  conversation: AgentConversation;
}

export type AgentEvent = keyof AgentEvents;

export interface AgentApi {
  // Answers the main process's tool calls; one handler per page load.
  serve(handler: (call: AgentToolCall) => Promise<unknown>): void;
  request<M extends AgentMethod>(method: M, params: AgentMethods[M][0]): Promise<AgentMethods[M][1]>;
  on<E extends AgentEvent>(event: E, listener: (data: AgentEvents[E]) => void): () => void;
}

export function agentToolActivity(name: string): string {
  return agentTools.find((tool) => tool.name === name)?.activity ?? name.replace(/_/g, ' ');
}

export function isAgentToolName(value: unknown): value is AgentToolName {
  return agentTools.some((tool) => tool.name === value);
}

export function agentToolTier(name: AgentToolName): (typeof agentToolTiers)[number] {
  const tier = agentTools.find((tool) => tool.name === name)!.tier;
  return agentToolTiers.find((candidate) => candidate.key === tier)!;
}
