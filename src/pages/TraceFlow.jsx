// Live execution traces: interactive SVG flow graph, hierarchical waterfall timeline,
// and span inspection drawer (desktop) / bottom sheet (mobile).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Crosshair,
  ExternalLink,
  FileCode2,
  GitFork,
  Layers,
  Maximize,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { bridge } from '../api.js';
import { ProvIcon, hasProvIcon } from '../ProvIcon.jsx';
import { provName } from '../prov.js';
import { useIsMobile, useScreen } from '../native.jsx';
import { Badge, Btn, ErrorBox, IconButton, Sheet, useConfirm, useToast } from '../ui.jsx';
import { BotAvatar } from './Bots.jsx';
import {
  SOURCE_LABEL,
  STATUS_LABEL,
  TOOL_GROUP_PREFIX,
  applySpanEventToDetail,
  buildConversationAggregate,
  buildSpanTree,
  compactGraphSpans,
  computeGraphLayout,
  formatClockTime,
  formatCost,
  formatDur,
  formatRelTime,
  formatTokens,
  isBottleneck,
  mergeTraceList,
  patchTraceSummary,
  spanDuration,
  spanKindMeta,
  splitFilePath,
  traceDuration,
  traceTitle,
  upsertTraceSummary,
} from '../lib/traceTree.js';

const KIND_ICONS = {
  run: Bot,
  delegation: ArrowRight,
  task: Zap,
  council: Users,
  council_opinion: Users,
  council_synth: Layers,
  failover: RefreshCw,
  tool: Wrench,
};

function statusBadgeKind(status) {
  if (status === 'done') return 'ok';
  if (status === 'error') return 'err';
  if (status === 'stopped') return 'warn';
  return 'muted';
}

function spanDisplayName(span, botMap) {
  if (!span) return '';
  if (span.kind === 'tool') return span.name || span.label || 'tool';
  if (span.label) return span.label;
  if (span.botName) return span.botName;
  const bot = span.bot && botMap.get(span.bot);
  if (bot?.name) return bot.name;
  return span.name || span.bot || spanKindMeta(span.kind).label;
}

function spanBotColor(span, botMap) {
  const bot = span?.bot && botMap.get(span.bot);
  if (bot && typeof bot.color === 'string' && bot.color.trim()) return bot.color.trim();
  return '';
}

function spanNodeColor(span, botMap) {
  if (span?.status === 'error') return 'var(--err)';
  if (span?.kind === 'run') {
    const bc = spanBotColor(span, botMap);
    return bc || 'var(--accent)';
  }
  return spanKindMeta(span?.kind).color;
}

// Emoji (incl. ZWJ sequences / variation selectors) removed from bot names: the avatar replaces it.
const EMOJI_RE = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\u200d|\ufe0f|\u20e3)+/gu;
function stripEmoji(str) {
  return String(str || '').replace(EMOJI_RE, '').replace(/\s{2,}/g, ' ').trim();
}

// Graph-node presentation for run/delegation spans: plain name (no emoji), the bot whose
// avatar is drawn, and whether the "(Provider)" suffix was swapped for the provider icon.
function graphNodeTitle(span, title) {
  let t = String(title || '');
  let prov = '';
  if (span.kind === 'run' && span.provider && hasProvIcon(span.provider)) {
    const m = t.match(/^(.*\S)\s*\(([^()]+)\)\s*$/);
    if (m) { t = m[1]; prov = span.provider; }
  }
  return { text: stripEmoji(t) || t, prov };
}

// Rough text width for SVG layout (no DOM measuring during render).
let measureCtx = null;
function textWidth(str, font) {
  try {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = font;
    return measureCtx.measureText(str).width;
  } catch { return String(str).length * 7; }
}

function SvgBotAvatar({ bot, x, y, size, clipId }) {
  const [err, setErr] = useState(false);
  const c = bot?.color || '#8e8e93';
  const r = size / 2;
  return (
    <g transform={`translate(${x} ${y})`} aria-hidden="true">
      <defs><clipPath id={clipId}><circle cx={r} cy={r} r={r} /></clipPath></defs>
      <circle cx={r} cy={r} r={r} fill={c + '33'} stroke={c + '66'} strokeWidth={0.75} />
      {bot?.avatar && !err ? (
        <image href={bot.avatar} width={size} height={size} clipPath={`url(#${clipId})`} preserveAspectRatio="xMidYMid slice" onError={() => setErr(true)} />
      ) : (
        <text x={r} y={r} textAnchor="middle" dominantBaseline="central" fontSize={size * 0.6}>{bot?.emoji || '🤖'}</text>
      )}
    </g>
  );
}

function WfName({ span, title, botMap }) {
  if (span.kind === 'tool') return <span className="tr-wf-name ellipsis mono" title={title}>{title}</span>;
  const bot = span.bot ? botMap.get(span.bot) : null;
  const g = graphNodeTitle(span, title);
  return (
    <span className="tr-wf-name tr-wf-name-rich ellipsis" title={title}>
      {bot && <BotAvatar bot={bot} size={16} />}
      <span className="ellipsis">{g.text}</span>
      {g.prov && <ProvIcon id={g.prov} size={13} />}
    </span>
  );
}

