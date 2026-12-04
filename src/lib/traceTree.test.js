import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySpanEventToDetail,
  buildConversationAggregate,
  buildSpanTree,
  buildTraceHash,
  compactGraphSpans,
  computeFileStats,
  computeGraphLayout,
  formatDur,
  isBottleneck,
  matchMessageTrace,
  parseTraceHash,
  splitFilePath,
  traceTitle,
  upsertTraceSummary,
} from './traceTree.js';

test('traceTitle strips internal system prompts and falls back to chatTitle', () => {
  assert.equal(
    traceTitle({ prompt: 'Você está conversando com o usuário pelo WhatsApp', chatTitle: 'Deploy painel', bot: 'infra' }),
    'Deploy painel',
  );
  assert.equal(
    traceTitle({ prompt: 'IMPORTANTE: agora você atende um PEDIDO DE OUTRO BOT', botName: '🏛️ Arquiteto' }),
    'Execução · 🏛️ Arquiteto',
  );
  assert.equal(
    traceTitle({ prompt: '  Verifique os logs do container  ', chatTitle: 'Outro' }),
    'Verifique os logs do container',
  );
});

test('upsertTraceSummary keeps running traces first and caps at 100', () => {
  let list = [];
  for (let i = 0; i < 105; i++) {
    list = upsertTraceSummary(list, { id: `tr_${i}`, status: 'done', startedAt: 1000 + i });
  }
  assert.equal(list.length, 100);
  list = upsertTraceSummary(list, { id: 'tr_live', status: 'running', startedAt: 500 });
  assert.equal(list[0].id, 'tr_live');
  assert.equal(list.length, 100);
});

test('applySpanEventToDetail merges span_start, span_update, span_end, and trace_end', () => {
  let detail = {
    id: 'tr_1',
    status: 'running',
    startedAt: 1000,
    spans: [{ id: 'sp_1', parentSpanId: null, kind: 'run', status: 'running', startedAt: 1000 }],
    edges: [],
    fileStats: [],
  };
  detail = applySpanEventToDetail(detail, {
    type: 'span_start',
    traceId: 'tr_1',
    span: { id: 'sp_2', parentSpanId: 'sp_1', kind: 'tool', name: 'read_file', status: 'running', startedAt: 1100, files: ['/a/b.js'], meta: { fileOp: 'read' } },
  });
  assert.equal(detail.spans.length, 2);
  assert.equal(detail.edges.length, 1);
  assert.deepEqual(detail.fileStats, [{ path: '/a/b.js', reads: 1, writes: 0, total: 1 }]);

  detail = applySpanEventToDetail(detail, {
    type: 'span_update',
    traceId: 'tr_1',
    spanId: 'sp_1',
    patch: { model: 'gemini-4-neon' },
  });
  assert.equal(detail.spans[0].model, 'gemini-4-neon');

  detail = applySpanEventToDetail(detail, {
    type: 'span_end',
    traceId: 'tr_1',
    span: { id: 'sp_2', parentSpanId: 'sp_1', kind: 'tool', name: 'edit_file', status: 'done', startedAt: 1100, endedAt: 1500, ms: 400, files: ['/a/b.js'], meta: { fileOp: 'write' } },
    tracePatch: { toolCount: 1, spanCount: 2, cost: 0.01 },
  });
  assert.equal(detail.cost, 0.01);
  assert.equal(detail.spans[1].status, 'done');
  assert.deepEqual(detail.fileStats, [{ path: '/a/b.js', reads: 0, writes: 1, total: 1 }]);

  detail = applySpanEventToDetail(detail, {
    type: 'trace_end',
    trace: { id: 'tr_1', status: 'done', endedAt: 2000, ms: 1000 },
  });
  assert.equal(detail.status, 'done');
  assert.equal(detail.spans.length, 2);
});

test('buildSpanTree respects collapsed subtrees and computeGraphLayout places children left-to-right', () => {
  const spans = [
    { id: 'sp_1', parentSpanId: null, kind: 'run', startedAt: 1000, endedAt: 5000, ms: 4000, status: 'done' },
    { id: 'sp_2', parentSpanId: 'sp_1', kind: 'delegation', startedAt: 1200, endedAt: 4200, ms: 3000, status: 'done' },
    { id: 'sp_3', parentSpanId: 'sp_2', kind: 'tool', name: 'bash', startedAt: 1400, endedAt: 2000, ms: 600, status: 'done' },
    { id: 'sp_4', parentSpanId: 'sp_1', kind: 'tool', name: 'read_file', startedAt: 4300, endedAt: 4600, ms: 300, status: 'done' },
  ];
  const open = buildSpanTree(spans);
  assert.equal(open.rows.length, 4);
  assert.deepEqual(open.rows.map((r) => [r.span.id, r.depth]), [['sp_1', 0], ['sp_2', 1], ['sp_3', 2], ['sp_4', 1]]);

  const collapsed = buildSpanTree(spans, new Set(['sp_2']));
  assert.deepEqual(collapsed.rows.map((r) => r.span.id), ['sp_1', 'sp_2', 'sp_4']);

  const g = computeGraphLayout(spans);
  assert.equal(g.nodes.length, 4);
  assert.equal(g.edges.length, 3);
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  assert.ok(byId.get('sp_1').x < byId.get('sp_2').x);
  assert.ok(byId.get('sp_2').x < byId.get('sp_3').x);
  assert.equal(byId.get('sp_2').x, byId.get('sp_4').x);
  assert.equal(g.edges.find((e) => e.to === 'sp_2').dashed, true);
});

