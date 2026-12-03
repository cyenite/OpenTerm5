import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { app, BrowserWindow, session, webContents, type Session } from 'electron';
import { chromeUserAgent } from './browser-socket';
import { isLocalName, isPublicAddress, SourceError, sourcePage, sourceUrl, tidyText, transcriptLines, videoText, youTubeId, type SourcePage } from './agent-sources-model';

// fetch_source: reads an article or a YouTube transcript the way a person would, in a hidden window
// on a throwaway session (no "persist:" partition, so no cookies outlive the app), with every
// permission, download and popup refused. Pages are kept for a while so the model can page through.

const PARTITION = 'agent-sources';
const LOAD_TIMEOUT_MS = 30_000;
const SETTLE_MS = 1_500;
const KEEP_MS = 15 * 60_000;
// A name's checked addresses are trusted this long, so a name that changes its answer is looked up again.
const HOST_CHECK_MS = 60_000;

interface Source {
  readonly at: number;
  readonly kind: SourcePage['kind'];
  readonly url: string;
  readonly text: string;
  readonly title: string;
}

interface ArticleRead {
  readonly text: string;
  readonly title: string;
}

interface VideoRead {
  readonly title: string;
  readonly error?: 'consent' | 'no-transcript';
  readonly channel?: string;
  readonly panelText?: string;
  readonly description?: string;
}

let sources: Session | undefined;
const kept = new Map<string, Source>();
const hostChecks = new Map<string, { readonly at: number; readonly isPublic: Promise<boolean> }>();
// Reading windows whose page reached a private address after all; what they read is thrown away.
const refusedReads = new Set<number>();

// Every address the name resolves to must be public. Chromium resolves the name again for itself,
// so a name that answers differently a moment later could slip past this; the address each response
// actually came from is checked too (onResponseStarted), and a read that reached a private one is
// thrown away.
function isPublicHost(host: string): Promise<boolean> {
  const name = host.replace(/^\[|\]$/g, '');
  if (isLocalName(name)) return Promise.resolve(false);
  if (isIP(name)) return Promise.resolve(isPublicAddress(name));
  const known = hostChecks.get(name);
  if (known && Date.now() - known.at < HOST_CHECK_MS) return known.isPublic;
  const isPublic = lookup(name, { all: true, verbatim: true }).then((addresses) => addresses.length > 0 && addresses.every((entry) => isPublicAddress(entry.address)), () => false);
  hostChecks.set(name, { at: Date.now(), isPublic });
  return isPublic;
}

async function isAllowedRequest(address: string): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (url.protocol === 'data:' || url.protocol === 'blob:') return true;
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) return false;
  return isPublicHost(url.hostname);
}

function sourceSession(): Session {
  if (sources) return sources;
  sources = session.fromPartition(PARTITION);
  sources.setUserAgent(chromeUserAgent(sources.getUserAgent(), app.getName()));
  sources.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  sources.setPermissionCheckHandler(() => false);
  sources.on('will-download', (event) => event.preventDefault());
  // The page, its redirects and all it loads stay on the public internet.
  sources.webRequest.onBeforeRequest((details, callback) => {
    void isAllowedRequest(details.url).then((isAllowed) => callback({ cancel: !isAllowed }), () => callback({ cancel: true }));
  });
  sources.webRequest.onResponseStarted((details) => refuseIfPrivate(details));
  sources.webRequest.onBeforeRedirect((details) => refuseIfPrivate(details));
  return sources;
}

// The address a response actually came from. Electron sets it on every response, though its types
// declare it only for redirects.
function refuseIfPrivate(details: { readonly webContentsId?: number }): void {
  const ip = 'ip' in details && typeof details.ip === 'string' ? details.ip : '';
  if (!ip || isPublicAddress(ip) || details.webContentsId === undefined) return;
  refusedReads.add(details.webContentsId);
  webContents.fromId(details.webContentsId)?.stop();
}

// Runs in the page: the block holding the most paragraph text, with navigation, ads and the like
// taken out of the live page first so innerText keeps its line breaks.
const readArticle = `(() => {
  document.querySelectorAll('script,style,noscript,nav,header,footer,aside,form,iframe,svg,button,dialog,[role=navigation],[role=banner],[role=contentinfo],[role=dialog],[aria-hidden=true]').forEach((node) => node.remove());
  const weight = (node) => [...node.querySelectorAll('p,li')].reduce((sum, item) => sum + item.innerText.trim().length, 0);
  const named = [...document.querySelectorAll('article,main,[role=main],[itemprop=articleBody],.post-content,.entry-content,.article-content,.article-body')].sort((a, b) => weight(b) - weight(a))[0];
  let best = named && weight(named) >= 400 ? named : null;
  if (!best) {
    const parents = new Map();
    for (const item of document.querySelectorAll('p')) parents.set(item.parentElement, (parents.get(item.parentElement) || 0) + item.innerText.trim().length);
    best = [...parents].sort((a, b) => b[1] - a[1])[0]?.[0] || document.body;
  }
  const heading = document.querySelector('h1')?.innerText?.trim();
  return { title: heading || document.title || location.href, text: best.innerText || '' };
})()`;

