import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BurrowModule, Ctx, PanelApiCtx } from '../../module.ts';
import type { DB } from '../../db.ts';
import { actorPerson, actorRef, getUser, keeperPerson } from '../../actor.ts';
import { audit } from '../../audit.ts';
import { namePeople } from '../../lib/guests.ts';
import { badRequest, forbidden, HttpError, json, notFound, matchPath } from '../../lib/http.ts';
import { isProvidedHabit } from '../../daily-habits.ts';
import { now, sha256 } from '../../lib/ids.ts';
import { dayOf, shiftDay } from '../calendar/time.ts';
import { validTaskDay } from './rules.ts';
import { assigned, currentPart, occurrenceDefinition, occurrenceVersion, dueFor, editedTask, eventsFor, family, folded, listFor, objectBody, person, saveTask, streakFor, taskById, taskParts, tasksIn, todayKey, type Part } from './model.ts';
import { seedTasks } from './seed.ts';
import { openWall, setPin, wallActor } from './pin.ts';
import { readAloud } from './prefs.ts';
import { narrateTask, taskAudio } from './voice.ts';
import { exportTasks, restoreTasks } from './restore.ts';
import { koinVia, paidNet, settleKoin } from './koin.ts';
import { koinRoutes, refuseAgentKoinArchive, refuseAgentKoinEdit, refuseAgentPin } from './koin-routes.ts';
import { koinBoardOf, koinStory } from './koin-wall.ts';
import { askForItem, parentAsks, wallShop } from './koin-shop.ts';
import { earnsKoin } from './koin-pay.ts';
import { inNets } from '../../lib/nets.ts';

function parent(ctx: Ctx): string {
  if (ctx.actor.kind === 'agent' && !ctx.actor.scopes.includes('tasks:keeper'))
    throw forbidden('this needs the tasks:keeper scope');
  const id = keeperPerson(ctx.db, ctx.actor), live = getUser(ctx.db, id);
  if (!live || live.disabled_at || live.role !== 'admin')
    throw forbidden('that one is for grown-ups');
  return id;
}
function viewer(ctx: Ctx, asked?: unknown): string {
  const id = actorPerson(ctx.actor);
  if (!id)
    throw forbidden('a family person must be bound to this request');
  person(ctx.db, id);
  if (asked !== undefined && asked !== null && asked !== '' && asked !== id) {
    parent(ctx);
    return person(ctx.db, asked);
  }
  return id;
}
function publicTask(task: ReturnType<typeof taskById>) {
  const { worth: _private, ...rest } = task;
  return rest;
}
/**
 * Her list's read at the wall, behind her PIN, says how many things in the shop she can get now (wall beats F9,
 * the shop door on her card: "4 things you can get"), by the shop's own rule (wallShop's `can`). Only for a girl who
 * earns; the login-free board never carries it.
 */
