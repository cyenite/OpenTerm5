import { app, BrowserWindow, dialog, ipcMain, Menu, powerMonitor, screen, session, shell, type MenuItemConstructorOptions } from 'electron';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ctraderEnvironment, exchangeEnvironment, isExchangePlatform, platforms, type Account, type AccountProfile, type AccountSignIn, type CTraderAccountChoice, type CTraderCredentials, type CTraderGrant, type ExchangeLogin, type ExchangePlatform, type Platform, type TerminalEvent, type TerminalMethod, type ConnectionSettings, type JournalEntry } from '../shared/protocol';
import type { JournalingEvent, JournalingMethod } from '../shared/journaling';
import { loadSettings, saveSettings } from './settings';
import { migrateLegacyProfile } from './legacy-migration';
import { Mt5WebLink } from './mt5-web-link';
import { Mt5WebClient } from './mt5-web-client';
import { BybitLink } from './bybit-link';
import { BinanceLink } from './binance-link';
import { CTraderLink, grantedAccounts, type CTraderTokenChange } from './ctrader-link';
import { DEFAULT_REDIRECT_URI, exchangeCode, type CTraderApp, type CTraderTokens } from './ctrader-auth';
import { grantCode } from './ctrader-signin';
import { HyperliquidFeed } from './hyperliquid-feed';
import { UiLink } from './ui-link';
import { BotCheckError } from './bot-check';
import { browserFetch, openBrowserSocket, verifyBrokerAccess } from './browser-network';
import { loadAccounts, secretCipher } from './accounts';
import { SessionPool } from './session-pool';
import { handleTradingView } from './tradingview';
import { AppZoom } from './app-zoom';
import { windowButtonPosition } from './window-buttons';
import { WindowBounds } from './window-bounds';
import { isZoomStep } from '../shared/zoom';
import { AutomationHost } from './automation-host';
import type { AutomationEvent, AutomationMethod } from '../shared/automation';
import { orderType } from '../shared/protocol';
import { parseSettings } from './connection-settings';
import { BarArchive, archiveServer } from './bar-archive';
import { StudyStore } from './study-store';
import { StudyHost, studyRunMethods } from './study-host';
import type { ExamLog, ScreenLog, StudyBook } from '../shared/study';
import { BrokerDirectory } from './broker-directory';
import { DeviceIdentity, navigatorPlatform } from './device-identity';
import { exchangeAccountId, type AccountRegistry } from './account-registry';
import type { TerminalMethods } from '../shared/protocol';
import { JournalingService } from './journaling';
import { findConnectLink, protocolScheme } from './journaling-links';
import { accountKey } from './journaling-store';
import { autoUpdater, DebUpdater } from 'electron-updater';
import { UpdateService } from './updater';
import type { UpdateMethod, UpdateState } from '../shared/updates';
import type { SyncMethod, SyncView } from '../shared/sync';
import { mainSyncSources } from './sync-main-sources';
import { RendererSources } from './sync-renderer';
import { SyncService, type LiveAccount } from './sync-service';
import { SYNC_FILE_EXTENSION } from './file-remote';
import { AgentBridge } from './agent-bridge';
import { AgentHost } from './agent-host';
import type { AgentEvents, AgentMethod } from '../shared/agent';
import { AgentMcpServer, agentMcpDefaultPort, claudeAddCommand, loadAgentMcpConfig } from './agent-mcp';

migrateLegacyProfile();

const devUrl = process.env.OPENTERM_DEV_URL;
const device = new DeviceIdentity(path.join(app.getPath('userData'), 'device.json'), () => {
  const display = screen.getPrimaryDisplay();
  return { scale: display.scaleFactor, width: display.size.width, height: display.size.height, platform: navigatorPlatform(process.platform, process.arch), language: app.getLocale() };
});
const createLink = () => new Mt5WebLink((endpoint) => new Mt5WebClient(endpoint, openBrowserSocket, device.clientId));
const createExchangeLink = (platform: ExchangePlatform) => platform === 'binance' ? new BinanceLink() : new BybitLink();
// A refresh invalidates the tokens it replaced, so the new ones are stored the moment any session
// (the window's or a background one) gets them.
const createCTraderLink = () => {
  const link = new CTraderLink();
  link.on('tokens', (change: CTraderTokenChange) => keepCTraderTokens(change));
  return link;
};
const createPlatformLink = (platform: Platform) => platform === 'ctrader' ? createCTraderLink() : isExchangePlatform(platform) ? createExchangeLink(platform) : createLink();
const mt5 = createLink();
const direct = new UiLink(mt5);
const hyperliquid = new HyperliquidFeed();
let automation: AutomationHost | undefined;
let journaling: JournalingService | undefined;
let updates: UpdateService | undefined;
let sync: SyncService | undefined;
const syncSources = new RendererSources({
  send: (id, request) => {
    if (!window || window.isDestroyed()) return false;
    window.webContents.send('sync:source', id, request);
    return true;
  },
});
const agentBridge = new AgentBridge({
  send: (id, call) => {
    if (!window || window.isDestroyed()) return false;
    window.webContents.send('agent:tool', id, call);
    return true;
  },
});
let agentServer: AgentMcpServer | undefined;
let agentHost: AgentHost | undefined;
let isSyncFlushed = false;
let isChanging = false;
let isWindowLoaded = false;
let uiAccount: Account | null = null;
let signIn: AccountSignIn | null = null;
const pendingLinks: string[] = [];
let activeAccount: string | null = null;
let accounts: AccountRegistry | undefined;
let window: BrowserWindow | undefined;
let settings: ConnectionSettings;

function send(event: TerminalEvent, data: unknown): void {
  window?.webContents.send('terminal:event', event, data);
}

function sendAutomation(event: AutomationEvent, data: unknown): void {
  window?.webContents.send('automation:event', event, data);
}

async function saveFile(name: string, contents: string): Promise<string | null> {
  const options = { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'JSON', extensions: ['json'] }] };
  const { canceled, filePath } = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
  if (canceled || !filePath) return null;
  await fs.writeFile(filePath, contents, { mode: 0o600 });
  return filePath;
}