function trunc(str, max) {
  const s = String(str || '').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function openWebChat(chatId) {
  if (!chatId || !String(chatId).startsWith('web:')) return;
  try { localStorage.setItem('acp_chat_open', chatId); } catch {}
  window.location.hash = '#/chat/' + encodeURIComponent(String(chatId).slice(4));
  window.dispatchEvent(new CustomEvent('acp:open-chat', { detail: { chatId } }));
}

function KindIcon({ kind, status, size = 14 }) {
  if (status === 'error') return <AlertTriangle size={size} />;
  const Ic = KIND_ICONS[kind] || Bot;
  return <Ic size={size} />;
}

// ---------- Interactive SVG Flow Graph ----------
function TraceGraph({
  detail,
  spans,
  edges,
  botMap,
  selectedSpanId,
  onSelectSpan,
  now,
  mobile,
  compact = false,
  onToggleCompact,
  expandedKey = '',
}) {
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const [off, setOff] = useState({ x: 0, y: 0, k: 1 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef(null);
  const movedRef = useRef(false);

  // Topology key prevents recalculating coordinates during 1s live duration ticks.
  const topoKey = useMemo(
    () => (spans || []).map((s) => `${s.id}:${s.parentSpanId || ''}:${s.kind || ''}:${s.isToolGroup ? s.toolCount : ''}`).join('|'),
    [spans],
  );
  const spansRef = useRef(spans);
  spansRef.current = spans;
  const edgesRef = useRef(edges);
  edgesRef.current = edges;

  const layout = useMemo(
    () => computeGraphLayout(spansRef.current, edgesRef.current, { compact }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [topoKey, compact],
  );

  // Live span lookup by id so status/duration/model update without re-running layout.
  const liveById = useMemo(() => new Map((spans || []).map((s) => [s.id, s])), [spans]);

  const fitToView = useCallback(() => {
    const el = wrapRef.current;
    if (!el || !layout.nodes.length) {
      setOff({ x: 0, y: 0, k: 1 });
      return;
    }
    const cw = Math.max(240, el.clientWidth);
    const ch = Math.max(200, el.clientHeight);
    const pad = 28;
    const scaleX = (cw - pad * 2) / Math.max(1, layout.width);
    const scaleY = (ch - pad * 2) / Math.max(1, layout.height);
    const k = Math.max(0.15, Math.min(1.15, Math.min(scaleX, scaleY)));
    const x = (cw - layout.width * k) / 2 - layout.minX * k;
    const y = (ch - layout.height * k) / 2 - layout.minY * k;
    setOff({ x, y, k });
  }, [layout]);

  const focusRunning = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const runningNode = layout.nodes.find((n) => liveById.get(n.id)?.status === 'running') || layout.nodes[layout.nodes.length - 1];
    if (!runningNode) return;
    const cw = el.clientWidth || 640;
    const ch = el.clientHeight || 400;
    const k = Math.max(0.85, Math.min(1.2, off.k));
    const cx = runningNode.x + runningNode.w / 2;
    const cy = runningNode.y + runningNode.h / 2;
    setOff({ x: cw / 2 - cx * k, y: ch / 2 - cy * k, k });
  }, [layout.nodes, liveById, off.k]);

  const hasRunning = useMemo(() => (spans || []).some((s) => s.status === 'running'), [spans]);

  const lastFitKeyRef = useRef('');
  const fitKey = `${detail?.id || ''}|${compact ? 1 : 0}|${expandedKey}`;
  useEffect(() => {
    if (!detail?.id) return;
    if (lastFitKeyRef.current !== fitKey || layout.nodes.length <= 2) {
      lastFitKeyRef.current = fitKey;
      requestAnimationFrame(fitToView);
    }
  }, [detail?.id, fitKey, layout.nodes.length, fitToView]);

  const zoom = useCallback((factor) => {
    const el = wrapRef.current;
    const cw = el?.clientWidth || 640;
    const ch = el?.clientHeight || 400;
    setOff((o) => {
      const nextK = Math.max(0.15, Math.min(2.2, o.k * factor));
      const ratio = nextK / o.k;
      return {
        k: nextK,
        x: cw / 2 - (cw / 2 - o.x) * ratio,
        y: ch / 2 - (ch / 2 - o.y) * ratio,
      };
    });
  }, []);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      zoom(e.deltaY < 0 ? 1.12 : 0.89);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoom]);

  const onPointerDown = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    movedRef.current = false;
    dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: off.x, oy: off.y };
    setDragging(true);
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch {}
  };
  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) movedRef.current = true;
    setOff((o) => ({ ...o, x: d.ox + dx, y: d.oy + dy }));
  };
  const endDrag = (e) => {
    const d = dragRef.current;
    if (!d || (e && d.id !== e.pointerId)) return;
    dragRef.current = null;
    setDragging(false);
    try { e?.currentTarget?.releasePointerCapture?.(d.id); } catch {}
  };

  if (!layout.nodes.length) {
    return (
      <div className="tr-empty-canvas">
        <GitFork size={26} className="muted" />
        <p className="muted small">Nenhum span registrado neste trace.</p>
      </div>
    );
  }

  return (
    <div className={'tr-graph-wrap' + (mobile ? ' mobile' : '')} ref={wrapRef}>
      <div className="tr-graph-controls" role="toolbar" aria-label="Controles do grafo">
        {onToggleCompact && (
          <>
            <button
              type="button"
              className={'tr-compact-btn' + (compact ? ' on' : '')}
              aria-pressed={compact}
              title={compact ? 'Desativar visão compacta' : 'Compactar grafo (agrupar tools e reduzir espaçamento)'}
              onClick={onToggleCompact}
            >
              {compact ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
              <span>{compact ? 'Compacto' : 'Compactar'}</span>
            </button>
            <span className="tr-ctrl-sep" aria-hidden="true" />
          </>
        )}
        <IconButton icon={Minus} size={15} label="Reduzir zoom" onClick={() => zoom(0.8)} />
        <IconButton icon={Plus} size={15} label="Ampliar zoom" onClick={() => zoom(1.25)} />
        <IconButton icon={Maximize} size={15} label="Ajustar à tela" onClick={fitToView} />
        <IconButton icon={Crosshair} size={15} label="Focar nó em execução" disabled={!hasRunning} onClick={focusRunning} />
      </div>
      <svg
        ref={svgRef}
        className={'tr-svg' + (dragging ? ' dragging' : '')}
        role="group"
        aria-label={`Grafo de execução com ${layout.nodes.length} spans`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onClick={() => { if (!movedRef.current) onSelectSpan(null); }}
      >
        <defs>
          <pattern id="tr-grid-dots" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" className="tr-grid-dot" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#tr-grid-dots)" />
        <g transform={`translate(${off.x} ${off.y}) scale(${off.k})`}>
          {layout.edges.map((e) => {
            const target = liveById.get(e.to);
            const isRunning = target?.status === 'running';
            const isErr = target?.status === 'error';
            const isHot = selectedSpanId && (e.from === selectedSpanId || e.to === selectedSpanId);
            const cls = [
              'tr-edge',
              e.dashed ? 'dashed' : '',
              isRunning ? 'live' : '',
              isErr ? 'err' : '',
              isHot ? 'hot' : '',
            ].filter(Boolean).join(' ');
            return <path key={e.id} d={e.d} className={cls} fill="none" />;
          })}

          {layout.nodes.map((n) => {
            const sp = liveById.get(n.id) || n.span;
            const parent = sp.parentSpanId ? liveById.get(sp.parentSpanId) : null;
            const meta = spanKindMeta(sp.kind);
            const isErr = sp.status === 'error';
            const isRun = sp.status === 'running';
            const isSel = selectedSpanId === sp.id;
            const nodeColor = spanNodeColor(sp, botMap);
            const dur = formatDur(spanDuration(sp, now));
            const title = spanDisplayName(sp, botMap);
            const kindTag = n.isRoot && sp.kind === 'run' ? meta.rootLabel : meta.label;
            let subtitle = '';
            if (sp.kind === 'delegation') {
              const fromName = parent?.botName || parent?.bot || 'origem';
              const toName = sp.botName || sp.bot || sp.name || 'destino';
              subtitle = `${fromName} → ${toName}`;
            } else if (sp.kind !== 'tool') {
              subtitle = sp.model || sp.name || (sp.bot && sp.bot !== title ? sp.bot : '');
            }
            const isGroup = Boolean(sp.isToolGroup);
            const aria = isGroup
              ? `Grupo de ${sp.toolCount} tools, ${STATUS_LABEL[sp.status] || sp.status} em ${dur}`
              : `${kindTag} ${title}, ${STATUS_LABEL[sp.status] || sp.status} em ${dur}`;
            const clipId = `tr-clip-${n.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

            return (
              <g
                key={n.id}
                className={
                  'tr-node'
                  + (isSel ? ' sel' : '')
                  + (isRun ? ' live' : '')
                  + (isErr ? ' err' : '')
                  + (sp.kind === 'tool' ? ' tool' : '')
                  + (isGroup ? ' group' : '')
                  + (compact ? ' compact' : '')
                  + (n.isRoot ? ' root' : '')
                }
                style={{ '--node-c': nodeColor }}
                transform={`translate(${n.x} ${n.y})`}
                role="button"
                tabIndex={0}
                aria-label={aria}
                aria-pressed={isSel}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); onSelectSpan(sp.id); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectSpan(sp.id);
                  } else if (e.key === 'Escape') {
                    onSelectSpan(null);
                  }
                }}
              >
                <defs>
                  <clipPath id={clipId}>
                    <rect width={n.w} height={n.h} rx={n.rx} ry={n.rx} />
                  </clipPath>
                </defs>
                {isRun && (
                  <rect
                    className="tr-node-halo"
                    x={-4}
                    y={-4}
                    width={n.w + 8}
                    height={n.h + 8}
                    rx={n.rx + 3}
                    ry={n.rx + 3}
                    fill="none"
                  />
                )}
                {isGroup && (
                  <>
                    <rect className="tr-node-stack s2" x={4} y={4} width={n.w} height={n.h} rx={n.rx} ry={n.rx} />
                    <rect className="tr-node-stack s1" x={2} y={2} width={n.w} height={n.h} rx={n.rx} ry={n.rx} />
                  </>
                )}
                <rect className="tr-node-bg" width={n.w} height={n.h} rx={n.rx} ry={n.rx} />
                <rect className="tr-node-bar" x={0} y={0} width={4} height={n.h} clipPath={`url(#${clipId})`} />

                {isGroup ? (
                  <>
                    {isErr && <circle cx={12} cy={compact ? 10.5 : 13.5} r={2.5} fill="var(--err)" />}
                    <text x={isErr ? 18 : (compact ? 10 : 12)} y={compact ? 14 : 17} className="tr-svg-group-title">
                      {sp.label}
                    </text>
                    <text x={n.w - (compact ? 8 : 10)} y={compact ? 14 : 17} textAnchor="end" className={'tr-svg-dur' + (isRun ? ' live' : '')}>
                      {dur}
                    </text>
                    <text x={compact ? 10 : 12} y={compact ? 28 : 34} className="tr-svg-sub mono">
                      {trunc(sp.summary || '', compact ? 22 : 25)}
                    </text>
                  </>
                ) : sp.kind === 'tool' ? (
                  <>
                    <text x={compact ? 10 : 12} y={compact ? 13 : 17} className="tr-svg-kind">{isErr ? 'Erro · Tool' : 'Tool'}</text>
                    <text x={n.w - (compact ? 8 : 10)} y={compact ? 13 : 17} textAnchor="end" className={'tr-svg-dur' + (isRun ? ' live' : '')}>{dur}</text>
                    <text x={compact ? 10 : 12} y={compact ? 28 : 34} className="tr-svg-title mono">{trunc(title, compact ? 18 : 20)}</text>
                  </>
                ) : (
                  <>
                    <text x={compact ? 11 : 13} y={compact ? 13 : 17} className="tr-svg-kind">{isErr ? `Erro · ${kindTag}` : kindTag}</text>
                    <text x={n.w - (compact ? 8 : 10)} y={compact ? 13 : 17} textAnchor="end" className={'tr-svg-dur' + (isRun ? ' live' : '')}>{dur}</text>
                    {(() => {
                      const avBot = sp.bot ? botMap.get(sp.bot) : null;
                      const g = graphNodeTitle(sp, title);
                      const avSize = compact ? 14 : 16;
                      const tx = avBot ? (compact ? 28 : 33) : (compact ? 11 : 13);
                      const maxChars = compact
                        ? (avBot ? (g.prov ? 13 : 15) : 18)
                        : (avBot ? (g.prov ? 17 : 19) : 22);
                      const shown = trunc(g.text, maxChars);
                      const fontSpec = compact
                        ? '600 11.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif'
                        : '600 12.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif';
                      const provX = tx + textWidth(shown, fontSpec) + 4;
                      const provSize = compact ? 11.5 : 13;
                      return (
                        <>
                          {avBot && <SvgBotAvatar bot={avBot} x={compact ? 10 : 12} y={compact ? 17 : 22} size={avSize} clipId={clipId + '-av'} />}
                          <text x={tx} y={compact ? 28 : 35} className="tr-svg-title">{shown}</text>
                          {g.prov && (
                            <g transform={`translate(${Math.min(provX, n.w - (compact ? 18 : 22))} ${compact ? 18.5 : 24})`}>
                              {g.prov === 'antigravity'
                                ? <image href="/prov-icons/antigravity.svg" width={provSize} height={provSize} />
                                : <ProvIcon id={g.prov} size={provSize} />}
                            </g>
                          )}
                        </>
                      );
                    })()}
                    {subtitle && (
                      <text x={compact ? 11 : 13} y={compact ? 41 : 49} className="tr-svg-sub">
                        {trunc(stripEmoji(subtitle), compact ? 22 : 27)}
                      </text>
                    )}
                  </>
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

// ---------- Hierarchical Waterfall Timeline ----------
function TraceWaterfall({ detail, spans, botMap, selectedSpanId, onSelectSpan, now, mobile }) {
  const [collapsed, setCollapsed] = useState(() => new Set());

  // Reset collapse map when switching traces
  useEffect(() => { setCollapsed(new Set()); }, [detail?.id]);

  const { rows } = useMemo(() => buildSpanTree(spans, collapsed), [spans, collapsed]);
  const traceStart = useMemo(() => {
    if (detail?.startedAt) return detail.startedAt;
    if (!spans?.length) return 0;
    return Math.min(...spans.map((s) => s.startedAt || Infinity));
  }, [detail?.startedAt, spans]);

  const totalMs = Math.max(1, traceDuration(detail, spans, now));

  const toggleCollapse = (id, e) => {
    e.stopPropagation();
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  if (!rows.length) {
    return (
      <div className="tr-empty-canvas">
        <SlidersHorizontal size={26} className="muted" />
        <p className="muted small">Nenhum span registrado neste trace.</p>
      </div>
    );
  }

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className={'tr-wf' + (mobile ? ' mobile' : '')}>
      {!mobile && (
        <div className="tr-wf-head" aria-hidden="true">
          <div className="tr-wf-head-l">Span ({spans.length})</div>
          <div className="tr-wf-ruler">
            {ticks.map((pct) => (
              <span key={pct} style={{ left: `${pct * 100}%` }} className={pct === 1 ? 'end' : pct === 0 ? 'start' : ''}>
                {formatDur(totalMs * pct)}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="tr-wf-body" role="list" aria-label="Linha do tempo de spans">
        {rows.map(({ span, depth, isRoot, hasChildren, childCount, collapsed: isCol }) => {
          const durMs = spanDuration(span, now);
          const startOff = Math.max(0, (span.startedAt || traceStart) - traceStart);
          const leftPct = Math.max(0, Math.min(99, (startOff / totalMs) * 100));
          const widthPct = Math.max(0.5, Math.min(100 - leftPct, (durMs / totalMs) * 100));
          const bottleneck = isBottleneck(span, totalMs, isRoot, now);
          const isErr = span.status === 'error';
          const isRun = span.status === 'running';
          const isSel = selectedSpanId === span.id;
          const nodeColor = spanNodeColor(span, botMap);
          const title = spanDisplayName(span, botMap);
          const kindLbl = isRoot && span.kind === 'run' ? 'Raiz' : spanKindMeta(span.kind).label;
          const durLabel = formatDur(durMs);
          const labelOnLeft = leftPct + widthPct > 80;
          const aria = `${kindLbl} ${title}, ${STATUS_LABEL[span.status] || span.status} em ${durLabel}${bottleneck ? ', gargalo' : ''}`;

          if (mobile) {
            const visDepth = Math.min(depth, 4);
            return (
              <div
                key={span.id}
                role="button"
                tabIndex={0}
                aria-label={aria}
                aria-pressed={isSel}
                className={'tr-wf-mrow' + (isSel ? ' sel' : '') + (isErr ? ' err' : '') + (bottleneck ? ' slow' : '')}
                style={{ '--node-c': nodeColor, '--depth': visDepth }}
                onClick={() => onSelectSpan(span.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectSpan(span.id); }
                }}
              >
                <div className="tr-wf-mtop" style={{ paddingLeft: visDepth * 12 }}>
                  {hasChildren ? (
                    <button
                      type="button"
                      className="tr-chev"
                      aria-label={isCol ? `Expandir ${childCount} filhos` : 'Colapsar filhos'}
                      aria-expanded={!isCol}
                      onClick={(e) => toggleCollapse(span.id, e)}
                    >
                      {isCol ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    </button>
                  ) : <span className="tr-chev-spacer" aria-hidden />}
                  <span className="tr-wf-ic" style={{ color: nodeColor }}><KindIcon kind={span.kind} status={span.status} size={13} /></span>
                  <WfName span={span} title={title} botMap={botMap} />
                  {isCol && <span className="tr-col-cnt">+{childCount}</span>}
                  <span className={'tr-wf-mdur mono' + (bottleneck ? ' slow' : '') + (isErr ? ' err' : '')}>{durLabel}</span>
                </div>
                <div className="tr-wf-mtrack" aria-hidden="true">
                  <span
                    className={'tr-wf-mbar' + (isRun ? ' live' : '') + (bottleneck ? ' slow' : '')}
                    style={{ left: `${leftPct}%`, width: `max(4px, ${widthPct}%)` }}
                  />
                </div>
              </div>
            );
          }

          return (
            <div
              key={span.id}
              role="button"
              tabIndex={0}
              aria-label={aria}
              aria-pressed={isSel}
              className={'tr-wf-row' + (isSel ? ' sel' : '') + (isErr ? ' err' : '') + (bottleneck ? ' slow' : '')}
              style={{ '--node-c': nodeColor }}
              onClick={() => onSelectSpan(span.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectSpan(span.id); }
              }}
            >
              <div className="tr-wf-tree" style={{ paddingLeft: 10 + depth * 16 }}>
                {depth > 0 && Array.from({ length: depth }, (_, lvl) => (
                  <span key={lvl} className="tr-wf-guide" style={{ left: 16 + lvl * 16 }} aria-hidden />
                ))}
                {hasChildren ? (
                  <button
                    type="button"
                    className="tr-chev"
                    aria-label={isCol ? `Expandir ${childCount} filhos` : 'Colapsar filhos'}
                    aria-expanded={!isCol}
                    onClick={(e) => toggleCollapse(span.id, e)}
                  >
                    {isCol ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                  </button>
                ) : <span className="tr-chev-spacer" aria-hidden />}
                <span className="tr-wf-ic" style={{ color: nodeColor }}><KindIcon kind={span.kind} status={span.status} size={13} /></span>
                <WfName span={span} title={title} botMap={botMap} />
                {isCol && <span className="tr-col-cnt">+{childCount}</span>}
              </div>

              <div className="tr-wf-lane">
                <span className="tr-wf-gridline" style={{ left: '25%' }} aria-hidden />
                <span className="tr-wf-gridline" style={{ left: '50%' }} aria-hidden />
                <span className="tr-wf-gridline" style={{ left: '75%' }} aria-hidden />
                <div
                  className={'tr-wf-bar' + (isRun ? ' live' : '') + (bottleneck ? ' slow' : '')}
                  style={{ left: `${leftPct}%`, width: `max(4px, ${widthPct}%)` }}
                />
                <span
                  className={'tr-wf-dur mono' + (bottleneck ? ' slow' : '') + (isErr ? ' err' : '') + (labelOnLeft ? ' left' : '')}
                  style={labelOnLeft ? { right: `calc(${100 - leftPct}% + 6px)` } : { left: `calc(${leftPct}% + max(4px, ${widthPct}%) + 6px)` }}
                >
                  {durLabel}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Conversation-Level Aggregated Waterfall (Collapsible per Run) ----------
function ConversationWaterfall({ aggregate, botMap, selectedSpanKey, onSelectSpanKey, onFocusRun, loadingDetails, now, mobile }) {
  const [collapsedRuns, setCollapsedRuns] = useState(() => new Set());
  const [collapsedSpans, setCollapsedSpans] = useState(() => new Set());

  const runs = aggregate?.runs || [];
  const totalMs = Math.max(1, aggregate?.totalMs || 1);
  const allCollapsed = runs.length > 0 && runs.every((r) => collapsedRuns.has(r.trace.id));

  const toggleRun = (traceId, e) => {
    e?.stopPropagation?.();
    setCollapsedRuns((prev) => {
      const next = new Set(prev);
      if (next.has(traceId)) next.delete(traceId); else next.add(traceId);
      return next;
    });
  };

  const toggleAllRuns = () => {
    if (allCollapsed) setCollapsedRuns(new Set());
    else setCollapsedRuns(new Set(runs.map((r) => r.trace.id)));
  };

  const toggleSpan = (spanKey, e) => {
    e.stopPropagation();
    setCollapsedSpans((prev) => {
      const next = new Set(prev);
      if (next.has(spanKey)) next.delete(spanKey); else next.add(spanKey);
      return next;
    });
  };

  if (!runs.length) {
    return (
      <div className="tr-empty-canvas">
        <SlidersHorizontal size={26} className="muted" />
        <p className="muted small">Nenhum processamento registrado nesta conversa ainda.</p>
      </div>
    );
  }

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className={'tr-wf tr-conv-wf' + (mobile ? ' mobile' : '')}>
      {!mobile ? (
        <div className="tr-wf-head">
          <div className="tr-wf-head-l tr-conv-head-l">
            <span>Processamentos ({runs.length})</span>
            <button type="button" className="ghost bare small tr-conv-toggle-all" onClick={toggleAllRuns}>
              {allCollapsed ? 'Expandir todos' : 'Recolher todos'}
            </button>
          </div>
          <div className="tr-wf-ruler" aria-hidden="true">
            {ticks.map((pct) => (
              <span key={pct} style={{ left: `${pct * 100}%` }} className={pct === 1 ? 'end' : pct === 0 ? 'start' : ''}>
                {formatDur(totalMs * pct)}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="tr-conv-mhead">
          <span className="muted small">{runs.length} {runs.length === 1 ? 'processamento' : 'processamentos'} · {formatDur(totalMs)}</span>
          <button type="button" className="ghost small tr-mini-btn" onClick={toggleAllRuns}>
            {allCollapsed ? 'Expandir todos' : 'Recolher todos'}
          </button>
        </div>
      )}

      <div className="tr-wf-body" role="list" aria-label="Linha do tempo agregada da conversa">
        {runs.map((run) => {
          const tr = run.trace;
          const isRunCol = collapsedRuns.has(tr.id);
          const runLeftPct = Math.max(0, Math.min(99, (run.offsetMs / totalMs) * 100));
          const runWidthPct = Math.max(0.8, Math.min(100 - runLeftPct, (run.durMs / totalMs) * 100));
          const runIsErr = tr.status === 'error';
          const runIsLive = tr.status === 'running';
          const runCost = formatCost(run.cost);
          const runTitle = traceTitle(tr);
          const primaryBotColor = spanNodeColor({ kind: 'run', bot: tr.bot, status: tr.status }, botMap);
          const localCollapsed = new Set();
          const prefix = `${tr.id}::`;
          for (const k of collapsedSpans) {
            if (k.startsWith(prefix)) localCollapsed.add(k.slice(prefix.length));
          }
          const { rows } = !isRunCol && run.spans.length ? buildSpanTree(run.spans, localCollapsed) : { rows: [] };
          const traceStart = run.detail?.startedAt || tr.startedAt || (run.spans[0]?.startedAt || 0);
          const labelOnLeft = runLeftPct + runWidthPct > 78;

          return (
            <div key={tr.id} className={'tr-conv-group' + (runIsErr ? ' err' : '')}>
              {mobile ? (
                <div
                  className={'tr-conv-mgroup-h' + (runIsErr ? ' err' : '')}
                  style={{ '--node-c': primaryBotColor }}
                  onClick={() => toggleRun(tr.id)}
                >
                  <div className="tr-conv-mgroup-top">
                    <button
                      type="button"
                      className="tr-chev"
                      aria-label={isRunCol ? 'Expandir processamento' : 'Recolher processamento'}
                      aria-expanded={!isRunCol}
                      onClick={(e) => toggleRun(tr.id, e)}
                    >
                      {isRunCol ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                    </button>
                    <span className={'tr-dot ' + (tr.status || 'done')} aria-hidden />
                    <span className="tr-conv-idx mono">#{run.index}</span>
                    <b className="ellipsis grow">{runTitle}</b>
                    <button
                      type="button"
                      className="ghost bare tr-conv-focus-btn"
                      aria-label={`Abrir processamento #${run.index}`}
                      title="Abrir só este processamento"
                      onClick={(e) => { e.stopPropagation(); onFocusRun(tr.id); }}
                    >
                      <ArrowUpRight size={15} />
                    </button>
                  </div>
                  <div className="tr-conv-mgroup-meta meta-line muted small tr-num">
                    <span>{formatClockTime(tr.startedAt)}</span>
                    <span>{formatDur(run.durMs)}</span>
                    <span>{run.turns} {run.turns === 1 ? 'passo' : 'passos'}</span>
                    <span>{run.spanCount} spans</span>
                    {runCost && <span>{runCost}</span>}
                    <span className="tr-conv-bots-inline">
                      {run.bots.slice(0, 3).map((bid) => {
                        const b = botMap.get(bid) || { id: bid, name: bid };
                        return <BotAvatar key={bid} bot={b} size={15} />;
                      })}
                    </span>
                  </div>
                  <div className="tr-wf-mtrack" aria-hidden="true">
                    <span
                      className={'tr-wf-mbar tr-conv-gbar' + (runIsLive ? ' live' : '')}
                      style={{ left: `${runLeftPct}%`, width: `max(6px, ${runWidthPct}%)` }}
                    />
                  </div>
                </div>
              ) : (
                <div
                  className={'tr-wf-row tr-conv-group-row' + (runIsErr ? ' err' : '')}
                  style={{ '--node-c': primaryBotColor }}
                  role="button"
                  tabIndex={0}
                  aria-expanded={!isRunCol}
                  onClick={() => toggleRun(tr.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleRun(tr.id); }
                  }}
                >
                  <div className="tr-wf-tree tr-conv-group-tree">
                    <button
                      type="button"
                      className="tr-chev"
                      aria-label={isRunCol ? 'Expandir processamento' : 'Recolher processamento'}
                      aria-expanded={!isRunCol}
                      onClick={(e) => toggleRun(tr.id, e)}
                    >
                      {isRunCol ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    </button>
                    <span className={'tr-dot ' + (tr.status || 'done')} aria-hidden />
                    <span className="tr-conv-idx mono">#{run.index}</span>
                    <div className="tr-conv-group-info">
                      <span className="tr-conv-group-title ellipsis" title={runTitle}>{runTitle}</span>
                      <span className="tr-conv-group-sub muted mono">
                        {formatClockTime(tr.startedAt)} · {run.turns}p · {run.spanCount} spans{runCost ? ' · ' + runCost : ''}
                      </span>
                    </div>
                    <span className="tr-conv-bots-inline">
                      {run.bots.slice(0, 2).map((bid) => {
                        const b = botMap.get(bid) || { id: bid, name: bid };
                        return <BotAvatar key={bid} bot={b} size={16} />;
                      })}
                    </span>
                    <button
                      type="button"
                      className="ghost bare tr-conv-focus-btn"
                      aria-label={`Abrir processamento #${run.index}`}
                      title="Abrir só este processamento"
                      onClick={(e) => { e.stopPropagation(); onFocusRun(tr.id); }}
                    >
                      <ArrowUpRight size={14} />
                    </button>
                  </div>
                  <div className="tr-wf-lane">
                    <span className="tr-wf-gridline" style={{ left: '25%' }} aria-hidden />
                    <span className="tr-wf-gridline" style={{ left: '50%' }} aria-hidden />
                    <span className="tr-wf-gridline" style={{ left: '75%' }} aria-hidden />
                    <div
                      className={'tr-wf-bar tr-conv-gbar' + (runIsLive ? ' live' : '')}
                      style={{ left: `${runLeftPct}%`, width: `max(6px, ${runWidthPct}%)` }}
                    />
                    <span
                      className={'tr-wf-dur mono' + (runIsErr ? ' err' : '') + (labelOnLeft ? ' left' : '')}
                      style={labelOnLeft ? { right: `calc(${100 - runLeftPct}% + 6px)` } : { left: `calc(${runLeftPct}% + max(6px, ${runWidthPct}%) + 6px)` }}
                    >
                      {formatDur(run.durMs)}
                    </span>
                  </div>
                </div>
              )}

              {!isRunCol && !run.spans.length && (
                <div className="tr-conv-loading muted small">
                  {loadingDetails ? 'Carregando spans deste processamento…' : 'Sem spans detalhados para este processamento.'}
                </div>
              )}

              {!isRunCol && rows.map(({ span, depth, isRoot, hasChildren, childCount, collapsed: isCol }) => {
                const spanKey = `${tr.id}::${span.id}`;
                const durMs = spanDuration(span, now);
                const relStart = Math.max(0, Math.min(run.durMs, (span.startedAt || traceStart) - traceStart));
                const absStart = run.offsetMs + relStart;
                const leftPct = Math.max(0, Math.min(99, (absStart / totalMs) * 100));
                const widthPct = Math.max(0.5, Math.min(100 - leftPct, (durMs / totalMs) * 100));
                const bottleneck = isBottleneck(span, run.durMs, isRoot, now);
                const isErr = span.status === 'error';
                const isRun = span.status === 'running';
                const isSel = selectedSpanKey === spanKey;
                const nodeColor = spanNodeColor(span, botMap);
                const title = spanDisplayName(span, botMap);
                const durLabel = formatDur(durMs);
                const spLabelOnLeft = leftPct + widthPct > 80;

                if (mobile) {
                  const visDepth = Math.min(depth + 1, 4);
                  return (
                    <div
                      key={spanKey}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSel}
                      className={'tr-wf-mrow tr-conv-child' + (isSel ? ' sel' : '') + (isErr ? ' err' : '') + (bottleneck ? ' slow' : '')}
                      style={{ '--node-c': nodeColor, '--depth': visDepth }}
                      onClick={() => onSelectSpanKey(spanKey)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectSpanKey(spanKey); }
                      }}
                    >
                      <div className="tr-wf-mtop" style={{ paddingLeft: visDepth * 12 }}>
                        {hasChildren ? (
                          <button
                            type="button"
                            className="tr-chev"
                            aria-label={isCol ? `Expandir ${childCount} filhos` : 'Colapsar filhos'}
                            aria-expanded={!isCol}
                            onClick={(e) => toggleSpan(spanKey, e)}
                          >
                            {isCol ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                          </button>
                        ) : <span className="tr-chev-spacer" aria-hidden />}
                        <span className="tr-wf-ic" style={{ color: nodeColor }}><KindIcon kind={span.kind} status={span.status} size={13} /></span>
                        <WfName span={span} title={title} botMap={botMap} />
                        {isCol && <span className="tr-col-cnt">+{childCount}</span>}
                        <span className={'tr-wf-mdur mono' + (bottleneck ? ' slow' : '') + (isErr ? ' err' : '')}>{durLabel}</span>
                      </div>
                      <div className="tr-wf-mtrack" aria-hidden="true">
                        <span
                          className={'tr-wf-mbar' + (isRun ? ' live' : '') + (bottleneck ? ' slow' : '')}
                          style={{ left: `${leftPct}%`, width: `max(4px, ${widthPct}%)` }}
                        />
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={spanKey}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSel}
                    className={'tr-wf-row tr-conv-child' + (isSel ? ' sel' : '') + (isErr ? ' err' : '') + (bottleneck ? ' slow' : '')}
                    style={{ '--node-c': nodeColor }}
                    onClick={() => onSelectSpanKey(spanKey)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectSpanKey(spanKey); }
                    }}
                  >
                    <div className="tr-wf-tree" style={{ paddingLeft: 22 + depth * 14 }}>
                      {Array.from({ length: depth + 1 }, (_, lvl) => (
                        <span key={lvl} className="tr-wf-guide" style={{ left: 16 + lvl * 14 }} aria-hidden />
                      ))}
                      {hasChildren ? (
                        <button
                          type="button"
                          className="tr-chev"
                          aria-label={isCol ? `Expandir ${childCount} filhos` : 'Colapsar filhos'}
                          aria-expanded={!isCol}
                          onClick={(e) => toggleSpan(spanKey, e)}
                        >
                          {isCol ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                        </button>
                      ) : <span className="tr-chev-spacer" aria-hidden />}
                      <span className="tr-wf-ic" style={{ color: nodeColor }}><KindIcon kind={span.kind} status={span.status} size={13} /></span>
                      <WfName span={span} title={title} botMap={botMap} />
                      {isCol && <span className="tr-col-cnt">+{childCount}</span>}
                    </div>
                    <div className="tr-wf-lane">
                      <span className="tr-wf-gridline" style={{ left: '25%' }} aria-hidden />
                      <span className="tr-wf-gridline" style={{ left: '50%' }} aria-hidden />
                      <span className="tr-wf-gridline" style={{ left: '75%' }} aria-hidden />
                      <div
                        className={'tr-wf-bar' + (isRun ? ' live' : '') + (bottleneck ? ' slow' : '')}
                        style={{ left: `${leftPct}%`, width: `max(4px, ${widthPct}%)` }}
                      />
                      <span
                        className={'tr-wf-dur mono' + (bottleneck ? ' slow' : '') + (isErr ? ' err' : '') + (spLabelOnLeft ? ' left' : '')}
                        style={spLabelOnLeft ? { right: `calc(${100 - leftPct}% + 6px)` } : { left: `calc(${leftPct}% + max(4px, ${widthPct}%) + 6px)` }}
                      >
                        {durLabel}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Collapsible Payload Section ----------
function PayloadSection({ title, text, defaultOpen = true }) {
  const toast = useToast();
  const [open, setOpen] = useState(defaultOpen);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const str = typeof text === 'string' ? text : (text != null ? JSON.stringify(text, null, 2) : '');
  const isLong = str.length > 280 || str.split('\n').length > 8;

  if (!str) return null;

  const copy = (e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(str).then(() => {
      setCopied(true);
      toast(`${title} copiado`);
      setTimeout(() => setCopied(false), 1600);
    }).catch(() => toast('Não foi possível copiar', 'err'));
  };

  return (
    <div className="tr-sec">
      <div className="tr-sec-h">
        <button type="button" className="tr-sec-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>{title}</span>
        </button>
        <div className="row" style={{ gap: 4 }}>
          {open && isLong && (
            <button type="button" className="ghost small tr-mini-btn" onClick={() => setExpanded((v) => !v)}>
              {expanded ? 'Recolher' : 'Expandir tudo'}
            </button>
          )}
          <button type="button" className="ghost small tr-mini-btn" onClick={copy} aria-label={`Copiar ${title}`}>
            {copied ? <Check size={12} /> : <Copy size={12} />}
            <span>Copiar</span>
          </button>
        </div>
      </div>
      {open && (
        <pre className={'mono tr-code' + (expanded ? ' expanded' : '')}>{str}</pre>
      )}
    </div>
  );
}

// ---------- Span Detail Content (Shared by Desktop Drawer & Mobile Sheet) ----------
function SpanDetailContent({ span, detail, temporalSpans, botMap, onSelectSpan, onClose, onFocusRun, now, inSheet }) {
  const toast = useToast();
  const idx = temporalSpans.findIndex((s) => s.id === span.id);
  const prevSpan = idx > 0 ? temporalSpans[idx - 1] : null;
  const nextSpan = idx >= 0 && idx < temporalSpans.length - 1 ? temporalSpans[idx + 1] : null;

  const meta = spanKindMeta(span.kind);
  const isRoot = !span.parentSpanId;
  const totalMs = traceDuration(detail, detail?.spans, now);
  const durMs = spanDuration(span, now);
  const bottleneck = isBottleneck(span, totalMs, isRoot, now);
  const botObj = (span.bot && botMap.get(span.bot)) || { id: span.bot, name: span.botName || span.bot || 'Agente' };
  const title = spanDisplayName(span, botMap);
  const costStr = formatCost(span.cost);
  const tokStr = formatTokens(span.usage);
  const spanFiles = Array.isArray(span.files) ? span.files : [];
  const traceFileStats = Array.isArray(detail?.fileStats) ? detail.fileStats : [];

  const copyPath = (p) => {
    navigator.clipboard?.writeText(p).then(() => toast('Caminho copiado')).catch(() => {});
  };

  return (
    <div className={'tr-detail-inner' + (inSheet ? ' in-sheet' : '')}>
      <header className="tr-drawer-h">
        <div className="tr-drawer-title">
          <div className="row wrap" style={{ gap: 6 }}>
            <Badge kind="muted">{isRoot && span.kind === 'run' ? 'Raiz' : meta.label}</Badge>
            <Badge kind={statusBadgeKind(span.status)}>{STATUS_LABEL[span.status] || span.status}</Badge>
            {bottleneck && <Badge kind="warn">Gargalo</Badge>}
          </div>
          <h4 className={span.kind === 'tool' ? 'mono' : ''} title={title}>{title}</h4>
        </div>
        <div className="row" style={{ gap: 4, flexShrink: 0 }}>
          <IconButton
            icon={ChevronLeft}
            size={15}
            className="ghost small"
            label="Span anterior"
            disabled={!prevSpan}
            onClick={() => prevSpan && onSelectSpan(prevSpan.id)}
          />
          <IconButton
            icon={ChevronRight}
            size={15}
            className="ghost small"
            label="Próximo span"
            disabled={!nextSpan}
            onClick={() => nextSpan && onSelectSpan(nextSpan.id)}
          />
          {!inSheet && (
            <IconButton icon={X} size={15} className="ghost small" label="Fechar detalhes" onClick={onClose} />
          )}
        </div>
      </header>

      <div className="tr-drawer-body">
        {onFocusRun && (
          <Btn icon={ArrowUpRight} className="ghost small" onClick={onFocusRun}>
            Abrir só este processamento
          </Btn>
        )}
        {(span.error || span.status === 'error') && (
          <div className="tr-err-box" role="alert">
            <div className="row" style={{ gap: 6 }}>
              <AlertTriangle size={15} />
              <b>Erro no span</b>
            </div>
            <pre className="mono tr-err-pre">{span.error || 'Execução terminou com erro.'}</pre>
          </div>
        )}

        <div className="tr-meta-grid">
          <div className="tr-meta-cell">
            <small className="muted">Bot</small>
            <div className="row" style={{ gap: 6, minWidth: 0 }}>
              <BotAvatar bot={botObj} size={20} />
              <span className="ellipsis">{span.botName || botObj.name || '—'}</span>
            </div>
          </div>

          <div className="tr-meta-cell">
            <small className="muted">Provedor / Modelo</small>
            <div className="row" style={{ gap: 6, minWidth: 0 }}>
              {span.provider && <ProvIcon id={span.provider} size={14} />}
              <span className="mono ellipsis" title={`${span.provider || ''} ${span.model || ''}`.trim()}>
                {span.model || (span.provider ? provName(span.provider) : '—')}
              </span>
            </div>
          </div>

          <div className="tr-meta-cell">
            <small className="muted">Tempo &amp; Duração</small>
            <div className="tr-num">
              <b>{formatDur(durMs)}</b>
              <div className="muted small mono">
                {formatClockTime(span.startedAt)} → {span.endedAt ? formatClockTime(span.endedAt) : 'agora'}
              </div>
            </div>
          </div>

          <div className="tr-meta-cell">
            <small className="muted">Custo &amp; Tokens</small>
            <div className="tr-num">
              <b>{costStr || '—'}</b>
              {tokStr && <div className="muted small mono">{tokStr}</div>}
            </div>
          </div>
        </div>

        {spanFiles.length > 0 && (
          <div className="tr-sec">
            <div className="tr-sec-h static">
              <span className="with-ic"><FileCode2 size={13} /> Arquivos deste span ({spanFiles.length})</span>
              {span.meta?.fileOp && <Badge kind={span.meta.fileOp === 'write' ? 'warn' : 'muted'}>{span.meta.fileOp}</Badge>}
            </div>
            <div className="tr-file-chips">
              {spanFiles.map((p) => {
                const { base, dir } = splitFilePath(p);
                return (
                  <button key={p} type="button" className="chip mono tr-file-chip" title={p} onClick={() => copyPath(p)}>
                    <b>{base}</b>
                    {dir && <span className="muted">{dir}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <PayloadSection
          key={span.id + ':in'}
          title={span.kind === 'tool' ? 'Argumentos / Entrada' : 'Entrada / Prompt'}
          text={span.input}
          defaultOpen
        />

        <PayloadSection
          key={span.id + ':out'}
          title={span.kind === 'tool' ? 'Resultado da Tool' : 'Saída / Resposta'}
          text={span.output}
          defaultOpen={span.kind === 'tool' || !span.input}
        />

        {traceFileStats.length > 0 && (
          <div className="tr-sec">
            <div className="tr-sec-h static">
              <span className="with-ic"><FileCode2 size={13} /> Arquivos tocados no trace ({traceFileStats.length})</span>
            </div>
            <div className="tr-file-chips">
              {traceFileStats.slice(0, 16).map((st) => {
                const { base, dir } = splitFilePath(st.path);
                return (
                  <button key={st.path} type="button" className="chip mono tr-file-chip" title={st.path} onClick={() => copyPath(st.path)}>
                    <b>{base}</b>
                    <span className="tr-fstat">
                      {st.reads > 0 ? `${st.reads}R` : ''}
                      {st.reads > 0 && st.writes > 0 ? '·' : ''}
                      {st.writes > 0 ? `${st.writes}W` : ''}
                    </span>
                    {dir && <span className="muted">{dir}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Tool Group Detail Content (Desktop Drawer & Mobile Sheet) ----------
function ToolGroupDetailContent({ group, onExpandGroup, onSelectSpan, onClose, now, inSheet }) {
  const durMs = spanDuration(group, now);
  const tools = Array.isArray(group?.groupedSpans) ? group.groupedSpans : [];

  return (
    <div className={'tr-detail-inner' + (inSheet ? ' in-sheet' : '')}>
      <header className="tr-drawer-h">
        <div className="tr-drawer-title">
          <div className="row wrap" style={{ gap: 6 }}>
            <Badge kind="muted">Grupo de tools</Badge>
            <Badge kind={statusBadgeKind(group.status)}>{STATUS_LABEL[group.status] || group.status}</Badge>
          </div>
          <h4>{group.toolCount} tools agrupadas</h4>
        </div>
        {!inSheet && (
          <div className="row" style={{ gap: 4, flexShrink: 0 }}>
            <IconButton icon={X} size={15} className="ghost small" label="Fechar detalhes" onClick={onClose} />
          </div>
        )}
      </header>

      <div className="tr-drawer-body">
        <div className="tr-meta-grid">
          <div className="tr-meta-cell">
            <small className="muted">Duração total</small>
            <div className="tr-num">
              <b>{formatDur(durMs)}</b>
              <div className="muted small mono">
                {formatClockTime(group.startedAt)} → {group.endedAt ? formatClockTime(group.endedAt) : 'agora'}
              </div>
            </div>
          </div>

          <div className="tr-meta-cell">
            <small className="muted">Resumo</small>
            <div className="mono small" style={{ overflowWrap: 'anywhere' }}>
              {group.summary || `${group.toolCount} tools`}
            </div>
          </div>
        </div>

        <Btn icon={Maximize2} className="ghost small tr-group-expand-btn" onClick={() => onExpandGroup(group.id)}>
          Expandir no grafo
        </Btn>

        <div className="tr-sec">
          <div className="tr-sec-h static">
            <span className="with-ic"><Wrench size={13} /> Tools neste grupo ({tools.length})</span>
          </div>
          <div className="tr-group-list" role="list" aria-label="Lista de tools agrupadas">
            {tools.map((sp) => {
              const isErr = sp.status === 'error';
              const name = sp.name || sp.label || 'tool';
              const dur = formatDur(spanDuration(sp, now));
              return (
                <button
                  key={sp.id}
                  type="button"
                  className={'tr-group-item' + (isErr ? ' err' : '')}
                  onClick={() => onSelectSpan(sp.id)}
                >
                  <span className={'tr-dot ' + (sp.status || 'done')} aria-label={STATUS_LABEL[sp.status] || sp.status} />
                  <span className="tr-group-ic" aria-hidden="true">
                    {isErr ? <AlertTriangle size={13} /> : <Wrench size={13} />}
                  </span>
                  <span className="tr-group-name mono ellipsis" title={name}>{name}</span>
                  <span className={'tr-group-dur mono' + (isErr ? ' err' : ' muted')}>{dur}</span>
                  <ChevronRight size={14} className="muted tr-group-chev" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Main TraceFlow Workspace ----------
export default function TraceFlow({
  bots = [],
  chatId = '',
  scope = 'run',
  initialTraceId = '',
  focusBotId = '',
  onSelectTraceHash,
  onRouteChange,
  onRunningCountChange,
  topLeftSlot,
}) {
  const mobile = useIsMobile();
  const screen = useScreen();
  const toast = useToast();
  const confirm = useConfirm();

  const isChatMode = Boolean(chatId);
  const effectiveScope = isChatMode ? (scope === 'run' ? 'run' : 'chat') : 'run';

  const [traces, setTraces] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [sseState, setSseState] = useState('connecting'); // connecting | live | reconnecting | offline
  const [filter, setFilter] = useState('all'); // all | running | error
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia('(max-width: 820px)').matches ? 'waterfall' : 'graph'
  ));
  const [selectedId, setSelectedId] = useState(initialTraceId || '');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailsById, setDetailsById] = useState({});
  const [convDetailsLoading, setConvDetailsLoading] = useState(false);
  const [selectedSpanId, setSelectedSpanId] = useState(null);
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem('acp_trace_graph_compact') === '1'; } catch { return false; }
  });
  const [expandedGroups, setExpandedGroups] = useState(() => new Set());
  const [clearing, setClearing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [chatTitleHint, setChatTitleHint] = useState('');

  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const chatIdRef = useRef(chatId);
  chatIdRef.current = chatId;
  const traceIdsRef = useRef(new Set());
  traceIdsRef.current = new Set(traces.map((t) => t.id));
  const detailsByIdRef = useRef(detailsById);
  detailsByIdRef.current = detailsById;
  const focusAppliedRef = useRef('');

  const botMap = useMemo(() => new Map((Array.isArray(bots) ? bots : []).map((b) => [b.id, b])), [bots]);

  const runningCount = useMemo(() => traces.filter((t) => t.status === 'running').length, [traces]);
  const errorCount = useMemo(() => traces.filter((t) => t.status === 'error').length, [traces]);
  const finishedCount = useMemo(() => traces.filter((t) => t.status !== 'running').length, [traces]);

  useEffect(() => {
    onRunningCountChange?.(runningCount);
  }, [runningCount, onRunningCountChange]);

  // Sync deep-link initialTraceId when hash changes externally
  useEffect(() => {
    if (initialTraceId && initialTraceId !== selectedIdRef.current) {
      setSelectedId(initialTraceId);
      setSelectedSpanId(null);
    } else if (!initialTraceId && isChatMode && effectiveScope === 'chat') {
      setSelectedSpanId(null);
    }
  }, [initialTraceId, isChatMode, effectiveScope]);

  // Clear span selection when switching scope
  useEffect(() => {
    setSelectedSpanId(null);
  }, [effectiveScope, chatId]);

  // Clear manually expanded tool groups when switching trace or scope
  useEffect(() => {
    setExpandedGroups(new Set());
  }, [selectedId, effectiveScope, chatId]);

  // Clear group selection when switching away from graph view
  useEffect(() => {
    if (viewMode !== 'graph') {
      setSelectedSpanId((cur) => (cur && String(cur).startsWith(TOOL_GROUP_PREFIX) ? null : cur));
    }
  }, [viewMode]);

  const toggleCompact = useCallback(() => {
    setCompact((prev) => {
      const next = !prev;
      try { localStorage.setItem('acp_trace_graph_compact', next ? '1' : '0'); } catch {}
      return next;
    });
    setExpandedGroups(new Set());
    setSelectedSpanId((cur) => (cur && String(cur).startsWith(TOOL_GROUP_PREFIX) ? null : cur));
  }, []);

  const expandGroup = useCallback((groupId) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      next.add(groupId);
      return next;
    });
    setSelectedSpanId(null);
  }, []);

  const expandedKey = useMemo(() => [...expandedGroups].sort().join(','), [expandedGroups]);

  // Resolve chat title fallback when viewing a conversation with 0 traces or missing chatTitle
  useEffect(() => {
    if (!chatId) { setChatTitleHint(''); return; }
    let cancelled = false;
    bridge.chats()
      .then((list) => {
        if (cancelled) return;
        const found = (Array.isArray(list) ? list : []).find((c) => c.id === chatId);
        if (found?.title) setChatTitleHint(found.title);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [chatId]);

  // Auto-focus a bot's trace when jumped from Visão Geral
  useEffect(() => {
    if (isChatMode || !focusBotId || focusAppliedRef.current === focusBotId || !traces.length) return;
    const match = traces.find((t) => t.status === 'running' && (t.bot === focusBotId || t.bots?.includes(focusBotId)))
      || traces.find((t) => t.bot === focusBotId || t.bots?.includes(focusBotId));
    if (match) {
      focusAppliedRef.current = focusBotId;
      setSelectedId(match.id);
      setSelectedSpanId(null);
      onSelectTraceHash?.(match.id);
    }
  }, [isChatMode, focusBotId, traces, onSelectTraceHash]);

  // HTTP fetch list (initial + manual refresh + chatId change)
  const fetchList = useCallback(async (quiet = false, targetChatId = chatIdRef.current) => {
    if (!quiet) setLoading(true);
    try {
      const res = await bridge.traces(targetChatId ? { chatId: targetChatId, limit: 100 } : { limit: 100 });
      if (chatIdRef.current !== targetChatId) return;
      const list = Array.isArray(res?.traces) ? res.traces : (Array.isArray(res) ? res : []);
      setTraces((cur) => (quiet ? mergeTraceList(cur, list) : mergeTraceList([], list)));
      setLoadError('');
    } catch (e) {
      if (chatIdRef.current !== targetChatId) return;
      setLoadError(e.message || 'Falha ao carregar traces');
    } finally {
      if (chatIdRef.current === targetChatId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setTraces([]);
    setDetail(null);
    setDetailsById({});
    setSelectedSpanId(null);
    setSelectedId(initialTraceId || '');
    setFilter('all');
    setQuery('');
    fetchList(false, chatId);
  }, [chatId]); // eslint-disable-line react-hooks/exhaustive-deps

  // SSE subscription with auto-reconnect and state preservation on disconnect
  useEffect(() => {
    let closed = false;
    let es = null;
    let retryTimer = null;
    let attempts = 0;

    const matchesScopeChat = (tr) => !chatIdRef.current || tr?.chatId === chatIdRef.current;

    const connect = () => {
      if (closed) return;
      if (es) { try { es.close(); } catch {} }
      es = new EventSource(bridge.tracesEventsUrl());

      es.onopen = () => {
        if (closed) return;
        attempts = 0;
        setSseState('live');
        setLoadError('');
      };

      es.onmessage = (msg) => {
        if (closed || !msg?.data) return;
        let ev;
        try { ev = JSON.parse(msg.data); } catch { return; }
        if (!ev || !ev.type) return;

        if (ev.type === 'hello') {
          attempts = 0;
          setSseState('live');
          setLoading(false);
          setLoadError('');
          if (Array.isArray(ev.traces)) {
            const incoming = chatIdRef.current
              ? ev.traces.filter((t) => t.chatId === chatIdRef.current)
              : ev.traces;
            if (incoming.length || !chatIdRef.current) {
              setTraces((cur) => mergeTraceList(cur, incoming));
            }
          }
          return;
        }

        if (ev.type === 'trace_start' && ev.trace) {
          if (!matchesScopeChat(ev.trace)) return;
          setTraces((cur) => upsertTraceSummary(cur, ev.trace));
          return;
        }

        if (ev.type === 'trace_end' && ev.trace) {
          if (!matchesScopeChat(ev.trace)) return;
          setTraces((cur) => upsertTraceSummary(cur, ev.trace));
          if (ev.trace.id === selectedIdRef.current) {
            setDetail((d) => applySpanEventToDetail(d, ev));
          }
          setDetailsById((prev) => (prev[ev.trace.id] ? { ...prev, [ev.trace.id]: applySpanEventToDetail(prev[ev.trace.id], ev) } : prev));
          return;
        }

        if (ev.type === 'span_start' && ev.traceId && ev.span) {
          if (chatIdRef.current && !traceIdsRef.current.has(ev.traceId)) return;
          setTraces((cur) => cur.map((t) => {
            if (t.id !== ev.traceId) return t;
            const nextBots = ev.span.bot && !(t.bots || []).includes(ev.span.bot)
              ? [...(t.bots || []), ev.span.bot] : t.bots;
            return {
              ...t,
              spanCount: (t.spanCount || 0) + 1,
              toolCount: ev.span.kind === 'tool' ? (t.toolCount || 0) + 1 : (t.toolCount || 0),
              delegationCount: ev.span.kind === 'delegation' ? (t.delegationCount || 0) + 1 : (t.delegationCount || 0),
              bots: nextBots,
            };
          }));
          if (ev.traceId === selectedIdRef.current) {
            setDetail((d) => applySpanEventToDetail(d, ev));
          }
          setDetailsById((prev) => (prev[ev.traceId] ? { ...prev, [ev.traceId]: applySpanEventToDetail(prev[ev.traceId], ev) } : prev));
          return;
        }

        if (ev.type === 'span_update' && ev.traceId) {
          if (chatIdRef.current && !traceIdsRef.current.has(ev.traceId)) return;
          if (ev.traceId === selectedIdRef.current) {
            setDetail((d) => applySpanEventToDetail(d, ev));
          }
          setDetailsById((prev) => (prev[ev.traceId] ? { ...prev, [ev.traceId]: applySpanEventToDetail(prev[ev.traceId], ev) } : prev));
          return;
        }

        if (ev.type === 'span_end' && ev.traceId) {
          if (chatIdRef.current && !traceIdsRef.current.has(ev.traceId)) return;
          if (ev.tracePatch) {
            setTraces((cur) => patchTraceSummary(cur, ev.traceId, ev.tracePatch));
          }
          if (ev.traceId === selectedIdRef.current) {
            setDetail((d) => applySpanEventToDetail(d, ev));
          }
          setDetailsById((prev) => (prev[ev.traceId] ? { ...prev, [ev.traceId]: applySpanEventToDetail(prev[ev.traceId], ev) } : prev));
          return;
        }

        if (ev.type === 'traces_clear') {
          setTraces((cur) => cur.filter((t) => t.status === 'running'));
          setDetailsById((prev) => {
            const next = {};
            for (const [k, v] of Object.entries(prev)) if (v?.status === 'running') next[k] = v;
            return next;
          });
          setDetail((d) => {
            if (d && d.status !== 'running') {
              setSelectedId('');
              setSelectedSpanId(null);
              return null;
            }
            return d;
          });
        }
      };

      es.onerror = () => {
        if (closed) return;
        attempts += 1;
        setSseState(attempts >= 4 ? 'offline' : 'reconnecting');
        if (es.readyState === EventSource.CLOSED) {
          const delay = Math.min(15000, 2500 * Math.pow(1.6, Math.min(attempts, 5)));
          clearTimeout(retryTimer);
          retryTimer = setTimeout(connect, delay);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(retryTimer);
      if (es) { try { es.close(); } catch {} }
    };
  }, []);

  // Fetch full trace detail when selectedId changes (run scope)
  const fetchDetail = useCallback(async (id) => {
    if (!id) { setDetail(null); setDetailError(''); return; }
    const cached = detailsByIdRef.current[id];
    if (cached && cached.status !== 'running') {
      setDetail(cached);
      setDetailError('');
      setDetailLoading(false);
      return;
    }
    setDetailLoading(true);
    setDetailError('');
    try {
      const data = await bridge.trace(id);
      if (selectedIdRef.current === id) {
        setDetail(data);
        setDetailError('');
      }
      setDetailsById((prev) => ({ ...prev, [id]: data }));
    } catch (e) {
      if (selectedIdRef.current === id) {
        setDetailError(e.message || 'Falha ao carregar detalhe do trace');
      }
    } finally {
      if (selectedIdRef.current === id) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (effectiveScope === 'run') {
      fetchDetail(selectedId);
    }
  }, [selectedId, effectiveScope, fetchDetail]);

  // Fetch details of all runs in the conversation when in Conversation scope
  const convTraceKey = useMemo(
    () => (isChatMode && effectiveScope === 'chat' ? traces.slice(0, 30).map((t) => `${t.id}:${t.status}`).join('|') : ''),
    [isChatMode, effectiveScope, traces],
  );
  useEffect(() => {
    if (!isChatMode || effectiveScope !== 'chat' || !traces.length) return undefined;
    const targets = traces.slice(0, 30).filter((t) => {
      const existing = detailsByIdRef.current[t.id];
      return !existing || existing.status === 'running' || (t.status !== 'running' && existing.status !== t.status);
    });
    if (!targets.length) return undefined;
    let cancelled = false;
    setConvDetailsLoading(true);
    (async () => {
      const batchSize = 6;
      for (let i = 0; i < targets.length; i += batchSize) {
        if (cancelled) return;
        const batch = targets.slice(i, i + batchSize);
        const results = await Promise.allSettled(batch.map((t) => bridge.trace(t.id)));
        if (cancelled) return;
        const updates = {};
        results.forEach((r, idx) => {
          if (r.status === 'fulfilled' && r.value?.id) updates[batch[idx].id] = r.value;
        });
        if (Object.keys(updates).length) {
          setDetailsById((prev) => ({ ...prev, ...updates }));
        }
      }
      if (!cancelled) setConvDetailsLoading(false);
    })();
    return () => { cancelled = true; };
  }, [isChatMode, effectiveScope, convTraceKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-select first trace when in run scope and nothing is selected
  useEffect(() => {
    if (effectiveScope !== 'run') return;
    if ((!mobile || isChatMode) && !selectedId && traces.length > 0) {
      setSelectedId(traces[0].id);
    }
  }, [mobile, isChatMode, effectiveScope, selectedId, traces]);

  // 1s live timer ONLY while something is running & tab is active
  const anyLive = runningCount > 0 || Boolean(detail?.spans?.some((s) => s.status === 'running'));
  useEffect(() => {
    if (!anyLive || !screen.active) return undefined;
    const id = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [anyLive, screen.active]);

  // Close drawer with Escape on desktop
  useEffect(() => {
    if (!selectedSpanId || mobile) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setSelectedSpanId(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedSpanId, mobile]);

  const updateRoute = useCallback((next) => {
    if (onRouteChange) onRouteChange(next);
    else onSelectTraceHash?.(next.traceId || '');
  }, [onRouteChange, onSelectTraceHash]);

  const selectTrace = (id) => {
    setSelectedId(id);
    setSelectedSpanId(null);
    updateRoute({ chatId, scope: 'run', traceId: id });
  };

  const switchScope = (nextScope) => {
    if (!isChatMode || nextScope === effectiveScope) return;
    setSelectedSpanId(null);
    const nextTraceId = nextScope === 'run' ? (selectedId || traces[0]?.id || '') : selectedId;
    if (nextScope === 'run' && nextTraceId && nextTraceId !== selectedId) {
      setSelectedId(nextTraceId);
    }
    updateRoute({ chatId, scope: nextScope, traceId: nextScope === 'run' ? nextTraceId : '' });
  };

  const focusRunFromAggregate = (traceId) => {
    setSelectedId(traceId);
    setSelectedSpanId(null);
    updateRoute({ chatId, scope: 'run', traceId });
  };

  const clearFinished = async () => {
    if (!(await confirm('Limpar todos os traces finalizados? Execuções ao vivo serão mantidas.', { label: 'Limpar traces' }))) return;
    setClearing(true);
    try {
      await bridge.clearTraces();
      setTraces((cur) => cur.filter((t) => t.status === 'running'));
      setDetailsById({});
      if (detail && detail.status !== 'running') {
        setSelectedId('');
        setDetail(null);
        setSelectedSpanId(null);
        updateRoute({ chatId, scope: effectiveScope, traceId: '' });
      }
      toast('Traces finalizados limpos');
    } catch (e) {
      toast(e.message || 'Erro ao limpar traces', 'err');
    } finally {
      setClearing(false);
    }
  };

  // Filtered traces
  const filteredTraces = useMemo(() => {
    const q = query.trim().toLowerCase();
    return traces.filter((t) => {
      if (filter === 'running' && t.status !== 'running') return false;
      if (filter === 'error' && t.status !== 'error') return false;
      if (!q) return true;
      const hay = [
        t.id,
        t.bot,
        t.botName,
        t.prompt,
        t.chatTitle,
        t.provider,
        t.model,
        t.error,
        t.source,
        ...(t.bots || []),
        ...(t.files || []),
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [traces, filter, query]);

  const chatTitleResolved = useMemo(
    () => traces.find((t) => t.chatTitle)?.chatTitle || chatTitleHint || (chatId ? chatId.replace(/^web:/, '') : ''),
    [traces, chatTitleHint, chatId],
  );

  // Chronological run index lookup for conversation mode
  const runNumberById = useMemo(() => {
    const ordered = [...traces].sort((a, b) => (Number(a.startedAt) || 0) - (Number(b.startedAt) || 0));
    const m = new Map();
    ordered.forEach((t, idx) => m.set(t.id, idx + 1));
    return m;
  }, [traces]);

  const aggregate = useMemo(
    () => (isChatMode && effectiveScope === 'chat'
      ? buildConversationAggregate(traces, detailsById, now, chatTitleResolved)
      : null),
    [isChatMode, effectiveScope, traces, detailsById, now, chatTitleResolved],
  );

  const activeSummary = useMemo(
    () => traces.find((t) => t.id === selectedId) || null,
    [traces, selectedId],
  );
  const activeTrace = detail && detail.id === selectedId ? detail : activeSummary;
  const activeSpans = useMemo(() => (Array.isArray(activeTrace?.spans) ? activeTrace.spans : []), [activeTrace]);
  const activeEdges = useMemo(() => (Array.isArray(activeTrace?.edges) ? activeTrace.edges : []), [activeTrace]);
  const temporalSpans = useMemo(
    () => [...activeSpans].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0)),
    [activeSpans],
  );

  const convGraph = useMemo(() => {
    if (!aggregate) return { spans: [], edges: [] };
    if (!compact) return { spans: aggregate.graphSpans, edges: aggregate.graphEdges };
    return compactGraphSpans(aggregate.graphSpans, aggregate.graphEdges, expandedGroups);
  }, [aggregate, compact, expandedGroups]);

  const runGraph = useMemo(() => {
    if (!compact) return { spans: activeSpans, edges: activeEdges };
    return compactGraphSpans(activeSpans, activeEdges, expandedGroups);
  }, [activeSpans, activeEdges, compact, expandedGroups]);

  const selectedGroup = useMemo(() => {
    if (!selectedSpanId || !String(selectedSpanId).startsWith(TOOL_GROUP_PREFIX)) return null;
    const pool = effectiveScope === 'chat' ? convGraph.spans : runGraph.spans;
    return pool.find((s) => s.id === selectedSpanId && s.isToolGroup) || null;
  }, [selectedSpanId, effectiveScope, convGraph.spans, runGraph.spans]);

  // Selected span works both in Run scope (span.id) and Conversation scope (traceId::span.id)
  const selectedOrigin = useMemo(() => {
    if (!selectedSpanId) return null;
    if (effectiveScope === 'chat' && aggregate) {
      if (selectedSpanId === '__conv_root__') return null;
      const origin = aggregate.spanOriginMap.get(selectedSpanId);
      if (!origin) return null;
      const runSpans = Array.isArray(origin.detail?.spans) ? origin.detail.spans : [origin.span];
      const runTemporal = [...runSpans]
        .sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0))
        .map((s) => ({ ...s, id: `${origin.trace.id}::${s.id}` }));
      return {
        span: { ...origin.span, id: selectedSpanId },
        detail: origin.detail || origin.trace,
        temporalSpans: runTemporal,
        traceId: origin.trace.id,
      };
    }
    const found = activeSpans.find((s) => s.id === selectedSpanId);
    if (!found) return null;
    return { span: found, detail: activeTrace, temporalSpans, traceId: activeTrace?.id || '' };
  }, [selectedSpanId, effectiveScope, aggregate, activeSpans, activeTrace, temporalSpans]);

  const sseLabel = sseState === 'live'
    ? 'Ao vivo'
    : sseState === 'reconnecting'
      ? 'Reconectando…'
      : sseState === 'offline'
        ? 'Offline'
        : 'Conectando…';

  const handleManualRefresh = () => {
    fetchList(false, chatId);
    if (effectiveScope === 'run' && selectedId) {
      setDetailsById((prev) => {
        const next = { ...prev };
        delete next[selectedId];
        return next;
      });
      fetchDetail(selectedId);
    } else if (effectiveScope === 'chat') {
      setDetailsById({});
    }
  };

  // Layout visibility
  const showList = effectiveScope === 'run' && (!mobile || (!selectedId && !isChatMode));
  const showCanvas = effectiveScope === 'chat' || !mobile || Boolean(selectedId) || isChatMode;
  const splitClass = 'tr-split'
    + (effectiveScope === 'chat' ? ' full-canvas' : '')
    + ((selectedOrigin || selectedGroup) && !mobile ? ' has-drawer' : '');

  // Chronological list for mobile run selector in conversation mode
  const orderedRunsForPicker = useMemo(
    () => [...traces].sort((a, b) => (Number(a.startedAt) || 0) - (Number(b.startedAt) || 0)),
    [traces],
  );
  const currentPickerIdx = orderedRunsForPicker.findIndex((t) => t.id === selectedId);

  return (
    <div className="tr-root">
      {/* Top toolbar: sub-tab switcher on left, SSE pill + refresh + clear + graph/waterfall toggle on right */}
      <div className="tr-topbar">
        <div className="tr-topbar-l">{topLeftSlot}</div>
        <div className="tr-topbar-r">
          <span className={'tr-sse ' + sseState} role="status" aria-live="polite">
            <i aria-hidden />
            <span>{sseLabel}</span>
          </span>
          <IconButton icon={RefreshCw} size={15} className="ghost small" label="Atualizar traces" onClick={handleManualRefresh} />
          {!isChatMode && (
            <IconButton
              icon={Trash2}
              size={15}
              className="ghost small"
              label="Limpar traces finalizados"
              disabled={clearing || finishedCount === 0}
              onClick={clearFinished}
            />
          )}
          {showCanvas && (
            <div className="seg" role="tablist" aria-label="Modo de visualização">
              <button type="button" role="tab" aria-selected={viewMode === 'graph'} className={viewMode === 'graph' ? 'on' : ''} onClick={() => setViewMode('graph')}>
                <GitFork size={13} /> Grafo
              </button>
              <button type="button" role="tab" aria-selected={viewMode === 'waterfall'} className={viewMode === 'waterfall' ? 'on' : ''} onClick={() => setViewMode('waterfall')}>
                <SlidersHorizontal size={13} /> Waterfall
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Conversation scope bar (when opened from a chat) */}
      {isChatMode && (
        <div className="card tr-chat-bar">
          <div className="tr-chat-bar-l">
            <Btn icon={ChevronLeft} className="ghost small tr-back-chat-btn" onClick={() => openWebChat(chatId)}>
              Voltar ao chat
            </Btn>
            <div className="tr-chat-bar-title">
              <MessageSquare size={14} className="muted" aria-hidden />
              <b className="ellipsis" title={chatTitleResolved}>{chatTitleResolved}</b>
              <Badge kind="muted">{traces.length} {traces.length === 1 ? 'proc.' : 'procs.'}</Badge>
            </div>
          </div>
          <div className="tr-chat-bar-r">
            <div className="seg tr-scope-seg" role="tablist" aria-label="Escopo do fluxo">
              <button
                type="button"
                role="tab"
                aria-selected={effectiveScope === 'chat'}
                className={effectiveScope === 'chat' ? 'on' : ''}
                onClick={() => switchScope('chat')}
              >
                <Layers size={13} /> Conversa
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveScope === 'run'}
                className={effectiveScope === 'run' ? 'on' : ''}
                onClick={() => switchScope('run')}
              >
                <Zap size={13} /> Processamento
              </button>
            </div>
            <button
              type="button"
              className="ghost small tr-all-traces-btn"
              title="Ver todos os traces globais"
              onClick={() => updateRoute({ chatId: '', scope: 'run', traceId: '' })}
            >
              Todos
            </button>
          </div>
        </div>
      )}

      {sseState === 'reconnecting' && (
        <div className="banner warn tr-banner" role="status" aria-live="polite">
          <span>Conexão ao vivo interrompida — reconectando…</span>
          <button type="button" className="small ghost" onClick={handleManualRefresh}>Atualizar agora</button>
        </div>
      )}

      {(loadError || sseState === 'offline') && (
        <ErrorBox
          error={loadError || 'Conexão ao vivo perdida. Os traces carregados continuam visíveis.'}
          onRetry={handleManualRefresh}
        />
      )}

      <div className={splitClass}>
        {/* Column 1: Trace List (Global mode OR Conversation -> Processamento on desktop) */}
        {showList && (
          <aside className="card tr-list-pane" aria-label={isChatMode ? 'Processamentos da conversa' : 'Lista de traces'}>
            <div className="tr-list-head">
              <div className="search tr-search">
                <Search size={14} aria-hidden />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Bot, prompt, tool, erro…"
                  aria-label="Filtrar traces"
                />
                {query && (
                  <button type="button" className="ghost bare tr-search-x" aria-label="Limpar busca" onClick={() => setQuery('')}>
                    <X size={13} />
                  </button>
                )}
              </div>
              <div className="seg tr-filter-seg" role="tablist" aria-label="Filtrar por status">
                <button type="button" role="tab" aria-selected={filter === 'all'} className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
                  Todos
                </button>
                <button type="button" role="tab" aria-selected={filter === 'running'} className={filter === 'running' ? 'on' : ''} onClick={() => setFilter('running')}>
                  Ao vivo{runningCount > 0 ? ` (${runningCount})` : ''}
                </button>
                <button type="button" role="tab" aria-selected={filter === 'error'} className={filter === 'error' ? 'on' : ''} onClick={() => setFilter('error')}>
                  Erros{errorCount > 0 ? ` (${errorCount})` : ''}
                </button>
              </div>
            </div>

            <div className="tr-list-scroll">
              {loading && !traces.length ? (
                <div className="tr-skel-list" aria-busy="true" aria-label="Carregando traces">
                  {Array.from({ length: 5 }, (_, i) => (
                    <div key={i} className="tr-skel-item">
                      <span className="skel-box" style={{ height: 14, width: '62%' }} />
                      <span className="skel-box" style={{ height: 12, width: '88%' }} />
                      <span className="skel-box" style={{ height: 10, width: '50%' }} />
                    </div>
                  ))}
                </div>
              ) : !traces.length ? (
                <div className="tr-empty-list">
                  <GitFork size={26} className="muted" />
                  <b>{isChatMode ? 'Nenhum processamento nesta conversa' : 'Nenhum fluxo registrado ainda'}</b>
                  <p className="muted small">Execuções de bots, delegações e tools aparecem aqui ao vivo.</p>
                  <button type="button" className="ghost small" onClick={() => (isChatMode ? openWebChat(chatId) : (window.location.hash = '#/chat'))}>
                    {isChatMode ? 'Voltar ao chat' : 'Ir para o Chat'}
                  </button>
                </div>
              ) : !filteredTraces.length ? (
                <div className="tr-empty-list">
                  <b>Nenhum trace encontrado</b>
                  <p className="muted small">Nenhum trace encontrado para esse filtro.</p>
                  <button type="button" className="ghost small" onClick={() => { setFilter('all'); setQuery(''); }}>
                    Limpar filtros
                  </button>
                </div>
              ) : (
                filteredTraces.map((tr) => {
                  const botObj = botMap.get(tr.bot) || { id: tr.bot, name: tr.botName || tr.bot || 'Agente' };
                  const sel = tr.id === selectedId;
                  const durStr = formatDur(traceDuration(tr, null, now));
                  const costStr = formatCost(tr.cost);
                  const title = traceTitle(tr);
                  const isErr = tr.status === 'error';
                  const runIdx = isChatMode ? runNumberById.get(tr.id) : null;
                  const metaParts = [
                    `${tr.spanCount || 1} spans`,
                    `${tr.toolCount || 0} tools`,
                    durStr,
                  ];
                  if (costStr) metaParts.push(costStr);
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      className={'tr-item' + (sel ? ' sel' : '') + (isErr ? ' err' : '')}
                      aria-current={sel ? 'true' : undefined}
                      onClick={() => selectTrace(tr.id)}
                    >
                      <div className="tr-item-top">
                        <span className={'tr-dot ' + (tr.status || 'done')} aria-label={STATUS_LABEL[tr.status] || tr.status} />
                        {runIdx && <span className="tr-conv-idx mono">#{runIdx}</span>}
                        <BotAvatar bot={botObj} size={20} />
                        <b className="ellipsis">{tr.botName || botObj.name}</b>
                        <span className="muted small tr-num tr-rel">{formatRelTime(tr.startedAt, now)}</span>
                      </div>
                      <div className="tr-item-title">{title}</div>
                      <div className="tr-item-meta mono muted">
                        <span className="ellipsis">{metaParts.join(' · ')}</span>
                        {isErr && <AlertTriangle size={12} className="tr-item-err-ic" aria-label="Trace com erro" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Column 2: Main Canvas (Conversation Aggregate OR Single Run Graph/Waterfall) */}
        {showCanvas && (
          <section className="card tr-main-pane" aria-label="Visualização do trace">
            {loading && !traces.length ? (
              <div className="tr-skel-canvas" aria-busy="true">
                {Array.from({ length: 4 }, (_, i) => (
                  <span key={i} className="skel-box" style={{ height: 34, width: `${88 - i * 14}%` }} />
                ))}
              </div>
            ) : effectiveScope === 'chat' && aggregate ? (
              !aggregate.runCount ? (
                <div className="tr-empty-canvas">
                  <GitFork size={30} className="muted" />
                  <b>Nenhum processamento registrado nesta conversa</b>
                  <p className="muted small">
                    Envie uma mensagem nesta conversa para acompanhar a linha do tempo, delegações e tools aqui.
                  </p>
                  <Btn icon={ChevronLeft} className="ghost small" onClick={() => openWebChat(chatId)}>
                    Voltar ao chat
                  </Btn>
                </div>
              ) : (
                <>
                  <header className="tr-subhead tr-conv-subhead">
                    <div className="tr-subhead-info">
                      <div className="row" style={{ gap: 8, minWidth: 0 }}>
                        <b className="ellipsis" title={aggregate.title}>{aggregate.title}</b>
                        <Badge kind={statusBadgeKind(aggregate.status)}>
                          {STATUS_LABEL[aggregate.status] || aggregate.status}
                        </Badge>
                        {convDetailsLoading && <span className="spin" aria-label="Carregando spans" />}
                      </div>
                      <div className="meta-line muted small tr-num">
                        <span className="with-ic"><Clock size={12} /> {formatDur(aggregate.totalMs)}</span>
                        <span>{aggregate.runCount} {aggregate.runCount === 1 ? 'processamento' : 'processamentos'}</span>
                        <span>{aggregate.totalTurns} {aggregate.totalTurns === 1 ? 'passo' : 'passos'}</span>
                        <span>{aggregate.totalSpans} spans</span>
                        {aggregate.totalTools > 0 && <span>{aggregate.totalTools} tools</span>}
                        {formatCost(aggregate.totalCost) && <span>{formatCost(aggregate.totalCost)}</span>}
                      </div>
                    </div>
                    {aggregate.bots.length > 0 && (
                      <div className="tr-conv-bots-stack" title={aggregate.bots.map((id) => botMap.get(id)?.name || id).join(', ')}>
                        {aggregate.bots.slice(0, 5).map((bid) => {
                          const b = botMap.get(bid) || { id: bid, name: bid };
                          return <BotAvatar key={bid} bot={b} size={22} />;
                        })}
                      </div>
                    )}
                  </header>

                  <div className="tr-canvas-body">
                    {viewMode === 'graph' ? (
                      <TraceGraph
                        detail={{ id: 'conv:' + chatId }}
                        spans={convGraph.spans}
                        edges={convGraph.edges}
                        botMap={botMap}
                        selectedSpanId={selectedSpanId}
                        onSelectSpan={(id) => setSelectedSpanId(id === '__conv_root__' ? null : id)}
                        now={now}
                        mobile={mobile}
                        compact={compact}
                        onToggleCompact={toggleCompact}
                        expandedKey={expandedKey}
                      />
                    ) : (
                      <ConversationWaterfall
                        aggregate={aggregate}
                        botMap={botMap}
                        selectedSpanKey={selectedSpanId}
                        onSelectSpanKey={setSelectedSpanId}
                        onFocusRun={focusRunFromAggregate}
                        loadingDetails={convDetailsLoading}
                        now={now}
                        mobile={mobile}
                      />
                    )}
                  </div>
                </>
              )
            ) : !activeTrace ? (
              <div className="tr-empty-canvas">
                <GitFork size={30} className="muted" />
                <b>{traces.length ? 'Selecione um processamento na lista' : (isChatMode ? 'Nenhum processamento nesta conversa' : 'Nenhum fluxo registrado ainda')}</b>
                <p className="muted small">
                  Execuções de bots, delegações, tasks paralelas, conselhos e chamadas de tools aparecem aqui ao vivo.
                </p>
                {!traces.length && (
                  <button type="button" className="ghost small" onClick={() => (isChatMode ? openWebChat(chatId) : (window.location.hash = '#/chat'))}>
                    {isChatMode ? 'Voltar ao chat' : 'Ir para o Chat'}
                  </button>
                )}
              </div>
            ) : (
              <>
                {mobile && isChatMode && orderedRunsForPicker.length > 0 && (
                  <div className="tr-run-picker">
                    <IconButton
                      icon={ChevronLeft}
                      size={16}
                      className="ghost small"
                      label="Processamento anterior"
                      disabled={currentPickerIdx <= 0}
                      onClick={() => currentPickerIdx > 0 && selectTrace(orderedRunsForPicker[currentPickerIdx - 1].id)}
                    />
                    <select
                      className="tr-run-select"
                      aria-label="Selecionar processamento"
                      value={selectedId}
                      onChange={(e) => selectTrace(e.target.value)}
                    >
                      {orderedRunsForPicker.map((tr, i) => (
                        <option key={tr.id} value={tr.id}>
                          #{i + 1} · {trunc(traceTitle(tr), 42)} ({formatDur(traceDuration(tr, null, now))})
                        </option>
                      ))}
                    </select>
                    <IconButton
                      icon={ChevronRight}
                      size={16}
                      className="ghost small"
                      label="Próximo processamento"
                      disabled={currentPickerIdx < 0 || currentPickerIdx >= orderedRunsForPicker.length - 1}
                      onClick={() => currentPickerIdx >= 0 && currentPickerIdx < orderedRunsForPicker.length - 1 && selectTrace(orderedRunsForPicker[currentPickerIdx + 1].id)}
                    />
                  </div>
                )}
                <header className="tr-subhead">
                  {mobile && !isChatMode && (
                    <button
                      type="button"
                      className="ghost tr-back-btn"
                      aria-label="Voltar para lista de traces"
                      onClick={() => { setSelectedId(''); setSelectedSpanId(null); updateRoute({ chatId: '', scope: 'run', traceId: '' }); }}
                    >
                      <ChevronLeft size={18} />
                      <span>Traces</span>
                    </button>
                  )}
                  <div className="tr-subhead-info">
                    <div className="row" style={{ gap: 8, minWidth: 0 }}>
                      {isChatMode && runNumberById.get(activeTrace.id) && (
                        <span className="tr-conv-idx mono">#{runNumberById.get(activeTrace.id)}</span>
                      )}
                      <b className="ellipsis" title={traceTitle(activeTrace)}>{traceTitle(activeTrace)}</b>
                      <Badge kind={statusBadgeKind(activeTrace.status)}>
                        {STATUS_LABEL[activeTrace.status] || activeTrace.status}
                      </Badge>
                      {activeTrace.source && SOURCE_LABEL[activeTrace.source] && !mobile && (
                        <Badge kind="muted">{SOURCE_LABEL[activeTrace.source]}</Badge>
                      )}
                      {activeTrace.droppedSpans > 0 && (
                        <Badge kind="warn" title="Limite de 200 spans por trace atingido">
                          +{activeTrace.droppedSpans} omitidos
                        </Badge>
                      )}
                    </div>
                    <div className="meta-line muted small tr-num">
                      <span className="with-ic"><Clock size={12} /> {formatDur(traceDuration(activeTrace, activeSpans, now))}</span>
                      {formatCost(activeTrace.cost) && <span>{formatCost(activeTrace.cost)}</span>}
                      <span>{activeSpans.length || activeTrace.spanCount || 0} spans</span>
                      {activeTrace.toolCount > 0 && <span>{activeTrace.toolCount} tools</span>}
                    </div>
                  </div>
                  {!isChatMode && activeTrace.chatId && String(activeTrace.chatId).startsWith('web:') && (
                    <Btn
                      icon={ExternalLink}
                      className="ghost small tr-open-chat"
                      onClick={() => openWebChat(activeTrace.chatId)}
                    >
                      {mobile ? 'Chat' : 'Abrir chat'}
                    </Btn>
                  )}
                </header>

                {detailError && <div style={{ padding: '10px 12px 0' }}><ErrorBox error={detailError} onRetry={() => fetchDetail(selectedId)} /></div>}

                <div className="tr-canvas-body">
                  {detailLoading && !activeSpans.length ? (
                    <div className="tr-skel-canvas" aria-busy="true">
                      {Array.from({ length: 4 }, (_, i) => (
                        <span key={i} className="skel-box" style={{ height: 32, width: `${86 - i * 12}%` }} />
                      ))}
                    </div>
                  ) : viewMode === 'graph' ? (
                    <TraceGraph
                      detail={activeTrace}
                      spans={runGraph.spans}
                      edges={runGraph.edges}
                      botMap={botMap}
                      selectedSpanId={selectedSpanId}
                      onSelectSpan={setSelectedSpanId}
                      now={now}
                      mobile={mobile}
                      compact={compact}
                      onToggleCompact={toggleCompact}
                      expandedKey={expandedKey}
                    />
                  ) : (
                    <TraceWaterfall
                      detail={activeTrace}
                      spans={activeSpans}
                      botMap={botMap}
                      selectedSpanId={selectedSpanId}
                      onSelectSpan={setSelectedSpanId}
                      now={now}
                      mobile={mobile}
                    />
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {/* Column 3: Desktop Inline / Overlay Drawer */}
        {!mobile && (selectedGroup || selectedOrigin) && (
          <>
            <div className="tr-drawer-backdrop" onClick={() => setSelectedSpanId(null)} aria-hidden="true" />
            <aside
              className="card tr-drawer"
              role="region"
              aria-label={selectedGroup
                ? `Detalhes do grupo de ${selectedGroup.toolCount} tools`
                : `Detalhes do span ${spanDisplayName(selectedOrigin.span, botMap)}`}
            >
              {selectedGroup ? (
                <ToolGroupDetailContent
                  group={selectedGroup}
                  onExpandGroup={expandGroup}
                  onSelectSpan={setSelectedSpanId}
                  onClose={() => setSelectedSpanId(null)}
                  now={now}
                  inSheet={false}
                />
              ) : (
                <SpanDetailContent
                  span={selectedOrigin.span}
                  detail={selectedOrigin.detail}
                  temporalSpans={selectedOrigin.temporalSpans}
                  botMap={botMap}
                  onSelectSpan={setSelectedSpanId}
                  onClose={() => setSelectedSpanId(null)}
                  onFocusRun={effectiveScope === 'chat' && selectedOrigin.traceId ? () => focusRunFromAggregate(selectedOrigin.traceId) : undefined}
                  now={now}
                  inSheet={false}
                />
              )}
            </aside>
          </>
        )}
      </div>

      {/* Mobile Bottom Sheet for Span / Tool Group Details */}
      {mobile && (selectedGroup || selectedOrigin) && (
        <Sheet
          title={selectedGroup ? `${selectedGroup.toolCount} tools agrupadas` : spanDisplayName(selectedOrigin.span, botMap)}
          onClose={() => setSelectedSpanId(null)}
        >
          {selectedGroup ? (
            <ToolGroupDetailContent
              group={selectedGroup}
              onExpandGroup={expandGroup}
              onSelectSpan={setSelectedSpanId}
              onClose={() => setSelectedSpanId(null)}
              now={now}
              inSheet
            />
          ) : (
            <SpanDetailContent
              span={selectedOrigin.span}
              detail={selectedOrigin.detail}
              temporalSpans={selectedOrigin.temporalSpans}
              botMap={botMap}
              onSelectSpan={setSelectedSpanId}
              onClose={() => setSelectedSpanId(null)}
              onFocusRun={effectiveScope === 'chat' && selectedOrigin.traceId ? () => focusRunFromAggregate(selectedOrigin.traceId) : undefined}
              now={now}
              inSheet
            />
          )}
        </Sheet>
      )}
    </div>
  );
}
