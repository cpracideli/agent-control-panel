// Live execution traces: interactive SVG flow graph, hierarchical waterfall timeline,
// and span inspection drawer (desktop) / bottom sheet (mobile).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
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
  applySpanEventToDetail,
  buildSpanTree,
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
function TraceGraph({ detail, spans, edges, botMap, selectedSpanId, onSelectSpan, now, mobile }) {
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const [off, setOff] = useState({ x: 0, y: 0, k: 1 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef(null);
  const movedRef = useRef(false);

  // Topology key prevents recalculating coordinates during 1s live duration ticks.
  const topoKey = useMemo(
    () => (spans || []).map((s) => `${s.id}:${s.parentSpanId || ''}:${s.kind || ''}`).join('|'),
    [spans],
  );
  const spansRef = useRef(spans);
  spansRef.current = spans;
  const edgesRef = useRef(edges);
  edgesRef.current = edges;

  const layout = useMemo(
    () => computeGraphLayout(spansRef.current, edgesRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [topoKey],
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
    const k = Math.max(0.35, Math.min(1.15, Math.min(scaleX, scaleY)));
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

  const lastFitTraceRef = useRef('');
  useEffect(() => {
    if (!detail?.id) return;
    if (lastFitTraceRef.current !== detail.id || layout.nodes.length <= 2) {
      lastFitTraceRef.current = detail.id;
      requestAnimationFrame(fitToView);
    }
  }, [detail?.id, layout.nodes.length, fitToView]);

  const zoom = useCallback((factor) => {
    const el = wrapRef.current;
    const cw = el?.clientWidth || 640;
    const ch = el?.clientHeight || 400;
    setOff((o) => {
      const nextK = Math.max(0.35, Math.min(2.2, o.k * factor));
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
            const aria = `${kindTag} ${title}, ${STATUS_LABEL[sp.status] || sp.status} em ${dur}`;
            const clipId = `tr-clip-${n.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

            return (
              <g
                key={n.id}
                className={'tr-node' + (isSel ? ' sel' : '') + (isRun ? ' live' : '') + (isErr ? ' err' : '') + (sp.kind === 'tool' ? ' tool' : '') + (n.isRoot ? ' root' : '')}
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
                <rect className="tr-node-bg" width={n.w} height={n.h} rx={n.rx} ry={n.rx} />
                <rect className="tr-node-bar" x={0} y={0} width={4} height={n.h} clipPath={`url(#${clipId})`} />

                {sp.kind === 'tool' ? (
                  <>
                    <text x={12} y={17} className="tr-svg-kind">{isErr ? '⚠ Tool' : 'Tool'}</text>
                    <text x={n.w - 10} y={17} textAnchor="end" className={'tr-svg-dur' + (isRun ? ' live' : '')}>{dur}</text>
                    <text x={12} y={34} className="tr-svg-title mono">{trunc(title, 20)}</text>
                  </>
                ) : (
                  <>
                    <text x={13} y={17} className="tr-svg-kind">{isErr ? `⚠ ${kindTag}` : kindTag}</text>
                    <text x={n.w - 10} y={17} textAnchor="end" className={'tr-svg-dur' + (isRun ? ' live' : '')}>{dur}</text>
                    {(() => {
                      const avBot = sp.bot ? botMap.get(sp.bot) : null;
                      const g = graphNodeTitle(sp, title);
                      const tx = avBot ? 33 : 13;
                      const shown = trunc(g.text, avBot ? (g.prov ? 17 : 19) : 22);
                      const provX = tx + textWidth(shown, '600 12.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif') + 5;
                      return (
                        <>
                          {avBot && <SvgBotAvatar bot={avBot} x={12} y={22} size={16} clipId={clipId + '-av'} />}
                          <text x={tx} y={35} className="tr-svg-title">{shown}</text>
                          {g.prov && <g transform={`translate(${Math.min(provX, n.w - 22)} 24)`}>{g.prov === 'antigravity' ? <image href="/prov-icons/antigravity.svg" width={13} height={13} /> : <ProvIcon id={g.prov} size={13} />}</g>}
                        </>
                      );
                    })()}
                    {subtitle && <text x={13} y={49} className="tr-svg-sub">{trunc(stripEmoji(subtitle), 27)}</text>}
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
function SpanDetailContent({ span, detail, temporalSpans, botMap, onSelectSpan, onClose, now, inSheet }) {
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

// ---------- Main TraceFlow Workspace ----------
export default function TraceFlow({
  bots = [],
  initialTraceId = '',
  focusBotId = '',
  onSelectTraceHash,
  onRunningCountChange,
  topLeftSlot,
}) {
  const mobile = useIsMobile();
  const screen = useScreen();
  const toast = useToast();
  const confirm = useConfirm();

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
  const [selectedSpanId, setSelectedSpanId] = useState(null);
  const [clearing, setClearing] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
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
    }
  }, [initialTraceId]);

  // Auto-focus a bot's trace when jumped from Visão Geral
  useEffect(() => {
    if (!focusBotId || focusAppliedRef.current === focusBotId || !traces.length) return;
    const match = traces.find((t) => t.status === 'running' && (t.bot === focusBotId || t.bots?.includes(focusBotId)))
      || traces.find((t) => t.bot === focusBotId || t.bots?.includes(focusBotId));
    if (match) {
      focusAppliedRef.current = focusBotId;
      setSelectedId(match.id);
      setSelectedSpanId(null);
      onSelectTraceHash?.(match.id);
    }
  }, [focusBotId, traces, onSelectTraceHash]);

  // HTTP fetch list (initial + manual refresh)
  const fetchList = useCallback(async (quiet = false) => {
    if (!quiet) setLoading((prev) => prev && !traces.length);
    try {
      const res = await bridge.traces({ limit: 100 });
      const list = Array.isArray(res?.traces) ? res.traces : (Array.isArray(res) ? res : []);
      setTraces((cur) => mergeTraceList(cur, list));
      setLoadError('');
    } catch (e) {
      setLoadError(e.message || 'Falha ao carregar traces');
    } finally {
      setLoading(false);
    }
  }, [traces.length]);

  useEffect(() => { fetchList(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // SSE subscription with auto-reconnect and state preservation on disconnect
  useEffect(() => {
    let closed = false;
    let es = null;
    let retryTimer = null;
    let attempts = 0;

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
            setTraces((cur) => mergeTraceList(cur, ev.traces));
          }
          return;
        }

        if (ev.type === 'trace_start' && ev.trace) {
          setTraces((cur) => upsertTraceSummary(cur, ev.trace));
          return;
        }

        if (ev.type === 'trace_end' && ev.trace) {
          setTraces((cur) => upsertTraceSummary(cur, ev.trace));
          if (ev.trace.id === selectedIdRef.current) {
            setDetail((d) => applySpanEventToDetail(d, ev));
          }
          return;
        }

        if (ev.type === 'span_start' && ev.traceId && ev.span) {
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
          return;
        }

        if (ev.type === 'span_update' && ev.traceId) {
          if (ev.traceId === selectedIdRef.current) {
            setDetail((d) => applySpanEventToDetail(d, ev));
          }
          return;
        }

        if (ev.type === 'span_end' && ev.traceId) {
          if (ev.tracePatch) {
            setTraces((cur) => patchTraceSummary(cur, ev.traceId, ev.tracePatch));
          }
          if (ev.traceId === selectedIdRef.current) {
            setDetail((d) => applySpanEventToDetail(d, ev));
          }
          return;
        }

        if (ev.type === 'traces_clear') {
          setTraces((cur) => cur.filter((t) => t.status === 'running'));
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

  // Fetch full trace detail when selectedId changes
  const fetchDetail = useCallback(async (id) => {
    if (!id) { setDetail(null); setDetailError(''); return; }
    setDetailLoading(true);
    setDetailError('');
    try {
      const data = await bridge.trace(id);
      if (selectedIdRef.current === id) {
        setDetail(data);
        setDetailError('');
      }
    } catch (e) {
      if (selectedIdRef.current === id) {
        setDetailError(e.message || 'Falha ao carregar detalhe do trace');
      }
    } finally {
      if (selectedIdRef.current === id) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDetail(selectedId);
  }, [selectedId, fetchDetail]);

  // Auto-select first trace on desktop when list loads and nothing is selected
  useEffect(() => {
    if (!mobile && !selectedId && traces.length > 0) {
      setSelectedId(traces[0].id);
    }
  }, [mobile, selectedId, traces]);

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

  const selectTrace = (id) => {
    setSelectedId(id);
    setSelectedSpanId(null);
    onSelectTraceHash?.(id);
  };

  const clearFinished = async () => {
    if (!(await confirm('Limpar todos os traces finalizados? Execuções ao vivo serão mantidas.', { label: 'Limpar traces' }))) return;
    setClearing(true);
    try {
      await bridge.clearTraces();
      setTraces((cur) => cur.filter((t) => t.status === 'running'));
      if (detail && detail.status !== 'running') {
        setSelectedId('');
        setDetail(null);
        setSelectedSpanId(null);
        onSelectTraceHash?.('');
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
  const selectedSpan = useMemo(
    () => (selectedSpanId ? activeSpans.find((s) => s.id === selectedSpanId) || null : null),
    [activeSpans, selectedSpanId],
  );

  const sseLabel = sseState === 'live'
    ? 'Ao vivo'
    : sseState === 'reconnecting'
      ? 'Reconectando…'
      : sseState === 'offline'
        ? 'Offline'
        : 'Conectando…';

  const handleManualRefresh = () => {
    fetchList(false);
    if (selectedId) fetchDetail(selectedId);
  };

  // Mobile master-detail: show list OR detail screen
  const showList = !mobile || !selectedId;
  const showCanvas = !mobile || Boolean(selectedId);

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
          <IconButton
            icon={Trash2}
            size={15}
            className="ghost small"
            label="Limpar traces finalizados"
            disabled={clearing || finishedCount === 0}
            onClick={clearFinished}
          />
          {(!mobile || Boolean(selectedId)) && (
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

      <div className={'tr-split' + (selectedSpan && !mobile ? ' has-drawer' : '')}>
        {/* Column 1: Trace List */}
        {showList && (
          <aside className="card tr-list-pane" aria-label="Lista de traces">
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
                  <b>Nenhum fluxo registrado ainda</b>
                  <p className="muted small">Execuções de bots, delegações e tools aparecem aqui ao vivo.</p>
                  <button type="button" className="ghost small" onClick={() => { window.location.hash = '#/chat'; }}>
                    Ir para o Chat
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

        {/* Column 2: Main Canvas (Graph or Waterfall) */}
        {showCanvas && (
          <section className="card tr-main-pane" aria-label="Visualização do trace">
            {loading && !traces.length ? (
              <div className="tr-skel-canvas" aria-busy="true">
                {Array.from({ length: 4 }, (_, i) => (
                  <span key={i} className="skel-box" style={{ height: 34, width: `${88 - i * 14}%` }} />
                ))}
              </div>
            ) : !activeTrace ? (
              <div className="tr-empty-canvas">
                <GitFork size={30} className="muted" />
                <b>{traces.length ? 'Selecione um trace na lista' : 'Nenhum fluxo registrado ainda'}</b>
                <p className="muted small">
                  Execuções de bots, delegações, tasks paralelas, conselhos e chamadas de tools aparecem aqui ao vivo.
                </p>
                {!traces.length && (
                  <button type="button" className="ghost small" onClick={() => { window.location.hash = '#/chat'; }}>
                    Ir para o Chat
                  </button>
                )}
              </div>
            ) : (
              <>
                <header className="tr-subhead">
                  {mobile && (
                    <button
                      type="button"
                      className="ghost tr-back-btn"
                      aria-label="Voltar para lista de traces"
                      onClick={() => { setSelectedId(''); setSelectedSpanId(null); onSelectTraceHash?.(''); }}
                    >
                      <ChevronLeft size={18} />
                      <span>Traces</span>
                    </button>
                  )}
                  <div className="tr-subhead-info">
                    <div className="row" style={{ gap: 8, minWidth: 0 }}>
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
                  {activeTrace.chatId && String(activeTrace.chatId).startsWith('web:') && (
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
                      spans={activeSpans}
                      edges={activeEdges}
                      botMap={botMap}
                      selectedSpanId={selectedSpanId}
                      onSelectSpan={setSelectedSpanId}
                      now={now}
                      mobile={mobile}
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
        {!mobile && selectedSpan && (
          <>
            <div className="tr-drawer-backdrop" onClick={() => setSelectedSpanId(null)} aria-hidden="true" />
            <aside className="card tr-drawer" role="region" aria-label={`Detalhes do span ${spanDisplayName(selectedSpan, botMap)}`}>
              <SpanDetailContent
                span={selectedSpan}
                detail={activeTrace}
                temporalSpans={temporalSpans}
                botMap={botMap}
                onSelectSpan={setSelectedSpanId}
                onClose={() => setSelectedSpanId(null)}
                now={now}
                inSheet={false}
              />
            </aside>
          </>
        )}
      </div>

      {/* Mobile Bottom Sheet for Span Details */}
      {mobile && selectedSpan && (
        <Sheet title={spanDisplayName(selectedSpan, botMap)} onClose={() => setSelectedSpanId(null)}>
          <SpanDetailContent
            span={selectedSpan}
            detail={activeTrace}
            temporalSpans={temporalSpans}
            botMap={botMap}
            onSelectSpan={setSelectedSpanId}
            onClose={() => setSelectedSpanId(null)}
            now={now}
            inSheet
          />
        </Sheet>
      )}
    </div>
  );
}