function sendJournaling(event: JournalingEvent, data: unknown): void {
  window?.webContents.send('journaling:event', event, data);
}

function sendAgent<E extends keyof AgentEvents>(event: E, data: AgentEvents[E]): void {
  window?.webContents.send('agent:event', event, data);
}

function sendUpdate(state: UpdateState): void {
  window?.webContents.send('updates:event', 'state', state);
}

async function confirmRestart(version: string): Promise<boolean> {
  const options = {
    type: 'question' as const,
    buttons: ['Restart now', 'Later'],
    defaultId: 0,
    cancelId: 1,
    message: `Restart to install OpenTerm5 ${version}?`,
    detail: 'The trade copier, signal API and equity guards stop while OpenTerm5 restarts, and run again once it opens. If you choose Later, the update installs when you quit.',
  };
  const { response } = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options);
  return response === 0;
}

// Protocol links can arrive before the service has loaded or the page can show a prompt.
function deliverLinks(): void {
  if (!journaling || !isWindowLoaded) return;
  for (const link of pendingLinks.splice(0)) void journaling.receiveLink(link);
}

function receiveLink(link: string): void {
  pendingLinks.push(link);
  if (window?.isMinimized()) window.restore();
  window?.focus();
  deliverLinks();
}

const pool = new SessionPool(direct, (accountId) => {
  try { return accounts?.credentials(accountId); }
  catch { return undefined; }
}, createPlatformLink);

function leaveAccount(): void {
  const previous = activeAccount;
  activeAccount = null;
  uiAccount = null;
  journaling?.setActive(null);
  pool.afterUiChange(null, previous);
  sync?.presenceChanged();
}

// When the account in use logged in here, so a move requested after that logs it out.
let uiLoginAt = 0;

// Sessions this computer holds, for presence. Background sessions (copiers, signal sources) are
// listed too, but not handed over: copiers and signals get leases first.
function liveAccounts(): LiveAccount[] {
  const background = pool.status().filter((link) => link.accountId !== activeAccount && (link.state === 'connected' || link.state === 'connecting'));
  return [...(activeAccount && uiAccount ? [{ id: activeAccount, since: uiLoginAt }] : []), ...background.map((link) => ({ id: link.accountId, since: Number.POSITIVE_INFINITY }))];
}

async function releaseAccounts(accountIds: readonly string[], to: string): Promise<void> {
  if (!activeAccount || !accountIds.includes(activeAccount)) return;
  const label = accounts?.list().find((profile) => profile.id === activeAccount)?.label || activeAccount.split('|').pop();
  await changeConnection(async () => {
    if (!activeAccount || !accountIds.includes(activeAccount)) return;
    leaveAccount();
    send('accountChanged', { id: null });
    await applySettings();
  });
  journal(`${label} moved to ${to}, so this computer logged out of it.`, 'Accounts');
}

async function ask(message: string, detail: string, buttons: readonly string[]): Promise<number> {
  const options = { type: 'question' as const, buttons: [...buttons], defaultId: 0, cancelId: buttons.length - 1, message, detail };
  const parent = window && !window.isDestroyed() && window.isVisible() ? window : undefined;
  return (parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)).response;
}

// One MT5 account logged in from two computers can knock both sessions out, so a login to an
// account open elsewhere asks first, and can have the other computer log out of it.
async function handOff(accountId: string): Promise<void> {
  const holders = await sync?.whereOpen(accountId) ?? [];
  if (!holders.length) return;
  const label = accounts?.list().find((profile) => profile.id === accountId)?.label || accountId.split('|').pop();
  const where = holders.join(' and ');
  const choice = await ask(`${label} is open on ${where}.`, `Move it here: ${where} logs out of it, then this computer logs in. Log in anyway: both stay logged in, which brokers may see as one account on two networks, and the two sessions can disconnect each other.`, ['Move it here', 'Log in anyway', 'Cancel']);
  if (choice === 2) throw new Error('Login cancelled.');
  if (choice === 1) return;
  journal(`Asking ${where} to log out of ${label}.`, 'Accounts');
  if (await sync!.moveHere(accountId)) return;
  const again = await ask(`${where} has not logged out of ${label} yet.`, 'It may be asleep or offline, or running a copier or signal source on this account. Log in anyway, and it logs out of the account when it next syncs, unless a copier or signal source keeps it open.', ['Log in anyway', 'Cancel']);
  if (again === 1) throw new Error('Login cancelled.');
}

function sendSync(view: SyncView): void {
  window?.webContents.send('sync:event', 'view', view);
}

// Experimental and off unless OPENTERM_AGENT_MCP=1: MCP clients such as Claude Code drive the charts.
async function startAgentServer(): Promise<void> {
  if (process.env.OPENTERM_AGENT_MCP !== '1') return;
  const port = Number(process.env.OPENTERM_AGENT_MCP_PORT) || agentMcpDefaultPort;
  try {
    const config = await loadAgentMcpConfig(path.join(app.getPath('userData'), 'agent-mcp.json'), port);
    agentServer = new AgentMcpServer({ token: config.token, version: app.getVersion(), call: (call) => agentBridge.call(call) });
    await agentServer.listen(config.port);
    journal(`AI agent server listening on http://127.0.0.1:${config.port}/mcp`, 'Agent');
    console.log(`OpenTerm5 agent server is up. Connect Claude Code with:\n${claudeAddCommand(config)}`);
  } catch (error) {
    agentServer = undefined;
    journal(`The AI agent server could not start: ${(error as Error).message}`, 'Agent');
  }
}

function journal(message: string, source = 'Terminal'): void {
  const entry: JournalEntry = { time: Date.now(), source, message };
  send('journal', entry);
}

async function applySettings(): Promise<void> {
  direct.use(mt5);
  mt5.disconnect();
  try { await mt5.connect(settings.webEndpoint); }
  catch (error) { journal((error as Error).message, 'Network'); }
}