function shopCount(db: DB, user: string): { shop_can_get?: number } {
  return earnsKoin(db, user) ? { shop_can_get: wallShop(db, user).items.filter((item) => item.can).length } : {};
}
function todayPayload(db: DB, user: string, at = Date.now()) { const day = dayOf(at); return { day, current_part: currentPart(at), user_id: user, read_aloud: readAloud(db, user), items: listFor(db, user, day, at) }; }
function keeperPayload(ctx: Ctx) {
  const keeper = parent(ctx);
  const people = namePeople(ctx.db, family(ctx.db), keeper), user = person(ctx.db, ctx.url.searchParams.get('user') || people.find(p => p.role === 'member')?.id);
  const today = todayKey();
  return { people: people.map(({ id, name, glyph }) => ({ id, name, glyph })), user_id: user, today: todayPayload(ctx.db, user), week: Array.from({ length: 7 }, (_, i) => { const day = shiftDay(today, i); return { day, items: listFor(ctx.db, user, day) }; }), tasks: tasksIn(ctx.db).map(publicTask), read_aloud: readAloud(ctx.db, user), pin_set: !!ctx.db.query('SELECT 1 FROM tasks_pins WHERE user_id=?').get(user) };
}
function familyPayload(ctx: Ctx) {
  const keeper = parent(ctx);
  const at = Date.now(), day = dayOf(at);
  const all = namePeople(ctx.db, family(ctx.db), keeper).map(({ id, name, glyph, role }) => ({
    id, name, glyph, role, items: listFor(ctx.db, id, day, at),
  }));
  const listed = [...all.filter(p => p.role === 'member'), ...all.filter(p => p.role !== 'member' && p.items.length > 0)];
  return { day, current_part: currentPart(at), lists: listed.map(({ id, name, glyph, items }) => {
    type Item = typeof items[number];
    const group = (selected: Item[]) => {
      const groups = new Map<string, { id: string; name: string; picture: string; parts: { part: Part; state: Item['state'] }[] }>();
      // listFor prioritises open/current parts; restore chronological order within a task.
      for (const part of ['morning', 'afternoon', 'evening', 'anytime'] as const) {
        for (const item of selected.filter(item => item.part === part)) {
          let row = groups.get(item.id);
          if (!row) { row = { id: item.id, name: item.name, picture: item.picture, parts: [] }; groups.set(item.id, row); }
          row.parts.push({ part, state: item.state });
        }
      }
      return [...groups.values()];
    };
    return {
      id, name, glyph, done: items.filter(item => item.done).length, total: items.length,
      habits: group(items.filter(item => item.habit)).map(task => {
        const item = items.find(item => item.id === task.id)!;
        // A habit another module keeps carries where it lives; a parent opens it there, never in the task editor.
        return { ...task, streak: 'streak' in item ? item.streak ?? 0 : 0, href: item.href };
      }),
      open: items.filter(item => !item.done && !item.habit).map(item => ({ id: item.id, name: item.name, picture: item.picture, part: item.part, sent_back: item.state === 'sent_back' })),
    };
  }) };
}
function recordPayload(ctx: Ctx) {
  parent(ctx);
  const user = person(ctx.db, ctx.url.searchParams.get('user'));
  const days = Array.from({ length: 14 }, (_, i) => shiftDay(todayKey(), i - 13));
  const tasks = tasksIn(ctx.db).map(task => {
    const cells = days.map(day => {
      const version = occurrenceDefinition(ctx.db, task, user, day);
      if (!version || !dueFor(ctx.db, version, user, day))
        return { day, state: 'not_due' as const, parts: [] };
      const parts = taskParts(version).map(part => ({ part, ...folded(version, eventsFor(ctx.db, version, user, day, part)) }));
      const pardon = ctx.db.query<{
        by_person: string;
        at: string;
      }, [
        string,
        string,
        string
      ]>('SELECT by_person,at FROM tasks_pardons WHERE task_id=? AND user_id=? AND day=?').get(task.id, user, day);
      return { day, state: pardon ? 'pardoned' as const : parts.every(p => p.done) ? 'done' as const : parts.some(p => p.sent_back) ? 'sent_back' as const : 'not_done' as const, parts, pardon: pardon ?? null };
    });
    return { id: task.id, name: task.name, picture: task.picture, habit: task.habit, streak: task.habit ? streakFor(ctx.db, task, user, todayKey()) : null, cells };
  }).filter(task => task.cells.some(c => c.state !== 'not_due'));
  return { user_id: user, days, tasks };
}
/**
 * A habit another module keeps (the Remembrall task) ticks itself when its work is done: no tap,
 * PIN, agent or voice may tick, untick, step, send back or pardon it (ISC-94, ISC-112).
 */
