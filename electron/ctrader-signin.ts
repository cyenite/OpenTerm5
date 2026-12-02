import { BrowserWindow, session } from 'electron';
import { grantUrl, redirectResult } from './ctrader-auth';

// The cTrader ID session is kept, so granting another account later skips typing the password.
const PARTITION = 'persist:ctrader';

// Shows cTrader ID's access page in its own window and resolves with the code it sends to the
// redirect URI. Nothing listens at that address: the request is caught and cancelled here, so any
// URI registered on the user's Open API application works.
export function grantCode(parent: BrowserWindow | undefined, clientId: string, redirectUri: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const browser = session.fromPartition(PARTITION);
    const child = new BrowserWindow({
      parent, width: 540, height: 760, title: 'Sign in with cTrader ID', autoHideMenuBar: true,
      webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    // Google refuses sign-in from embedded browsers that name themselves (help.ctrader.com).
    child.webContents.setUserAgent(child.webContents.getUserAgent().replace(/\s(?:Electron|OpenTerm5|openterm5)\/\S+/g, ''));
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
      const outcome = redirectResult(details.url, redirectUri);
      callback({ cancel: outcome !== null });
      if (outcome) finish(outcome);
    });
    child.on('closed', () => finish({ error: 'The cTrader ID window was closed before access was granted.' }));
    child.loadURL(grantUrl(clientId, redirectUri)).catch((error: Error) => {
      if (!isDone && !/ERR_ABORTED/.test(error.message)) finish({ error: `cTrader ID could not be opened: ${error.message}` });
    });
  });
}
