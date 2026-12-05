import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE, createUser } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { seedUsers, userId } from '../server/seed.ts';

type App = ReturnType<typeof createApp>;

const MEMBER_NAV = [
  { label: 'Home', glyph: '🏠', href: '/', order: 10 },
  { label: 'The Calendar', glyph: '🗓', href: '/calendar', order: 18 },
  { label: 'The Owlery', glyph: '✉', href: '/owlery', order: 40 },
  { label: 'Music', glyph: '♫', href: '/music', order: 61 },
  { label: 'Tasks', glyph: '✅', href: '/tasks', order: 72 },
  { label: 'Groceries', glyph: '🧺', href: '/grocery', order: 74 },
  { label: 'Pensieve', glyph: '🌀', href: '/pensieve', order: 77 },
  { label: 'Family', glyph: '🃏', href: '/family', order: 90 },
];

const EVERYDAY_SEASON = { name: 'base', theme: 'base' };
const BRANDING = {
  houseName: 'The Burrow',
  dailyTitle: 'The Daily Burrow',
  coinName: 'Burrow Koin',
};

const MEMBER_WIDGETS = {
  owlery: { sealed: 0 },
  music: { room: null },
  pensieve: { status: 'not_connected', asOf: null, total: 0, dayYears: [], years: [] },
  tasks: { day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), current_part: expect.stringMatching(/^(morning|afternoon|evening)$/), user_id: userId('Nora'), read_aloud: false, items: expect.any(Array) },
  grocery: { needs: 0 },
  calendar: {
    date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    events: [],
    pill: {
      kind: 'unknown',
      label: 'Daddy',
      until: null,
      until_label: null,
      text: 'Not sure about Daddy — not connected',
    },
    synced_at: null,
    stale: true,
    feeds: [
      {
        id: 'family',
        label: 'Family',
        person: null,
        state: 'not_connected',
        account_email: null,
        last_synced_at: null,
        last_error: null,
        stale: true,
      },
      {
        id: 'work',
        label: 'Daddy · work',
        person: { id: '', name: 'Daddy' },
        state: 'not_connected',
        account_email: null,
        last_synced_at: null,
        last_error: null,
        stale: true,
      },
    ],
  },
};

let tmp: string;

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('guest-rbac')}.sqlite`));
  seedUsers(app.db);
  return app;
}

function request(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string } = {},
): Request {
  const headers: Record<string, string> = {
    host: 'burrow.local',
    origin: 'http://burrow.local',
  };
  if (init.cookie) headers.cookie = init.cookie;
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  return new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

function sessionFor(app: App, id: string, label: string): string {
  const raw = `${rid(label)}${crypto.randomUUID().replaceAll('-', '')}`;
  const at = new Date();
  app.db
    .query(
      `INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      sha256(raw),
      id,
      at.toISOString(),
      new Date(at.getTime() + 60_000).toISOString(),
      'guest-rbac-test',
    );
  return `${COOKIE}=${raw}`;
}

function adminCall(
  app: App,
  cookie: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
) {
  return app.fetch(request(`/api/admin${path}`, { ...init, cookie }));
}

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-guests-rbac-test-'));
});

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('guest RBAC and Keeper API', () => {
  test('zero grants deny every module and the last active keeper remains reachable', async () => {
    const app = freshApp();
    const keeper = sessionFor(app, userId('Alex'), 'keeper');
    const guest = createUser(app.db, {
      name: 'Zero Guest',
      username: 'zero.guest',
      role: 'guest',
      auth_kind: 'password',
      glyph: '🕯',
    });
    const guestCookie = sessionFor(app, guest.id, 'zero-guest');
    expect((await app.fetch(request('/api/m/owlery/mailbox', { cookie: guestCookie }))).status).toBe(403);

    app.db.query("UPDATE users SET role = 'member' WHERE id = ?").run(userId('Sam'));
    const demote = await adminCall(app, keeper, `/people/${userId('Alex')}`, {
      method: 'PATCH',
      body: { role: 'guest' },
    });
    expect(demote.status).toBe(400);
    const disable = await adminCall(app, keeper, `/people/${userId('Alex')}/disable`, {
      method: 'POST',
    });
    expect(disable.status).toBe(400);
    expect(
      app.db.query<{ role: string; disabled_at: string | null }, [string]>(
        'SELECT role, disabled_at FROM users WHERE id = ?',
      ).get(userId('Alex')),
    ).toEqual({ role: 'admin', disabled_at: null });
  });

  test('a member\'s session and home payloads retain the captured pre-guest shape', async () => {
    const app = freshApp();
    const member = sessionFor(app, userId('Nora'), 'member');

    expect(await (await app.fetch(request('/api/session', { cookie: member }))).json()).toEqual({
      user: {
        id: userId('Nora'),
        name: 'Nora',
        glyph: '🐈',
        role: 'member',
        slug: 'nora',
      },
      nav: MEMBER_NAV,
      season: EVERYDAY_SEASON,
      branding: BRANDING,
    });
    expect(await (await app.fetch(request('/api/home', { cookie: member }))).json()).toEqual({
      nav: MEMBER_NAV,
      widgets: MEMBER_WIDGETS,
    });
    app.db.close();
  });
});
