import { useState } from 'react';
import { ArrowRight, Bot, ChevronDown, ChevronUp } from 'lucide-react';
import { normalizeAvatarVideoState } from '../api.js';
import BotAnimatedAvatar from './BotAnimatedAvatar.jsx';

export const PRESENCE_MODE_KEY = 'acp_chat_presence_mode';

export function readPresenceMode() {
  try {
    return localStorage.getItem(PRESENCE_MODE_KEY) === 'compact' ? 'compact' : 'muse';
  } catch {
    return 'muse';
  }
}

export function savePresenceMode(mode) {
  try {
    localStorage.setItem(PRESENCE_MODE_KEY, mode === 'compact' ? 'compact' : 'muse');
  } catch {}
}

function detectToolDelegation(tools, activeBotId) {
  if (!Array.isArray(tools) || !tools.length) return null;
  for (let i = tools.length - 1; i >= 0; i -= 1) {
    const tl = tools[i];
    if (tl.result !== undefined) continue;
    const raw = String(tl.input || '');
    const m = raw.match(/\/bots\/([a-z0-9_-]+)\/ask\b/i);
    if (m && m[1] && m[1] !== activeBotId) {
      return { bot: m[1], botName: m[1], status: 'running' };
    }
  }
  return null;
}

export function derivePresenceState({ live, sending, botsById, activeBot }) {
  const botId = live?.bot || activeBot?.id || 'default';
  const runningDeleg = (live?.delegations || []).find((d) => d.status === 'running')
    || detectToolDelegation(live?.tools, botId);
  const runningTool = live?.tools
    ? [...live.tools].reverse().find((x) => x.result === undefined)
    : null;

  let state = 'idle';
  if (runningDeleg) {
    state = 'delegating';
  } else if (runningTool) {
    state = 'thinking';
  } else if (live && Array.isArray(live.texts) && live.texts.length > 0 && live.phase !== 'thinking') {
    state = 'responding';
  } else if (live || sending) {
    state = 'thinking';
  }

  let partnerBot = null;
  if (runningDeleg) {
    const pid = runningDeleg.bot || '';
    partnerBot = (pid && botsById && botsById[pid]) || {
      id: pid || 'partner',
      name: runningDeleg.botName || pid || 'Especialista',
      color: '#30d158',
    };
  }

  return {
    state,
    videoState: normalizeAvatarVideoState(state),
    partnerBot,
    runningTool,
    delegation: runningDeleg || null,
  };
}

const STATE_META = {
  idle: { tag: 'Disponível', fallbackSub: 'Pronto para conversar' },
  thinking: { tag: 'Pensando', fallbackSub: 'Analisando sua mensagem…' },
  responding: { tag: 'Respondendo', fallbackSub: 'Escrevendo resposta ao vivo…' },
  delegating: { tag: 'Delegando', fallbackSub: 'Consultando especialista…' },
};

function PartnerMedia({ bot, size = 38, className = '' }) {
  const [err, setErr] = useState(false);
  const src = bot?.avatar && !err ? bot.avatar : '';
  return (
    <span className={className} style={{ width: size, height: size }} aria-hidden="true">
      {src
        ? <img src={src} alt="" onError={() => setErr(true)} />
        : <Bot size={Math.max(12, Math.round(size * 0.5))} />}
    </span>
  );
}