test('bottleneck detection and utility formatters', () => {
  assert.equal(isBottleneck({ ms: 2000, status: 'done' }, 4000, false), true);
  assert.equal(isBottleneck({ ms: 4000, status: 'done' }, 4000, true), false);
  assert.equal(isBottleneck({ ms: 1000, status: 'done' }, 4000, false), false);
  assert.equal(formatDur(350), '350 ms');
  assert.equal(formatDur(1450), '1.5 s');
  assert.equal(formatDur(65000), '1m 5s');
  assert.deepEqual(splitFilePath('/home/node/workspace/a.js'), { base: 'a.js', dir: '/home/node/workspace' });
  assert.deepEqual(computeFileStats([]), []);
});

test('parseTraceHash and buildTraceHash support global and conversation-scoped URLs', () => {
  assert.deepEqual(parseTraceHash('#/command'), { tab: 'overview', chatId: '', scope: 'run', traceId: '' });
  assert.deepEqual(parseTraceHash('#/command/flow/tr_99'), { tab: 'flow', chatId: '', scope: 'run', traceId: 'tr_99' });
  assert.deepEqual(
    parseTraceHash('#/traces?chat=web%3Aabc&scope=chat'),
    { tab: 'flow', chatId: 'web:abc', scope: 'chat', traceId: '' },
  );
  assert.deepEqual(
    parseTraceHash('#/traces?chat=web:abc&scope=run&trace=tr_42'),
    { tab: 'flow', chatId: 'web:abc', scope: 'run', traceId: 'tr_42' },
  );
  assert.deepEqual(
    parseTraceHash('#/command/flow?chat=web:abc&trace=tr_42'),
    { tab: 'flow', chatId: 'web:abc', scope: 'run', traceId: 'tr_42' },
  );
  assert.equal(buildTraceHash({ traceId: 'tr_1' }), '#/command/flow/tr_1');
  assert.equal(buildTraceHash({ chatId: 'web:abc', scope: 'chat' }), '#/command/flow?chat=web%3Aabc&scope=chat');
  assert.equal(
    buildTraceHash({ chatId: 'web:abc', scope: 'run', traceId: 'tr_42' }),
    '#/command/flow?chat=web%3Aabc&scope=run&trace=tr_42',
  );
});

test('matchMessageTrace correlates explicit traceId and assistant timestamps', () => {
  const traces = [
    { id: 'tr_1', startedAt: 1000000, endedAt: 1010000, ms: 10000 },
    { id: 'tr_2', startedAt: 2000000, endedAt: 2045000, ms: 45000 },
  ];
  assert.equal(matchMessageTrace({ traceId: 'tr_custom', at: new Date(1010050).toISOString() }, traces), 'tr_custom');
  assert.equal(matchMessageTrace({ at: new Date(2045120).toISOString(), usage: { ms: 45000 } }, traces), 'tr_2');
  assert.equal(matchMessageTrace({ at: new Date(1010080).toISOString() }, traces), 'tr_1');
  assert.equal(matchMessageTrace({ at: new Date(5000000).toISOString() }, traces), '');
});

