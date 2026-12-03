import { useState } from 'react';
import { isExchangePlatform, platforms, type AccountProfile, type Platform } from '../../../shared/protocol';
import { Segments } from '../ui/Segments';
import { accountName, platformOf } from './AccountList';
import { CTraderSignIn } from './CTraderSignIn';
import { ExchangeSignIn } from './ExchangeSignIn';
import { Mt5SignIn } from './Mt5SignIn';

const intros: Readonly<Record<Platform, string>> = {
  mt5: 'Type the server name from your broker\'s email. OpenTerm finds its web trading address from the MetaTrader 5 server list.',
  bybit: 'Connect a Bybit Unified Trading Account with an API key.',
  binance: 'Connect a Binance USDⓈ-M futures account with an API key.',
  ctrader: 'Connect cTrader accounts through your own Open API application. You sign in with cTrader ID in its own window, then choose the account.',
};

interface SignInFormProps {
  // Editing a saved login: the platform is fixed and its login fills in.
  profile?: AccountProfile;
}

// One form for every platform. Secrets are typed here or in the platform's own window, never in a
// dialog over the chart.
export function SignInForm({ profile }: SignInFormProps) {
  const [platform, setPlatform] = useState<Platform>(profile ? platformOf(profile) : 'mt5');
  return (
    <div className="accounts-sheet">
      <h2 className="accounts-title">{profile ? `Edit the login for ${accountName(profile)}` : 'Log in to a trade account'}</h2>
      <p className="accounts-intro">{intros[platform]}</p>
      <div className="platform-segs-wrap" aria-disabled={!!profile || undefined}>
        <Segments label="Platform" value={platform} options={platforms} height={34} onChange={(next) => { if (!profile) setPlatform(next); }} />
      </div>
      {profile && <p className="note">The platform is fixed for a saved account. To use another platform, log in to another account.</p>}
      {platform === 'ctrader' ? <CTraderSignIn profile={profile} />
        : isExchangePlatform(platform) ? <ExchangeSignIn key={platform} platform={platform} profile={profile} />
        : <Mt5SignIn profile={profile} />}
    </div>
  );
}
