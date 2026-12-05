/**
 * ISC-13 (run ISA burrow-wall-command-center): every block the wall shows today
 * is on the home board or one tap from it. The places live in the lanes'
 * contract (`WALL_BLOCK_PLACES`); the blocks come from the server's registry
 * (every module with a `panel`) and from the real GET /api/panel answer. A
 * future module that puts a block on the wall fails here until it is placed.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../server/app.ts';
import type { BurrowModule } from '../server/module.ts';
import { MODULES } from '../server/modules/index.ts';
import { seedUsers } from '../server/seed.ts';
import type { WallRoom } from '../client/src/api.ts';
import { musicCard } from '../client/src/wall/home/music.ts';
import { MusicCard } from '../client/src/wall/home/MusicCard.tsx';
import { WALL_BLOCK_PLACES, WALL_DOCK, type WallView } from '../client/src/wall/contract.ts';

const VIEWS: readonly WallView[] = ['home', 'day', 'family'];
const DOOR_IDS = WALL_DOCK.map((d) => d.id as string).filter((id) => id !== 'pat');

/** Modules that put a block on the wall and have no place on it. */
function unplaced(mods: readonly Pick<BurrowModule, 'id' | 'panel'>[], places: Record<string, readonly WallView[]>): string[] {
  return mods.filter((m) => typeof m.panel === 'function').map((m) => m.id).filter((id) => !(places[id]?.length));
}

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-wall-blocks-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('ISC-13 every wall block is on the home board or one tap away', () => {
  test('reachable: each registered module with a wall block has a place', () => {
    const withBlocks = MODULES.filter((m) => typeof m.panel === 'function').map((m) => m.id);
    expect(withBlocks.length, 'the registry corpus is not empty').toBeGreaterThan(5);
    expect(unplaced(MODULES, WALL_BLOCK_PLACES)).toEqual([]);
  });

  test('reachable: a new module with a wall block and no place is caught', () => {
    const future = { id: 'future-module', panel: () => ({}) } as Pick<BurrowModule, 'id' | 'panel'>;
    expect(unplaced([...MODULES, future], WALL_BLOCK_PLACES)).toEqual(['future-module']);
    // A module that stays off the wall needs no place.
    const offWall = { id: 'quiet-module' } as Pick<BurrowModule, 'id' | 'panel'>;
    expect(unplaced([...MODULES, offWall], WALL_BLOCK_PLACES)).toEqual([]);
  });

  test('reachable: every place is the home board or a door the dock opens, and none is stale', () => {
    const registered = new Set(MODULES.filter((m) => typeof m.panel === 'function').map((m) => m.id));
    for (const [id, places] of Object.entries(WALL_BLOCK_PLACES)) {
      expect(registered.has(id), `${id} is placed but has no wall block in the registry`).toBe(true);
      expect(places.length, `${id} has no place`).toBeGreaterThan(0);
      for (const place of places) {
        expect(VIEWS, `${id}: ${place} is not a wall view`).toContain(place);
        if (place !== 'home') expect(DOOR_IDS, `${id}: ${place} is not a dock door`).toContain(place);
      }
    }
  });

  test('reachable: every block in the real GET /api/panel answer is placed', async () => {
    const app = createApp(join(tmp, 'blocks.sqlite'));
    try {
      seedUsers(app.db);
      const res = await app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }));
      expect(res.status).toBe(200);
      const body = (await res.json()) as { blocks: Record<string, unknown> };
      const shown = Object.keys(body.blocks);
      expect(shown.length, 'the wall answer corpus is not empty').toBeGreaterThan(5);
      expect(shown.filter((id) => !(WALL_BLOCK_PLACES[id]?.length))).toEqual([]);
    } finally {
      app.db.close();
    }
  });
});

/** ISC-164: a room that is playing is the Music card, whatever title it reports. */
function room(state: WallRoom['state'], title = '', artist = ''): WallRoom[] {
  return [{ id: 'media_player.starter_kitchen', name: 'Kitchen', state, title, artist, group_names: [], members: [], volume: 0.5, playable: true, reason: null }];
}