const zoom = new AppZoom(path.join(app.getPath('userData'), 'zoom.json'), (factor) => {
  send('zoom', factor);
  if (process.platform === 'darwin') window?.setWindowButtonPosition(windowButtonPosition(factor));
});
const windowBounds = new WindowBounds(path.join(app.getPath('userData'), 'window.json'));
const minimumSize = { width: 960, height: 600 };

// Charts popped out of the layout: windows the renderer opens on about:blank and draws into itself.
const popoutPrefix = 'openterm-pip-';
const popouts = new Set<BrowserWindow>();
const windowIcon = () => process.platform === 'darwin' ? {} : { icon: path.join(app.getAppPath(), 'build', 'icon.png') };

function adoptPopout(child: BrowserWindow): void {
  popouts.add(child);
  child.setAlwaysOnTop(true, 'floating');
  if (process.platform === 'darwin') child.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // The pop-out's chart runs on the main window's page; a minimised main window must not slow it.
  window?.webContents.setBackgroundThrottling(false);
  child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  child.webContents.on('will-navigate', (event) => event.preventDefault());
  zoom.attach(child.webContents, process.platform === 'darwin');
  child.on('closed', () => {
    popouts.delete(child);
    if (!popouts.size) window?.webContents.setBackgroundThrottling(true);
  });
}

function closePopouts(): void {
  for (const child of popouts) if (!child.isDestroyed()) child.close();
}

function createWindow(): void {
  isSyncFlushed = false;
  const workAreas = [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map((display) => display.workArea);
  window = new BrowserWindow({
    width: 1440,
    height: 900,
    ...windowBounds.options(workAreas, minimumSize),
    minWidth: minimumSize.width,
    minHeight: minimumSize.height,
    title: 'OpenTerm5',
    show: false,
    // macOS takes the icon from the app bundle; Linux and Windows need it on the window.
    ...windowIcon(),
    // On macOS the window controls sit inside the app bar, centred on it, and the bar doubles as the drag region.
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: windowButtonPosition(zoom.zoomFactor) } : {}),
    backgroundColor: '#1e1f22',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  windowBounds.track(window);
  window.once('ready-to-show', () => window?.show());
  window.on('focus', () => sync?.setFocused(true));
  window.on('blur', () => sync?.setFocused(false));
  zoom.attach(window.webContents, process.platform === 'darwin');
  window.webContents.on('did-finish-load', () => {
    isWindowLoaded = true;
    deliverLinks();
  });
  // macOS hides the window controls in full screen, so the app bar stops leaving room for them.
  const sendFullScreen = () => send('fullScreen', !!window?.isFullScreen());
  window.on('enter-full-screen', sendFullScreen);
  window.on('leave-full-screen', sendFullScreen);
  window.on('enter-html-full-screen', sendFullScreen);
  window.on('leave-html-full-screen', sendFullScreen);
  window.webContents.on('did-finish-load', sendFullScreen);
  // The renderer draws its own trading menus; text fields and selected text get the native edit menu.
  window.webContents.on('context-menu', (_event, params) => {
    if (!params.isEditable && !params.selectionText.trim()) return;
    const template: MenuItemConstructorOptions[] = params.isEditable
      ? [{ role: 'undo', enabled: params.editFlags.canUndo }, { role: 'redo', enabled: params.editFlags.canRedo }, { type: 'separator' }, { role: 'cut', enabled: params.editFlags.canCut }, { role: 'copy', enabled: params.editFlags.canCopy }, { role: 'paste', enabled: params.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll' }]
      : [{ role: 'copy' }];
    Menu.buildFromTemplate(template).popup({ window });
  });
  // A reload or a closed main window takes the pop-outs' page with it, and the stores sync reads.
  window.webContents.on('did-start-loading', () => {
    closePopouts();
    syncSources.setReady(false);
    agentBridge.setReady(false);
  });
  // Edits not yet synced are pushed while the window can still be asked for them.
  window.on('close', (event) => {
    if (isSyncFlushed || !sync?.hasUnpushedChanges) return;
    event.preventDefault();
    isSyncFlushed = true;
    void Promise.race([sync.flush(), new Promise((resolve) => setTimeout(resolve, 5000))]).finally(() => window?.close());
  });
  window.on('closed', () => {
    syncSources.setReady(false);
    agentBridge.setReady(false);
    closePopouts();
    window = undefined;
    if (process.platform !== 'darwin') app.quit();
  });
  window.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === 'about:blank' && frameName.startsWith(popoutPrefix)) {
      return {
        action: 'allow',
        outlivesOpener: false,
        overrideBrowserWindowOptions: {
          minWidth: 280,
          minHeight: 180,
          title: 'OpenTerm5',
          ...windowIcon(),
          // No title bar: Lite shows its strip only at the top edge, Full's toolbar moves the window.
          frame: false,
          alwaysOnTop: true,
          fullscreenable: false,
          autoHideMenuBar: true,
          backgroundColor: '#1e1f22',
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
        },
      };
    }
    if (url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  window.webContents.on('did-create-window', (child, { frameName }) => {
    if (frameName.startsWith(popoutPrefix)) adoptPopout(child);
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window?.webContents.getURL()) {
      event.preventDefault();
    }
  });
  if (devUrl) {
    void window.loadURL(devUrl);
  } else {
    void window.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
  }
}

function installMenu(): void {
  // The terminal draws its own MT5-style menu bar; macOS still needs an app menu
  // for the standard clipboard and quit shortcuts.
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
}

let brokerDirectory: BrokerDirectory | undefined;
function brokers(): BrokerDirectory { return brokerDirectory ??= new BrokerDirectory(app.getPath('userData'), browserFetch); }

const studyServer = () => archiveServer(async (method, params) => {
  await settledConnection();
  return direct.request(method, params);
});

let studyStore: StudyStore | undefined;
function study(): StudyStore {
  return studyStore ??= new StudyStore({ dir: path.join(app.getPath('userData'), 'study'), server: studyServer });
}

let studyHost: StudyHost | undefined;
function studyRuns(): StudyHost {
  return studyHost ??= new StudyHost({
    dir: path.join(app.getPath('userData'), 'study'),
    server: studyServer,
    driver: (track, tools) => {
      if (!agentHost) throw new Error('The AI agent is not ready yet.');
      return agentHost.studyDriver(track, tools);
    },
    callTool: (call) => agentBridge.call(call),
    archived: async (timeframe) => (await archive().status()).series.filter((item) => item.timeframe === timeframe).map((item) => item.symbol),
    screen: async (symbol, timeframe) => await study().handle('study.screen', { symbol, timeframe }) as ScreenLog | null,
    // An exam of an earlier version of the book is not this book's exam: its days do not count.
    examLog: async (symbol, timeframe) => {
      const [log, book] = await Promise.all([study().handle('study.examLog', { symbol, timeframe }) as Promise<ExamLog | null>, study().handle('study.book', { symbol, timeframe }) as Promise<StudyBook | null>]);
      return log && book && log.bookUpdatedAt === book.updatedAt ? log : null;
    },
    hasBook: async (symbol, timeframe) => (await study().handle('study.book', { symbol, timeframe })) !== null,
    isWindowReady: () => agentBridge.isAvailable,
    send: (run) => send('studyRun', run),
    journal: (message) => journal(message, 'Study'),
  });
}

let barArchive: BarArchive | undefined;
function archive(): BarArchive {
  return barArchive ??= new BarArchive({
    dir: path.join(app.getPath('userData'), 'bar-archive'),
    send: (status) => send('archive', status),
    journal: (message) => journal(message, 'History'),
    request: async (method, params) => {
      await settledConnection();
      return direct.request(method, params);
    },
  });
}

function accountProfiles() { return (accounts?.list() ?? []).map((profile) => ({ ...profile, isActive: profile.id === activeAccount })); }

let changeSettled: Promise<void> = Promise.resolve();

async function changeConnection<T>(work: () => Promise<T>): Promise<T> {
  if (isChanging) throw new Error('Wait for the current account or connection change to finish.');
  isChanging = true;
  const run = work();
  changeSettled = run.then(() => undefined, () => undefined);
  try { return await run; }
  finally { isChanging = false; }
}

// Reads issued while an account is switching wait for the switch instead of failing, so the
// renderer's startup requests (symbols, charts) succeed once automatic login completes.
async function settledConnection(): Promise<void> {
  if (!isChanging) return;
  await Promise.race([changeSettled, new Promise((resolve) => setTimeout(resolve, 30_000))]);
  if (isChanging) throw new Error('Account connection is still changing. Try again after login completes.');
}

// Only requests the user just made open the check window; reconnects and background sessions report it.
async function clearingBotCheck<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) {
    if (!(error instanceof BotCheckError) || !await verifyBrokerAccess(error.host, window)) throw error;
    return work();
  }
}

