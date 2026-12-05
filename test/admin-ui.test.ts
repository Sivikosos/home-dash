import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ageSince,
  bulkConfirmation,
  createDraftAfterNameChange,
  GuestAccessFields,
  guestModuleOptions,
  LadderRungRow,
  ladderRungPresentation,
  labelsForScopes,
  visibleScopeOptions,
} from '../client/src/screens/Admin.tsx';
import type {
  AdminBulkAction,
  AdminPerson,
  LadderRung,
  ScopeOption,
} from '../client/src/api.ts';

const adminSource = readFileSync(
  new URL('../client/src/screens/Admin.tsx', import.meta.url),
  'utf8',
);
const apiSource = readFileSync(new URL('../client/src/api.ts', import.meta.url), 'utf8');
const appSource = readFileSync(new URL('../client/src/App.tsx', import.meta.url), 'utf8');
const homeSource = readFileSync(new URL('../client/src/screens/Home.tsx', import.meta.url), 'utf8');
const cssSource = readFileSync(new URL('../client/src/app.css', import.meta.url), 'utf8');

describe('keeper desk client policy', () => {
  test('only named registry permissions can become checkboxes', () => {
    const options: ScopeOption[] = [
      { scope: 'core:read', label: 'The Burrow (core) — read' },
      { scope: 'memory:write', label: 'The Remembrall — write' },
      { scope: '*', label: 'Everything' },
      { scope: 'admin', label: 'Administrator' },
    ];

    expect(visibleScopeOptions(options)).toEqual(options.slice(0, 2));
    expect(labelsForScopes(['memory:write', 'gone:read'], options)).toEqual([
      'The Remembrall — write',
      'retired scope',
    ]);
  });

  test('registry scopes become one grant checkbox per module', () => {
    const options: ScopeOption[] = [
      { scope: 'core:read', label: 'The Burrow (core) — read' },
      { scope: 'core:write', label: 'The Burrow (core) — write' },
      { scope: 'scriptorium:read', label: 'The Remembrall — read' },
      { scope: 'scriptorium:write', label: 'The Remembrall — write' },
      { scope: 'map:read', label: "Marauder's Map — read" },
      { scope: 'map:write', label: "Marauder's Map — write" },
      { scope: 'retired:read', label: 'Retired — read' },
    ];

    expect(guestModuleOptions(options)).toEqual([
      { id: 'scriptorium', label: 'The Remembrall' },
      { id: 'map', label: "Marauder's Map" },
    ]);
  });

  test('the Guests editor renders grants and standing from the server payload', () => {
    const guest: AdminPerson = {
      id: 'nana',
      name: 'Nana',
      username: 'nana.guest',
      glyph: '🕯',
      role: 'guest',
      auth_kind: 'password',
      slug: 'nana',
      birthday: null,
      blurb: null,
      sort: 90,
      has_secret: true,
      locked: false,
      disabled_at: null,
      pronoun: 'her',
      called: null,
      grants: ['map'],
    };
    const html = renderToStaticMarkup(GuestAccessFields({
      person: guest,
      modules: [
        { id: 'scriptorium', label: 'The Remembrall' },
        { id: 'map', label: "Marauder's Map" },
      ],
      pending: false,
      onGrantChange: () => undefined,
      onStandingChange: () => undefined,
    }));

    expect(html).toContain('Rooms this guest can enter');
    expect(html).toContain('The Remembrall');
    expect(html).toContain("Marauder&#x27;s Map");
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).toMatch(/<input(?=[^>]*value="map")(?=[^>]*checked="")[^>]*>/);
    expect(html).toContain('Disable this guest');
  });

  test('guest creation, one-time reveal, and family separation stay explicit', () => {
    expect(adminSource).toContain('Guests');
    expect(adminSource).toContain('Add a guest');
    expect(adminSource).toContain("role: 'guest'");
    expect(adminSource).toContain("glyph: '🕯'");
    expect(adminSource).toContain('guestModuleOptions(scopeOptions)');
    expect(adminSource).toContain("person.role !== 'guest'");
    expect(adminSource).toContain("person.role === 'guest'");
    expect(adminSource).toMatch(
      /api\.adminCreatePerson\(\{[\s\S]*personDraft\(adding\)[\s\S]*setSecretFlow\(\{[\s\S]*step: 'revealed'/,
    );
    expect(adminSource).toContain("step: 'revealed'");
    expect(adminSource).toContain("Once this panel closes, The Burrow cannot show it again.");
  });

  test('guest types, mutations, Home tolerance, and the admin render gate are wired', () => {
    expect(apiSource).toContain("role: 'admin' | 'member' | 'guest'");
    expect(apiSource).toContain('disabled_at: string | null;');
    expect(apiSource).toContain('grants: string[];');
    expect(apiSource).toContain('/grants`');
    expect(apiSource).toContain('/disable`');
    expect(apiSource).toContain('/enable`');

    // Home tolerance since the 2026-09-26 redesign: every widget is optional to
    // the day plan (a guest's empty payload is proven in home-plan.test.ts), and
    // Home no longer fetches the family's per-person progress at all.
    expect(homeSource).toContain('planDay({ role: me.role, userId: me.id, widgets');
    expect(homeSource).not.toContain('api.progress(');
    expect(appSource).toContain("path === '/admin' && me.role === 'admin'");
    expect(appSource).toContain("path !== '/admin' || !me || me.role === 'admin'");
  });

  test('every whole-shelf action names the person and its blast radius', () => {
    const actions: AdminBulkAction[] = [
      'forget-deck',
      'forget-all',
      'unsuspend-all',
      'clear-leeches',
      'unbury-all',
    ];
    const copy = actions.map((action) => bulkConfirmation(action, 'Nora', 'Family Verses'));

    expect(copy).toHaveLength(5);
    expect(new Set(copy).size).toBe(5);
    expect(copy.every((line) => line.includes('Nora'))).toBe(true);
    expect(copy[0]).toContain('Family Verses');
    expect(copy[0]).toContain('review history stays');
    expect(copy[4]).toContain('every due date stays');
  });

  test('session ages stay readable at the minute, hour and day scales', () => {
    const at = Date.parse('2026-07-27T12:00:00.000Z');
    expect(ageSince('2026-07-27T11:59:40.000Z', at)).toBe('just now');
    expect(ageSince('2026-07-27T11:55:00.000Z', at)).toBe('5 minutes');
    expect(ageSince('2026-07-27T09:00:00.000Z', at)).toBe('3 hours');
    expect(ageSince('2026-07-24T12:00:00.000Z', at)).toBe('3 days');
  });

  test('a new person gets an editable lowercase first-word username suggestion', () => {
    const blank = { name: '', username: '' };
    const suggested = createDraftAfterNameChange(blank, 'Luna Lovegood');
    expect(suggested).toEqual({ name: 'Luna Lovegood', username: 'luna' });

    const tracked = createDraftAfterNameChange(suggested, 'Maya Weasley');
    expect(tracked).toEqual({ name: 'Maya Weasley', username: 'maya' });

    const edited = { ...tracked, username: 'rose.weasley' };
    expect(createDraftAfterNameChange(edited, 'Rosalind Weasley')).toEqual({
      name: 'Rosalind Weasley',
      username: 'rose.weasley',
    });
  });

  test('create and edit expose usernames while every sign-in control is password-only', () => {
    expect(adminSource.length).toBeGreaterThan(1_000);
    expect(apiSource.length).toBeGreaterThan(1_000);
    expect(adminSource).toContain('<Field label="Username">');
    expect(adminSource).toContain("onChange('username', event.currentTarget.value)");
    expect(adminSource).toContain('username: person.username');
    expect(adminSource).toContain('username: form.username');
    expect(adminSource).toContain('createDraftAfterNameChange(current,');
    expect(adminSource).toContain('api.adminUpdatePerson(editingId, personDraft(edit))');

    const sharedDraft = apiSource.match(/export type AdminPersonDraft = \{[\s\S]*?\n\};/)?.[0] ?? '';
    const editDraft = adminSource.match(
      /function personDraft\(form: PersonForm\): AdminPersonDraft \{[\s\S]*?\n\}/,
    )?.[0] ?? '';
    expect(sharedDraft.length).toBeGreaterThan(100);
    expect(editDraft.length).toBeGreaterThan(100);
    expect(sharedDraft).not.toContain('auth_kind');
    expect(editDraft).not.toContain('auth_kind');
    expect(apiSource).toContain(
      "adminCreatePerson: (person: AdminPersonDraft & { auth_kind: 'password'; secret: string })",
    );
    expect(adminSource).toMatch(
      /api\.adminCreatePerson\(\{\s*\.\.\.personDraft\(adding\),\s*auth_kind: 'password',\s*secret: adding\.secret,\s*\}\)/,
    );

    expect(adminSource.match(/minLength=\{8\}/g)).toHaveLength(2);
    expect(adminSource.match(/\.secret\.length < 8/g)).toHaveLength(2);
    expect(adminSource.match(/at least 8 characters/g)?.length).toBeGreaterThanOrEqual(4);
    expect(adminSource).toContain('<Field label="First password · at least 8 characters" wide>');
    expect(adminSource).toContain('<span>New password · at least 8 characters</span>');

    expect(adminSource).not.toContain('Signs in with');
    expect(adminSource).not.toContain('auth_kind ===');
    expect(adminSource).not.toContain('<option value="pin">');
    expect(adminSource).not.toContain('secret number');
    expect(adminSource).not.toContain('PIN');
  });

  test('stale cross-person responses and one-time reveals are structurally guarded', () => {
    expect(adminSource.length).toBeGreaterThan(1_000);
    expect(adminSource).toContain('editGeneration.current === requestGeneration');
    expect(adminSource).toContain("secretFlow?.step === 'revealed'");
    expect(adminSource).toContain('if (revealed)');
    expect(adminSource).not.toContain('scriptorium');
  });

  // Successor to 'unstarted ladder cards are distinct from cards that have
  // begun growing': the desk lists RUNGS now, not cards, and the three states a
  // rung can be in are behind her, under her, and ahead of her. Same strength —
  // exhaustive over the status values, pinned to the CSS, and rendered.
  test('a climbed rung, the rung she is on, and a rung ahead are three distinct rows', () => {
    expect(ladderRungPresentation({ status: 'done' })).toEqual({
      className: 'ad-ladder-rung-done',
      status: 'climbed',
    });
    expect(ladderRungPresentation({ status: 'current' })).toEqual({
      className: 'ad-ladder-rung-current',
      status: 'current rung',
    });
    expect(ladderRungPresentation({ status: 'ahead' })).toEqual({
      className: 'ad-ladder-rung-ahead',
      status: 'not yet',
    });
    expect(adminSource).toContain('ladderRungPresentation(rung)');
    expect(cssSource).toMatch(
      /\.ad-ladder-rung-ahead \{[\s\S]*border-left: 2px dotted var\(--line-soft\);/,
    );
    expect(cssSource).toMatch(
      /\.ad-ladder-rung-done \{[\s\S]*border-left: 2px solid var\(--line\);/,
    );
    // The current rung is the strongest ink on the card, NOT --accent: the
    // Keeper's ladder block is contrast-guarded against accent and --ink-3.
    expect(cssSource).toMatch(
      /\.ad-ladder-rung-current \{[\s\S]*border-left: 4px solid var\(--ink\);/,
    );

    const base: LadderRung = {
      index: 2,
      template: 'cloze:2',
      label: 'Psalm 46:10 blank #2',
      fraction: 0.2,
      status: 'ahead',
    };
    const ahead = renderToStaticMarkup(LadderRungRow({ rung: base }));
    const done = renderToStaticMarkup(
      LadderRungRow({ rung: { ...base, status: 'done' } }),
    );
    const current = renderToStaticMarkup(
      LadderRungRow({ rung: { ...base, status: 'current' } }),
    );
    expect(ahead).toContain('class="ad-ladder-rung-ahead"');
    expect(ahead).toContain('not yet');
    expect(ahead).not.toContain('climbed');
    expect(done).toContain('class="ad-ladder-rung-done"');
    expect(done).toContain('climbed');
    expect(current).toContain('class="ad-ladder-rung-current"');
    expect(current).toContain('current rung');
    // The rung's own index IS its level — no separate card level any more.
    for (const html of [ahead, done, current]) {
      expect(html).toContain('Level 2');
      expect(html).toContain('Psalm 46:10 blank #2');
    }
  });

  test('the Keeper names an empty ladder and keeps every new cream-card status readable', () => {
    const ladderCss = cssSource.match(/\.ad-ladder-list[\s\S]*?(?=\.ad-bulk-grid)/)?.[0] ?? '';
    const shelfCss = cssSource.match(/\.rm-growing-passages[\s\S]*?(?=\.field\.area)/)?.[0] ?? '';
    expect(ladderCss.length).toBeGreaterThan(500);
    expect(shelfCss.length).toBeGreaterThan(100);
    expect(ladderCss).not.toMatch(/var\(--(?:accent|ink-3)\)/);
    expect(shelfCss).not.toMatch(/var\(--(?:accent|ink-3)\)/);
    expect(ladderCss).toMatch(/\.ad-ladder-passage header p \{[\s\S]*font-size: 12px;/);
    expect(ladderCss).toMatch(/\.ad-ladder-rungs small \{[\s\S]*font-size: 12px;/);
    expect(ladderCss).toMatch(/\.ad-ladder-empty \{[\s\S]*font-size: 12px;/);
    expect(shelfCss).toMatch(/\.rm-growing-passages \.label \{[\s\S]*font-size: 12px;/);
  });

  test('the route has both the admin render gate and the member redirect', () => {
    expect(appSource.length).toBeGreaterThan(1_000);
    expect(appSource).toContain("path === '/admin' && me.role === 'admin'");
    expect(appSource).toContain("path !== '/admin' || !me || me.role === 'admin'");
  });
});
