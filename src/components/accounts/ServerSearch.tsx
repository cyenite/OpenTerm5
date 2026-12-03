import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { serverSources, type BrokerServer, type ResolvedServer } from '../../../shared/protocol';
import { terminal } from '../../lib/session';
import { Glyph } from '../ui/Glyph';

type Detection =
  | { state: 'idle' }
  | { state: 'searching'; server: string }
  | { state: 'found'; resolved: ResolvedServer }
  | { state: 'failed'; server: string; message: string };

export const hostOf = (url: string) => { try { return new URL(url).host; } catch { return url; } };

const isTrusted = (resolved: ResolvedServer) => serverSources.find((source) => source.key === resolved.source)?.isTrusted ?? false;

const shownResults = 5;

export interface ServerSearch {
  readonly query: string;
  readonly webUrl: string;
  readonly isOpen: boolean;
  readonly highlight: number;
  readonly searched: string;
  readonly listError: string;
  readonly isAdvanced: boolean;
  readonly isApproved: boolean;
  readonly detection: Detection;
  readonly suggestions: readonly BrokerServer[];
  readonly resolved: ResolvedServer | null;
  readonly needsApproval: boolean;
  readonly setQuery: (query: string) => void;
  readonly setWebUrl: (url: string) => void;
  readonly setIsOpen: (isOpen: boolean) => void;
  readonly setHighlight: (index: number) => void;
  readonly setIsAdvanced: (isAdvanced: boolean) => void;
  readonly approve: () => void;
  readonly choose: (server: string) => void;
  readonly check: () => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

// The server search, the unverified-address approval and the manual address. A password only goes
// to an address from the verified list, one a login already succeeded on, or one the person approved.
export function useServerSearch(initialServer: string, initialEndpoint: string): ServerSearch {
  const [query, setQuery] = useState(initialServer);
  const [webUrl, setWebUrl] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [searched, setSearched] = useState('');
  const [highlight, setHighlight] = useState(0);
  const [listError, setListError] = useState('');
  const [isAdvanced, setIsAdvanced] = useState(false);
  const [isApproved, setIsApproved] = useState(false);
  const [suggestions, setSuggestions] = useState<BrokerServer[]>([]);
  const [detection, setDetection] = useState<Detection>(() => initialServer && initialEndpoint
    ? { state: 'found', resolved: { server: initialServer, broker: '', webUrl: '', webEndpoint: initialEndpoint, isListed: true, source: 'saved' } }
    : { state: 'idle' });
  const attempt = useRef(0);

  useEffect(() => {
    if (!isOpen || query.trim().length < 2) { setSuggestions([]); setSearched(''); return; }
    let isCurrent = true;
    const timer = setTimeout(() => {
      terminal.request('brokers.search', { query }).then((found) => {
        if (!isCurrent) return;
        setSuggestions(found);
        setSearched(query);
        setHighlight(0);
        setListError('');
      }).catch((error: Error) => { if (isCurrent) setListError(error.message); });
    }, 180);
    return () => { isCurrent = false; clearTimeout(timer); };
  }, [query, isOpen]);

  const detect = async (server: string, manualUrl?: string) => {
    const name = server.trim();
    if (!name && !manualUrl) { setDetection({ state: 'idle' }); return; }
    const id = ++attempt.current;
    setIsOpen(false);
    setIsApproved(false);
    setDetection({ state: 'searching', server: name });
    try {
      const resolved = await terminal.request('brokers.resolve', manualUrl ? { server: name, webUrl: manualUrl } : { server: name });
      if (id !== attempt.current) return;
      setQuery(resolved.server);
      setDetection({ state: 'found', resolved });
    } catch (error) {
      if (id !== attempt.current) return;
      setDetection({ state: 'failed', server: name, message: (error as Error).message });
      setIsAdvanced(true);
    }
  };

  const choose = (server: string) => {
    setQuery(server);
    void detect(server);
  };

  const shown = suggestions.slice(0, shownResults);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && shown.length) { event.preventDefault(); setIsOpen(true); setHighlight((highlight + 1) % shown.length); }
    else if (event.key === 'ArrowUp' && shown.length) { event.preventDefault(); setHighlight((highlight - 1 + shown.length) % shown.length); }
    else if (event.key === 'Escape' && isOpen) { event.stopPropagation(); setIsOpen(false); }
    else if (event.key === 'Enter' && (isOpen && shown.length || detection.state !== 'found')) {
      event.preventDefault();
      choose(isOpen && shown[highlight] ? shown[highlight].server : query);
    }
  };

  const found = detection.state === 'found' ? detection.resolved : null;
  const needsApproval = !!found && !isTrusted(found) && !isApproved;
  return {
    query, webUrl, isOpen, highlight, searched, listError, isAdvanced, isApproved, detection, suggestions: shown,
    resolved: found && (isTrusted(found) || isApproved) ? found : null,
    needsApproval,
    setQuery: (next) => { setQuery(next); setIsOpen(true); if (detection.state !== 'idle') setDetection({ state: 'idle' }); },
    setWebUrl, setIsOpen, setHighlight, setIsAdvanced,
    approve: () => setIsApproved(true),
    choose,
    check: () => { if (webUrl.trim()) void detect(query, webUrl.trim()); },
    onKeyDown,
  };
}

interface ServerChipProps {
  search: ServerSearch;
}