type SignInTarget = Omit<AccountSignIn, 'state' | 'error'>;

function profileTarget(profile: AccountProfile): SignInTarget {
  return { id: profile.id, label: profile.label, server: profile.server, login: profile.login };
}

function setSignIn(next: AccountSignIn | null): void {
  signIn = next;
  send('signIn', next);
}

// Runs inside changeConnection, so a request refused because another change is running
// cannot replace the state of the login that is actually in progress.
async function signingIn<T>(target: SignInTarget, work: () => Promise<T>): Promise<T> {
  setSignIn({ ...target, state: 'signing-in' });
  try {
    const result = await work();
    setSignIn(null);
    return result;
  } catch (error) {
    setSignIn({ ...target, state: 'failed', error: (error as Error).message });
    throw error;
  }
}

function loginTarget(params: TerminalMethods['account.login'][0]): SignInTarget {
  const endpoint = params.webEndpoint ?? settings.webEndpoint;
  const known = accounts?.list().find((profile) => profile.login === params.login && profile.webEndpoint === endpoint);
  return { id: known?.id ?? null, label: params.label?.trim() || known?.label || '', server: String(params.server ?? known?.server ?? ''), login: params.login };
}

async function loginAccount(params: TerminalMethods['account.login'][0]) {
  if (params.isPasswordSaved && !accounts?.canSavePasswords()) throw new Error('Secure password storage is unavailable. Leave Save password unchecked.');
  const next = parseSettings({ webEndpoint: params.webEndpoint ?? settings.webEndpoint });
  await handOff(`${next.webEndpoint}|${params.login}`);
  leaveAccount();
  send('accountChanged', { id: null });
  direct.use(mt5);
  mt5.disconnect();
  // Each connection creates its client from device.clientId, so a new ID applies to this login.
  if (params.isUniqueClientIdRequested && await device.ensureUnique()) {
    journal('This computer now sends a unique client ID at login.', 'Accounts');
    sync?.noteLocalChange();
  }
  await pool.beforeUiLogin(`${next.webEndpoint}|${params.login}`);
  await saveSettings(next);
  settings = next;
  await mt5.connect(settings.webEndpoint);
  const account = await direct.request('account.login', { login: params.login, password: params.password, ...(params.otp ? { otp: params.otp } : {}) });
  pool.afterUiChange(`${settings.webEndpoint}|${account.login}`, null);
  void brokers().remember(account.server, settings.webEndpoint, account.company).catch(() => undefined);
  if (accounts) {
    try {
      const profile = await accounts.remember(account, settings.webEndpoint, params.password, params.label, params.isPasswordSaved);
      activeAccount = profile.id;
      send('accounts', accountProfiles());
    } catch { journal('Connected, but the account profile could not be saved.', 'Accounts'); }
  }
  send('accountChanged', { id: activeAccount });
  uiAccount = account;
  uiLoginAt = Date.now();
  sync?.presenceChanged();
  journaling?.setActive(account);
  return account;
}

const exchangeName = (platform: ExchangePlatform) => platforms.find((item) => item.key === platform)!.label;

