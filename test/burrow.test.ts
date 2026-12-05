import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { openDb, type DB } from '../server/db.ts';
import { allMigrations, MODULES, navigation } from '../server/modules/index.ts';
import { collectExport, writeExport } from '../server/export.ts';
import {
  assertPeopleSetEqual,
  countOf,
  NOT_IN_THE_EXPORT,
  restore,
} from '../server/restore-drill.ts';
import { localStamp, snapshot, tableNames } from '../server/snapshot.ts';
import { FAMILY, seed, userId } from '../server/seed.ts';
import { setSecret } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { MEDIA_DIR, restoreMediaFrom, storeMedia } from '../server/media.ts';

const ROOT = join(import.meta.dir, '..');

let tmp: string;

function freshDb(): DB {
  return openDb(join(tmp, `${rid('db')}.sqlite`), allMigrations());
}

type App = ReturnType<typeof createApp>;
function freshApp(): App {
  return createApp(join(tmp, `${rid('app')}.sqlite`));
}

/** A browser-shaped request: same-origin, JSON body, cookie jar of one. */
function req(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; bearer?: string } = {},
): Request {
  const headers: Record<string, string> = { origin: 'http://burrow.local', host: 'burrow.local' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.cookie) headers['cookie'] = init.cookie;
  if (init.bearer) headers['authorization'] = `Bearer ${init.bearer}`;
  return new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

async function signIn(app: App, name: string, secret: string): Promise<string> {
  const res = await app.fetch(req('/api/session', { method: 'POST', body: { username: name.toLowerCase(), secret } }));
  expect(res.status).toBe(200);
  const setCookie = res.headers.get('set-cookie')!;
  return setCookie.split(';')[0]!;
}

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-test-'));
});
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

// ── Identity ─────────────────────────────────────────────────────────────────