test('buildConversationAggregate stacks active durations and merges spans without id collisions', () => {
  const t1 = { id: 'tr_1', chatTitle: 'Auditoria', status: 'done', bot: 'default', bots: ['default', 'design'], startedAt: 1000, endedAt: 5000, ms: 4000, cost: 0.25, spanCount: 2, toolCount: 1, usage: { turns: 2 }, prompt: 'Primeiro passo' };
  const t2 = { id: 'tr_2', chatTitle: 'Auditoria', status: 'done', bot: 'default', bots: ['default', 'frontend'], startedAt: 90000, endedAt: 96000, ms: 6000, cost: 0.5, spanCount: 2, toolCount: 1, usage: { turns: 3 }, prompt: 'Segundo passo' };
  const details = {
    tr_1: { ...t1, spans: [{ id: 'sp_1', parentSpanId: null, kind: 'run', bot: 'default', startedAt: 1000, endedAt: 5000, ms: 4000, status: 'done' }, { id: 'sp_2', parentSpanId: 'sp_1', kind: 'tool', name: 'read_file', startedAt: 1500, endedAt: 2500, ms: 1000, status: 'done' }] },
    tr_2: { ...t2, spans: [{ id: 'sp_1', parentSpanId: null, kind: 'run', bot: 'frontend', startedAt: 90000, endedAt: 96000, ms: 6000, status: 'done' }, { id: 'sp_2', parentSpanId: 'sp_1', kind: 'tool', name: 'edit_file', startedAt: 91000, endedAt: 93000, ms: 2000, status: 'done' }] },
  };
  const agg = buildConversationAggregate([t2, t1], details, 100000);
  assert.equal(agg.runCount, 2);
  assert.equal(agg.totalMs, 10000);
  assert.equal(agg.totalCost, 0.75);
  assert.equal(agg.totalTurns, 5);
  assert.deepEqual(agg.bots, ['default', 'design', 'frontend']);
  assert.equal(agg.runs[0].trace.id, 'tr_1');
  assert.equal(agg.runs[0].offsetMs, 0);
  assert.equal(agg.runs[1].trace.id, 'tr_2');
  assert.equal(agg.runs[1].offsetMs, 4000);
  assert.equal(agg.graphSpans.length, 5); // 1 root + 4 spans
  assert.equal(agg.graphEdges.length, 4);
  assert.equal(agg.spanOriginMap.get('tr_2::sp_2').trace.id, 'tr_2');
});

test('compactGraphSpans groups >=2 sibling leaf tools, preserves single tools, structural nodes and non-leaf tools', () => {
  const spans = [
    { id: 'r1', parentSpanId: null, kind: 'run', status: 'done', startedAt: 1000, endedAt: 9000, ms: 8000 },
    // 5 Bash, 4 Read, 2 Edit, 1 Grep under r1 (12 leaf tools)
    { id: 't1', parentSpanId: 'r1', kind: 'tool', name: 'Bash', status: 'done', startedAt: 1200, endedAt: 1400, ms: 200 },
    { id: 't2', parentSpanId: 'r1', kind: 'tool', name: 'Read', status: 'done', startedAt: 1100, endedAt: 1200, ms: 100 },
    { id: 't3', parentSpanId: 'r1', kind: 'tool', name: 'Bash', status: 'done', startedAt: 1500, endedAt: 1700, ms: 200 },
    { id: 't4', parentSpanId: 'r1', kind: 'tool', name: 'Read', status: 'done', startedAt: 1800, endedAt: 1900, ms: 100 },
    { id: 't5', parentSpanId: 'r1', kind: 'tool', name: 'Bash', status: 'done', startedAt: 2000, endedAt: 2200, ms: 200 },
    { id: 't6', parentSpanId: 'r1', kind: 'tool', name: 'Read', status: 'done', startedAt: 2300, endedAt: 2400, ms: 100 },
    { id: 't7', parentSpanId: 'r1', kind: 'tool', name: 'Bash', status: 'done', startedAt: 2500, endedAt: 2700, ms: 200 },
    { id: 't8', parentSpanId: 'r1', kind: 'tool', name: 'Read', status: 'done', startedAt: 2800, endedAt: 2900, ms: 100 },
    { id: 't9', parentSpanId: 'r1', kind: 'tool', name: 'Bash', status: 'done', startedAt: 3000, endedAt: 3200, ms: 200 },
    { id: 't10', parentSpanId: 'r1', kind: 'tool', name: 'Edit', status: 'done', startedAt: 3300, endedAt: 3400, ms: 100 },
    { id: 't11', parentSpanId: 'r1', kind: 'tool', name: 'Edit', status: 'done', startedAt: 3500, endedAt: 3600, ms: 100 },
    { id: 't12', parentSpanId: 'r1', kind: 'tool', name: 'Grep', status: 'done', startedAt: 3700, endedAt: 3800, ms: 100 },
    // Delegation under r1 with only 1 leaf tool (must stay individual)
    { id: 'd1', parentSpanId: 'r1', kind: 'delegation', status: 'done', startedAt: 4000, endedAt: 6000, ms: 2000 },
    { id: 'dt1', parentSpanId: 'd1', kind: 'tool', name: 'Read', status: 'done', startedAt: 4200, endedAt: 4500, ms: 300 },
    // Tool with a child (not a leaf -> must not be grouped)
    { id: 'tp', parentSpanId: 'r1', kind: 'tool', name: 'WrapperTool', status: 'done', startedAt: 6500, endedAt: 7500, ms: 1000 },
    { id: 'tc', parentSpanId: 'tp', kind: 'tool', name: 'InnerTool', status: 'done', startedAt: 6600, endedAt: 6900, ms: 300 },
  ];

  const res = compactGraphSpans(spans);
  const group = res.spans.find((s) => s.id === '__tool_group__:r1');
  assert.ok(group);
  assert.equal(group.isToolGroup, true);
  assert.equal(group.parentSpanId, 'r1');
  assert.equal(group.kind, 'tool');
  assert.equal(group.toolCount, 12);
  assert.equal(group.label, '12 tools');
  assert.equal(group.summary, 'Bash (5), Read (4), +3');
  assert.equal(group.status, 'done');
  assert.equal(group.startedAt, 1100);
  assert.equal(group.endedAt, 3800);
  assert.equal(group.ms, 1700);
  assert.equal(group.groupedSpans[0].id, 't2'); // temporal order
  assert.equal(group.groupedSpans[11].id, 't12');

  // r1 + group + d1 + dt1 + tp + tc = 6 spans
  assert.equal(res.spans.length, 6);
  assert.ok(res.spans.some((s) => s.id === 'd1'));
  assert.ok(res.spans.some((s) => s.id === 'dt1'));
  assert.ok(res.spans.some((s) => s.id === 'tp'));
  assert.ok(res.spans.some((s) => s.id === 'tc'));
  assert.ok(res.edges.some((e) => e.from === 'r1' && e.to === '__tool_group__:r1'));

  // Respects expandedGroupIds
  const expanded = compactGraphSpans(spans, null, new Set(['__tool_group__:r1']));
  assert.equal(expanded.spans.some((s) => s.isToolGroup), false);
  assert.equal(expanded.spans.length, spans.length);
});