function exchangeTarget(params: ExchangeLogin): SignInTarget {
  const environment = exchangeEnvironment(params.platform, params.environment);
  const server = `${exchangeName(params.platform)} ${environment?.label ?? params.environment}`;
  const known = accounts?.list().find((profile) => profile.platform === params.platform && profile.webEndpoint === environment?.restUrl && profile.label === params.label?.trim());
  return { id: known?.id ?? null, label: params.label?.trim() || known?.label || server, server, login: known?.login ?? 0 };
}

// Makes a signed-in account of another platform the window's account and saves its profile.
async function adoptAccount(id: string, account: Account, remember: (registry: AccountRegistry) => Promise<AccountProfile>): Promise<Account> {
  await pool.beforeUiLogin(id);
  pool.afterUiChange(id, null);
  activeAccount = id;
  if (accounts) {
    try {
      const profile = await remember(accounts);
      activeAccount = profile.id;
      send('accounts', accountProfiles());
    } catch { journal('Connected, but the account profile could not be saved.', 'Accounts'); }
  }
  send('accountChanged', { id: activeAccount });
  uiAccount = account;
  uiLoginAt = Date.now();
  sync?.presenceChanged();
  return account;
}

async function loginExchange(params: ExchangeLogin): Promise<Account> {
  if (!isExchangePlatform(params.platform) || !exchangeEnvironment(params.platform, params.environment)) throw new Error('Choose an exchange environment.');
  if (params.isPasswordSaved && !accounts?.canSavePasswords()) throw new Error('Secure storage is unavailable. Leave Save API secret unchecked.');
  leaveAccount();
  send('accountChanged', { id: null });
  const link = createExchangeLink(params.platform);
  direct.use(link);
  const { label, isPasswordSaved, ...credentials } = params;
  let account: Account;
  try {
    account = await link.signIn(credentials);
  } catch (error) {
    await applySettings();
    throw error;
  }
  return adoptAccount(exchangeAccountId(params.platform, params.environment, account.login), account,
    (registry) => registry.rememberExchange(account, { ...credentials, apiKey: params.apiKey.trim(), apiSecret: params.apiSecret.trim() }, label, isPasswordSaved));
}

function savedExchangeLogin(profile: AccountProfile, isPasswordSaved: boolean): ExchangeLogin {
  const credentials = accounts!.credentials(profile.id);
  if (!credentials || !isExchangePlatform(credentials.platform)) throw new Error('Enter the API key and secret for this saved account.');
  return { ...credentials as ExchangeLogin, label: profile.label, isPasswordSaved };
}

// cTrader ID grants waiting for the user to pick an account: the tokens never leave the main
// process, and a grant is forgotten after half an hour.
interface PendingGrant {
  readonly app: CTraderApp;
  readonly createdAt: number;
  readonly accounts: readonly CTraderAccountChoice[];
  tokens: CTraderTokens;
}

const GRANT_TTL = 30 * 60_000;
const ctraderGrants = new Map<string, PendingGrant>();

async function authorizeCTrader(params: TerminalMethods['ctrader.authorize'][0]): Promise<CTraderGrant> {
  const clientId = String(params.clientId ?? '').trim();
  const clientSecret = String(params.clientSecret ?? '').trim();
  const redirectUri = String(params.redirectUri ?? '').trim() || DEFAULT_REDIRECT_URI;
  if (!clientId || !clientSecret) throw new Error('Enter your Open API application\'s client id and secret.');
  if (!/^https?:\/\/[^/\s]+/i.test(redirectUri)) throw new Error('The redirect URI must be an http or https address registered on your Open API application.');
  const app: CTraderApp = { clientId, clientSecret };
  const code = await grantCode(window, clientId, redirectUri);
  const tokens = await exchangeCode(app, code, redirectUri);
  const listing = await grantedAccounts(app, tokens.accessToken);
  if (!listing.accounts.length) throw new Error('cTrader ID granted access to no trading accounts. Tick at least one account on the access page.');
  for (const [key, pending] of ctraderGrants) if (Date.now() - pending.createdAt > GRANT_TTL) ctraderGrants.delete(key);
  const grant = randomUUID();
  ctraderGrants.set(grant, { app, tokens, createdAt: Date.now(), accounts: listing.accounts });
  return { grant, ...listing };
}

function keepCTraderTokens({ previous, next }: CTraderTokenChange): void {
  for (const pending of ctraderGrants.values()) if (pending.tokens.refreshToken === previous.refreshToken) pending.tokens = { accessToken: next.accessToken, refreshToken: next.refreshToken, expiresAt: next.expiresAt };
  void accounts?.replaceCTraderTokens(previous, next).catch((error: Error) => journal(`New cTrader tokens could not be saved: ${error.message}. Sign in with cTrader ID again after a restart.`, 'Accounts'));
}

const ctraderServer = (choice: Pick<CTraderAccountChoice, 'broker' | 'environment'>) => `${choice.broker} cTrader ${ctraderEnvironment(choice.environment)?.label ?? choice.environment}`;

function ctraderTarget(choice: CTraderAccountChoice, label?: string): SignInTarget {
  const id = exchangeAccountId('ctrader', choice.environment, choice.login);
  const known = accounts?.list().find((profile) => profile.id === id);
  return { id: known?.id ?? null, label: label?.trim() || known?.label || ctraderServer(choice), server: ctraderServer(choice), login: choice.login };
}

function grantedLogin(params: TerminalMethods['ctrader.login'][0]): { credentials: CTraderCredentials; choice: CTraderAccountChoice } {
  const pending = ctraderGrants.get(params.grant);
  if (!pending) throw new Error('This cTrader ID sign-in has expired. Sign in with cTrader ID again.');
  const choice = pending.accounts.find((item) => item.accountId === params.accountId);
  if (!choice) throw new Error('Choose one of the accounts cTrader ID granted access to.');
  return { choice, credentials: { platform: 'ctrader', environment: choice.environment, accountId: choice.accountId, ...pending.app, ...pending.tokens } };
}

