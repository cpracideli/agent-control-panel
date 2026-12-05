// Command center: bot cards that light up while running, today's timeline, and the live Trace Flow sub-tab.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, FileCode2, GitFork, LayoutGrid, MessageSquare, RefreshCw, Sparkles, X } from 'lucide-react';
import { bridge } from '../api.js';
import { useT } from '../i18n.jsx';
import { Card, ErrorBox, refreshAll, useLoad } from '../ui.jsx';
import TraceFlow from './TraceFlow.jsx';
import Hoje, { loadBriefing } from './Hoje.jsx';
import { SYS_PROMPT_RE, buildTraceHash, parseTraceHash } from '../lib/traceTree.js';


function parseCommandHash(raw = typeof window !== 'undefined' ? window.location.hash : '') {
  return parseTraceHash(raw);
}

function runLabel(run, task, act, chat) {
  if (task?.title) return task.title;
  const raw = String(run?.prompt || '').replace(/\s+/g, ' ').trim();
  if (raw && !SYS_PROMPT_RE.test(raw)) return '"' + raw.slice(0, 60) + '"';
  const actTitle = String(act?.title || '').replace(/^[^←]+←\s*/, '').trim();
  if (actTitle) return actTitle.slice(0, 60);
  if (chat?.title) return String(chat.title).slice(0, 60);
  return 'Em execução…';
}