describe('identity', () => {
  test('ISC-35 all six starter family members are seeded, and seeding twice changes nothing', () => {
    const db = freshDb();
    seed(db);
    const first = countOf(db);
    expect(first.users).toBe(6);
    seed(db);
    expect(countOf(db)).toEqual(first);
  });

  test('ISC-35 roles, usernames, and password auth are as decided', () => {
    const db = freshDb();
    seed(db);
    const rows = db.query<{ name: string; username: string; role: string; auth_kind: string }, []>(
      'SELECT name, username, role, auth_kind FROM users',
    ).all();
    const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(byName['Alex']!.role).toBe('admin');
    expect(byName['Sam']!.role).toBe('admin');
    expect(rows.every((row) => row.auth_kind === 'password')).toBe(true);
    expect(byName['Alex']!.username).toBe('alex');
    expect(byName['Nora']!.username).toBe('nora');
    expect(byName['Eli']!.username).toBe('eli');
    expect(['Maya', 'Leo', 'Nora', 'Eli'].every(
      (name) => byName[name]!.role === 'member',
    )).toBe(true);
  });

  test('ISC-36 a password signs Maya in; a wrong one does not', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Maya'), 'copper-willow-42');

    const bad = await app.fetch(req('/api/session', { method: 'POST', body: { username: 'maya', secret: 'nope' } }));
    expect(bad.status).toBe(401);

    const ok = await app.fetch(req('/api/session', { method: 'POST', body: { username: 'maya', secret: 'copper-willow-42' } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ name: 'Maya' });
  });

  test('ISC-37 a password signs Nora in; a wrong one does not', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Nora'), 'correct-passphrase');

    expect((await app.fetch(req('/api/session', { method: 'POST', body: { username: 'nora', secret: 'wrong-passphrase' } }))).status).toBe(401);
    expect((await app.fetch(req('/api/session', { method: 'POST', body: { username: 'nora', secret: 'correct-passphrase' } }))).status).toBe(200);
  });

  test('ISC-38 the cookie is HttpOnly + SameSite=Lax with an expiry', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Alex'), 'lantern-meadow-11');
    const res = await app.fetch(req('/api/session', { method: 'POST', body: { username: 'alex', secret: 'lantern-meadow-11' } }));
    const cookie = res.headers.get('set-cookie')!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toMatch(/Max-Age=\d+/);
  });

  test('ISC-38 logout invalidates server-side, not just in the browser', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Alex'), 'lantern-meadow-11');
    const cookie = await signIn(app, 'Alex', 'lantern-meadow-11');

    expect((await (await app.fetch(req('/api/session', { cookie }))).json()).user).toMatchObject({ name: 'Alex' });
    await app.fetch(req('/api/session', { method: 'DELETE', cookie }));

    // Same cookie value, replayed. The row is gone, so it must not work.
    expect((await (await app.fetch(req('/api/session', { cookie }))).json()).user).toBeNull();
    expect(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM sessions').get()!.n).toBe(0);
  });

  test('ISC-39 one ten-failure password budget stops every further try', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Eli'), 'evening-1234');

    const statuses: number[] = [];
    for (let i = 0; i < 13; i++) {
      const res = await app.fetch(req('/api/session', { method: 'POST', body: { username: 'eli', secret: 'wrong-password' } }));
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10)).toEqual(Array.from({ length: 10 }, () => 401));
    expect(statuses.slice(10)).toEqual([429, 429, 429]);

    // Locked out even with the correct password — otherwise the limit is decorative.
    const right = await app.fetch(req('/api/session', { method: 'POST', body: { username: 'eli', secret: 'evening-1234' } }));
    expect(right.status).toBe(429);
  });

  test('ISC-39 an unknown username still costs an attempt', async () => {
    const app = freshApp();
    seed(app.db);
    await app.fetch(req('/api/session', { method: 'POST', body: { username: 'nobody.local', secret: 'x' } }));
    expect(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM login_attempts').get()!.n).toBe(1);
  });

  test('ISC-40 an admin route refuses a member', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Maya'), 'copper-willow-42');
    await setSecret(app.db, userId('Alex'), 'lantern-meadow-11');

    const kid = await signIn(app, 'Maya', 'copper-willow-42');
    const dad = await signIn(app, 'Alex', 'lantern-meadow-11');

    expect((await app.fetch(req('/api/audit', { cookie: kid }))).status).toBe(403);
    expect((await app.fetch(req('/api/audit', { cookie: dad }))).status).toBe(200);
  });
});

// ── The module contract ──────────────────────────────────────────────────────

describe('module contract', () => {
  test('ISC-41 every module supplies the whole contract', () => {
    for (const m of MODULES) {
      expect(typeof m.id).toBe('string');
      expect(typeof m.title).toBe('string');
      expect(m.nav.href.length).toBeGreaterThan(0);
      expect(Array.isArray(m.migrations)).toBe(true);
      expect(m.routes.length).toBeGreaterThan(0);
      expect(typeof m.widget).toBe('function');
      expect(typeof m.exportContent).toBe('function');
      // No route may be unscoped.
      for (const r of m.routes) expect(r.scope.length).toBeGreaterThan(0);
    }
  });

  test('ISC-42 dropping a module drops its nav, its schema and its export', () => {
    const db = freshDb();
    seed(db);

    expect(navigation().some((n) => n.href === '/owlery')).toBe(true);
    expect(collectExport(db).some((f) => f.path.startsWith('owlery/'))).toBe(true);

    const without = MODULES.filter((m) => m.id !== 'owlery');
    expect(navigation(without).some((n) => n.href === '/owlery')).toBe(false);
    expect(collectExport(db, without).some((f) => f.path.startsWith('owlery/'))).toBe(false);
    expect(allMigrations(without).some((m) => m.name.startsWith('owlery/'))).toBe(false);
    expect(allMigrations().some((m) => m.name.startsWith('owlery/'))).toBe(true);
  });

  test('ISC-207 the member nav has no Keeper entry and an admin viewer gets one', () => {
    // Admin is viewer chrome, not a registered family module.
    expect(navigation(MODULES, { admin: false }).some((n) => n.href === '/admin')).toBe(false);
    expect(navigation(MODULES, { admin: true })).toContainEqual({
      label: 'Keeper',
      glyph: '🗝',
      href: '/admin',
      order: 95,
    });
  });

  test('ISC-42 an unregistered module has no API surface at all', async () => {
    const app = freshApp();
    seed(app.db);
    const res = await app.fetch(req('/api/m/owlery/messages'));
    expect(res.status).toBe(404);
  });

  test('ISC-122 every mutating module route writes an audit row', () => {
    const mutatingRoutes = MODULES.flatMap((module) =>
      module.routes
        .filter((route) => route.method !== 'GET')
        .map((route) => ({ module: module.id, route })),
    );
    expect(mutatingRoutes.length).toBeGreaterThan(0);
    for (const { route } of mutatingRoutes) {
      expect(route.handler.toString()).toContain('audit(');
    }
  });
});