async function loginCTrader(credentials: CTraderCredentials, label?: string, isPasswordSaved = false): Promise<Account> {
  if (isPasswordSaved && !accounts?.canSavePasswords()) throw new Error('Secure storage is unavailable. Leave Save sign-in unchecked.');
  leaveAccount();
  send('accountChanged', { id: null });
  const link = createCTraderLink();
  direct.use(link);
  let account: Account;
  try {
    account = await link.signIn(credentials);
  } catch (error) {
    await applySettings();
    throw error;
  }
  return adoptAccount(exchangeAccountId('ctrader', credentials.environment, account.login), account, (registry) => registry.rememberCTrader(account, link.session ?? credentials, label, isPasswordSaved));
}

function savedCTraderLogin(profile: AccountProfile): CTraderCredentials {
  const credentials = accounts!.credentials(profile.id);
  if (credentials?.platform !== 'ctrader') throw new Error('Sign in with cTrader ID again for this account.');
  return credentials;
}

ipcMain.handle('terminal:request', async (_event, method: TerminalMethod, params: unknown) => {
  try {
    if (method === 'accounts.list') return { result: accountProfiles() };
    if (method === 'accounts.signIn') return { result: signIn };
    if (method === 'accounts.storage') return { result: { canSavePasswords: !!accounts?.canSavePasswords() } };
    if (method === 'device.identity') return { result: { isUnique: !device.hasWeakSeed } };
    if (method === 'brokers.search') return { result: await brokers().search((params as TerminalMethods['brokers.search'][0]).query, accountProfiles().map((profile) => profile.server)) };
    if (method === 'brokers.resolve') {
      const { server, webUrl } = params as TerminalMethods['brokers.resolve'][0];
      return { result: await clearingBotCheck(() => webUrl ? brokers().inspect(server, webUrl) : brokers().resolve(server)) };
    }
    if (method === 'account.login') {
      const values = params as TerminalMethods['account.login'][0];
      return { result: await changeConnection(() => signingIn(loginTarget(values), () => clearingBotCheck(() => loginAccount(values)))) };
    }
    if (method === 'exchange.login') {
      const values = params as TerminalMethods['exchange.login'][0];
      return { result: await changeConnection(() => signingIn(exchangeTarget(values), () => loginExchange(values))) };
    }
    if (method === 'ctrader.authorize') return { result: await authorizeCTrader(params as TerminalMethods['ctrader.authorize'][0]) };
    if (method === 'ctrader.login') {
      const values = params as TerminalMethods['ctrader.login'][0];
      const { credentials, choice } = grantedLogin(values);
      return { result: await changeConnection(() => signingIn(ctraderTarget(choice, values.label), () => loginCTrader(credentials, values.label, values.isPasswordSaved))) };
    }
    if (method === 'accounts.connect') return { result: await changeConnection(async () => {
      if (!accounts) throw new Error('Account storage is unavailable.');
      const values = params as TerminalMethods['accounts.connect'][0];
      const profile = accounts.get(values.id);
      if (isExchangePlatform(profile.platform)) return signingIn(profileTarget(profile), () => loginExchange(savedExchangeLogin(profile, values.isPasswordSaved ?? profile.isPasswordSaved)));
      if (profile.platform === 'ctrader') return signingIn(profileTarget(profile), () => loginCTrader(savedCTraderLogin(profile), profile.label, values.isPasswordSaved ?? profile.isPasswordSaved));
      return signingIn(profileTarget(profile), () => {
        const password = values.password ?? accounts!.password(values.id);
        if (!password) throw new Error('Enter the password for this saved account.');
        return clearingBotCheck(() => loginAccount({ login: profile.login, password, webEndpoint: profile.webEndpoint, label: profile.label, otp: values.otp, isPasswordSaved: values.isPasswordSaved ?? profile.isPasswordSaved }));
      });
    }) };
    if (method === 'accounts.remove') return { result: await changeConnection(async () => {
      if (!accounts) throw new Error('Account storage is unavailable.');
      const { id } = params as TerminalMethods['accounts.remove'][0];
      await accounts.remove(id);
      if (signIn?.id === id && signIn.state === 'failed') setSignIn(null);
      if (id === activeAccount) {
        leaveAccount();
        send('accountChanged', { id: null });
        await applySettings();
      }
      send('accounts', accountProfiles());
      return true;
    }) };
    if (method.startsWith('tradingview.')) return { result: await handleTradingView(method, params, send, window) };
    // Data feeds answer without an account, so they never wait for the broker connection.
    if (method === 'feeds.symbols') return { result: await hyperliquid.symbols() };
    if (method === 'feeds.bars') return { result: await hyperliquid.bars(params as TerminalMethods['feeds.bars'][0]) };
    if (method === 'feeds.subscribe') return { result: await hyperliquid.subscribe(params as TerminalMethods['feeds.subscribe'][0]) };
    if (method === 'feeds.unsubscribe') return { result: hyperliquid.unsubscribe(params as TerminalMethods['feeds.unsubscribe'][0]) };
    if (method.startsWith('archive.')) return { result: await archive().handle(method, params) };
    if (method === 'study.notify') {
      const input = (params ?? {}) as { title?: unknown; message?: unknown };
      if (typeof input.title !== 'string' || typeof input.message !== 'string') throw new Error('A study notification needs a title and a message.');
      automation?.notifier.notify('setup', input.title, input.message);
      return { result: !!automation };
    }
    if ((studyRunMethods as readonly string[]).includes(method)) return { result: await studyRuns().handle(method, params) };
    if (method.startsWith('study.')) return { result: await study().handle(method, params) };
    if (method === 'order.send' && isChanging) throw new Error('Account connection is changing. Send the order again after login completes.');
    await settledConnection();
    if (method === 'order.send') {
      const request = params as TerminalMethods['order.send'][0];
      const isOpening = request.action === 'pending' || request.action === 'deal' && !request.position && !!orderType(request.type ?? '');
      const blocked = isOpening ? await automation?.canOpen(activeAccount, request.symbol, request.volume) : null;
      if (blocked) throw new Error(blocked);
    }
    return { result: await direct.request(method, params as never) };
  } catch (error) {
    return { error: { code: 0, message: (error as Error).message } };
  }
});
ipcMain.handle('terminal:link', () => direct.state);
ipcMain.handle('automation:request', async (_event, method: AutomationMethod, params: unknown) => {
  try {
    if (!automation) throw new Error('Automation is still starting');
    return { result: await automation.handle(method, params) };
  } catch (error) {
    return { error: { code: 0, message: (error as Error).message } };
  }
});
ipcMain.handle('journaling:request', async (_event, method: JournalingMethod, params: unknown) => {
  try {
    if (!journaling) throw new Error('Journaling is still starting');
    return { result: await journaling.handle(method, params as never) };
  } catch (error) {
    return { error: { code: 0, message: (error as Error).message } };
  }
});
ipcMain.handle('sync:request', async (_event, method: SyncMethod, params: unknown) => {
  try {
    if (!sync) throw new Error('Sync is still starting');
    return { result: await sync.handle(method, params as never) };
  } catch (error) {
    return { error: { code: 0, message: (error as Error).message } };
  }
});
// Only the main window serves the stores; pop-outs share its page but have no preload of their own.
const isMainWindow = (sender: Electron.WebContents) => !!window && !window.isDestroyed() && sender === window.webContents;
ipcMain.on('sync:source-ready', (event) => {
  if (!isMainWindow(event.sender)) return;
  syncSources.setReady(true);
  sync?.windowLoaded();
});
ipcMain.on('sync:source-reply', (event, id: unknown, reply: unknown) => { if (isMainWindow(event.sender) && typeof id === 'number') syncSources.receive(id, reply); });
ipcMain.handle('agent:request', async (event, method: AgentMethod, params: unknown) => {
  // Keys and agents are configured from the main window only.
  if (!isMainWindow(event.sender)) return { error: { code: 0, message: 'Not allowed.' } };
  try {
    if (!agentHost) throw new Error('The AI agent is still starting');
    return { result: await agentHost.handle(method, params as never) };
  } catch (error) {
    return { error: { code: 0, message: (error as Error).message } };
  }
});
ipcMain.on('agent:tool-ready', (event) => { if (isMainWindow(event.sender)) agentBridge.setReady(true); });
ipcMain.on('agent:tool-reply', (event, id: unknown, reply: unknown) => { if (isMainWindow(event.sender) && typeof id === 'number') agentBridge.receive(id, reply); });
ipcMain.on('sync:changed', (event) => { if (isMainWindow(event.sender)) sync?.noteLocalChange(); });
ipcMain.handle('updates:request', async (_event, method: UpdateMethod, params: unknown) => {
  try {
    if (!updates) throw new Error('Updates are still starting');
    return { result: await updates.handle(method, params as never) };
  } catch (error) {
    return { error: { code: 0, message: (error as Error).message } };
  }
});
ipcMain.handle('settings:get', () => settings);
ipcMain.handle('zoom:step', (_event, step: unknown) => isZoomStep(step) ? zoom.step(step) : 1);
ipcMain.handle('settings:save', async (_event, next: ConnectionSettings) => changeConnection(async () => {
  await saveSettings(next);
  settings = await loadSettings();
  leaveAccount();
  if (signIn?.state === 'failed') setSignIn(null);
  send('accountChanged', { id: null });
  await applySettings();
  return direct.state;
}));

