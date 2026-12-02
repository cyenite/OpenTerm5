import { askUser, RunError, runTargetId, setRunNote, startRun } from './run';
import { isRunApproved } from './strategy';
import { parseChartTime } from './chart-tools-model';
import { fail, numberArg, type Args } from './tool-support';

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

// run_start: the run begins when this turn ends.
export function runStartTool(args: Args) {
  const target = runTargetId();
  if (target && !isRunApproved(target)) fail('A run starts from the strategy card: save the rules with strategy_save, propose the run with run_setup and end your turn. The user approves and presses Start run, and you are told when the run is ready.');
  const until = args.until === undefined ? null : parseChartTime(args.until) ?? fail('until must be a chart time, "YYYY-MM-DD HH:MM".');
  const budget = args.budget === undefined ? null : numberArg(args.budget, 5, 0.1, 1000);
  try {
    startRun({ until, budget, isDaily: args.daily === true });
  } catch (error) {
    if (error instanceof RunError) fail(error.message);
    throw error;
  }
  const end = until === null ? '' : ' to the end date';
  const spend = budget === null ? '' : ` It pauses if the conversation passes $${budget.toFixed(2)}.`;
  const daily = args.daily === true ? ', at each new trading day' : '';
  return { started: `The run starts when you end this turn: the app plays the backtest on the charts${end} and wakes you with a message starting [Wake when a watch fires, a trade opens${daily}, or nothing is watched; trades that close are told at the next wake.${spend}`, next: 'End your turn now.' };
}

export function runNoteTool(args: Args) {
  const note = text(args.text) || fail('text is your run notes: the rules you trade, your bias and what you wait for.');
  return { saved: setRunNote(note), next: 'Every wake message carries these notes.' };
}

export function askUserTool(args: Args) {
  const question = text(args.question) || fail('question is required.');
  const choices = Array.isArray(args.choices) ? args.choices.filter((choice): choice is string => typeof choice === 'string') : [];
  askUser({ text: question, choices });
  return { asked: question, next: 'End your turn now. The run waits; the user\'s answer starts your next turn.' };
}