// Runs in the page: opens the description, then YouTube's own "Show transcript" panel, and reads
// its lines (each a timestamp, its spoken form and the words) once they appear. The older panel's
// whole text is the fallback.
const readVideo = `(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (find, ms) => { for (let spent = 0; spent < ms; spent += 250) { const found = find(); if (found) return found; await wait(250); } return null; };
  if (location.hostname.startsWith('consent.')) return { title: document.title, error: 'consent' };
  document.querySelector('video')?.pause();
  const heading = await until(() => document.querySelector('h1.ytd-watch-metadata, ytd-watch-metadata h1, h1.title'), 10000);
  const title = heading?.innerText?.trim() || document.title.replace(/ - YouTube$/, '');
  const channel = document.querySelector('ytd-channel-name a, #owner #channel-name a')?.innerText?.trim() || '';
  document.querySelector('#description-inline-expander #expand, ytd-text-inline-expander #expand, tp-yt-paper-button#expand')?.click();
  await wait(500);
  const description = (document.querySelector('#description-inline-expander, ytd-text-inline-expander')?.innerText || '').trim().slice(0, 3000);
  const opener = await until(() => document.querySelector('ytd-video-description-transcript-section-renderer button') || [...document.querySelectorAll('button')].find((button) => /show transcript/i.test(button.getAttribute('aria-label') || button.innerText || '')), 12000);
  if (!opener) return { title, channel, description, error: 'no-transcript' };
  opener.click();
  const lines = () => [...document.querySelectorAll('transcript-segment-view-model, ytd-transcript-segment-renderer')];
  const found = await until(() => (lines().length ? 'lines' : null) || [...document.querySelectorAll('ytd-transcript-renderer, ytd-engagement-panel-section-list-renderer[target-id*=transcript]')].find((panel) => /\\d:\\d\\d/.test(panel.innerText)), 15000);
  if (!found) return { title, channel, description, error: 'no-transcript' };
  await wait(800);
  const panelText = found === 'lines' ? lines().map((line) => line.innerText).join('\\n') : found.innerText;
  return { title, channel, description, panelText };
})()`;

async function readPage<T>(url: string, script: string): Promise<T> {
  const window = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    // Offscreen rendering keeps the page drawing (and its lazily built parts, such as YouTube's
    // description and transcript, appearing) though the window is never shown.
    webPreferences: { session: sourceSession(), offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
  });
  window.webContents.setFrameRate(10);
  window.webContents.setAudioMuted(true);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<'slow'>((resolve) => { timer = setTimeout(() => resolve('slow'), LOAD_TIMEOUT_MS); });
    // A page that keeps loading (adverts, live feeds) is read as it stands when the time is up.
    const loaded = await Promise.race([window.loadURL(url).then(() => 'loaded' as const, (error: Error) => error), timeout]);
    clearTimeout(timer);
    if (loaded instanceof Error && !window.webContents.getURL()) throw new SourceError(`The page could not be opened: ${loaded.message}`);
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    const read = await window.webContents.executeJavaScript(script, true) as T;
    if (refusedReads.has(window.webContents.id)) throw new SourceError('The page reached this computer or the local network while loading, so nothing it showed is used. Only public pages can be read.');
    return read;
  } finally {
    refusedReads.delete(window.webContents.id);
    window.destroy();
  }
}

async function readSource(url: URL): Promise<Source> {
  if (youTubeId(url)) {
    const video = await readPage<VideoRead>(url.href, readVideo);
    if (video.error === 'consent') throw new SourceError('YouTube showed a consent page instead of the video. Ask the user to paste the transcript or describe the strategy.');
    const lines = transcriptLines(video.panelText ?? '');
    if (video.error === 'no-transcript' || !lines.length) throw new SourceError(`"${video.title}" has no transcript to read. Ask the user to paste it or describe the strategy.`);
    return { at: Date.now(), kind: 'video', url: url.href, text: videoText({ title: video.title, channel: video.channel ?? '', description: video.description ?? '', lines }), title: video.title };
  }
  const article = await readPage<ArticleRead>(url.href, readArticle);
  const text = tidyText(article.text);
  if (text.length < 200) throw new SourceError('The page has almost no readable text (it may need a sign-in or block automated reading). Ask the user to paste the text.');
  return { at: Date.now(), kind: 'article', url: url.href, text: `${article.title}\n\n${text}`, title: article.title };
}

export async function fetchSource(args: Readonly<Record<string, unknown>>): Promise<SourcePage> {
  const url = sourceUrl(args.url);
  if (!await isPublicHost(url.hostname)) throw new SourceError(`${url.hostname} is not a public web address (or could not be found); only public pages can be read.`);
  const from = typeof args.from === 'number' && Number.isFinite(args.from) ? args.from : 0;
  for (const [key, source] of kept) if (Date.now() - source.at > KEEP_MS) kept.delete(key);
  const source = kept.get(url.href) ?? await readSource(url);
  kept.set(url.href, source);
  return sourcePage(source, from);
}
