import { promises as fs } from 'node:fs';
import path from 'node:path';
import { archiveTimeframes, type ArchiveTimeframe } from '../shared/bar-archive';
import type { ExamLock, ExamLog, LedgerEntry, ScreenLog, StudyBook, StudyMarketSummary } from '../shared/study';
import { pathPart } from './bar-archive-model';
import { JsonStore } from './json-store';

// Books, screen time and the test ledger of the pair study, per broker server under userData/study.
// The ledger outlives restarts so a finding is always judged among every test ever run on its market.

export interface StudyStoreDeps {
  readonly dir: string;
  readonly server: () => Promise<string>;
}

interface Ledger {
  readonly entries: readonly LedgerEntry[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isTimeframe = (value: unknown): value is ArchiveTimeframe => archiveTimeframes.includes(value as ArchiveTimeframe);
const pValue = (value: unknown) => (typeof value === 'number' && value >= 0 && value <= 1 ? value : null);

function parseLedger(value: unknown): Ledger {
  const entries = isRecord(value) && Array.isArray(value.entries) ? value.entries : [];
  return {
    entries: entries.flatMap((entry): LedgerEntry[] => (isRecord(entry) && typeof entry.market === 'string' && typeof entry.question === 'string' ? [{ market: entry.market, question: entry.question, then: pValue(entry.then), trade: pValue(entry.trade) }] : [])),
  };
}

// Books and screen logs are written by this app only, so a file that is not one is refused rather than repaired.
function parseBook(value: unknown): StudyBook {
  if (!isRecord(value) || typeof value.server !== 'string' || typeof value.symbol !== 'string' || !isTimeframe(value.timeframe) || !Array.isArray(value.notes) || !Array.isArray(value.setups)) throw new Error('not a study book');
  // Setups written before trades could be held over days are day trades.
  const setups = value.setups.map((setup: unknown) => (isRecord(setup) ? { ...setup, holdDays: Number.isInteger(setup.holdDays) ? setup.holdDays : 0 } : setup));
  return { ...value, setups, exams: Array.isArray(value.exams) ? value.exams : [], isWatched: value.isWatched === true, version: Number.isInteger(value.version) ? value.version : 1 } as unknown as StudyBook;
}

interface Locks {
  readonly locks: readonly ExamLock[];
}

function parseLocks(value: unknown): Locks {
  const locks = isRecord(value) && Array.isArray(value.locks) ? value.locks : [];
  return { locks: locks.flatMap((lock): ExamLock[] => (isRecord(lock) && typeof lock.symbol === 'string' && Number.isInteger(lock.examFrom) && typeof lock.lockedAt === 'number' ? [{ symbol: lock.symbol, examFrom: lock.examFrom as number, lockedAt: lock.lockedAt }] : [])) };
}

function parseScreen(value: unknown): ScreenLog {
  if (!isRecord(value) || typeof value.server !== 'string' || typeof value.symbol !== 'string' || !isTimeframe(value.timeframe) || typeof value.examFrom !== 'number' || !Array.isArray(value.plan) || !Array.isArray(value.days)) throw new Error('not a screen time log');
  return value as unknown as ScreenLog;
}

function parseExamLog(value: unknown): ExamLog {
  if (!isRecord(value) || typeof value.server !== 'string' || typeof value.symbol !== 'string' || !isTimeframe(value.timeframe) || typeof value.examFrom !== 'number' || !Array.isArray(value.plan) || !Array.isArray(value.days)) throw new Error('not an exam log');
  return value as unknown as ExamLog;
}

const folders = { books: parseBook, screen: parseScreen, exam: parseExamLog } as const;
type Folder = keyof typeof folders;
type Kept = { books: StudyBook; screen: ScreenLog; exam: ExamLog };

export class StudyStore {
  private readonly ledgers = new Map<string, Promise<{ store: JsonStore<Ledger>; entries: Map<string, LedgerEntry> }>>();
  private locking: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: StudyStoreDeps) {}

  async handle(method: string, params: unknown): Promise<unknown> {
    const server = await this.deps.server();
    switch (method) {
      case 'study.ledger': return [...(await this.ledger(server)).entries.values()];
      case 'study.record': return this.record(server, isRecord(params) && Array.isArray(params.entries) ? parseLedger(params).entries : []);
      case 'study.markets': return this.markets(server);
      case 'study.book': return this.read('books', server, params);
      case 'study.saveBook': return this.save('books', server, parseBook(isRecord(params) ? params.book : null));
      case 'study.screen': return this.read('screen', server, params);
      case 'study.saveScreen': return this.save('screen', server, parseScreen(isRecord(params) ? params.log : null));
      case 'study.exam': return this.examLock(server, params);
      case 'study.restudy': return this.restudy(server, params);
      case 'study.examLog': return this.read('exam', server, params);
      case 'study.saveExamLog': return this.save('exam', server, parseExamLog(isRecord(params) ? params.log : null));
      default: throw new Error(`${method} is not a study method`);
    }
  }

  private dirOf(server: string): string {
    return path.join(this.deps.dir, pathPart(server));
  }

  private fileOf(folder: Folder, server: string, symbol: string, timeframe: ArchiveTimeframe): string {
    return path.join(this.dirOf(server), folder, `${pathPart(symbol)}-${timeframe}.json`);
  }

  private ledger(server: string) {
    let entry = this.ledgers.get(server);
    if (!entry) {
      const store = new JsonStore<Ledger>(path.join(this.dirOf(server), 'ledger.json'), parseLedger, () => ({ entries: [] }));
      entry = store.load().then((ledger) => ({ store, entries: new Map(ledger.entries.map((item) => [`${item.market}\n${item.question}`, item] as const)) }));
      entry.catch(() => this.ledgers.delete(server));
      this.ledgers.set(server, entry);
    }
    return entry;
  }

  // The first lock of a market stands: a later proposal never moves its exam window. Only a re-study
  // moves it, and only forward (`isRolled`).
  private async examLock(server: string, params: unknown, isRolled = false): Promise<ExamLock | null> {
    if (!isRecord(params) || typeof params.symbol !== 'string' || !params.symbol) throw new Error('Name a symbol.');
    const symbol = params.symbol;
    const proposed = params.examFrom;
    const store = new JsonStore<Locks>(path.join(this.dirOf(server), 'exams.json'), parseLocks, () => ({ locks: [] }));
    const run = async () => {
      const { locks } = await store.load();
      const known = locks.find((lock) => lock.symbol === symbol);
      if ((known && !isRolled) || proposed === undefined) return known ?? null;
      if (!Number.isInteger(proposed)) throw new Error('examFrom is a trading day number.');
      if (known && (proposed as number) <= known.examFrom) return known;
      const lock = { symbol, examFrom: proposed as number, lockedAt: Date.now() };
      await store.save({ locks: [...locks.filter((item) => item.symbol !== symbol), lock] });
      return lock;
    };
    // Two tools may ask at once; locking one after the other keeps the first lock.
    const next = this.locking.then(run, run);
    this.locking = next.catch(() => undefined);
    return next;
  }

  // Keeps the book as it stands as a version of its own, starts the next with the setups named
  // retired (and no exams: those examined the old version), and rolls the exam window forward.
  private async restudy(server: string, params: unknown): Promise<StudyBook> {
    if (!isRecord(params) || typeof params.symbol !== 'string' || !isTimeframe(params.timeframe) || !Number.isInteger(params.examFrom) || !Array.isArray(params.retire)) throw new Error('A re-study names the book, the new exam window and the setups to retire.');
    const book = await this.read('books', server, params) ?? (() => { throw new Error(`${params.symbol} ${params.timeframe} has no book to re-study.`); })();
    const retire = new Map(params.retire.flatMap((item): [string, string][] => (isRecord(item) && typeof item.name === 'string' && typeof item.reason === 'string' ? [[item.name, item.reason]] : [])));
    const kept = path.join(this.dirOf(server), 'books', `${pathPart(book.symbol)}-${book.timeframe}.v${book.version}.json`);
    await new JsonStore<StudyBook>(kept, parseBook, () => book).save(book);
    await this.examLock(server, { symbol: book.symbol, examFrom: params.examFrom }, true);
    const setups = book.setups.map((setup) => (retire.has(setup.name) && setup.state === 'candidate' ? { ...setup, state: 'retired' as const, retiredBecause: retire.get(setup.name)!, updatedAt: Date.now() } : setup));
    return this.save('books', server, { ...book, version: book.version + 1, updatedAt: Date.now(), exams: [], setups });
  }

  private async record(server: string, entries: readonly LedgerEntry[]): Promise<number> {
    const ledger = await this.ledger(server);
    for (const entry of entries) ledger.entries.set(`${entry.market}\n${entry.question}`, entry);
    await ledger.store.save({ entries: [...ledger.entries.values()] });
    return ledger.entries.size;
  }

  private async read<F extends Folder>(folder: F, server: string, params: unknown): Promise<Kept[F] | null> {
    if (!isRecord(params) || typeof params.symbol !== 'string' || !isTimeframe(params.timeframe)) throw new Error('Name one symbol and timeframe.');
    return new JsonStore<Kept[F] | null>(this.fileOf(folder, server, params.symbol, params.timeframe), folders[folder] as (value: unknown) => Kept[F], () => null).load();
  }

  private async save<F extends Folder>(folder: F, server: string, item: Kept[F]): Promise<Kept[F]> {
    if (item.server !== server) throw new Error(`This belongs to ${item.server}; the account is on ${server}.`);
    await new JsonStore<Kept[F]>(this.fileOf(folder, server, item.symbol, item.timeframe), folders[folder] as (value: unknown) => Kept[F], () => item).save(item);
    return item;
  }

  private async all<F extends Folder>(folder: F, server: string): Promise<Kept[F][]> {
    const dir = path.join(this.dirOf(server), folder);
    const names = await fs.readdir(dir).catch(() => [] as string[]);
    const items: (Kept[F] | null)[] = await Promise.all(names.filter((name) => name.endsWith('.json')).map((name) => new JsonStore<Kept[F] | null>(path.join(dir, name), folders[folder] as (value: unknown) => Kept[F], () => null).load().catch(() => null)));
    return items.filter((item): item is Kept[F] => item !== null);
  }

  private async markets(server: string): Promise<StudyMarketSummary[]> {
    const [books, screens] = await Promise.all([this.all('books', server), this.all('screen', server)]);
    const keyOf = (item: { symbol: string; timeframe: ArchiveTimeframe }) => `${item.symbol}|${item.timeframe}`;
    const markets = new Map<string, StudyMarketSummary>();
    const blank = (item: StudyBook | ScreenLog): StudyMarketSummary => ({ symbol: item.symbol, timeframe: item.timeframe, updatedAt: 0, setups: 0, discoveries: 0, studied: 0, planned: 0, isWatched: false });
    for (const book of books) {
      const candidates = book.setups.filter((setup) => setup.state === 'candidate');
      const known = markets.get(keyOf(book)) ?? blank(book);
      markets.set(keyOf(book), { ...known, isWatched: book.isWatched, updatedAt: Math.max(known.updatedAt, book.updatedAt), setups: candidates.length, discoveries: candidates.filter((setup) => setup.evidence.q !== null && setup.evidence.q <= 0.1).length });
    }
    for (const log of screens) {
      const known = markets.get(keyOf(log)) ?? blank(log);
      markets.set(keyOf(log), { ...known, updatedAt: Math.max(known.updatedAt, log.updatedAt), studied: log.days.filter((day) => day.endedAt !== null).length, planned: log.plan.length });
    }
    return [...markets.values()].sort((left, right) => right.updatedAt - left.updatedAt);
  }
}