function refuseProvided(id: unknown): void {
  if (isProvidedHabit(id))
    throw new HttpError(409, 'this one ticks itself when its work is done', 'ticks_itself');
}
function markTarget(ctx: Ctx, b: Record<string, unknown>, allowPast = false) {
  refuseProvided(b.task_id);
  const user = viewer(ctx, b.user_id), day = b.day ?? todayKey();
  if (!validTaskDay(day) || day > todayKey() || (!allowPast && day !== todayKey()) || (allowPast && day < shiftDay(todayKey(), -13)))
    throw badRequest(allowPast ? 'choose a day in the two-week record' : 'tick today only');
  const current = taskById(ctx.db, String(b.task_id));
  if(current.archived_at&&!allowPast)throw badRequest('that task is archived');
  if(!allowPast&&!assigned(current,user,day))throw badRequest('that task is not on their list today');
  const occurrence=occurrenceVersion(ctx.db,current,user,day,allowPast),task=occurrence?.task,part=b.part??'anytime';
  if (!task)
    throw badRequest('that task is not on their list that day');
  // A send-back also reaches a part that was paid Burrow Koin under an earlier shape of
  // the task, so that earn can always be taken back (ISC-149).
  const paidPart = allowPast && typeof part === 'string' && paidNet(ctx.db, task.id, user, day, part as Part) > 0;
  if (!(taskParts(task).includes(part as Part) || paidPart) || !dueFor(ctx.db, task, user, day))
    throw badRequest('that task is not on their list today');
  const by = actorPerson(ctx.actor)!;
  if (b.step_id !== undefined && !task.steps.some(s => s.id === b.step_id))
    throw badRequest('choose a task step');
  return { task, version_seq:occurrence!.seq, user, day, part: part as Part, by };
}
function mark(ctx: Ctx, b: Record<string, unknown>, kind: 'mark' | 'step' | 'send_back') {
  if (kind === 'send_back')
    parent(ctx);
  const { task, version_seq, user, day, part, by } = markTarget(ctx, b, kind === 'send_back');
  if (kind === 'step' && typeof b.step_id !== 'string')
    throw badRequest('choose a task step');
  if (kind !== 'send_back' && typeof b.done !== 'boolean')
    throw badRequest('done must be true or false');
  if (b.note !== undefined && (typeof b.note !== 'string' || b.note.length > 240))
    throw badRequest('keep the note under 240 characters');
  const event = Number(ctx.db.query('INSERT INTO tasks_events(task_id,version_seq,user_id,day,part,kind,step_id,done,note,by_person,actor,at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(task.id,version_seq, user, day, part, kind, typeof b.step_id === 'string' ? b.step_id : null, kind === 'send_back' ? 0 : Number(b.done), kind === 'send_back' && typeof b.note === 'string' ? b.note : null, by, actorRef(ctx.actor), now()).lastInsertRowid);
  // Burrow Koin rides the tick, in the same transaction (ISC-77): earned once, taken back exactly.
  settleKoin(ctx.db, { task, user, day, part, eventSeq: event, by, actor: actorRef(ctx.actor), via: koinVia(ctx) });
  return { user, task_id: task.id, ...todayPayload(ctx.db, user) };
}
const routes: BurrowModule['routes'] = [
  { method: 'GET', path: '/today', scope: 'tasks:read', handler: ctx => todayPayload(ctx.db, viewer(ctx, ctx.url.searchParams.get('user'))) },
  { method: 'GET', path: '/keeper', scope: 'tasks:read', admin: true, handler: keeperPayload },
  // Her own Burrow Koin page (ISC-87): herself, or a parent asking for her; behind her PIN at the wall the proxy pins it to her list.
  { method: 'GET', path: '/koin', scope: 'tasks:read', handler: ctx => {
      const before = ctx.url.searchParams.get('before');
      if (before !== null && !/^[1-9][0-9]{0,15}$/.test(before)) throw badRequest('before is a row number');
      return koinStory(ctx.db, viewer(ctx, ctx.url.searchParams.get('user')), before === null ? null : Number(before));
    } },
  { method: 'GET', path: '/family', scope: 'tasks:read', admin: true, handler: familyPayload },
  { method: 'GET', path: '/record', scope: 'tasks:read', admin: true, handler: recordPayload },
  { method: 'POST', path: '/tasks', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      parent(ctx);
      const b = objectBody(await ctx.body());
      return ctx.db.transaction(() => { parent(ctx); const task = editedTask(ctx.db, b); refuseAgentKoinEdit(ctx, b, null, task); saveTask(ctx.db, task); audit(ctx.db, ctx.actor, 'tasks.add', task.id, {}); return publicTask(task); }).immediate();
    } },
  { method: 'PATCH', path: '/tasks/:id', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      parent(ctx);
      const b = objectBody(await ctx.body());
      return ctx.db.transaction(() => { parent(ctx); const old = taskById(ctx.db, ctx.params.id!), task = editedTask(ctx.db, b, old); refuseAgentKoinEdit(ctx, b, old, task); saveTask(ctx.db, task); audit(ctx.db, ctx.actor, 'tasks.edit', task.id, {}); return publicTask(task); }).immediate();
    } },
  { method: 'POST', path: '/tasks/:id/assign', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      parent(ctx);
      const b = objectBody(await ctx.body());
      if (Object.keys(b).some(k => !['who', 'mode', 'start_person'].includes(k)))
        throw badRequest('choose who does it');
      return ctx.db.transaction(() => { parent(ctx); const old = taskById(ctx.db, ctx.params.id!), task = editedTask(ctx.db, b, old); refuseAgentKoinEdit(ctx, b, old, task); saveTask(ctx.db, task); audit(ctx.db, ctx.actor, 'tasks.assign', task.id, {}); return publicTask(task); }).immediate();
    } },
  { method: 'POST', path: '/tasks/:id/archive', scope: 'tasks:write', admin: true, handler: ctx => {
      parent(ctx);
      return ctx.db.transaction(() => { parent(ctx); const old = taskById(ctx.db, ctx.params.id!); refuseAgentKoinArchive(ctx, old); const task = { ...old, archived_at: now() }; saveTask(ctx.db, task); audit(ctx.db, ctx.actor, 'tasks.archive', task.id, {}); return { ok: true }; }).immediate();
    } },
  ...(['mark', 'step', 'send_back'] as const).map(kind => ({ method: 'POST' as const, path: kind === 'mark' ? '/marks' : kind === 'step' ? '/steps' : '/send-backs', scope: 'tasks:write', ...(kind === 'send_back' ? { admin: true } : {}), handler: async (ctx: Ctx) => {
      const b = objectBody(await ctx.body());
      const marked = ctx.db.transaction(() => { const result = mark(ctx, b, kind); audit(ctx.db, ctx.actor, `tasks.${kind}`, result.task_id, { for: result.user, day: b.day ?? todayKey(), part: b.part ?? 'anytime' }); return result; }).immediate();
      return marked;
    } })),
  { method: 'POST', path: '/pardons', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      const by = parent(ctx), b = objectBody(await ctx.body());
      refuseProvided(b.task_id);
      const user = person(ctx.db, b.user_id), day = b.day;
      if (!validTaskDay(day) || day > todayKey())
        throw badRequest('choose a due day through today');
      const task = taskById(ctx.db, String(b.task_id)), version = occurrenceDefinition(ctx.db, task, user, day);
      if (!version || !dueFor(ctx.db, version, user, day))
        throw badRequest('choose one of their due days');
      return ctx.db.transaction(() => { parent(ctx); ctx.db.query('INSERT OR IGNORE INTO tasks_pardons(task_id,user_id,day,by_person,at) VALUES (?,?,?,?,?)').run(task.id, user, day, by, now()); audit(ctx.db, ctx.actor, 'tasks.pardon', task.id, { for: user, day }); return { ok: true }; }).immediate();
    } },
  { method: 'DELETE', path: '/pardons', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      parent(ctx);
      const b = objectBody(await ctx.body()), user = person(ctx.db, b.user_id);
      if (!validTaskDay(b.day) || b.day > todayKey())
        throw badRequest('choose a past day');
      return ctx.db.transaction(() => { parent(ctx); ctx.db.query('DELETE FROM tasks_pardons WHERE task_id=? AND user_id=? AND day=?').run(String(b.task_id), user, b.day as string); audit(ctx.db, ctx.actor, 'tasks.pardon.undo', String(b.task_id), { for: user, day: b.day }); return { ok: true }; }).immediate();
    } },
  { method: 'POST', path: '/people/:id/pin', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      parent(ctx);
      // A PIN opens a girl's list and her shop: no agent token sets one (ISC-147). A parent's PIN at the wall still does (ISC-134).
      refuseAgentPin(ctx);
      const b = objectBody(await ctx.body());
      await setPin(ctx.db, ctx.params.id!, b.pin, () => parent(ctx));
      audit(ctx.db, ctx.actor, 'tasks.pin.set', ctx.params.id!, {});
      return { ok: true };
    } },
  { method: 'PATCH', path: '/people/:id', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      parent(ctx);
      const user = person(ctx.db, ctx.params.id), b = objectBody(await ctx.body());
      if (typeof b.read_aloud !== 'boolean' || Object.keys(b).length !== 1)
        throw badRequest('set read_aloud to true or false');
      return ctx.db.transaction(() => { parent(ctx); ctx.db.query('INSERT INTO tasks_people(user_id,read_aloud) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET read_aloud=excluded.read_aloud').run(user, Number(b.read_aloud)); audit(ctx.db, ctx.actor, 'tasks.preference', user, {}); return { ok: true }; }).immediate();
    } },
  { method: 'POST', path: '/tasks/:id/narration', scope: 'tasks:read', handler: async (ctx) => {
      const user = viewer(ctx, ctx.url.searchParams.get('user')), task = taskById(ctx.db, ctx.params.id!);
      if (task.archived_at || !readAloud(ctx.db, user) || !dueFor(ctx.db, task, user, todayKey()))
        throw forbidden('read aloud is not on for this list');
      const result = await narrateTask(ctx.db, task.id,user);
      audit(ctx.db, ctx.actor, 'tasks.narration', task.id, {});
      return result.payload;
    } },
  { method: 'GET', path: '/tasks/:id/audio', scope: 'tasks:read', handler: ctx => {
      const user = viewer(ctx, ctx.url.searchParams.get('user')), task = taskById(ctx.db, ctx.params.id!);
      if (task.archived_at || !readAloud(ctx.db, user) || !dueFor(ctx.db, task, user, todayKey()))
        throw forbidden('read aloud is not on for this list');
      return taskAudio(ctx.db, task.id,user);
    } },
];
// Each list carries her Burrow Koin for the home board (koin-wall.ts): her balance and her newest row only when it is an earn.
function board(db: DB, at = Date.now()) { const day = dayOf(at); return { day, current_part: currentPart(at), lists: namePeople(db, family(db), null).filter(p => p.role === 'member').map(({ id, name, glyph }) => ({ id, name, glyph, items: listFor(db, id, day, at, true), koin: koinBoardOf(db, id) })) }; }
async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/today')
    return json(board(ctx.db));
  if (ctx.method === 'POST' && ctx.subPath === '/open') {
    const b = objectBody(await ctx.body());
    const opened = await openWall(ctx.db, person(ctx.db, b.user_id), b.pin);
    audit(ctx.db, { kind: 'anon', scopes: [] }, 'tasks.wall.open', String(b.user_id), { state: opened.state });
    return json(opened);
  }
  // Burrow Koin's shop behind her PIN (release G4). Asking is the one wall write: it answers only the
  // wall's own networks (BURROW_WALL_NETS, refused while unset; app.ts has already refused the public
  // door), and only her own PIN asks, never a parent's PIN opening her list.
  if (ctx.subPath === '/koin/requests' && ctx.method === 'POST') {
    if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw notFound();
    const wall = wallActor(ctx.db, ctx.req);
    if (wall.parent || wall.actor.kind !== 'user' || wall.actor.user.id !== wall.user) throw forbidden('they ask with their own PIN');
    const b = objectBody(await ctx.body());
    // The ask carries the price she saw, so a price changed under her tap is never held (koin-shop.ts).
    // It carries the name she saw as well, so a thing renamed under her tap at the same price is never held either.
    if (Object.keys(b).some(k => k !== 'item_id' && k !== 'request_key' && k !== 'price' && k !== 'name') || typeof b.item_id !== 'string' || typeof b.request_key !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(b.request_key)
      || typeof b.price !== 'number' || !Number.isInteger(b.price) || b.price < 1 || (b.name !== undefined && typeof b.name !== 'string'))
      throw badRequest('send the item, the price you saw and a key for this request');
    const asked = { user: wall.user, item_id: b.item_id, key: b.request_key, price: b.price, name: b.name as string | undefined, actor: actorRef(wall.actor) };
    return json(ctx.db.transaction(() => {
      const fresh = wallActor(ctx.db, ctx.req);
      if (fresh.parent || fresh.user !== wall.user) throw forbidden('they ask with their own PIN');
      const answer = askForItem(ctx.db, asked);
      audit(ctx.db, wall.actor, 'tasks.koin.request', wall.user, { for: wall.user, item: asked.item_id, ...('seq' in answer ? { seq: answer.seq } : {}), result: answer.state });
      return { ...answer, shop: wallShop(ctx.db, wall.user) };
    }).immediate());
  }
  if (ctx.subPath === '/koin/shop' && ctx.method === 'GET')
    return json(wallShop(ctx.db, wallActor(ctx.db, ctx.req).user));
  const known = ctx.subPath === '/list' || ctx.subPath === '/touch' || ctx.subPath === '/close' || routes.some(r => r.method === ctx.method && matchPath(r.path, ctx.subPath));
  if (!known)
    return null;
  let wall = wallActor(ctx.db, ctx.req);
  if (ctx.method === 'GET' && ctx.subPath === '/list')
    return json({ ...todayPayload(ctx.db, wall.user), parent: wall.parent, ...shopCount(ctx.db, wall.user) });
  if (ctx.method === 'POST' && ctx.subPath === '/touch') {
    // A transient keepalive carries no family decision to audit.
    return json({ expires_in: 60 });
  }
  if (ctx.method === 'DELETE' && ctx.subPath === '/close') {
    ctx.db.query('DELETE FROM tasks_wall_sessions WHERE token_hash=?').run(sha256(ctx.req.headers.get('x-burrow-wall-session')!));
    audit(ctx.db, wall.actor, 'tasks.wall.close', wall.user, {});
    return json({ ok: true });
  }
  const route = routes.find(r => r.method === ctx.method && matchPath(r.path, ctx.subPath));
  if (!route)
    throw notFound();
  if (route.admin && !wall.parent)
    throw forbidden('a parent opens the editing page');
  const bodyless=route.path==='/tasks/:id/archive'||route.path==='/tasks/:id/narration';
  const b = ctx.method === 'GET' ? {} : objectBody(await ctx.body({optional:bodyless}));
  wall = wallActor(ctx.db, ctx.req);
  if (!wall.parent && typeof b.user_id === 'string' && b.user_id !== wall.user)
    throw forbidden('tick your own list');
  if (!wall.parent && !['/marks', '/steps'].includes(ctx.subPath) && ctx.method !== 'GET' && !ctx.subPath.endsWith('/narration'))
    throw forbidden('open your own list');
  const url = new URL(ctx.req.url);
  if (!wall.parent || ctx.subPath.endsWith('/narration') || ctx.subPath.endsWith('/audio'))
    url.searchParams.set('user', wall.user);
  // PIN-opened identity is the actor; the handler owns the ordinary audit row.
  const result = await route.handler({ db: ctx.db, actor: wall.actor, req: ctx.req, url, ip: ctx.ip, params: matchPath(route.path, ctx.subPath)!, body: async <T>() => ({ ...b, ...(!wall.parent ? { user_id: wall.user } : {}) }) as T });
  if (result instanceof Response)
    return result;
  if (ctx.subPath.endsWith('/narration') && result && typeof result === 'object' && 'audio' in result)
    return json({ ...result, audio: String(result.audio).replace('/api/m/tasks/', '/api/panel/m/tasks/') });
  return json(result);
}
export const tasks: BurrowModule = { id: 'tasks', title: 'Tasks', nav: { label: 'Tasks', glyph: '✅', href: '/tasks', order: 72 }, migrations: [{ name: 'tasks/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8'), afterSchema: db=>{
  // Core 006 owns grants. Legacy rehearsals apply module table SQL before
  // that core migration, so retire its obsolete grants only after the schema.
  db.query("DELETE FROM module_grants WHERE module_id='chores'").run();
  seedTasks(db);
} }, { name: 'tasks/002_zone_mode.sql', sql: readFileSync(join(import.meta.dir, 'zone-schema.sql'), 'utf8') }, { name: 'tasks/003_zone_lock.sql', sql: readFileSync(join(import.meta.dir, 'zone-lock-schema.sql'), 'utf8') },
  // Burrow Koin (wall beats F9): the name held for it in server/modules/reserved-migrations.ts.
  { name: 'tasks/005_koin.sql', sql: readFileSync(join(import.meta.dir, 'koin-schema.sql'), 'utf8') }],
  // Burrow Koin's phone routes are served beside these but are not in `routes`, the list the wall's
  // proxy above searches, so none of them answers through /api/panel (koin-routes.ts, lock 1).
  routes: [...routes, ...koinRoutes], widget: ({ db, userId, today }) => {
    const base = todayPayload(db, userId, today.getTime());
    const u = getUser(db, userId);
    const isParent = !!u && !u.disabled_at && u.role === 'admin';
    return isParent ? { ...base, koin_asks_waiting: parentAsks(db, today.getTime()).waiting.length } : base;
  }, panel: ({ db, today }) => board(db, today.getTime()), panelApi, exportContent: exportTasks, restore: restoreTasks,
};
export type TasksKeeperPayload = ReturnType<typeof keeperPayload>;
export type TasksFamilyPayload = ReturnType<typeof familyPayload>;
export type TasksRecordPayload = ReturnType<typeof recordPayload>;
export type SavedTask = ReturnType<typeof publicTask>;
