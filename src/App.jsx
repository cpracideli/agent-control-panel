import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, BarChart3, Bell, BellRing, Bot, Brain, CalendarClock, CheckSquare, ChevronLeft, ChevronRight, Download, FileCode2, FolderArchive, FolderGit2, Gauge, GitBranch, Inbox, LayoutDashboard, KeyRound, Languages, LayoutGrid, LogOut, MessageSquare, Monitor, Moon, PanelBottom, PhoneCall, Pin, Plug, RefreshCw, ScrollText, Search, Send, Settings, Sparkles, SquareTerminal, Sun, UserRound, Wand2, WifiOff } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { api, bridge, prefs, setUnauthorizedHandler } from './api.js';
import { DEFAULT_DOCK, DockSettingsModal, isSameList, normalizeDock } from './DockSettings.jsx';
import { ActionInboxModal, GlobalSearchModal } from './GlobalCommandHub.jsx';
import ReliabilityLight, { useReliability } from './components/ReliabilityLight.jsx';
import { LANGS, store, useI18n } from './i18n.jsx';
import { NotificationsProvider, useNotifications } from './notifications.jsx';
import { ErrorBoundary, IconButton, Sheet, haptic, refreshAll, useTheme } from './ui.jsx';
import { ContextMenuHost, PullToRefresh, ScreenCtx } from './native.jsx';
import { useEdgeBack, useNavStack } from './stack.jsx';
import { ViewerHost } from './viewer.jsx';
import { WaCallsProvider, useWaCalls } from './lib/wacalls.jsx';
import { isDockScrollTarget, nextDockHideState } from './lib/dockAutoHide.js';
import WaCallsGlobalOverlay from './components/WaCallsGlobal.jsx';
import Login from './pages/Login.jsx';
import Chat from './pages/Chat.jsx';
import Projects from './pages/Projects.jsx';
import Calls from './pages/Calls.jsx';
import Bots from './pages/Bots.jsx';
import Computer from './pages/Computer.jsx';
import Skills from './pages/Skills.jsx';
import Board from './pages/Board.jsx';
import Artifacts from './pages/Artifacts.jsx';
import Dashboards from './pages/Dashboards.jsx';
import Overview from './pages/Overview.jsx';
import Usage from './pages/Usage.jsx';
import Command from './pages/Command.jsx';
import Status from './pages/Status.jsx';
import Workflows from './pages/Workflows.jsx';
import Memory from './pages/Memory.jsx';
import Providers from './pages/Providers.jsx';
import Mcp from './pages/Mcp.jsx';
import Schedules from './pages/Schedules.jsx';
import Envs from './pages/Envs.jsx';
import Logs from './pages/Logs.jsx';

const PRIMARY_IDS = ['command', 'chat', 'board', 'inbox', 'dashboards', 'bots', 'projects'];
const TOOLS_IDS = ['computer', 'calls', 'schedules', 'workflows', 'artifacts', 'skills', 'memory'];
const SYSTEM_IDS = ['status', 'usage', 'providers', 'mcp', 'envs', 'logs', 'overview'];
const PINNABLE_SET = new Set([...TOOLS_IDS, ...SYSTEM_IDS]);

const PAGES = [
  { id: 'command', group: 'primary', icon: LayoutDashboard, el: Command },
  { id: 'chat', group: 'primary', icon: MessageSquare, el: Chat },
  { id: 'board', group: 'primary', icon: CheckSquare, el: Board },
  { id: 'dashboards', group: 'primary', icon: FileCode2, el: Dashboards },
  { id: 'bots', group: 'primary', icon: Bot, el: Bots },
  { id: 'projects', group: 'primary', icon: FolderGit2, el: Projects },
  { id: 'computer', group: 'tools', icon: Monitor, el: Computer },
  { id: 'calls', group: 'tools', icon: PhoneCall, el: Calls },
  { id: 'schedules', group: 'tools', icon: CalendarClock, el: Schedules },
  { id: 'workflows', group: 'tools', icon: GitBranch, el: Workflows },
  { id: 'artifacts', group: 'tools', icon: FolderArchive, el: Artifacts },
  { id: 'skills', group: 'tools', icon: Wand2, el: Skills },
  { id: 'memory', group: 'tools', icon: Brain, el: Memory },
  { id: 'status', group: 'system', icon: Activity, el: Status },
  { id: 'usage', group: 'system', icon: BarChart3, el: Usage },
  { id: 'providers', group: 'system', icon: Sparkles, el: Providers },
  { id: 'mcp', group: 'system', icon: Plug, el: Mcp },
  { id: 'envs', group: 'system', icon: KeyRound, el: Envs },
  { id: 'logs', group: 'system', icon: ScrollText, el: Logs },
  { id: 'overview', group: 'system', icon: Gauge, el: Overview },
];
const PAGE_BY_ID = Object.fromEntries(PAGES.map((p) => [p.id, p]));

const readPinnedNav = () => {
  try {
    const raw = store.get('acp_nav_pins');
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((id) => PINNABLE_SET.has(id)) : [];
  } catch { return []; }
};
const readBoolPref = (key, fallback) => {
  const raw = store.get(key);
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return fallback;
};

// Links gerados pela ponte usam #/pages[/ID] (nome público da aba) e #/traces[/ID] (sub-aba Fluxo ao Vivo em Command).
const PAGE_ALIASES = { pages: 'dashboards', traces: 'command' };
const rewriteAliasHash = (raw = '') => {
  const m = /^#\/?([^/?#]+)(.*)$/.exec(raw || '');
  if (!m) return raw;
  if (m[1] === 'pages') return '#/dashboards' + m[2];
  if (m[1] === 'traces') return '#/command/flow' + m[2];
  return raw;
};
const normalizeHash = () => {
  const cur = window.location.hash || '';
  const next = rewriteAliasHash(cur);
  if (next && next !== cur) window.history.replaceState(window.history.state, '', next);
};
normalizeHash();