function ServerChip({ search }: ServerChipProps) {
  const { detection } = search;
  if (detection.state === 'searching') return <span className="server-chip"><span className="busy" aria-hidden />Checking</span>;
  if (detection.state !== 'found') return null;
  return isTrusted(detection.resolved) ? <span className="server-chip is-good">Verified</span> : <span className="server-chip is-warn">Not verified</span>;
}

interface ServerFieldProps {
  search: ServerSearch;
  isDisabled: boolean;
}

export function ServerField({ search, isDisabled }: ServerFieldProps) {
  const { detection } = search;
  const picked = detection.state === 'idle' ? null : detection.state === 'found' ? detection.resolved : { server: detection.server, broker: '' };
  const hasResults = !picked && search.isOpen && search.suggestions.length > 0;
  const hasNoResults = !picked && search.isOpen && !!search.searched && search.searched === search.query && !search.suggestions.length;
  return (
    <div className="group is-server">
      <div className="field">
        <label htmlFor="sign-in-server">Trade server</label>
        <input
          id="sign-in-server"
          value={search.query}
          disabled={isDisabled}
          placeholder="Type your broker's server name"
          autoFocus={!search.query}
          role="combobox"
          aria-expanded={hasResults}
          aria-controls="sign-in-servers"
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => search.setQuery(event.target.value)}
          onFocus={() => search.setIsOpen(true)}
          onBlur={() => {
            setTimeout(() => search.setIsOpen(false), 120);
            const exact = search.suggestions.find((item) => item.server.toLowerCase() === search.query.trim().toLowerCase());
            if (exact && detection.state === 'idle') search.choose(exact.server);
          }}
          onKeyDown={search.onKeyDown}
        />
      </div>
      {picked && (
        <div className="server-results">
          <button type="button" className="server-result row tap is-sel" aria-pressed onClick={() => search.setQuery('')}>
            <span className="server-result-name">{picked.server}</span>
            {picked.broker && <span className="server-result-broker">{picked.broker}</span>}
            <ServerChip search={search} />
          </button>
        </div>
      )}
      {hasResults && (
        <div className="server-results" id="sign-in-servers" role="listbox" aria-label="Trade servers">
          {search.suggestions.map((item, index) => (
            <button
              key={item.server}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={index === search.highlight}
              className={`server-result row tap${index === search.highlight ? ' is-sel' : ''}`}
              onMouseDown={(event) => { event.preventDefault(); search.choose(item.server); }}
              onMouseEnter={() => search.setHighlight(index)}
            >
              <span className="server-result-name">{item.server}</span>
              <span className="server-result-broker">{item.broker}</span>
              {item.type === 'demo' && <span className="server-chip">Demo</span>}
            </button>
          ))}
        </div>
      )}
      {hasNoResults && <p className="server-none">No server matches. Check the name in the email your broker sent, or enter the web trading address under Advanced.</p>}
      {search.listError && !picked && <p className="server-none">{search.listError}</p>}
      {detection.state === 'failed' && <p className="server-none is-bad" role="alert">{detection.message}</p>}
      {detection.state === 'found' && isTrusted(detection.resolved) && !detection.resolved.isListed && (
        <p className="server-none">{hostOf(detection.resolved.webEndpoint)} does not list {detection.resolved.server}. The login will confirm it.</p>
      )}
    </div>
  );
}

interface AdvancedAddressProps {
  search: ServerSearch;
  isDisabled: boolean;
}

export function AdvancedAddress({ search, isDisabled }: AdvancedAddressProps) {
  const isSearching = search.detection.state === 'searching';
  return (
    <>
      <button type="button" className="advanced-toggle plain tap" aria-expanded={search.isAdvanced} aria-controls="sign-in-advanced" onClick={() => search.setIsAdvanced(!search.isAdvanced)}>
        Advanced<Glyph name="chevronDown" size={10} isBold />
      </button>
      <div className="fold" id="sign-in-advanced" style={{ gridTemplateRows: search.isAdvanced ? '1fr' : '0fr' }}>
        <div className="fold-body" style={{ visibility: search.isAdvanced ? 'visible' : 'hidden' }}>
          <div className="group">
            <div className="field">
              <label htmlFor="sign-in-address">Web trading address</label>
              <input id="sign-in-address" value={search.webUrl} disabled={isDisabled || isSearching} placeholder="https://" autoComplete="off" spellCheck={false} onChange={(event) => search.setWebUrl(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); search.check(); } }} />
              <button type="button" className="pill tap" aria-disabled={isDisabled || isSearching || !search.webUrl.trim()} onClick={() => { if (!isDisabled && !isSearching) search.check(); }}>Check</button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

interface AddressCalloutProps {
  search: ServerSearch;
}

export function AddressCallout({ search }: AddressCalloutProps) {
  if (!search.needsApproval || search.detection.state !== 'found') return null;
  const { resolved } = search.detection;
  const host = hostOf(resolved.webEndpoint);
  const source = serverSources.find((item) => item.key === resolved.source)?.label;
  return (
    <div className="address-callout" role="alert">
      <Glyph name="warning" size={18} />
      <span>
        <b>This address could not be verified</b>
        <small>{source}: {host} says it is {resolved.broker || 'your broker'}, {resolved.server}. Your password is not sent anywhere until you approve {host}.</small>
      </span>
      <button type="button" className="pill tap" onClick={search.approve}>Approve</button>
    </div>
  );
}
