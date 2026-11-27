# AI Agent

The AI Agent panel sits beside your charts. Ask it about the chart you are looking at and it reads
the bars, finds levels, swings and session ranges, adds indicators and draws its analysis on the
chart, then explains what it found. It works in Trade and Analysis mode.

The agent cannot place, change or close trades. Its analysis is information, not financial advice.

## Opening the panel

Click the **AI Agent** button at the right end of the chart toolbar, press <kbd>Ctrl</kbd>+<kbd>I</kbd>,
or use **View > AI Agent**. The panel docks on the right like the other side panels: drag its title
bar to the other side, or drag its edge to make it wider.

## Connecting a model

The agent runs on a model you choose, paid from your own account. OpenTerm5 adds no charge.

- **OpenRouter** gives one account for Claude, GPT, Gemini and hundreds more. Click
  **Sign in with OpenRouter**: your browser opens OpenRouter, you approve OpenTerm5 there, and the
  panel is connected. You can paste an OpenRouter API key instead.
- **Local / custom** connects to any server that speaks the OpenAI chat API: Ollama
  (`http://localhost:11434/v1`), LM Studio (`http://localhost:1234/v1`), vLLM or a hosted endpoint.
  Add an API key only if the server needs one.

Leave **Model** empty to choose automatically: the newest Claude Sonnet on OpenRouter, or the first
model a local server lists. The model must support tool calling; small local models often answer
without using the chart tools.

Keys are stored encrypted with your system keyring. Without a keyring (some Linux desktops), the
panel says so and the key is saved unencrypted in OpenTerm5's settings folder. **Forget key** removes
it.

## What is sent

Your messages, a short description of the active chart (symbol, timeframe, visible range, last bar,
indicators) and whatever the agent reads with its tools (bars, levels, drawings) are sent to the
provider you chose. Your accounts, balances, positions and orders are not.

## Asking

Type a question and press <kbd>Enter</kbd> (<kbd>Shift</kbd>+<kbd>Enter</kbd> adds a line). The
empty panel offers a few starting questions for the active chart. While the agent works, each step
appears as a line under its reply, such as "Found 3 levels" or "Drew 4 objects". **Stop** ends the
reply at once.

The bar at the top shows the model (click it to change provider or model), what the conversation has
cost so far (or its tokens, for local models) and **New chat**, which starts over.

## The agent's drawings

Everything the agent draws goes on the chart like your own drawings: it is saved with the chart,
one <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes a whole batch, and you can move or edit it. Click **Remove**
on a "Drew" line to take that batch away. The agent only ever removes drawings it made; your own
drawings are never changed.