const pageFromHash = (raw = window.location.hash) => {
  let h = String(raw || '').replace(/^#\/?/, '').split(/[/?#]/)[0];
  h = PAGE_ALIASES[h] || h;
  return h === 'more' || PAGES.some((p) => p.id === h) ? h : 'chat';
};

const isInboxHash = (raw = window.location.hash) => /^#\/inbox(?:$|[/?#])/.test(raw || '');
const draftIdFromInboxHash = (raw = window.location.hash) => {
  const str = String(raw || '');
  if (!isInboxHash(str)) return '';
  const qIdx = str.indexOf('?');
  if (qIdx < 0) return '';
  try {
    return new URLSearchParams(str.slice(qIdx + 1).split('#')[0]).get('draft') || '';
  } catch {
    return '';
  }
};

const THEMES = [{ id: 'system', icon: Monitor }, { id: 'light', icon: Sun }, { id: 'dark', icon: Moon }, { id: 'terminal', icon: SquareTerminal }];

function ThemeSwitch({ compact, glass, labels }) {
  const { theme, setTheme } = useTheme();
  const { t } = useI18n();
  if (compact) {
    const i = THEMES.findIndex((x) => x.id === theme);
    const next = THEMES[(i + 1) % THEMES.length];
    const Icon = THEMES[i].icon;
    return <IconButton icon={Icon} className={glass ? 'glass-btn press' : 'ghost'} label={t('theme.label') + ': ' + t('theme.' + theme)} onClick={() => setTheme(next.id)} />;
  }
  return (
    <div className={'seg' + (labels ? ' seg-ios' : '')} role="radiogroup" aria-label={t('theme.label')}>
      {THEMES.map(({ id, icon: Icon }) => (
        <button key={id} type="button" role="radio" aria-checked={theme === id} className={theme === id ? 'on' : ''} title={t('theme.' + id)} onClick={() => setTheme(id)}>
          <Icon size={15} />
        </button>
      ))}
    </div>
  );
}

function LangSelect({ compact, glass, bare }) {
  const { lang, setLang, t } = useI18n();
  return (
    <label className={'lang' + (compact ? ' compact' : '') + (glass ? ' glass-btn' : '')} title={t('lang.label')}>
      {!bare && <Languages size={15} />}
      <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label={t('lang.label')}>
        {LANGS.map((l) => <option key={l.id} value={l.id}>{compact ? l.id.slice(0, 2).toUpperCase() : l.label}</option>)}
      </select>
    </label>
  );
}

// "Install app" button: shown when the browser offers it (Chrome/Edge/Android). iOS installs from the share menu.
function useInstall() {
  const [evt, setEvt] = useState(null);
  useEffect(() => {
    const on = (e) => { e.preventDefault(); setEvt(e); };
    window.addEventListener('beforeinstallprompt', on);
    window.addEventListener('appinstalled', () => setEvt(null));
    return () => window.removeEventListener('beforeinstallprompt', on);
  }, []);
  return evt ? async () => { evt.prompt(); await evt.userChoice; setEvt(null); } : null;
}

// Keyboard open (a text field focused on a phone): flag <html class="kb-open"> so the dock gets out of
// the way. Uses focus plus visualViewport (iOS keeps the layout viewport and shrinks the visual one;
// Android with interactive-widget=resizes-content resizes the layout instead).
function useKeyboardFlag() {
  useEffect(() => {
    const root = document.documentElement;
    const isField = (el) => el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable ||
      (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|file|color)$/i.test(el.type)));
    const mobile = () => window.matchMedia('(max-width: 820px)').matches;
    const vv = window.visualViewport;
    let baseH = window.innerHeight;
    const update = () => {
      // the on-screen keyboard only exists while a field has focus; a smaller viewport alone (rotation,
      // split screen) must not hide the dock
      const focused = isField(document.activeElement);
      const kbOpen = mobile() && focused;
      root.classList.toggle('kb-open', kbOpen);
      if (kbOpen) root.classList.remove('dock-hidden');
      root.classList.toggle('kb-shrunk', Boolean(vv) && focused && vv.height < baseH * 0.78);
      if (vv) root.style.setProperty('--vv-h', Math.round(vv.height) + 'px');
    };
    const onFocusOut = () => setTimeout(update, 60); // focus may be moving to another field
    const onResize = () => { if (!isField(document.activeElement)) baseH = Math.max(baseH, window.innerHeight); update(); };
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', onFocusOut);
    vv?.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => { baseH = window.innerHeight; });
    return () => {
      document.removeEventListener('focusin', update); document.removeEventListener('focusout', onFocusOut);
      vv?.removeEventListener('resize', onResize); root.classList.remove('kb-open', 'kb-shrunk');
    };
  }, []);
}

// Mobile-only dock auto-hide on scroll: hides when scrolling away from the resting edge
// (up in chat, down on other pages) and reveals when scrolling back or near the edge.
function useDockAutoHide(routeKey) {
  const stateRef = useRef(new WeakMap());

  useEffect(() => {
    document.documentElement.classList.remove('dock-hidden');
    stateRef.current = new WeakMap();
  }, [routeKey]);

  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(max-width: 820px)');
    const reset = () => {
      root.classList.remove('dock-hidden');
      stateRef.current = new WeakMap();
    };
    const onScroll = (e) => {
      if (!mq.matches) {
        if (root.classList.contains('dock-hidden')) root.classList.remove('dock-hidden');
        return;
      }
      if (root.classList.contains('kb-open') || root.classList.contains('in-call')) return;
      const target = e.target;
      if (!isDockScrollTarget(target, window.innerHeight)) return;
      const isChat = target.classList.contains('chat-scroll');
      const prev = stateRef.current.get(target);
      const next = nextDockHideState(prev, {
        scrollTop: target.scrollTop,
        scrollHeight: target.scrollHeight,
        clientHeight: target.clientHeight,
        isChat,
        hidden: root.classList.contains('dock-hidden'),
      });
      stateRef.current.set(target, next);
      root.classList.toggle('dock-hidden', next.nextHidden);
    };
    const onMq = (e) => { if (!e.matches) reset(); };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('hashchange', reset);
    window.addEventListener('acp:open-chat', reset);
    mq.addEventListener?.('change', onMq);
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('hashchange', reset);
      window.removeEventListener('acp:open-chat', reset);
      mq.removeEventListener?.('change', onMq);
      root.classList.remove('dock-hidden');
    };
  }, []);
}

function useOnline() {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return on;
}

// Back from Google: the server put a one-time code (or an error) in the query string.
function takeAuthParams() {
  const q = new URLSearchParams(window.location.search);
  const code = q.get('auth_code');
  const error = q.get('auth_error');
  if (code || error) window.history.replaceState(null, '', window.location.pathname + (window.location.hash || '#/chat'));
  return { code, error };
}