test('compactGraphSpans aggregates status priority running > error > done', () => {
  const base = [{ id: 'r1', parentSpanId: null, kind: 'run', status: 'running', startedAt: 1000 }];

  const withRunning = compactGraphSpans([
    ...base,
    { id: 't1', parentSpanId: 'r1', kind: 'tool', name: 'Bash', status: 'error', startedAt: 1100, endedAt: 1300, ms: 200 },
    { id: 't2', parentSpanId: 'r1', kind: 'tool', name: 'Read', status: 'running', startedAt: 1400 },
  ]);
  const gRun = withRunning.spans.find((s) => s.isToolGroup);
  assert.equal(gRun.status, 'running');
  assert.equal(gRun.endedAt, null);

  const withError = compactGraphSpans([
    ...base,
    { id: 't1', parentSpanId: 'r1', kind: 'tool', name: 'Bash', status: 'done', startedAt: 1100, endedAt: 1300, ms: 200 },
    { id: 't2', parentSpanId: 'r1', kind: 'tool', name: 'Read', status: 'error', startedAt: 1400, endedAt: 1600, ms: 200 },
  ]);
  const gErr = withError.spans.find((s) => s.isToolGroup);
  assert.equal(gErr.status, 'error');
  assert.equal(gErr.endedAt, 1600);
});

test('computeGraphLayout with compact: true produces smaller nodes and total height', () => {
  const spans = [
    { id: 'r1', parentSpanId: null, kind: 'run', status: 'done', startedAt: 1000, endedAt: 5000, ms: 4000 },
    { id: 't1', parentSpanId: 'r1', kind: 'tool', name: 'Bash', status: 'done', startedAt: 1100, endedAt: 1500, ms: 400 },
    { id: 't2', parentSpanId: 'r1', kind: 'tool', name: 'Read', status: 'done', startedAt: 1600, endedAt: 2000, ms: 400 },
    { id: 't3', parentSpanId: 'r1', kind: 'tool', name: 'Edit', status: 'done', startedAt: 2100, endedAt: 2500, ms: 400 },
    { id: 't4', parentSpanId: 'r1', kind: 'tool', name: 'Grep', status: 'done', startedAt: 2600, endedAt: 3000, ms: 400 },
    { id: 't5', parentSpanId: 'r1', kind: 'tool', name: 'Bash', status: 'done', startedAt: 3100, endedAt: 3500, ms: 400 },
  ];
  const normal = computeGraphLayout(spans);
  const compact = computeGraphLayout(spans, null, { compact: true });
  const compacted = compactGraphSpans(spans);
  const compactGrouped = computeGraphLayout(compacted.spans, compacted.edges, { compact: true });

  const normRun = normal.nodes.find((n) => n.id === 'r1');
  const compRun = compact.nodes.find((n) => n.id === 'r1');
  const compTool = compact.nodes.find((n) => n.id === 't1');
  assert.equal(normRun.w, 192);
  assert.equal(normRun.h, 58);
  assert.equal(compRun.w, 158);
  assert.equal(compRun.h, 46);
  assert.equal(compTool.w, 148);
  assert.equal(compTool.h, 36);
  assert.ok(compact.height < normal.height);
  assert.ok(compact.width < normal.width);
  assert.ok(compactGrouped.height <= compact.height);
  assert.equal(compactGrouped.nodes.length, 2);
});