describe('ISC-164 the Music card shows a playing speaker with no title', () => {
  test('no title: a playing speaker is the card with its pause control, and names no track', () => {
    for (const rooms of [room('Playing'), room('Playing', '   ')]) {
      expect(musicCard(rooms).kind).toBe('player');
      const html = renderToStaticMarkup(createElement(MusicCard, { rooms, busy: false, problem: '', onMedia: () => {} }));
      expect(html).toContain('aria-label="Pause"');
      expect(html).not.toContain('Nothing playing');
      expect(html).toContain('Playing');
    }
  });

  test('no title: Pause on a speaker with no title leaves it on the card, with Play to resume it', () => {
    for (const rooms of [room('Paused'), room('Paused', '   ')]) {
      expect(musicCard(rooms)).toMatchObject({ kind: 'player', entityId: 'media_player.starter_kitchen', state: 'paused', title: 'Kitchen', by: 'Paused' });
      const html = renderToStaticMarkup(createElement(MusicCard, { rooms, busy: false, problem: '', onMedia: () => {} }));
      expect(html).toContain('aria-label="Play"');
      expect(html).not.toContain('Nothing playing');
      expect(html).not.toContain('<span>Playing</span>');
      expect(html).toContain('Kitchen · Paused');
    }
    for (const state of ['Idle', 'Offline', 'TV audio'] as WallRoom['state'][]) expect(musicCard(room(state)).kind).toBe('idle');
  });

  test('Pause keeps the card on the speaker it paused, even with another speaker in the house left paused', () => {
    const kitchen: WallRoom = { id: 'media_player.starter_kitchen', name: 'Kitchen', state: 'Paused', title: '', artist: '', group_names: [], members: [], volume: 0.5, playable: true, reason: null };
    const living: WallRoom = { id: 'media_player.living', name: 'Living', state: 'Paused', title: 'Yesterday', artist: '', group_names: [], members: [], volume: 0.5, playable: true, reason: null };
    expect(musicCard([living, kitchen], 'media_player.starter_kitchen')).toMatchObject({ kind: 'player', entityId: 'media_player.starter_kitchen', state: 'paused' });
    expect(musicCard([{ ...living, state: 'Playing' as const }, kitchen], 'media_player.starter_kitchen')).toMatchObject({ entityId: 'media_player.living', state: 'playing' });
    const card = readFileSync(new URL('../client/src/wall/home/MusicCard.tsx', import.meta.url), 'utf8');
    expect(card).toContain('const view = musicCard(rooms, last);');
  });

  test('a titled paused speaker still shows, with Play', () => {
    expect(musicCard(room('Paused', 'Psalm 23'))).toMatchObject({ kind: 'player', state: 'paused', title: 'Psalm 23' });
  });
});

describe('the Music card says "Nothing playing" only when a read says so', () => {
  const render = (rooms: WallRoom[] | null | undefined) =>
    renderToStaticMarkup(createElement(MusicCard, { rooms, busy: false, problem: '', onMedia: () => {} }));

  test('the wall starts with the panel unreachable: no music block, so the card does not know yet, and never claims silence', () => {
    for (const rooms of [undefined, null]) {
      expect(musicCard(rooms).kind).toBe('unknown');
      const html = render(rooms);
      expect(html).not.toContain('Nothing playing');
      expect(html).toContain('Not sure what is playing');
      expect(html).toContain('The speakers are not on the wall yet');
      expect(html).toContain('data-playing="false"');
      expect(html).not.toContain('<button');
    }
  });

  test('a read of the house with no speaker playing is the one that says "Nothing playing"', () => {
    for (const rooms of [[] as WallRoom[], room('Idle')]) {
      expect(musicCard(rooms).kind).toBe('idle');
      expect(render(rooms)).toContain('Nothing playing');
    }
  });
});
