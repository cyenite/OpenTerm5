import { app } from 'electron';
import path from 'node:path';

// The app is shown as OpenTerm, but everything it has saved is filed under the name it had when
// the data was written: the profile folder on every platform, and on macOS and Linux the keychain
// entry that safeStorage encrypts with. A new runtime name would leave saved passwords, API keys
// and the sync key unreadable, so the runtime name stays and only what people read is renamed.
// This module must be the first import of main.ts: it has to run before anything asks for userData.
export const storageName = 'OpenTerm5';

app.setName(storageName);
app.setPath('userData', path.join(app.getPath('appData'), storageName));