const DOCK_ACTIONS = new Set(['search', 'inbox']);
const DOCK_OPTIONS = [
  ...PAGES,
  { id: 'search', icon: Search, action: true },
  { id: 'inbox', icon: Inbox, action: true },
  { id: 'more', icon: LayoutGrid },
];
const DOCK_IDS = DOCK_OPTIONS.map((p) => p.id);
const readCachedDock = (key) => {
  try {
    const raw = store.get(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length >= 1 && parsed.length <= 5 ? normalizeDock(parsed, DOCK_IDS) : null;
  } catch { return null; }
};

function Avatar({ me, size = 34 }) {
  const pic = me?.picture;
  const [imgErr, setImgErr] = useState(false);
  useEffect(() => { setImgErr(false); }, [pic]);
  const letter = (me?.name || me?.email || '?').trim()[0]?.toUpperCase();
  return (
    <span className="avatar-ring" style={{ width: size, height: size }}>
      {pic && !imgErr ? <img src={pic} alt="" referrerPolicy="no-referrer" onError={() => setImgErr(true)} /> : me?.email ? <span className="avatar-letter">{letter}</span> : <UserRound size={size * 0.55} />}
    </span>
  );
}

function DesktopNotifButton() {
  const { t } = useI18n();
  const notif = useNotifications();
  if (!notif.supported) return null;
  const label = notif.permission === 'denied'
    ? t('notif.deniedShort')
    : notif.enabled
      ? t('notif.toggleOn')
      : t('notif.toggleOff');
  return (
    <button
      type="button"
      className={'ghost small notif-nav-btn' + (notif.enabled ? ' on' : '')}
      style={{ padding: '6px 9px' }}
      disabled={notif.busy}
      aria-pressed={notif.enabled}
      aria-label={label}
      title={label}
      onClick={() => notif.toggle()}
    >
      {notif.enabled ? <BellRing size={15} /> : <Bell size={15} />}
    </button>
  );
}

function NavLiveAlerts({ navStatus, pins = [], go, onClose, mobile }) {
  const { t } = useI18n();
  const wa = useWaCalls();
  const showComputer = Boolean(navStatus?.computerNeedsHuman) && (mobile || !pins.includes('computer'));
  const showCall = Boolean(wa && (wa.incoming || wa.activeCall)) && (mobile || !pins.includes('calls'));
  if (!showComputer && !showCall) return null;
  return (
    <div className={'nav-live-stack' + (mobile ? ' mobile' : '')}>
      {showComputer && (
        <button
          type="button"
          className="nav-live-card err press"
          onClick={() => { go('computer'); onClose?.(); }}
        >
          <Monitor size={mobile ? 19 : 17} />
          <span className="nav-live-txt">
            <b>{t('nav.liveComputer')}</b>
            <small className="muted ellipsis">{navStatus.computerReason || t('nav.liveComputerSub')}</small>
          </span>
        </button>
      )}
      {showCall && (
        <button
          type="button"
          className={'nav-live-card ' + (wa.incoming ? 'err' : 'ok') + ' press'}
          onClick={() => { go('calls'); onClose?.(); }}
        >
          <PhoneCall size={mobile ? 19 : 17} />
          <span className="nav-live-txt">
            <b>{wa.incoming ? t('nav.liveCallIn') : t('nav.liveCall')}</b>
            <small className="muted ellipsis">{wa.incoming?.from || wa.activeCall?.from || t('nav.calls')}</small>
          </span>
        </button>
      )}
    </div>
  );
}

function ToolsClosedDot({ navStatus }) {
  const wa = useWaCalls();
  if (navStatus?.computerNeedsHuman || wa?.incoming) return <span className="nav-dot err" />;
  if (wa?.activeCall) return <span className="nav-dot ok" />;
  return null;
}

// Pages + appearance + account. Root of the "Mais" tab, and also the sheet behind the avatar.
function MoreList({ me, page, go, install, logout, onClose, dock, morePages, openDockSettings, openSearch, openInbox, inboxCount, navStatus, relCount = 0, relSev = 'warn' }) {
  const { t } = useI18n();
  const notif = useNotifications();
  const [sysView, setSysView] = useState(false);
  const notifSub = !notif.supported
    ? t('notif.unsupported')
    : notif.permission === 'denied'
      ? t('notif.deniedShort')
      : notif.enabled
        ? (notif.pushSubscribed ? t('notif.pushActive') : t('notif.browserActive'))
        : t('notif.hint');
  const showSearchShortcut = !dock.includes('search');
  const showInboxShortcut = !dock.includes('inbox');
  const dockLabel = (id) => (t('dock.label.' + id) !== 'dock.label.' + id ? t('dock.label.' + id) : t('nav.' + id));
  const primaryItems = PRIMARY_IDS.filter((id) => id !== 'inbox').map((id) => PAGE_BY_ID[id]).filter((p) => p && morePages.some((m) => m.id === p.id));
  const toolsItems = TOOLS_IDS.map((id) => PAGE_BY_ID[id]).filter((p) => p && morePages.some((m) => m.id === p.id));
  const systemItems = SYSTEM_IDS.map((id) => PAGE_BY_ID[id]).filter(Boolean);

  if (sysView) {
    return (
      <div className="more-sys-view">
        <button type="button" className="more-back press" onClick={() => setSysView(false)}>
          <ChevronLeft size={20} strokeWidth={2.4} />
          <span>{t('nav.more')}</span>
        </button>
        <h2 className="more-sub-title">{t('nav.g.system')}</h2>
        <div className="group">
          {systemItems.map(({ id, icon: Icon }) => (
            <button key={id} type="button" className={'group-row press' + (id === page ? ' on' : '')} onClick={() => { go(id); setSysView(false); onClose?.(); }}>
              <span className={'row-ic ic-' + id}><Icon size={17} /></span>
              <span className="grow">
                <b>{t('nav.' + id)}</b>
                <small className="muted ellipsis">{t('nav.sub.' + id)}</small>
              </span>
              {id === 'overview' && navStatus?.offline && <span className="nav-dot err" style={{ marginRight: 4 }} />}
              <ChevronRight size={17} className="chev" />
            </button>
          ))}
        </div>
        <p className="muted small more-sys-hint">{t('nav.systemHint')}</p>
      </div>
    );
  }

  return (
    <>
      <NavLiveAlerts navStatus={navStatus} go={go} onClose={onClose} mobile />
      {(showSearchShortcut || showInboxShortcut) && (
        <>
          <div className="group-label">Atalhos rápidos</div>
          <div className="group">
            {showSearchShortcut && (
              <button type="button" className="group-row press" onClick={() => { onClose?.(); openSearch(); }}>
                <span className="row-ic ic-search"><Search size={17} /></span>
                <span className="grow"><b>{t('dock.sub.search')}</b></span>
                <ChevronRight size={17} className="chev" />
              </button>
            )}
            {showInboxShortcut && (
              <button type="button" className="group-row press" onClick={() => { onClose?.(); openInbox(); }}>
                <span className="row-ic ic-inbox"><Inbox size={17} /></span>
                <span className="grow"><b>{t('nav.inbox')}</b></span>
                {inboxCount > 0 && <span className="nav-count">{inboxCount > 99 ? '99+' : inboxCount}</span>}
                <ChevronRight size={17} className="chev" />
              </button>
            )}
          </div>
        </>
      )}
      {primaryItems.length > 0 && (
        <div>
          <div className="group-label">{t('nav.g.primary')}</div>
          <div className="group">
            {primaryItems.map(({ id, icon: Icon }) => (
              <button key={id} type="button" className={'group-row press' + (id === page ? ' on' : '')} onClick={() => { go(id); onClose?.(); }}>
                <span className={'row-ic ic-' + id}><Icon size={17} /></span>
                <span className="grow">
                  <b>{t('nav.' + id)}</b>
                  <small className="muted ellipsis">{t('nav.sub.' + id)}</small>
                </span>
                <ChevronRight size={17} className="chev" />
              </button>
            ))}
          </div>
        </div>
      )}
      {toolsItems.length > 0 && (
        <div>
          <div className="group-label">{t('nav.g.tools')}</div>
          <div className="group">
            {toolsItems.map(({ id, icon: Icon }) => (
              <button key={id} type="button" className={'group-row press' + (id === page ? ' on' : '')} onClick={() => { go(id); onClose?.(); }}>
                <span className={'row-ic ic-' + id}><Icon size={17} /></span>
                <span className="grow">
                  <b>{t('nav.' + id)}</b>
                  <small className="muted ellipsis">{t('nav.sub.' + id)}</small>
                </span>
                {id === 'computer' && navStatus?.computerNeedsHuman && <span className="nav-dot err" style={{ marginRight: 4 }} />}
                {id === 'calls' && <CallStatusDot inline />}
                <ChevronRight size={17} className="chev" />
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="group more-sys-group">
        <button type="button" className={'group-row press' + (SYSTEM_IDS.includes(page) ? ' on' : '')} onClick={() => setSysView(true)} data-more-system="1">
          <span className="row-ic ic-system"><Settings size={17} /></span>
          <span className="grow">
            <b>{t('nav.g.system')}</b>
            <small className="muted ellipsis">{t('nav.systemSub')}</small>
          </span>
          <span className={'nav-sys-pill ' + (navStatus?.offline ? 'err' : relCount ? relSev : 'ok')}>
            <span className={'nav-dot ' + (navStatus?.offline ? 'err' : relCount ? relSev : 'ok')} />
            {navStatus?.offline ? t('nav.systemOffline') : relCount ? String(relCount) : 'ok'}
          </span>
          <ChevronRight size={17} className="chev" />
        </button>
      </div>
      <div className="group-label">{t('nav.appearance')}</div>
      <div className="group">
        <div className="group-row"><span className="row-ic ic-theme"><Moon size={17} /></span><span className="grow">{t('theme.label')}</span><ThemeSwitch labels /></div>
        <div className="group-row"><span className="row-ic ic-lang"><Languages size={17} /></span><span className="grow">{t('lang.label')}</span><LangSelect bare /></div>
        <button type="button" className="group-row press" onClick={() => { onClose?.(); openDockSettings(); }}>
          <span className="row-ic ic-dock"><PanelBottom size={17} /></span>
          <span className="grow">
            <span>{t('dock.title')}</span>
            <small className="muted ellipsis">{dock.map(dockLabel).join(' · ')}</small>
          </span>
          <ChevronRight size={17} className="chev" />
        </button>
      </div>
      <div className="group-label">{t('notif.title')}</div>
      <div className="group">
        <label className="group-row">
          <span className="row-ic ic-notif">{notif.enabled ? <BellRing size={17} /> : <Bell size={17} />}</span>
          <span className="grow">
            <b>{t('notif.title')}</b>
            <small className="muted">{notifSub}</small>
          </span>
          <input
            type="checkbox"
            checked={notif.enabled}
            disabled={!notif.supported || notif.busy}
            onChange={() => notif.toggle()}
            aria-label={t('notif.title')}
          />
        </label>
        {notif.enabled && (
          <button type="button" className="group-row press" disabled={notif.busy} onClick={() => notif.test()}>
            <span className="row-ic ic-plain"><Send size={15} /></span>
            <span className="grow">{t('notif.test')}</span>
            <ChevronRight size={17} className="chev" />
          </button>
        )}
      </div>
      <div className="group-label">{t('nav.account')}</div>
      <div className="group">
        <div className="group-row">
          <Avatar me={me} size={36} />
          <span className="grow"><b className="ellipsis">{me?.name || me?.email || t('nav.signedPwd')}</b>{me?.name && <small className="muted ellipsis">{me.email}</small>}</span>
        </div>
        {install && <button className="group-row press" onClick={install}><span className="row-ic ic-install"><Download size={17} /></span><span className="grow">{t('pwa.install')}</span></button>}
        <button className="group-row press danger-text" onClick={logout}><span className="row-ic ic-logout"><LogOut size={17} /></span><span className="grow">{t('nav.logout')}</span></button>
      </div>
    </>
  );
}

function MoreSheet(props) {
  const { t } = useI18n();
  return <Sheet title={t('nav.more')} onClose={props.onClose}><MoreList {...props} /></Sheet>;
}

const hashOf = (id) => '#/' + id;

// Pages only depend on these two props (plus context): memo keeps a tab switch, a push or the header
// collapsing from re-rendering every mounted page (the chat with all its markdown, dashboards...).
const PageView = memo(function PageView({ Page, openMore, me }) { return <Page openMore={openMore} me={me} />; });

// One screen of a navigation stack: its own nav bar (back button, collapsing title, actions slot),
// its own scroll position and pull-to-refresh. Chat draws its own header.
function Screen({ id, depth, backLabel, onBack, isTop, active, me, openMore, banners, cls, moreProps }) {
  const { t } = useI18n();
  const [el, setEl] = useState(null);
  const [actionsEl, setActionsEl] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const collapsedRef = useRef(false);
  const scrollRaf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(scrollRaf.current), []);
  // large title collapse: sample scrollTop once per frame, re-render only when the state flips
  const onScroll = (e) => {
    if (scrollRaf.current) return;
    const target = e.currentTarget;
    scrollRaf.current = requestAnimationFrame(() => {
      scrollRaf.current = 0;
      const c = target.scrollTop > 40;
      if (c !== collapsedRef.current) { collapsedRef.current = c; setCollapsed(c); }
    });
  };
  const screenCtx = useMemo(() => ({ actionsEl, active: active && isTop }), [actionsEl, active, isTop]);
  const chat = id === 'chat';
  const Page = id === 'more' ? null : PAGES.find((p) => p.id === id).el;
  const title = t('nav.' + id);
  return (
    <section ref={setEl} className={'screen screen-' + id + (isTop ? ' top' : '') + (cls ? ' ' + cls : '')} data-screen={id} aria-hidden={!active || !isTop}
      onScroll={chat ? undefined : onScroll}>
      {!chat && (
        <header className={'topbar' + (collapsed ? ' collapsed' : '') + (depth > 0 ? ' has-back' : '')}>
          {depth > 0 && (
            <button type="button" className="nav-back press" onClick={onBack} aria-label={backLabel}>
              <ChevronLeft size={24} strokeWidth={2.4} /><span className="ellipsis">{backLabel}</span>
            </button>
          )}
          <span className="topbar-title ellipsis" aria-hidden={!collapsed}>{title}</span>
          <div className="topbar-actions" ref={setActionsEl} />
          <button className="avatar-btn press" aria-label={t('nav.settings')} onClick={openMore}><Avatar me={me} size={34} /></button>
        </header>
      )}
      {!chat && <h1 className="large-title serif-title ellipsis page-title">{title}</h1>}
      {!chat && <PullToRefresh enabled={active && isTop} onRefresh={refreshAll} scrollEl={el} />}
      {active && isTop && banners}
      <ScreenCtx.Provider value={screenCtx}>
        <ErrorBoundary resetKey={id}>
          {id === 'more'
            ? <div className="page page-list more-root"><MoreList {...moreProps} /></div>
            : <PageView Page={Page} openMore={openMore} me={me} />}
        </ErrorBoundary>
      </ScreenCtx.Provider>
    </section>
  );
}

// A tab's stack of screens. Only the top one is shown, except while a push/pop or an edge drag is running.
function TabLayer({ tab, stack, active, anim, onPop, renderScreen }) {
  const ref = useRef(null);
  useEdgeBack(ref, { enabled: active && stack.length > 1 && !anim, onPop });
  const a = anim && anim.tab === tab ? anim.kind : null;
  return (
    <div ref={ref} className={'tab-layer' + (active ? ' active' : '') + (a ? ' anim-' + a : '')} hidden={!active}>
      {stack.map((id, i) => {
        const isTop = i === stack.length - 1;
        const isUnder = i === stack.length - 2;
        const cls = a === 'push' ? (isTop ? 'enter-push' : isUnder ? 'leave-push' : '')
          : a === 'pop' ? (isTop ? 'leave-pop' : isUnder ? 'enter-pop' : '') : '';
        return renderScreen(id, i, isTop, cls, stack[i - 1]);
      })}
    </div>
  );
}

function CallStatusDot({ inline }) {
  const wa = useWaCalls();
  if (!wa || (!wa.incoming && !wa.activeCall)) return null;
  return (
    <span
      className={'nav-dot ' + (wa.incoming ? 'err' : 'ok')}
      aria-label={wa.incoming ? 'Chamada recebida' : 'Chamada ativa'}
      style={inline ? undefined : undefined}
    />
  );
}

export default function App() {
  const { t } = useI18n();
  const [authed, setAuthed] = useState(null);
  const [me, setMe] = useState(null);
  const [authError, setAuthError] = useState(null);
  const [dock, setDock] = useState(() => readCachedDock('acp_dock:last') || [...DEFAULT_DOCK]);
  const [dockModal, setDockModal] = useState(false);
  // Keep 'more' as an internal overflow tab even when the user removes it from the bottom bar,
  // and exclude dock-only actions (search, inbox) so Screen never tries to render them as pages.
  const pageDock = useMemo(() => dock.filter((id) => !DOCK_ACTIONS.has(id)), [dock]);
  const tabs = useMemo(() => (pageDock.includes('more') ? pageDock : [...pageDock, 'more']), [pageDock]);
  const tabOf = useCallback((id) => (pageDock.includes(id) ? id : 'more'), [pageDock]);
  const morePages = useMemo(() => PAGES.filter((p) => !pageDock.includes(p.id)), [pageDock]);
  const stackNav = useNavStack({ tabs, tabOf, initial: pageFromHash(), hashOf, parseHash: pageFromHash });
  const stackNavRef = useRef(stackNav);
  stackNavRef.current = stackNav;
  const { nav } = stackNav;
  const page = stackNav.top();
  const [more, setMore] = useState(false);
  const openMoreSheet = useCallback(() => setMore(true), []);
  const [searchOpen, setSearchOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(() => isInboxHash());
  const [focusDraftId, setFocusDraftId] = useState(() => draftIdFromInboxHash());
  const [pinnedNav, setPinnedNav] = useState(() => readPinnedNav());
  const [toolsOpen, setToolsOpen] = useState(() => readBoolPref('acp_nav_tools_open', true));
  const [sysOpen, setSysOpen] = useState(() => readBoolPref('acp_nav_sys_open', false));
  const [rel, setRel] = useReliability(Boolean(authed));
  const relCount = Array.isArray(rel.alerts) ? rel.alerts.length : 0;
  const relSev = rel.alerts?.some?.((a) => a.severity === 'err') ? 'err' : 'warn';
  const [navStatus, setNavStatus] = useState({ running: 0, webRunning: 0, unread: 0, pendingPrompts: 0, inboxCount: 0, computerNeedsHuman: false, computerReason: '', computerRunning: false, openTickets: 0, offline: false });

  const togglePin = useCallback((id) => {
    if (!PINNABLE_SET.has(id)) return;
    setPinnedNav((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      store.set('acp_nav_pins', JSON.stringify(next));
      return next;
    });
  }, []);
  const toggleTools = useCallback(() => {
    setToolsOpen((v) => { const n = !v; store.set('acp_nav_tools_open', n ? '1' : '0'); return n; });
  }, []);
  const toggleSys = useCallback(() => {
    setSysOpen((v) => { const n = !v; store.set('acp_nav_sys_open', n ? '1' : '0'); return n; });
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => {
          if (!v) setInboxOpen(false);
          return !v;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const install = useInstall();
  const online = useOnline();
  useKeyboardFlag();
  useDockAutoHide(`${nav.tab}:${page}`);
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW();

  const userKey = (me?.email || 'password').toLowerCase();
  useEffect(() => {
    if (!authed) return undefined;
    let stop = false;
    const cached = readCachedDock('acp_dock:' + userKey);
    if (cached) setDock((cur) => (isSameList(cur, cached) ? cur : cached));
    prefs.get().then((r) => {
      if (stop || !r || !r.synced) return;
      const next = r.dock ? normalizeDock(r.dock, DOCK_IDS) : [...DEFAULT_DOCK];
      setDock((cur) => (isSameList(cur, next) ? cur : next));
      const serialized = JSON.stringify(next);
      store.set('acp_dock:' + userKey, serialized);
      store.set('acp_dock:last', serialized);
    }).catch(() => {});
    return () => { stop = true; };
  }, [authed, userKey]);

  useEffect(() => {
    if (!authed) return undefined;
    let stop = false;
    const poll = () => {
      if (document.hidden || stop) return;
      bridge.overview()
        .then((o) => !stop && setNavStatus({
          running: o.running?.length || 0,
          webRunning: Array.isArray(o.webRunning) ? o.webRunning.length : 0,
          unread: o.unread || 0, pendingPrompts: o.pendingPrompts || 0, inboxCount: o.inboxCount || 0,
          computerNeedsHuman: Boolean(o.computer?.needsHuman),
          computerReason: o.computer?.reason || o.computer?.needHuman?.reason || '',
          computerRunning: o.computer?.status === 'running',
          openTickets: o.openTickets || 0, offline: false,
        }))
        .catch(() => !stop && setNavStatus((s) => ({ ...s, offline: true })));
    };
    const onVis = () => { if (!document.hidden) poll(); };
    poll();
    const id = setInterval(poll, 30000);
    window.addEventListener('acp:nav-refresh', poll);
    document.addEventListener('visibilitychange', onVis);
    return () => { stop = true; clearInterval(id); window.removeEventListener('acp:nav-refresh', poll); document.removeEventListener('visibilitychange', onVis); };
  }, [authed]);

  useEffect(() => {
    setUnauthorizedHandler(() => setAuthed(false));
    const { code, error } = takeAuthParams();
    if (error) setAuthError(error);
    (async () => {
      if (code) {
        try {
          const r = await api('POST', '/auth/exchange', { code });
          store.set('acp_profile', JSON.stringify({ name: r.name, picture: r.picture, email: r.email }));
        } catch (e) { setAuthError(e.message); }
      }
      try {
        const r = await api('GET', '/me');
        let prof = {};
        try { prof = JSON.parse(store.get('acp_profile') || '{}'); } catch {}
        const sameCached = prof.email && r.email && prof.email === r.email ? prof : {};
        const merged = {
          ...r,
          name: r.name || sameCached.name || '',
          picture: r.picture || sameCached.picture || '',
        };
        if (merged.email && (merged.name || merged.picture)) {
          store.set('acp_profile', JSON.stringify({ name: merged.name, picture: merged.picture, email: merged.email }));
        }
        setMe(merged);
        setAuthed(r.ok);
      } catch { setMe({ google: false, password: true }); setAuthed(false); }
    })();
    const onHash = () => {
      normalizeHash();
      if (isInboxHash()) {
        setMore(false);
        setDockModal(false);
        setSearchOpen(false);
        setFocusDraftId(draftIdFromInboxHash());
        setInboxOpen(true);
        return;
      }
      setInboxOpen(false);
      setFocusDraftId('');
      stackNavRef.current.go(pageFromHash());
    };
    const onNavigate = (e) => {
      const detail = e?.detail || {};
      const hash = String(detail.hash || '');
      const chatId = String(detail.chatId || '');
      setMore(false);
      setDockModal(false);
      setSearchOpen(false);
      if (isInboxHash(hash)) {
        const draftId = draftIdFromInboxHash(hash);
        const nextHash = draftId ? '#/inbox?draft=' + encodeURIComponent(draftId) : '#/inbox';
        if (window.location.hash !== nextHash) window.history.replaceState(null, '', nextHash);
        setFocusDraftId(draftId);
        setInboxOpen(true);
        return;
      }
      setInboxOpen(false);
      setFocusDraftId('');
      if (chatId && chatId.startsWith('web:')) {
        try { localStorage.setItem('acp_chat_open', chatId); } catch {}
        const targetHash = hash && hash.startsWith('#/chat/') ? hash : '#/chat/' + encodeURIComponent(chatId.slice(4));
        if (window.location.hash !== targetHash) window.history.replaceState(null, '', targetHash);
        stackNavRef.current.go('chat');
        window.dispatchEvent(new CustomEvent('acp:open-chat', { detail: { chatId } }));
        return;
      }
      const targetPage = pageFromHash(hash);
      const nextHash = (hash && rewriteAliasHash(hash)) || hashOf(targetPage);
      if (window.location.hash !== nextHash) window.history.replaceState(null, '', nextHash);
      stackNavRef.current.go(targetPage);
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('acp:navigate', onNavigate);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('acp:navigate', onNavigate);
    };
  }, []);

  const banners = (
    <>
      {!online && <div className="banner warn"><WifiOff size={15} />{t('pwa.offline')}</div>}
      {needRefresh && <div className="banner"><RefreshCw size={15} />{t('pwa.update')}<button className="small" onClick={() => updateServiceWorker(true)}>{t('pwa.reload')}</button></div>}
    </>
  );

  if (authed === null) return <NotificationsProvider authed={false}><div className="boot"><img src="/pwa-192.png" alt="" width="56" height="56" className="app-icon" /></div></NotificationsProvider>;
  if (!authed) {
    return (
      <NotificationsProvider authed={false}>
        <>{banners}<Login config={me || {}} initialError={authError} onLogin={() => { setAuthed(true); setMe((m) => ({ ...m, ok: true })); }}
          extras={<><LangSelect compact glass /><ThemeSwitch compact glass /></>} /></>
      </NotificationsProvider>
    );
  }

  // Sidebar, avatar sheet, links: tab roots switch tabs, other pages are pushed on the "Mais" stack.
  const go = (id) => stackNav.go(id);
  // Dock: run modal actions (search, inbox) or switch tab; tapping the active tab pops to its root, or scrolls it back to the top.
  const tapTab = (id) => {
    if (id === 'search') {
      haptic(8);
      setInboxOpen(false);
      setSearchOpen(true);
      return;
    }
    if (id === 'inbox') {
      haptic(8);
      setSearchOpen(false);
      setFocusDraftId('');
      setInboxOpen(true);
      return;
    }
    if (id !== nav.tab) { stackNav.switchTab(id); return; }
    if (stackNav.popToRoot(id)) { haptic(8); return; }
    // the chat keeps its position (scrolling a long conversation to its first message would be a surprise)
    if (id !== 'chat') document.querySelector('.tab-layer.active > .screen.top')?.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const logout = async () => { await api('POST', '/logout').catch(() => {}); store.set('acp_profile', ''); setMore(false); setDockModal(false); setAuthed(false); };
  const saveDock = async (nextList) => {
    const clean = normalizeDock(nextList, DOCK_IDS);
    const isDef = isSameList(clean, DEFAULT_DOCK);
    setDock(clean);
    const serialized = JSON.stringify(clean);
    store.set('acp_dock:' + userKey, serialized);
    store.set('acp_dock:last', serialized);
    return prefs.save({ dock: isDef ? null : clean });
  };
  const activeDockId = searchOpen && dock.includes('search')
    ? 'search'
    : inboxOpen && dock.includes('inbox')
      ? 'inbox'
      : nav.tab;
  const dockIndex = dock.indexOf(activeDockId);
  const moreProps = { me, page, go, install, logout, dock, morePages, openDockSettings: () => setDockModal(true), openSearch: () => { setInboxOpen(false); setFocusDraftId(''); setSearchOpen(true); }, openInbox: () => { setSearchOpen(false); setFocusDraftId(''); setInboxOpen(true); }, inboxCount: navStatus.inboxCount, navStatus, relCount, relSev };
  const renderScreen = (id, depth, isTop, cls, prev) => (
    <Screen key={id} id={id} depth={depth} isTop={isTop} active={tabOf(id) === nav.tab} cls={cls}
      backLabel={prev ? t('nav.' + prev) : ''} onBack={() => stackNav.pop()}
      me={me} openMore={openMoreSheet} banners={banners} moreProps={moreProps} />
  );
  const dockDot = (id) =>
    (id === 'chat' && (navStatus.pendingPrompts > 0 ? 'err' : (navStatus.webRunning > 0 || navStatus.unread > 0) && 'warn'))
    || (id === 'inbox' && navStatus.inboxCount > 0 && 'err')
    || (id === 'computer' && (navStatus.computerNeedsHuman ? 'err' : navStatus.computerRunning && 'ok'))
    || (id === 'overview' && navStatus.offline && 'err');

  const renderNavItem = (id, { pinnable = false, pinned = false } = {}) => {
    if (id === 'inbox') {
      const active = inboxOpen;
      return (
        <div key="inbox" className={'nav-item-row' + (active ? ' active' : '')}>
          <button
            type="button"
            className={'nav-item' + (active ? ' active' : '')}
            onClick={() => { setSearchOpen(false); setFocusDraftId(''); setInboxOpen(true); }}
            aria-current={active ? 'page' : undefined}
          >
            <span className="row-ic ic-inbox"><Inbox size={16} /></span>
            <span className="grow">{t('nav.inbox')}</span>
            {navStatus.inboxCount > 0 && <span className="nav-count">{navStatus.inboxCount > 99 ? '99+' : navStatus.inboxCount}</span>}
          </button>
        </div>
      );
    }
    const pg = PAGE_BY_ID[id];
    if (!pg) return null;
    const Icon = pg.icon;
    const active = id === page && !inboxOpen;
    return (
      <div key={id} className={'nav-item-row' + (active ? ' active' : '')}>
        <button
          type="button"
          className={'nav-item' + (active ? ' active' : '')}
          onClick={() => { setInboxOpen(false); go(id); }}
          aria-current={active ? 'page' : undefined}
        >
          <span className={'row-ic ic-' + id}><Icon size={16} /></span>
          <span className="grow">{t('nav.' + id)}</span>
          {id === 'chat' && (navStatus.pendingPrompts > 0
            ? <span className="nav-dot err" aria-label={t('prp.pending')} />
            : (navStatus.webRunning > 0 || navStatus.unread > 0) && <span className="nav-dot warn" aria-label={t('common.running')} />)}
          {id === 'calls' && <CallStatusDot inline />}
          {id === 'computer' && (navStatus.computerNeedsHuman
            ? <span className="nav-dot err" aria-label={t('comp.needsYou')} />
            : navStatus.computerRunning && <span className="nav-dot ok" aria-label={t('comp.running')} />)}
          {id === 'overview' && navStatus.offline && <span className="nav-dot err" aria-label={t('ov.offline')} />}
        </button>
        {pinnable && (
          <button
            type="button"
            className={'nav-pin' + (pinned ? ' on' : '')}
            onClick={() => togglePin(id)}
            aria-label={pinned ? t('nav.unpin') : t('nav.pin')}
            title={pinned ? t('nav.unpin') : t('nav.pin')}
            data-pin={id}
          >
            <Pin size={13} />
          </button>
        )}
      </div>
    );
  };

  const toolsList = TOOLS_IDS.filter((id) => !pinnedNav.includes(id));
  const systemList = SYSTEM_IDS.filter((id) => !pinnedNav.includes(id));
  const toolsHasActive = !toolsOpen && toolsList.includes(page) && !inboxOpen;
  const sysHasActive = !sysOpen && systemList.includes(page) && !inboxOpen;

  return (
    <NotificationsProvider authed={Boolean(authed)}>
    <WaCallsProvider authed={Boolean(authed)}>
    <div className={'shell' + (page === 'chat' ? ' on-chat' : '') + (nav.anim ? ' navigating' : '')}>
      <aside className="nav">
        <div className="brand"><img src="/pwa-192.png" alt="" width="26" height="26" className="app-icon sm" />Agent Control</div>
        <div className="nav-top-bar">
          <button type="button" className="nav-search-btn" onClick={() => setSearchOpen(true)} title="Busca Global (Cmd+K)">
            <Search size={15} /><span>{t('nav.search')}</span><kbd className="nav-kbd">⌘K</kbd>
          </button>
          <DesktopNotifButton />
        </div>
        <nav className="nav-scroll">
          <div className="nav-primary">
            {PRIMARY_IDS.map((id) => renderNavItem(id))}
            {pinnedNav.map((id) => renderNavItem(id, { pinnable: true, pinned: true }))}
          </div>
          <NavLiveAlerts navStatus={navStatus} pins={pinnedNav} go={(id) => { setInboxOpen(false); go(id); }} />
          {toolsList.length > 0 && (
            <div className="nav-sec-wrap">
              <button
                type="button"
                className={'nav-sec' + (toolsHasActive ? ' has-active' : '')}
                aria-expanded={toolsOpen}
                onClick={toggleTools}
                data-nav-sec="tools"
              >
                <ChevronRight size={14} className="nav-chev" />
                <span className="grow">{t('nav.g.tools')}</span>
                {!toolsOpen && <ToolsClosedDot navStatus={navStatus} />}
                <span className="nav-sec-st muted">{toolsList.length}</span>
              </button>
              <div className={'nav-collap' + (toolsOpen ? ' open' : '')} aria-hidden={!toolsOpen}>
                <div>{toolsList.map((id) => renderNavItem(id, { pinnable: true, pinned: false }))}</div>
              </div>
            </div>
          )}
          {systemList.length > 0 && (
            <div className="nav-sec-wrap">
              <button
                type="button"
                className={'nav-sec' + (sysHasActive ? ' has-active' : '')}
                aria-expanded={sysOpen}
                onClick={toggleSys}
                data-nav-sec="system"
              >
                <ChevronRight size={14} className="nav-chev" />
                <span className="grow">{t('nav.g.system')}</span>
                <span className={'nav-sec-st ' + (navStatus.offline ? 'err' : relCount ? relSev : 'ok')}>
                  <span className={'nav-dot ' + (navStatus.offline ? 'err' : relCount ? relSev : 'ok')} />
                  {navStatus.offline ? t('nav.systemOffline') : relCount ? relCount + (relCount > 1 ? ' alertas' : ' alerta') : t('nav.systemOk')}
                </span>
              </button>
              <div className={'nav-collap' + (sysOpen ? ' open' : '')} aria-hidden={!sysOpen}>
                <div>{systemList.map((id) => renderNavItem(id, { pinnable: true, pinned: false }))}</div>
              </div>
            </div>
          )}
        </nav>
        <div className="nav-foot">
          {install && <button className="nav-item" onClick={install}><Download size={17} />{t('pwa.install')}</button>}
          <div className="row between"><ThemeSwitch /><LangSelect compact /></div>
          <div className="nav-user">
            <button type="button" className="nav-user-btn" onClick={() => setMore(true)} aria-label={t('nav.settings')} title={t('nav.settings')}>
              <Avatar me={me} size={30} />
              <span className="grow ellipsis small">{me?.email || t('nav.signedPwd')}</span>
            </button>
            <IconButton icon={LogOut} className="ghost bare" label={t('nav.logout')} onClick={logout} />
          </div>
        </div>
      </aside>

      <main className={'main' + (relCount ? ' has-sem' : '')}>
        <ReliabilityLight data={rel} setData={setRel} />
        {tabs.filter((tab) => nav.visited.includes(tab) || tab === nav.tab).map((tab) => (
          <TabLayer key={tab} tab={tab} stack={nav.stacks[tab] || [tab]} active={tab === nav.tab} anim={nav.anim}
            onPop={() => stackNav.pop({ animated: false })} renderScreen={renderScreen} />
        ))}
      </main>

      <nav className="dock" style={{ '--dock-n': dock.length }} aria-label={t('nav.menu')}>
        <div className="dock-capsule">
          {dockIndex >= 0 && <span className="dock-pill" style={{ transform: `translateX(${dockIndex * 100}%)` }} aria-hidden><span key={dockIndex} /></span>}
          {dock.map((id) => {
            const { icon: Icon, action } = DOCK_OPTIONS.find((p) => p.id === id);
            const active = id === activeDockId;
            const dot = dockDot(id);
            return (
              <button
                key={id}
                className={active ? 'active' : ''}
                onClick={() => tapTab(id)}
                aria-current={!action && active ? 'page' : undefined}
                aria-expanded={action ? active : undefined}
              >
                <span className="dock-ic">
                  <Icon size={21} strokeWidth={active ? 2.3 : 1.9} />
                  {id === 'inbox' && navStatus.inboxCount > 0
                    ? <span className="dock-badge">{navStatus.inboxCount > 99 ? '99+' : navStatus.inboxCount}</span>
                    : dot ? <span className={'nav-dot ' + dot} /> : id === 'calls' ? <CallStatusDot /> : null}
                </span><span>{t('dock.label.' + id) !== 'dock.label.' + id ? t('dock.label.' + id) : t('nav.' + id)}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <ContextMenuHost />
      <ViewerHost />
      <WaCallsGlobalOverlay />
      {more && <MoreSheet {...moreProps} onClose={() => setMore(false)} />}
      {dockModal && <DockSettingsModal pages={DOCK_OPTIONS} dock={dock} onSave={saveDock} onClose={() => setDockModal(false)} />}
      {searchOpen && <GlobalSearchModal onClose={() => setSearchOpen(false)} go={go} />}
      {inboxOpen && (
        <ActionInboxModal
          focusDraftId={focusDraftId}
          onClose={() => {
            setInboxOpen(false);
            setFocusDraftId('');
            if (isInboxHash()) window.history.replaceState(null, '', hashOf(page));
          }}
          go={go}
        />
      )}
    </div>
    </WaCallsProvider>
    </NotificationsProvider>
  );
}
