import { bookSections, setupStates, type BookModifier, type BookSection, type BookSetup, type SetupEvidence, type SetupState, type StudyBook } from '../../../shared/study';
import { terminal } from '../session';
import { describeBook } from '../study/book';
import { MAX_MODIFIERS } from '../study/modifiers';
import { measureJob } from './measure-tool';
import { studySymbol, studyTimeframe } from './profile-tool';
import { runStudy } from './study-client';
import { fail, type Args } from './tool-support';

const text = (value: unknown, name: string, limit: number): string => {
  if (typeof value !== 'string' || !value.trim()) fail(`${name} is required.`);
  const trimmed = (value as string).trim();
  return trimmed.length > limit ? fail(`${name} is limited to ${limit} characters.`) : trimmed;
};

async function bookOf(args: Args): Promise<{ symbol: string; timeframe: ReturnType<typeof studyTimeframe>; book: StudyBook | null }> {
  const symbol = studySymbol(args);
  const timeframe = studyTimeframe(args);
  return { symbol, timeframe, book: await terminal.request('study.book', { symbol, timeframe }) };
}

async function save(book: StudyBook): Promise<StudyBook> {
  return terminal.request('study.saveBook', { book });
}

function newBook(server: string, symbol: string, timeframe: StudyBook['timeframe'], now: number): StudyBook {
  return { server, symbol, timeframe, createdAt: now, updatedAt: now, notes: [], setups: [], exams: [], isWatched: false, version: 1 };
}

// book_read: the market's book as it stands.
export async function bookReadTool(args: Args) {
  const { symbol, timeframe, book } = await bookOf(args);
  return book ? { symbol, timeframe, setups: book.setups.length, book: describeBook(book) } : { symbol, timeframe, setups: 0, book: `No book yet for ${symbol} ${timeframe}. Write setups with book_setup once they are measured, and notes with book_note.` };
}

// book_setup: adds or replaces a setup by name. Its numbers are measured here, now, by the study tools,
// and the measurement counts as a test on the market like any other.
export async function bookSetupTool(args: Args) {
  const name = text(args.name, 'name', 80);
  const description = text(args.description, 'description', 600);
  const state: SetupState = args.state === undefined ? 'candidate' : setupStates.find((candidate) => candidate.key === args.state)?.key ?? fail(`state must be one of ${setupStates.map((candidate) => candidate.key).join(', ')}.`);
  const modifiers = args.modifiers === undefined ? [] : Array.isArray(args.modifiers) && args.modifiers.length <= MAX_MODIFIERS && args.modifiers.every((modifier) => typeof modifier === 'string' && modifier.trim()) ? (args.modifiers as string[]).map((modifier) => modifier.trim()) : fail(`modifiers must be a list of up to ${MAX_MODIFIERS} conditions.`);
  const { symbol, timeframe, server, request, job } = await measureJob(args, modifiers);
  const measured = await runStudy({ kind: 'measure', ...job });
  const evidence = measured.evidence as SetupEvidence;
  let bookModifiers: BookModifier[] = [];
  if (modifiers.length) {
    const study = await runStudy({ kind: 'modifiers', ...job, modifiers });
    bookModifiers = (study.lines as { modifier: string; q: number | null; text: string }[]).map((line) => ({ condition: line.modifier, note: '', q: line.q, text: line.text }));
  }
  const now = Date.now();
  const existing = await terminal.request('study.book', { symbol, timeframe });
  const book = existing ?? newBook(server, symbol, timeframe, now);
  const previous = book.setups.find((setup) => setup.name.toLowerCase() === name.toLowerCase());
  const setup: BookSetup = { name, description, when: request.when, then: request.then, side: request.side, stop: request.stop, target: request.target, cost: request.cost, holdDays: request.holdDays, state, retiredBecause: null, addedAt: previous?.addedAt ?? now, updatedAt: now, evidence, modifiers: bookModifiers };
  const saved = await save({ ...book, updatedAt: now, setups: [...book.setups.filter((candidate) => candidate !== previous), setup] });
  return { symbol, timeframe, setup: name, q: evidence.q, measured: measured.result, ...(bookModifiers.length ? { modifiers: bookModifiers.map((modifier) => modifier.text).join('\n') } : {}), setups: saved.setups.length };
}

// book_note: writes one of the book's sections in the agent's words, replacing what was there.
export async function bookNoteTool(args: Args) {
  const section: BookSection = bookSections.find((candidate) => candidate.key === args.section)?.key ?? fail(`section must be one of ${bookSections.map((candidate) => candidate.key).join(', ')}.`);
  const note = text(args.text, 'text', 3000);
  const { symbol, timeframe, book } = await bookOf(args);
  const now = Date.now();
  const server = book?.server ?? (await terminal.request('archive.status', {})).server ?? fail('Sign in to an MT5 account first.');
  const base = book ?? newBook(server, symbol, timeframe, now);
  await save({ ...base, updatedAt: now, notes: [...base.notes.filter((candidate) => candidate.section !== section), { section, text: note, updatedAt: now }] });
  return { symbol, timeframe, section, saved: true };
}
