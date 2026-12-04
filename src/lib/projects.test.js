import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterChatsByProject,
  groupChatsByProject,
  hashProjectId,
  matchesProjectQuery,
  parseDotEnvText,
  slugifyProject,
  summarizeSidebarProjects,
} from './projects.js';

test('slugifyProject normalizes unicode, spaces and limits to 48 chars', () => {
  assert.equal(slugifyProject('Celeste Care'), 'celeste-care');
  assert.equal(slugifyProject('  Atenção API_v2!  '), 'atencao-api-v2');
  assert.equal(slugifyProject('---'), '');
  const long = slugifyProject('a'.repeat(60));
  assert.equal(long.length, 48);
});

test('hashProjectId extracts decoded id from #/projects/:id', () => {
  assert.equal(hashProjectId('#/projects/celeste-care'), 'celeste-care');
  assert.equal(hashProjectId('#/projects/my%20proj?tab=1'), 'my proj');
  assert.equal(hashProjectId('#/projects'), '');
  assert.equal(hashProjectId('#/chat/abc'), '');
});

test('parseDotEnvText parses comments, export, quotes and separates invalid keys', () => {
  const sample = [
    '# comment line',
    '',
    'DATABASE_URL="postgres://localhost/db"',
    "export API_KEY='secret-123'",
    'app_env=production # inline comment',
    '123BAD=nope',
  ].join('\n');
  const { entries, invalid } = parseDotEnvText(sample);
  assert.deepEqual(entries, [
    { key: 'DATABASE_URL', value: 'postgres://localhost/db' },
    { key: 'API_KEY', value: 'secret-123' },
    { key: 'APP_ENV', value: 'production' },
  ]);
  assert.deepEqual(invalid, ['123BAD']);
});

test('groupChatsByProject groups by project with General last and hides empty groups on search', () => {
  const projects = [
    { id: 'alpha', name: 'Alpha', archived: false },
    { id: 'beta', name: 'Beta', archived: false },
    { id: 'old', name: 'Old', archived: true },
  ];
  const chats = [
    { id: 'web:1', title: 'Chat A', projectId: 'alpha' },
    { id: 'web:2', title: 'Chat G' },
  ];
  const normal = groupChatsByProject(chats, projects);
  assert.deepEqual(normal.map((g) => g.id), ['alpha', 'beta', '__general__']);
  assert.equal(normal[0].chats.length, 1);
  assert.equal(normal[1].chats.length, 0);
  assert.equal(normal[2].chats.length, 1);

  const searched = groupChatsByProject([chats[0]], projects, { searching: true });
  assert.deepEqual(searched.map((g) => g.id), ['alpha']);
});

test('matchesProjectQuery matches name, repo, branch and path', () => {
  const p = { id: 'celeste-care', name: 'Celeste Care', description: 'App pediátrico', repo: { fullName: 'cpracideli/celeste-care', branch: 'main' }, workdirRel: 'projects/celeste-care' };
  assert.equal(matchesProjectQuery(p, 'cpracideli'), true);
  assert.equal(matchesProjectQuery(p, 'pediátrico'), true);
  assert.equal(matchesProjectQuery(p, 'projects/celeste'), true);
  assert.equal(matchesProjectQuery(p, 'nonexistent'), false);
});

test('summarizeSidebarProjects excludes archived projects, puts pinned first, and counts chats', () => {
  const projects = [
    { id: 'a', name: 'Alpha', archived: false, pinned: false },
    { id: 'b', name: 'Beta', archived: false, pinned: true },
    { id: 'c', name: 'Old', archived: true, pinned: false },
  ];
  const chats = [
    { id: 'web:1', projectId: 'a' },
    { id: 'web:2', projectId: 'a' },
    { id: 'web:3', projectId: 'c' },
    { id: 'web:4' },
  ];
  const res = summarizeSidebarProjects(projects, chats);
  assert.deepEqual(res.map((x) => [x.project.id, x.chatCount]), [['b', 0], ['a', 2]]);
  assert.deepEqual(filterChatsByProject(chats, '').map((c) => c.id), ['web:1', 'web:2', 'web:3', 'web:4']);
  assert.deepEqual(filterChatsByProject(chats, 'a').map((c) => c.id), ['web:1', 'web:2']);
});
