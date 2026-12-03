import { BrowserWindow, session, type WebContents } from 'electron';
import { grantUrl, isSecureAddress, redirectResult } from './ctrader-auth';

// The cTrader ID session is kept, so granting another account later skips typing the password.
const PARTITION = 'persist:ctrader';

// Shows cTrader ID's access page in its own window and resolves with the code it sends to the
// redirect URI. Nothing listens at that address: the request is caught and cancelled here, so any
// URI registered on the user's Open API application works.
export function grantCode(parent: BrowserWindow | undefined, clientId: string, redirectUri: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const browser = session.fromPartition(PARTITION);
    // Electron grants every permission by default; a sign-in page needs none.
    browser.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    browser.setPermissionCheckHandler(() => false);
    const preferences = { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false };
    const child = new BrowserWindow({
      parent, width: 540, height: 760, title: 'Sign in with cTrader ID', autoHideMenuBar: true,
      webPreferences: preferences,
    });
    // The window only ever goes to https pages (cTrader ID and the identity provider it sends to)
    // and to the redirect, which is caught below before it loads.
    const isAllowed = (address: string) => isSecureAddress(address) || redirectResult(address, redirectUri) !== null;
    // The same limits follow into every pop-up, and pop-ups of pop-ups.
    const restrict = (contents: WebContents) => {
      const guard = (event: Electron.Event, address: string) => { if (!isAllowed(address)) event.preventDefault(); };
      contents.on('will-navigate', guard);
      contents.on('will-redirect', guard);
      // An identity provider may sign in through a pop-up, which stays in the same sandboxed session.
      contents.setWindowOpenHandler(({ url }) => isSecureAddress(url)
        ? { action: 'allow', overrideBrowserWindowOptions: { parent: child, autoHideMenuBar: true, webPreferences: preferences } }
        : { action: 'deny' });
      contents.on('did-create-window', (popup) => restrict(popup.webContents));
    };
    restrict(child.webContents);
    // Google refuses sign-in from embedded browsers that name themselves (help.ctrader.com).
    child.webContents.setUserAgent(child.webContents.getUserAgent().replace(/\s(?:Electron|OpenTerm5?|openterm5)\/\S+/g, ''));
    let isDone = false;
    const finish = (outcome: { code: string } | { error: string }) => {
      if (isDone) return;
      isDone = true;
      browser.webRequest.onBeforeRequest(null);
      if (!child.isDestroyed()) child.close();
      if ('code' in outcome) resolve(outcome.code);
      else reject(new Error(outcome.error));
    };
    browser.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
      // Only the sign-in window itself arriving at the redirect counts, never a frame, image or
      // script a page asks for.
      // Nothing is ever sent to the redirect address, whichever window or frame asks: the code on it
      // must not leave this computer.
      const outcome = redirectResult(details.url, redirectUri);
      callback({ cancel: outcome !== null });
      const isArrival = details.resourceType === 'mainFrame' && details.webContentsId === child.webContents.id;
      if (outcome && isArrival) finish(outcome);
    });
    child.on('closed', () => finish({ error: 'The cTrader ID window was closed before access was granted.' }));
    child.loadURL(grantUrl(clientId, redirectUri)).catch((error: Error) => {
      if (!isDone && !/ERR_ABORTED/.test(error.message)) finish({ error: `cTrader ID could not be opened: ${error.message}` });
    });
  });
}