export function MuseStage({
  bot,
  state = 'idle',
  videoState,
  partnerBot = null,
  runningTool = null,
  mobile = false,
  onCompact,
}) {
  if (!bot) return null;
  const color = bot.color || '#0a84ff';
  const partnerColor = partnerBot?.color || '#30d158';
  const meta = STATE_META[state] || STATE_META.idle;
  const resolvedVideoState = normalizeAvatarVideoState(videoState || state);

  let subtitle = bot.description || meta.fallbackSub;
  if (state === 'delegating' && partnerBot) {
    subtitle = `Consultando ${partnerBot.name} para apoiar nesta resposta`;
  } else if (state === 'responding') {
    subtitle = meta.fallbackSub;
  } else if (state === 'thinking') {
    subtitle = runningTool?.name ? `Executando ${runningTool.name}…` : meta.fallbackSub;
  }

  return (
    <div
      className="muse-dock-wrap"
      data-muse-stage="1"
      data-state={state}
      data-avatar-state={state}
      data-video-state={resolvedVideoState}
      data-bot={bot.id || 'default'}
      style={{ '--muse-color': color, '--muse-partner-color': partnerColor }}
    >
      <div className="muse-capsule">
        <div className="muse-actors">
          <BotAnimatedAvatar
            bot={bot}
            size={mobile ? 46 : 58}
            state={state}
            videoState={resolvedVideoState}
            preloadStates
            showStatusDot
            ariaLabel={`${bot.name} — ${meta.tag}`}
          />
          {state === 'delegating' && partnerBot && (
            <div className="muse-handoff-bridge" data-muse-partner={partnerBot.id || partnerBot.name}>
              <span className="muse-handoff-beam" aria-hidden="true" />
              <PartnerMedia
                bot={partnerBot}
                size={mobile ? 34 : 40}
                className="muse-partner-orb"
              />
            </div>
          )}
        </div>

        <div className="muse-copy" aria-live="polite" aria-atomic="true">
          <div className="muse-state-line">
            <span className="muse-bot-name ellipsis">{bot.name || 'Agent'}</span>
            <span className="muse-live-tag" data-muse-state-tag={state}>{meta.tag}</span>
            {state === 'responding' && (
              <span className="muse-eq" aria-hidden="true">
                <i /><i /><i /><i />
              </span>
            )}
            {state === 'delegating' && partnerBot && (
              <span className="muse-partner-chip" data-muse-partner-chip="1">
                <ArrowRight size={11} aria-hidden="true" />
                <span className="ellipsis">{partnerBot.name}</span>
              </span>
            )}
          </div>
          <p className="muse-state-sub ellipsis">{subtitle}</p>
        </div>

        <button
          type="button"
          className="muse-toggle-btn press"
          data-muse-toggle="compact"
          onClick={onCompact}
          title="Compactar no cabeçalho"
          aria-label="Compactar presença no cabeçalho"
        >
          <ChevronUp size={17} />
        </button>
      </div>
    </div>
  );
}

export function MuseCompactSlot({
  bot,
  state = 'idle',
  videoState,
  partnerBot = null,
  mobile = false,
  onExpand,
}) {
  if (!bot) return null;
  const color = bot.color || '#0a84ff';
  const partnerColor = partnerBot?.color || '#30d158';
  const meta = STATE_META[state] || STATE_META.idle;
  const resolvedVideoState = normalizeAvatarVideoState(videoState || state);

  return (
    <div
      className="muse-compact-slot"
      data-muse-compact="1"
      data-state={state}
      data-avatar-state={state}
      data-video-state={resolvedVideoState}
      data-bot={bot.id || 'default'}
      style={{ '--muse-color': color, '--muse-partner-color': partnerColor }}
    >
      <button
        type="button"
        className="muse-compact-btn press"
        data-muse-toggle="muse"
        onClick={onExpand}
        title={`Expandir Palco Muse (${bot.name} · ${meta.tag})`}
        aria-label={`Expandir Palco Muse de ${bot.name}`}
      >
        <span className="muse-compact-actors">
          <BotAnimatedAvatar
            bot={bot}
            size={mobile ? 32 : 34}
            state={state}
            videoState={resolvedVideoState}
            preloadStates
            showStatusDot
          />
          {state === 'delegating' && partnerBot && (
            <PartnerMedia
              bot={partnerBot}
              size={20}
              className="muse-partner-mini"
            />
          )}
        </span>
        {mobile && (
          <span className="muse-compact-copy">
            <span className="muse-compact-name ellipsis">{bot.name || 'Agent'}</span>
            {state !== 'idle' && (
              <span className="muse-compact-state ellipsis">
                {state === 'delegating' && partnerBot ? `→ ${partnerBot.name}` : meta.tag}
              </span>
            )}
          </span>
        )}
        <ChevronDown size={15} className="muse-compact-chev" aria-hidden="true" />
      </button>
    </div>
  );
}