export default function Command({ me }) {
  const t = useT();
  const [route, setRoute] = useState(() => parseCommandHash());
  const [focusBotId, setFocusBotId] = useState('');
  const [flowRunning, setFlowRunning] = useState(null);
  const [onboardDismissed, setOnboardDismissed] = useState(() => {
    try { return localStorage.getItem('acp_onboard_dismissed') === '1'; } catch { return false; }
  });
  const dismissOnboard = () => {
    setOnboardDismissed(true);
    try { localStorage.setItem('acp_onboard_dismissed', '1'); } catch {}
  };

  useEffect(() => {
    const syncFromHash = (raw) => {
      const h = raw ?? (window.location.hash || '');
      if (/^#\/?(?:command|traces)(?:$|[/?#])/i.test(h)) {
        setRoute(parseCommandHash(h));
      }
    };
    const onHash = () => syncFromHash();
    const onNav = (e) => { if (e?.detail?.hash) syncFromHash(e.detail.hash); };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('acp:navigate', onNav);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('acp:navigate', onNav);
    };
  }, []);

  const bots = useLoad(() => bridge.bots(), [], { interval: 60000, cacheKey: '/bridge/bots' });
  const ov = useLoad(() => bridge.overview(), [], { interval: 4000 });
  const activity = useLoad(() => bridge.activity(), [], { interval: 4000 });
  const chats = useLoad(() => bridge.chats(), [], { interval: 15000, cacheKey: '/bridge/chats' });
  const tasks = useLoad(() => bridge.tasks(), [], { interval: 6000 });
  const tickets = useLoad(() => bridge.tickets(), [], { interval: 20000 });
  const scheds = useLoad(() => bridge.schedules(), [], { interval: 30000 });
  const inbox = useLoad(() => bridge.inbox(), [], { interval: 20000, cacheKey: '/bridge/inbox' });
  const briefing = useLoad(loadBriefing, [], { interval: 10 * 60000 });

  const taskList = Array.isArray(tasks.data) ? tasks.data : [];
  const running = ov.data?.running || [];
  const byBot = useMemo(() => {
    const chatById = {};
    for (const c of Array.isArray(chats.data) ? chats.data : []) chatById[c.id] = c;
    const actByChat = {};
    for (const a of Array.isArray(activity.data) ? activity.data : []) {
      if (a.kind === 'running' && a.chatId) actByChat[a.chatId] = a;
    }
    const m = {};
    for (const r of running) {
      const task = taskList.find((tk) => tk.chatId === r.chatId);
      const act = actByChat[r.chatId];
      const chat = chatById[r.chatId];
      const id = r.bot || task?.bot || act?.bot || chat?.bot || 'default';
      if (!m[id]) {
        m[id] = { run: r, task, act, chat, count: 1 };
      } else {
        m[id].count += 1;
        if ((r.started || 0) >= (m[id].run?.started || 0)) {
          m[id].run = r;
          m[id].task = task || m[id].task;
          m[id].act = act || m[id].act;
          m[id].chat = chat || m[id].chat;
        }
      }
    }
    return m;
  }, [running, taskList, activity.data, chats.data]);
  const botList = Array.isArray(bots.data) ? bots.data : [];

  const openTab = useCallback((nextTab, opts = {}) => {
    const nextTraceId = opts.traceId || '';
    const nextChatId = opts.chatId || '';
    const nextScope = opts.scope || (nextChatId ? (nextTraceId ? 'run' : 'chat') : 'run');
    setFocusBotId(opts.botId || '');
    setRoute({ tab: nextTab, chatId: nextChatId, scope: nextScope, traceId: nextTraceId });
    const nextHash = nextTab === 'flow'
      ? buildTraceHash({ chatId: nextChatId, scope: nextScope, traceId: nextTraceId })
      : '#/command';
    if (window.location.hash !== nextHash) {
      window.history.replaceState(window.history.state, '', nextHash);
    }
  }, []);

  const syncTraceRoute = useCallback((next = {}) => {
    const chatId = next.chatId ?? '';
    const traceId = next.traceId ?? '';
    const scope = next.scope || (chatId ? (traceId ? 'run' : 'chat') : 'run');
    setRoute({ tab: 'flow', chatId, scope, traceId });
    const nextHash = buildTraceHash({ chatId, scope, traceId });
    if (window.location.hash !== nextHash) {
      window.history.replaceState(window.history.state, '', nextHash);
    }
  }, []);

  const syncTraceHash = useCallback((traceId) => {
    syncTraceRoute({ chatId: route.chatId, scope: route.scope, traceId: traceId || '' });
  }, [route.chatId, route.scope, syncTraceRoute]);

  const liveBadgeCount = route.tab === 'flow' && flowRunning !== null ? flowRunning : running.length;

  const subTabs = (
    <div className="seg big cc-subtabs" role="tablist" aria-label="Visões do Centro de Comando">
      <button
        type="button"
        role="tab"
        aria-selected={route.tab === 'overview'}
        className={route.tab === 'overview' ? 'on' : ''}
        onClick={() => openTab('overview')}
      >
        <LayoutGrid size={14} /> Hoje
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={route.tab === 'flow'}
        className={route.tab === 'flow' ? 'on' : ''}
        onClick={() => openTab('flow')}
      >
        <GitFork size={14} /> Fluxo ao Vivo
        {liveBadgeCount > 0 && (
          <span className="tr-tab-live" aria-label={`${liveBadgeCount} em execução`}>
            <i aria-hidden />
            <span>{liveBadgeCount}</span>
          </span>
        )}
      </button>
    </div>
  );

  if (route.tab === 'flow') {
    return (
      <div className="page page-wide tr-page">
        <TraceFlow
          bots={botList}
          chatId={route.chatId}
          scope={route.scope}
          initialTraceId={route.traceId}
          focusBotId={focusBotId}
          onSelectTraceHash={syncTraceHash}
          onRouteChange={syncTraceRoute}
          onRunningCountChange={setFlowRunning}
          topLeftSlot={subTabs}
        />
      </div>
    );
  }

  return (
    <div className="page hj-page">
      <ErrorBox error={ov.error && 'Ponte: ' + ov.error} onRetry={() => ov.reload()} />
      <Hoje
        me={me}
        intro={!onboardDismissed && (
          <Card
            title={t('cc.onboardTitle')}
            icon={Sparkles}
            actions={<button type="button" className="ghost small" aria-label={t('common.close')} onClick={dismissOnboard}><X size={15} /></button>}
          >
            <div className="cc-onboard-grid">
              <button type="button" className="group-row press" onClick={() => { window.location.hash = '#/chat'; }}>
                <span className="row-ic ic-chat"><MessageSquare size={16} /></span>
                <span className="grow"><b>{t('cc.onboardChat')}</b><small className="muted">{t('cc.onboardChatSub')}</small></span>
              </button>
              <button type="button" className="group-row press" onClick={() => { window.location.hash = '#/schedules'; }}>
                <span className="row-ic ic-schedules"><CalendarClock size={16} /></span>
                <span className="grow"><b>{t('cc.onboardRoutine')}</b><small className="muted">{t('cc.onboardRoutineSub')}</small></span>
              </button>
              <button type="button" className="group-row press" onClick={() => { window.location.hash = '#/dashboards'; }}>
                <span className="row-ic ic-dashboards"><FileCode2 size={16} /></span>
                <span className="grow"><b>{t('cc.onboardApp')}</b><small className="muted">{t('cc.onboardAppSub')}</small></span>
              </button>
            </div>
          </Card>
        )}
        subTabs={<div className="hj-tabs">{subTabs}<button type="button" className="ghost small icon press" aria-label="Atualizar" title="Atualizar" onClick={() => refreshAll()}><RefreshCw size={15} /></button></div>}
        briefing={briefing}
        schedules={scheds.data}
        inbox={inbox}
        tickets={tickets}
        bots={botList}
        running={running}
        byBot={byBot}
        taskList={taskList}
        loadingRuns={ov.loading && !ov.data}
        runLabel={(e) => runLabel(e.run, e.task, e.act, e.chat)}
        onFlow={(botId) => openTab('flow', botId ? { botId } : {})}
      />
    </div>
  );
}