// ── API, agents, audit ───────────────────────────────────────────────────────

describe('api surface', () => {
  test('ISC-44 a token without the write scope is refused', async () => {
    const app = freshApp();
    seed(app.db);
    const token = 'tok_' + rid('x');
    const mid = userId('Nora');
    app.db
      .query(
        'INSERT INTO agent_tokens (id, name, token_hash, scopes, user_id, created_at) VALUES (?,?,?,?,?,?)',
      )
      .run(rid('agt'), 'reader', sha256(token), 'core:read owlery:read', mid, new Date().toISOString());

    const read = await app.fetch(req('/api/m/owlery/mailbox', { bearer: token }));
    expect(read.status).toBe(200);

    const write = await app.fetch(
      req('/api/m/owlery/letters', { method: 'POST', bearer: token, body: { audience: userId('Alex'), body_text: 'hi' } }),
    );
    expect(write.status).toBe(403);
  });

  test('ISC-44 an unknown bearer token is refused outright', async () => {
    const app = freshApp();
    seed(app.db);
    expect((await app.fetch(req('/api/m/owlery/mailbox', { bearer: 'made-up' }))).status).toBe(401);
  });

  test('ISC-45 a mutation writes an audit row; a read does not', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Nora'), 'cathedral-4821');
    const cookie = await signIn(app, 'Nora', 'cathedral-4821');

    const before = app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM audit_log').get()!.n;
    await app.fetch(req('/api/m/owlery/mailbox', { cookie }));
    expect(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM audit_log').get()!.n).toBe(before);

    const sent = app.db.query<{ id: string }, [string]>(
      "SELECT id FROM owlery_letters WHERE audience = ? LIMIT 1",
    ).get(userId('Nora'));
    if (sent) {
      await app.fetch(req(`/api/m/owlery/letters/${sent.id}/open`, { method: 'POST', cookie, body: {} }));
      const row = app.db.query<{ actor: string; action: string }, []>(
        'SELECT actor, action FROM audit_log ORDER BY id DESC LIMIT 1',
      ).get()!;
      expect(row.action).toBe('owlery.letter.open');
      expect(row.actor).toBe(`user:${userId('Nora')}`);
    }
  });

  test('a cross-site mutation is refused even with a valid cookie', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Alex'), 'lantern-meadow-11');
    const cookie = await signIn(app, 'Alex', 'lantern-meadow-11');

    const evil = new Request('http://burrow.local/api/m/owlery/letters', {
      method: 'POST',
      headers: { origin: 'http://evil.example', host: 'burrow.local', cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ audience: userId('Sam'), body_text: 'Pwned' }),
    });
    expect((await app.fetch(evil)).status).toBe(403);
  });

  test('ISC-12 the ambient panel needs no login and offers none', async () => {
    const app = freshApp();
    seed(app.db);
    const res = await app.fetch(req('/api/panel'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body.blocks).length).toBeGreaterThan(0);
  });
});