hyperliquid.on('event', (event: TerminalEvent, data: unknown) => send(event, data));
hyperliquid.on('journal', (message: string) => journal(message, 'Hyperliquid'));

direct.on('event', (event: TerminalEvent, data: unknown) => {
  send(event, data);
  pool.forwardUi(event, data);
  // Mid-switch snapshots can still describe the account being left; login reports the new one.
  if (!isChanging) journaling?.onTerminal(event, data);
});

// macOS delivers protocol links as an event, possibly before the app is ready.
app.on('open-url', (event, url) => {
  event.preventDefault();
  receiveLink(url);
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (app.isPackaged) app.setAsDefaultProtocolClient(protocolScheme);
  else if (process.argv[1]) app.setAsDefaultProtocolClient(protocolScheme, process.execPath, [path.resolve(process.argv[1])]);
  const startupLink = findConnectLink(process.argv);
  if (startupLink) pendingLinks.push(startupLink);
  app.on('second-instance', (_event, argv) => {
    window?.isMinimized() && window.restore();
    window?.focus();
    const link = findConnectLink(argv);
    if (link) receiveLink(link);
  });
  app.whenReady().then(async () => {
    installMenu();
    settings = await loadSettings();
    await zoom.load();
    await windowBounds.load();
    await device.load();
    try { accounts = await loadAccounts(() => sync?.noteLocalChange()); }
    catch { journal('Saved accounts could not be loaded. Log in manually.', 'Accounts'); }
    const journalingSession = session.fromPartition('journaling');
    journaling = new JournalingService({
      file: path.join(app.getPath('userData'), 'journaling.json'),
      cipher: secretCipher,
      fetch: (url, init) => journalingSession.fetch(url, init),
      deviceName: os.hostname(),
      send: sendJournaling,
      journal: (message) => journal(message, 'Journaling'),
      openExternal: (url) => shell.openExternal(url),
      history: async (key, from, to) => {
        await settledConnection();
        if (!uiAccount || accountKey(uiAccount.login, uiAccount.server) !== key) throw new Error('The account changed during the sync.');
        return direct.request('history.get', { from, to });
      },
    });
    await journaling.init();
    // Before the automatic login, which first asks whether the account is open on another computer.
    // Its own in-memory session, so no cookie from any other site ever rides along to GitHub.
    const syncSession = session.fromPartition('sync');
    sync = new SyncService({
      dir: app.getPath('userData'),
      fetch: (url, init) => syncSession.fetch(url, init),
      cipher: secretCipher,
      platform: process.platform,
      appVersion: app.getVersion(),
      deviceName: os.hostname(),
      send: sendSync,
      journal: (message) => journal(message, 'Sync'),
      openExternal: (url) => shell.openExternal(url),
      revealFile: (file) => shell.showItemInFolder(file),
      sources: () => [
        ...mainSyncSources({
          accounts: () => accounts, automation: () => automation, device, onAccountsChanged: () => send('accounts', accountProfiles()), journal: (message) => journal(message, 'Sync'),
        }),
        ...syncSources.sources(),
      ],
      liveAccounts,
      releaseAccounts,
      chooseFile: async (mode) => {
        const filters = [{ name: 'OpenTerm5 sync file', extensions: [SYNC_FILE_EXTENSION] }];
        if (mode === 'open') {
          const result = window ? await dialog.showOpenDialog(window, { title: 'Open sync file', filters, properties: ['openFile'] }) : null;
          return result && !result.canceled ? result.filePaths[0] ?? null : null;
        }
        const result = window ? await dialog.showSaveDialog(window, { title: 'Create sync file', defaultPath: `OpenTerm5.${SYNC_FILE_EXTENSION}`, filters }) : null;
        return result && !result.canceled ? result.filePath ?? null : null;
      },
    });
    await sync.init();
    pool.on('state', () => sync?.presenceChanged());
    // Made before the window, which asks for the agent's state as soon as it loads (the login and
    // automation below can take a while). Its own in-memory session: no cookie from any other site
    // rides along to the model provider.
    const agentSession = session.fromPartition('agent');
    agentHost = new AgentHost({
      file: path.join(app.getPath('userData'), 'agent.json'),
      workDir: path.join(app.getPath('userData'), 'agent-workspace'),
      version: app.getVersion(),
      bridge: { command: process.execPath, script: path.join(__dirname, 'agent-mcp-stdio.js'), env: { ELECTRON_RUN_AS_NODE: '1' } },
      fetch: (url, init) => agentSession.fetch(url, init),
      cipher: secretCipher,
      send: sendAgent,
      journal: (message) => journal(message, 'Agent'),
      callTool: (call) => agentBridge.call(call),
      openExternal: (url) => shell.openExternal(url),
    });
    // Not awaited: the window opens meanwhile, and requests wait for it inside the host.
    void agentHost.init();
    const recent = accounts?.list()[0];
    const automatic = recent?.isPasswordSaved && recent.hasPassword && (recent.platform !== 'mt5' || recent.webEndpoint === settings.webEndpoint) ? recent : undefined;
    // Announced before the window loads and before the endpoint connects, so the window never looks logged out meanwhile.
    if (automatic) setSignIn({ ...profileTarget(automatic), state: 'signing-in' });
    const announced = signIn;
    createWindow();
    await applySettings();
    if (automatic) {
      try {
        await changeConnection(() => signingIn(profileTarget(automatic), () => {
          if (isExchangePlatform(automatic.platform)) return loginExchange(savedExchangeLogin(automatic, true));
          if (automatic.platform === 'ctrader') return loginCTrader(savedCTraderLogin(automatic), automatic.label, true);
          const password = accounts!.password(automatic.id);
          if (!password) throw new Error('The saved password is unavailable');
          return loginAccount({ login: automatic.login, password, webEndpoint: automatic.webEndpoint, label: automatic.label, isPasswordSaved: true });
        }));
        send('status', await direct.request('terminal.status', {}));
        send('trade', await direct.request('trade.snapshot', {}));
      } catch (error) {
        // A change the user started while the endpoint was connecting refuses this one before it begins.
        if (signIn === announced) setSignIn({ ...profileTarget(automatic), state: 'failed', error: (error as Error).message });
        journal(`Automatic login failed: ${(error as Error).message}. Log in manually.`, 'Accounts');
      }
    }
    automation = new AutomationHost({
      pool, userData: app.getPath('userData'), cipher: secretCipher, appVersion: app.getVersion(), accounts: () => accounts, send: sendAutomation, journal, saveFile,
      clientId: () => device.clientId.toString('hex'),
      onSecretsSaved: () => sync?.noteLocalChange(),
    });
    await automation.init();
    archive().startTopUps();
    // Squirrel.Mac only installs signed builds, so macOS checks and links to the release page.
    const isMac = process.platform === 'darwin';
    updates = new UpdateService({
      file: path.join(app.getPath('userData'), 'updates.json'),
      updater: autoUpdater,
      canInstall: !isMac,
      isPasswordAsked: autoUpdater instanceof DebUpdater,
      send: sendUpdate,
      journal: (message) => journal(message, 'Updates'),
      openExternal: (url) => shell.openExternal(url),
      confirmRestart,
    });
    await updates.init();
    await startAgentServer();
    // Leaving a computer pushes its edits, and sitting down at one catches it up.
    powerMonitor.on('suspend', () => sync?.wake());
    powerMonitor.on('lock-screen', () => sync?.wake());
    powerMonitor.on('resume', () => sync?.wake());
    powerMonitor.on('unlock-screen', () => sync?.wake());
    app.on('activate', () => !window && createWindow());
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Quitting waits up to 5 s for edits not yet synced, so they are not left on one computer.
app.on('before-quit', (event) => {
  if (!isSyncFlushed && sync?.isLeaveNeeded) {
    event.preventDefault();
    isSyncFlushed = true;
    void Promise.race([sync.leave(), new Promise((resolve) => setTimeout(resolve, 5000))]).finally(() => app.quit());
    return;
  }
  updates?.shutdown();
  barArchive?.stopTopUps();
  void agentServer?.close();
  agentHost?.shutdown();
  studyHost?.shutdown();
  sync?.shutdown();
  void automation?.shutdown();
  journaling?.shutdown();
  pool.shutdown();
  hyperliquid.stop();
  direct.disconnect();
  mt5.disconnect();
});
