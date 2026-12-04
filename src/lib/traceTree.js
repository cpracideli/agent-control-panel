// Pure helpers for live execution traces: SSE merging, hierarchical tree, deterministic
// left-to-right SVG graph layout, waterfall timing/bottlenecks, and formatting.

export const SYS_PROMPT_RE = /^(Você está conversando com o usuário|IMPORTANTE:\s*agora você atende um PEDIDO DE OUTRO BOT|\[Pedido do bot |\[Contexto recuperado automaticamente|\[Conversa em grupo:)/i;

export const MAX_TRACES = 100;

export const SPAN_KIND_META = {
  run: { label: 'Bot', rootLabel: 'Raiz', color: 'var(--bot, var(--accent))', compact: false, dashed: false },
  delegation: { label: 'Delegação', color: 'var(--purple)', compact: false, dashed: true },
  task: { label: 'Task', color: 'var(--teal)', compact: false, dashed: false },
  council: { label: 'Conselho', color: 'var(--indigo)', compact: false, dashed: false },
  council_opinion: { label: 'Opinião', color: 'var(--indigo)', compact: false, dashed: false },
  council_synth: { label: 'Síntese', color: 'var(--indigo)', compact: false, dashed: false },
  failover: { label: 'Failover', color: 'var(--warn)', compact: false, dashed: true },
  tool: { label: 'Tool', color: 'var(--gray)', compact: true, dashed: false },
};

export const STATUS_LABEL = {
  running: 'Rodando',
  done: 'Concluído',
  error: 'Erro',
  stopped: 'Interrompido',
};

export const SOURCE_LABEL = {
  web: 'Web',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  slack: 'Slack',
  schedule: 'Rotina',
  task: 'Task',
  council: 'Conselho',
  workflow: 'Workflow',
  ticket: 'Board',
  call: 'Ligação',
  deleg: 'Delegação',
};

export function spanKindMeta(kind) {
  return SPAN_KIND_META[kind] || SPAN_KIND_META.run;
}

export function cleanPrompt(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s || SYS_PROMPT_RE.test(s)) return '';
  return s;
}

export function traceTitle(trace) {
  if (!trace) return '';
  const prompt = cleanPrompt(trace.prompt);
  if (prompt) return prompt;
  const chatTitle = String(trace.chatTitle || '').trim();
  if (chatTitle) return chatTitle;
  const botName = String(trace.botName || trace.bot || '').trim();
  return botName ? `Execução · ${botName}` : 'Execução';
}

export function formatDur(ms) {
  const n = Math.max(0, Number(ms) || 0);
  if (n < 1000) return `${Math.round(n)} ms`;
  if (n < 10000) return `${(Math.round(n / 100) / 10).toFixed(1)} s`;
  if (n < 60000) return `${Math.round(n / 1000)} s`;
  const m = Math.floor(n / 60000);
  const s = Math.round((n % 60000) / 1000);
  return s ? `${m}m ${s}s` : `${m}m`;
}

export function formatCost(cost) {
  const n = Number(cost) || 0;
  if (n <= 0) return '';
  return '$' + (n >= 1 ? n.toFixed(2) : n.toFixed(4));
}

export function formatCountShort(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (v >= 1_000) return (v / 1_000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(v));
}

export function formatTokens(usage) {
  if (!usage || typeof usage !== 'object') return '';
  const inp = Number(usage.in) || 0;
  const out = Number(usage.out) || 0;
  const cache = Number(usage.cacheRead) || 0;
  if (!inp && !out && !cache) return '';
  const parts = [`${formatCountShort(inp)} in`, `${formatCountShort(out)} out`];
  if (cache > 0) parts.push(`${formatCountShort(cache)} cache`);
  if (usage.estimated) parts.push('est.');
  return parts.join(' · ');
}

export function formatClockTime(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatRelTime(ts, now = Date.now()) {
  if (!ts) return '';
  const s = Math.max(0, Math.round((now - Number(ts)) / 1000));
  if (s < 5) return 'agora';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

export function splitFilePath(fullPath) {
  const p = String(fullPath || '').trim();
  if (!p) return { base: '', dir: '' };
  const normalized = p.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  if (idx < 0) return { base: normalized, dir: '' };
  return { base: normalized.slice(idx + 1) || normalized, dir: normalized.slice(0, idx) };
}

export function spanDuration(span, now = Date.now()) {
  if (!span) return 0;
  if (span.status === 'running' && span.startedAt) {
    return Math.max(0, now - span.startedAt);
  }
  if (Number.isFinite(span.ms) && span.ms > 0) return span.ms;
  if (span.startedAt && span.endedAt) return Math.max(0, span.endedAt - span.startedAt);
  return 0;
}

export function traceDuration(trace, spans = null, now = Date.now()) {
  if (!trace) return 0;
  if (trace.status === 'running' && trace.startedAt) {
    return Math.max(0, now - trace.startedAt);
  }
  let dur = Number(trace.ms) || 0;
  if (!dur && trace.startedAt && trace.endedAt) {
    dur = Math.max(0, trace.endedAt - trace.startedAt);
  }
  if (Array.isArray(spans) && spans.length && trace.startedAt) {
    let maxEnd = trace.startedAt + dur;
    for (const sp of spans) {
      const end = sp.status === 'running' ? now : (sp.endedAt || ((sp.startedAt || 0) + (sp.ms || 0)));
      if (end > maxEnd) maxEnd = end;
    }
    dur = Math.max(dur, maxEnd - trace.startedAt);
  }
  return dur;
}

export function isBottleneck(span, traceTotalMs, isRoot, now = Date.now()) {
  if (!span || isRoot || traceTotalMs < 200) return false;
  const dur = spanDuration(span, now);
  return dur >= traceTotalMs * 0.4;
}

export function sortTraces(list) {
  return [...list].sort((a, b) => {
    const aRun = a.status === 'running' ? 1 : 0;
    const bRun = b.status === 'running' ? 1 : 0;
    if (aRun !== bRun) return bRun - aRun;
    return (Number(b.startedAt) || 0) - (Number(a.startedAt) || 0);
  });
}

export function upsertTraceSummary(list, trace) {
  if (!trace || !trace.id) return list;
  const idx = list.findIndex((t) => t.id === trace.id);
  const next = idx >= 0
    ? list.map((t, i) => (i === idx ? { ...t, ...trace } : t))
    : [trace, ...list];
  const sorted = sortTraces(next);
  if (sorted.length <= MAX_TRACES) return sorted;
  // Preserve all running traces when trimming oldest finished traces
  const running = sorted.filter((t) => t.status === 'running');
  const finished = sorted.filter((t) => t.status !== 'running');
  return [...running, ...finished.slice(0, Math.max(0, MAX_TRACES - running.length))];
}

export function mergeTraceList(current, incoming) {
  if (!Array.isArray(incoming)) return current;
  const map = new Map();
  for (const t of current || []) if (t?.id) map.set(t.id, t);
  for (const t of incoming) if (t?.id) map.set(t.id, { ...(map.get(t.id) || {}), ...t });
  return sortTraces([...map.values()]).slice(0, MAX_TRACES);
}

export function patchTraceSummary(list, traceId, patch) {
  if (!traceId || !patch) return list;
  let changed = false;
  const next = list.map((t) => {
    if (t.id !== traceId) return t;
    changed = true;
    return { ...t, ...patch };
  });
  return changed ? next : list;
}

export function deriveEdges(spans) {
  if (!Array.isArray(spans) || !spans.length) return [];
  const byId = new Set(spans.map((s) => s.id));
  const out = [];
  for (const sp of spans) {
    if (sp.parentSpanId && byId.has(sp.parentSpanId)) {
      out.push({ from: sp.parentSpanId, to: sp.id, kind: sp.kind || 'run' });
    }
  }
  return out;
}

export function computeFileStats(spans) {
  if (!Array.isArray(spans) || !spans.length) return [];
  const stats = new Map();
  for (const sp of spans) {
    if (!Array.isArray(sp.files) || !sp.files.length) continue;
    const isWrite = sp.meta?.fileOp === 'write'
      || /write|edit|patch|replace|create|delete|multi_edit/i.test(String(sp.name || ''));
    for (const file of sp.files) {
      if (!file) continue;
      const cur = stats.get(file) || { path: file, reads: 0, writes: 0, total: 0 };
      if (isWrite) cur.writes += 1; else cur.reads += 1;
      cur.total += 1;
      stats.set(file, cur);
    }
  }
  return [...stats.values()].sort((a, b) => b.total - a.total || a.path.localeCompare(b.path));
}

export function applySpanEventToDetail(detail, ev) {
  if (!detail || !ev) return detail;
  if (ev.type === 'trace_end' && ev.trace && ev.trace.id === detail.id) {
    return {
      ...detail,
      ...ev.trace,
      spans: detail.spans || [],
      edges: detail.edges || deriveEdges(detail.spans || []),
      fileStats: detail.fileStats || computeFileStats(detail.spans || []),
    };
  }
  if (ev.traceId && ev.traceId !== detail.id) return detail;

  const prevSpans = Array.isArray(detail.spans) ? detail.spans : [];

  if (ev.type === 'span_start' && ev.span) {
    const exists = prevSpans.some((s) => s.id === ev.span.id);
    const spans = exists
      ? prevSpans.map((s) => (s.id === ev.span.id ? { ...s, ...ev.span } : s))
      : [...prevSpans, ev.span].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
    return {
      ...detail,
      spanCount: Math.max(detail.spanCount || 0, spans.length),
      spans,
      edges: deriveEdges(spans),
      fileStats: computeFileStats(spans),
    };
  }

  if (ev.type === 'span_update' && ev.spanId && ev.patch) {
    let found = false;
    const spans = prevSpans.map((s) => {
      if (s.id !== ev.spanId) return s;
      found = true;
      return { ...s, ...ev.patch, meta: ev.patch.meta ? { ...(s.meta || {}), ...ev.patch.meta } : s.meta };
    });
    if (!found) return detail;
    return {
      ...detail,
      spans,
      fileStats: ev.patch.files ? computeFileStats(spans) : (detail.fileStats || computeFileStats(spans)),
    };
  }

  if (ev.type === 'span_end' && ev.span) {
    const exists = prevSpans.some((s) => s.id === ev.span.id);
    const spans = exists
      ? prevSpans.map((s) => (s.id === ev.span.id ? { ...s, ...ev.span } : s))
      : [...prevSpans, ev.span].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
    return {
      ...detail,
      ...(ev.tracePatch || {}),
      spans,
      edges: deriveEdges(spans),
      fileStats: computeFileStats(spans),
    };
  }

  return detail;
}

export function buildSpanTree(spans, collapsedIds = new Set()) {
  if (!Array.isArray(spans) || !spans.length) {
    return { rows: [], temporal: [], byId: new Map(), childrenOf: new Map(), roots: [] };
  }
  const temporal = [...spans].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  const byId = new Map(temporal.map((s) => [s.id, s]));
  const childrenOf = new Map();
  const roots = [];

  for (const sp of temporal) {
    if (sp.parentSpanId && byId.has(sp.parentSpanId) && sp.parentSpanId !== sp.id) {
      if (!childrenOf.has(sp.parentSpanId)) childrenOf.set(sp.parentSpanId, []);
      childrenOf.get(sp.parentSpanId).push(sp);
    } else {
      roots.push(sp);
    }
  }

  const descCount = new Map();
  const countDesc = (id, stack = new Set()) => {
    if (descCount.has(id)) return descCount.get(id);
    if (stack.has(id)) return 0;
    stack.add(id);
    const kids = childrenOf.get(id) || [];
    let total = kids.length;
    for (const k of kids) total += countDesc(k.id, stack);
    descCount.set(id, total);
    return total;
  };
  for (const sp of temporal) countDesc(sp.id);

  const rows = [];
  const visited = new Set();
  const markHidden = (id) => {
    if (visited.has(id)) return;
    visited.add(id);
    for (const k of childrenOf.get(id) || []) markHidden(k.id);
  };
  const walk = (sp, depth) => {
    if (visited.has(sp.id)) return;
    visited.add(sp.id);
    const kids = childrenOf.get(sp.id) || [];
    const collapsed = collapsedIds.has(sp.id);
    rows.push({
      span: sp,
      depth,
      isRoot: !sp.parentSpanId || !byId.has(sp.parentSpanId),
      hasChildren: kids.length > 0,
      childCount: descCount.get(sp.id) || 0,
      collapsed,
    });
    if (collapsed) {
      for (const k of kids) markHidden(k.id);
    } else {
      for (const k of kids) walk(k, depth + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  // Safety net if cycles left any span unvisited
  for (const sp of temporal) if (!visited.has(sp.id)) walk(sp, 0);

  return { rows, temporal, byId, childrenOf, roots };
}

const NODE_BIG = { w: 192, h: 58, rx: 12 };
const NODE_TOOL = { w: 164, h: 44, rx: 10 };
const STEP_X = 236;
const GAP_Y = 18;
const ROOT_GAP_Y = 28;
const PAD_X = 36;
const PAD_Y = 32;

const COMPACT_NODE_BIG = { w: 158, h: 46, rx: 10 };
const COMPACT_NODE_TOOL = { w: 148, h: 36, rx: 9 };
const COMPACT_STEP_X = 188;
const COMPACT_GAP_Y = 8;
const COMPACT_ROOT_GAP_Y = 14;
const COMPACT_PAD_X = 20;
const COMPACT_PAD_Y = 18;

export const TOOL_GROUP_PREFIX = '__tool_group__:';

function summarizeGroupedTools(groupedSpans) {
  const counts = new Map();
  for (const sp of groupedSpans) {
    const name = String(sp.name || sp.label || 'tool').trim() || 'tool';
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (entries.length <= 3) {
    return entries.map(([name, n]) => `${name} (${n})`).join(', ');
  }
  const top = entries.slice(0, 2);
  const shownCount = top.reduce((acc, [, n]) => acc + n, 0);
  const rest = groupedSpans.length - shownCount;
  const parts = top.map(([name, n]) => `${name} (${n})`);
  if (rest > 0) parts.push(`+${rest}`);
  return parts.join(', ');
}

export function compactGraphSpans(spans, rawEdges = null, expandedGroupIds = new Set()) {
  if (!Array.isArray(spans) || !spans.length) {
    return { spans: [], edges: [] };
  }
  const expanded = expandedGroupIds instanceof Set ? expandedGroupIds : new Set(expandedGroupIds || []);
  const { byId, childrenOf, temporal } = buildSpanTree(spans);

  // Identify direct leaf 'tool' children per parentSpanId.
  const leafToolsByParent = new Map();
  for (const sp of temporal) {
    if (sp.kind !== 'tool') continue;
    if (!sp.parentSpanId || !byId.has(sp.parentSpanId)) continue;
    const ownKids = childrenOf.get(sp.id) || [];
    if (ownKids.length > 0) continue;
    if (!leafToolsByParent.has(sp.parentSpanId)) leafToolsByParent.set(sp.parentSpanId, []);
    leafToolsByParent.get(sp.parentSpanId).push(sp);
  }

  const replacedByGroup = new Map();
  const groupNodes = [];

  for (const [parentSpanId, tools] of leafToolsByParent.entries()) {
    if (tools.length < 2) continue;
    const groupId = TOOL_GROUP_PREFIX + parentSpanId;
    if (expanded.has(groupId)) continue;

    const groupedSpans = [...tools].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
    for (const t of groupedSpans) replacedByGroup.set(t.id, groupId);

    const hasRunning = groupedSpans.some((s) => s.status === 'running');
    const hasError = groupedSpans.some((s) => s.status === 'error');
    const status = hasRunning ? 'running' : hasError ? 'error' : 'done';

    let minStart = Infinity;
    let maxEnd = 0;
    let sumMs = 0;
    for (const s of groupedSpans) {
      const st = Number(s.startedAt) || 0;
      if (st > 0 && st < minStart) minStart = st;
      const msVal = Number.isFinite(s.ms) && s.ms > 0
        ? s.ms
        : (s.startedAt && s.endedAt ? Math.max(0, s.endedAt - s.startedAt) : 0);
      sumMs += msVal;
      const end = Number(s.endedAt) || (st && msVal ? st + msVal : 0);
      if (end > maxEnd) maxEnd = end;
    }
    const startedAt = Number.isFinite(minStart) ? minStart : 0;
    const endedAt = status === 'running' ? null : (maxEnd || (startedAt && sumMs ? startedAt + sumMs : null));
    const ms = sumMs > 0 ? sumMs : (startedAt && endedAt ? Math.max(0, endedAt - startedAt) : 0);

    groupNodes.push({
      id: groupId,
      parentSpanId,
      kind: 'tool',
      isToolGroup: true,
      groupedSpans,
      toolCount: groupedSpans.length,
      status,
      startedAt,
      endedAt,
      ms,
      label: `${groupedSpans.length} tools`,
      summary: summarizeGroupedTools(groupedSpans),
    });
  }

  const nextSpans = [];
  for (const sp of spans) {
    if (!replacedByGroup.has(sp.id)) nextSpans.push(sp);
  }
  for (const g of groupNodes) nextSpans.push(g);

  let nextEdges;
  if (Array.isArray(rawEdges) && rawEdges.length) {
    const validIds = new Set(nextSpans.map((s) => s.id));
    const seen = new Set();
    nextEdges = [];
    for (const e of rawEdges) {
      const from = replacedByGroup.get(e.from) || e.from;
      const to = replacedByGroup.get(e.to) || e.to;
      if (!from || !to || from === to || !validIds.has(from) || !validIds.has(to)) continue;
      const key = `${from}->${to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      nextEdges.push({
        ...e,
        from,
        to,
        kind: to.startsWith(TOOL_GROUP_PREFIX) ? 'tool' : e.kind,
      });
    }
  } else {
    nextEdges = deriveEdges(nextSpans);
  }

  return { spans: nextSpans, edges: nextEdges };
}

export function computeGraphLayout(spans, rawEdges = null, options = {}) {
  if (!Array.isArray(spans) || !spans.length) {
    return { nodes: [], edges: [], width: 640, height: 360, minX: 0, minY: 0, maxX: 640, maxY: 360 };
  }
  const compact = Boolean(options?.compact);
  const nodeBig = compact ? COMPACT_NODE_BIG : NODE_BIG;
  const nodeTool = compact ? COMPACT_NODE_TOOL : NODE_TOOL;
  const stepX = compact ? COMPACT_STEP_X : STEP_X;
  const gapY = compact ? COMPACT_GAP_Y : GAP_Y;
  const rootGapY = compact ? COMPACT_ROOT_GAP_Y : ROOT_GAP_Y;
  const padX = compact ? COMPACT_PAD_X : PAD_X;
  const padY = compact ? COMPACT_PAD_Y : PAD_Y;

  const { byId, childrenOf, roots, temporal } = buildSpanTree(spans);

  const placed = new Map();
  let nextY = padY;
  const visited = new Set();

  const dimsOf = (sp) => (sp.kind === 'tool' ? nodeTool : nodeBig);

  const place = (sp, depth) => {
    if (visited.has(sp.id)) return placed.get(sp.id);
    visited.add(sp.id);
    const { w, h, rx } = dimsOf(sp);
    const x = padX + depth * stepX;
    const kids = (childrenOf.get(sp.id) || []).filter((k) => !visited.has(k.id));

    let y;
    if (!kids.length) {
      y = nextY;
      nextY += h + gapY;
    } else {
      const childNodes = kids.map((k) => place(k, depth + 1)).filter(Boolean);
      if (childNodes.length) {
        const firstCenter = childNodes[0].y + childNodes[0].h / 2;
        const lastCenter = childNodes[childNodes.length - 1].y + childNodes[childNodes.length - 1].h / 2;
        y = Math.round((firstCenter + lastCenter) / 2 - h / 2);
      } else {
        y = nextY;
        nextY += h + gapY;
      }
    }

    const node = {
      id: sp.id,
      span: sp,
      x,
      y,
      w,
      h,
      rx,
      depth,
      isRoot: !sp.parentSpanId || !byId.has(sp.parentSpanId),
    };
    placed.set(sp.id, node);
    return node;
  };

  roots.forEach((r, idx) => {
    if (idx > 0) nextY += rootGapY;
    place(r, 0);
  });
  for (const sp of temporal) {
    if (!visited.has(sp.id)) {
      nextY += rootGapY;
      place(sp, 0);
    }
  }

  const nodes = [...placed.values()];
  const edgeSpecs = Array.isArray(rawEdges) && rawEdges.length ? rawEdges : deriveEdges(temporal);
  const edgeKeys = new Set();
  const edges = [];

  for (const e of edgeSpecs) {
    const a = placed.get(e.from);
    const b = placed.get(e.to);
    if (!a || !b) continue;
    const key = `${a.id}->${b.id}`;
    if (edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    const x1 = a.x + a.w;
    const y1 = a.y + a.h / 2;
    const x2 = b.x;
    const y2 = b.y + b.h / 2;
    const cx = x1 + Math.max(compact ? 14 : 24, (x2 - x1) * 0.5);
    const kind = e.kind || b.span.kind || 'run';
    edges.push({
      id: key,
      from: a.id,
      to: b.id,
      kind,
      dashed: Boolean(spanKindMeta(kind).dashed),
      running: b.span.status === 'running',
      error: b.span.status === 'error',
      d: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`,
    });
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.w > maxX) maxX = n.x + n.w;
    if (n.y + n.h > maxY) maxY = n.y + n.h;
  }
  minX = Math.max(0, minX - padX);
  minY = Math.max(0, minY - padY);
  maxX += padX;
  maxY += padY;

  return {
    nodes,
    edges,
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(320, maxX - minX),
    height: Math.max(220, maxY - minY),
  };
}

// ---------- Conversation-scoped routing, matching & aggregation ----------

export function parseTraceHash(raw = '') {
  const s = String(raw || '');
  const m = /^#\/?(?:command\/flow|traces)(?:\/([^/?#]+))?(?:\?([^#]*))?/i.exec(s);
  if (!m) return { tab: 'overview', chatId: '', scope: 'run', traceId: '' };
  let pathTraceId = '';
  if (m[1]) {
    try { pathTraceId = decodeURIComponent(m[1]); } catch { pathTraceId = m[1]; }
  }
  const q = new URLSearchParams(m[2] || '');
  const chatId = (q.get('chat') || '').trim();
  const queryTrace = (q.get('trace') || '').trim();
  const traceId = queryTrace || pathTraceId;
  const rawScope = (q.get('scope') || '').trim().toLowerCase();
  let scope = 'run';
  if (chatId) {
    if (rawScope === 'chat' || rawScope === 'run') scope = rawScope;
    else scope = traceId ? 'run' : 'chat';
  }
  return { tab: 'flow', chatId, scope, traceId };
}

export function buildTraceHash({ chatId = '', scope = 'run', traceId = '' } = {}) {
  const cid = String(chatId || '').trim();
  const tid = String(traceId || '').trim();
  if (!cid) {
    return tid ? '#/command/flow/' + encodeURIComponent(tid) : '#/command/flow';
  }
  const q = new URLSearchParams();
  q.set('chat', cid);
  q.set('scope', scope === 'run' ? 'run' : 'chat');
  if (tid) q.set('trace', tid);
  return '#/command/flow?' + q.toString();
}

/**
 * Matches an assistant message to its execution trace using explicit traceId when present,
 * otherwise correlating timestamps (endedAt vs message.at, or estimated startedAt).
 */
export function matchMessageTrace(message, traces = []) {
  if (!message || !Array.isArray(traces) || !traces.length) return message?.traceId || '';
  if (message.traceId && traces.some((t) => t?.id === message.traceId)) return message.traceId;
  if (message.traceId) return message.traceId;
  const msgTs = message.at ? Date.parse(message.at) : NaN;
  if (!Number.isFinite(msgTs)) return '';

  // 1. Closest endedAt within 20s (in practice bridge writes message ~100ms after trace end)
  let best = null;
  let bestDiff = Infinity;
  for (const tr of traces) {
    if (!tr?.id || !tr.endedAt) continue;
    const diff = Math.abs(Number(tr.endedAt) - msgTs);
    if (diff <= 20000 && diff < bestDiff) {
      best = tr;
      bestDiff = diff;
    }
  }
  if (best) return best.id;

  // 2. Estimated start time using message.usage.ms
  const durMs = Number(message.usage?.ms) || 0;
  if (durMs > 0) {
    const estStart = msgTs - durMs;
    best = null;
    bestDiff = Infinity;
    for (const tr of traces) {
      if (!tr?.id || !tr.startedAt) continue;
      const diff = Math.abs(Number(tr.startedAt) - estStart);
      if (diff <= 25000 && diff < bestDiff) {
        best = tr;
        bestDiff = diff;
      }
    }
    if (best) return best.id;
  }

  // 3. Fallback: trace whose active interval contains msgTs
  best = null;
  bestDiff = Infinity;
  for (const tr of traces) {
    if (!tr?.id || !tr.startedAt) continue;
    const start = Number(tr.startedAt);
    const end = tr.endedAt ? Number(tr.endedAt) : msgTs;
    if (msgTs >= start - 2000 && msgTs <= end + 20000) {
      const diff = Math.abs(end - msgTs);
      if (diff < bestDiff) {
        best = tr;
        bestDiff = diff;
      }
    }
  }
  return best ? best.id : '';
}

/**
 * Aggregates all traces of a conversation into a unified timeline (stacked active time)
 * and a merged left-to-right execution graph with collision-free span ids.
 */
export function buildConversationAggregate(traces = [], detailsById = {}, now = Date.now(), chatTitle = '') {
  const ordered = [...(traces || [])]
    .filter((t) => t && t.id)
    .sort((a, b) => (Number(a.startedAt) || 0) - (Number(b.startedAt) || 0));

  const runs = [];
  const botsSet = new Set();
  let totalMs = 0;
  let totalCost = 0;
  let totalSpans = 0;
  let totalTools = 0;
  let totalTurns = 0;
  let hasRunning = false;
  let hasError = false;
  let hasStopped = false;

  for (let i = 0; i < ordered.length; i++) {
    const tr = ordered[i];
    const detail = detailsById?.[tr.id] || null;
    const spans = Array.isArray(detail?.spans) ? detail.spans : [];
    const durMs = Math.max(1, traceDuration(detail || tr, spans, now));
    const cost = Number(detail?.cost ?? tr.cost) || 0;
    const spanCount = spans.length || Number(tr.spanCount) || 1;
    const toolCount = Number(detail?.toolCount ?? tr.toolCount) || spans.filter((s) => s.kind === 'tool').length;
    const turns = Number(detail?.usage?.turns ?? tr.usage?.turns) || Math.max(1, spans.filter((s) => s.kind !== 'tool').length);

    const runBots = [];
    const seenRunBots = new Set();
    const pushBot = (b) => {
      if (!b || seenRunBots.has(b)) return;
      seenRunBots.add(b);
      runBots.push(b);
      botsSet.add(b);
    };
    pushBot(tr.bot);
    for (const b of tr.bots || []) pushBot(b);
    for (const sp of spans) pushBot(sp.bot);

    if (tr.status === 'running') hasRunning = true;
    else if (tr.status === 'error') hasError = true;
    else if (tr.status === 'stopped') hasStopped = true;

    runs.push({
      index: i + 1,
      trace: tr,
      detail,
      spans,
      durMs,
      offsetMs: totalMs,
      cost,
      spanCount,
      toolCount,
      turns,
      bots: runBots,
    });

    totalMs += durMs;
    totalCost += cost;
    totalSpans += spanCount;
    totalTools += toolCount;
    totalTurns += turns;
  }

  const status = hasRunning ? 'running' : hasError ? 'error' : hasStopped ? 'stopped' : 'done';
  const resolvedTitle = chatTitle || ordered[0]?.chatTitle || 'Conversa';
  const bots = [...botsSet];
  const rootId = '__conv_root__';

  const graphSpans = [];
  const spanOriginMap = new Map();

  if (runs.length > 0) {
    graphSpans.push({
      id: rootId,
      parentSpanId: null,
      kind: 'run',
      status,
      label: resolvedTitle,
      bot: bots[0] || 'default',
      model: `${runs.length} ${runs.length === 1 ? 'processamento' : 'processamentos'}`,
      ms: totalMs,
      cost: totalCost,
      startedAt: ordered[0]?.startedAt || now,
      endedAt: hasRunning ? null : (ordered[ordered.length - 1]?.endedAt || now),
      isConversationRoot: true,
    });

    for (const run of runs) {
      const tr = run.trace;
      const prefix = `${tr.id}::`;
      if (run.spans.length > 0) {
        const localIds = new Set(run.spans.map((s) => s.id));
        for (const sp of run.spans) {
          const isLocalRoot = !sp.parentSpanId || !localIds.has(sp.parentSpanId);
          const pid = prefix + sp.id;
          const baseTitle = sp.label || sp.botName || sp.name || sp.bot || '';
          const label = isLocalRoot
            ? `#${run.index} · ${traceTitle(tr)}`
            : baseTitle;
          graphSpans.push({
            ...sp,
            id: pid,
            parentSpanId: isLocalRoot ? rootId : prefix + sp.parentSpanId,
            label: isLocalRoot ? label : sp.label,
            originalTraceId: tr.id,
            originalSpanId: sp.id,
            runIndex: run.index,
          });
          spanOriginMap.set(pid, { trace: tr, detail: run.detail, span: sp, runIndex: run.index });
        }
      } else {
        const sid = prefix + 'summary';
        const synthetic = {
          id: sid,
          parentSpanId: rootId,
          kind: 'run',
          status: tr.status || 'done',
          label: `#${run.index} · ${traceTitle(tr)}`,
          bot: tr.bot,
          botName: tr.botName,
          provider: tr.provider,
          model: tr.model,
          ms: run.durMs,
          cost: run.cost,
          usage: tr.usage,
          startedAt: tr.startedAt,
          endedAt: tr.endedAt,
          input: tr.prompt,
          error: tr.error,
          originalTraceId: tr.id,
          originalSpanId: sid,
          runIndex: run.index,
        };
        graphSpans.push(synthetic);
        spanOriginMap.set(sid, { trace: tr, detail: run.detail, span: synthetic, runIndex: run.index });
      }
    }
  }

  return {
    title: resolvedTitle,
    status,
    runCount: runs.length,
    totalMs,
    totalCost,
    totalSpans,
    totalTools,
    totalTurns,
    bots,
    runs,
    graphSpans,
    graphEdges: deriveEdges(graphSpans),
    spanOriginMap,
  };
}
