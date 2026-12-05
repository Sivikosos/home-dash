/**
 * FAMILY on the kitchen wall (run ISA burrow-wall-command-center: ISC-85 for the
 * Zone Mode scoreboard, ISC-3 behind the doors). Words through the real
 * components; the scoreboard's layout is pinned here and its fit is measured in
 * real Chrome (every girl's name and open zones whole, both faces).
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TaskItem, TasksBoard } from '../client/src/api.ts';
import { TasksBoardView } from '../client/src/screens/TasksBoard.tsx';
import { TaskStreak } from '../client/src/screens/TaskList.tsx';
import { OpenWallList } from '../client/src/screens/TasksWall.tsx';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { WallViewHost } from '../client/src/wall/views/WallViewHost.tsx';

const CSS = readFileSync(join(import.meta.dir, '../client/src/wall/wall-views.css'), 'utf8');
/** The declarations of the rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const at = CSS.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  return CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at));
}


describe('empty', () => {
  const EMPTY: TasksBoard = { day: '2026-11-22', current_part: 'morning', lists: [] };

  test('empty: FAMILY\'s Tasks page with no task lists says so in words', () => {
    const panel = { today: '2026-11-22T15:00:00.000Z', season: { name: 'base' }, blocks: { tasks: EMPTY } } as unknown as WallPanel;
    const html = renderToStaticMarkup(createElement(WallViewHost, { view: 'family', panel, reload: async () => {}, onHome: () => {}, focusPerson: null }));
    expect(html).toContain('No task lists today.');
  });

  test('empty: a board with lists draws no empty line', () => {
    const one: TasksBoard = { ...EMPTY, lists: [{ id: 'u1', name: 'Alma', glyph: '🦊', items: [] }] };
    const html = renderToStaticMarkup(createElement(TasksBoardView, { board: one, onFace: () => {}, onParent: () => {}, fit: true }));
    expect(html).toContain('Alma');
    expect(html).not.toContain('No task lists today.');
  });
});

describe('small print', () => {
  /** The size the wall sets for one selector inside a rule's selector list. */
  function size(selector: string): number {
    const at = CSS.indexOf(selector);
    expect(at, selector).toBeGreaterThan(-1);
    return Number(/font-size: (\d+)px/.exec(CSS.slice(at, CSS.indexOf('}', at)))?.[1]);
  }

  test('small print: the paused reading plan\'s line, the Telly\'s heading and a screen\'s minutes left are over 20 px at a pane\'s 0.85 zoom', () => {
    for (const selector of [
      '.wall-view .wall-pane .bread-panel .bread-panel-paused',
      '.wall-view .wall-pane .telly-panel h2',
      '.wall-view .wall-pane .telly-panel .telly-warning',
    ]) expect(size(selector) * 0.85, selector).toBeGreaterThanOrEqual(20);
  });
});

describe('streak', () => {
  const habit = (streak: number): TaskItem => ({
    id: 't1', name: 'Make your bed', picture: '🛏️', part: 'morning', day: '2026-11-22', done: false, state: 'to_do',
    steps: [], note: null, habit: true, streak, your_turn: false, repeat: 'every day',
  });

  test('streak: one day reads "1 day", more read "days"', () => {
    const one = renderToStaticMarkup(createElement(TaskStreak, { item: habit(1) }));
    expect(one).toContain('<b>1</b><span>day</span>');
    expect(one).not.toContain('days');
    expect(renderToStaticMarkup(createElement(TaskStreak, { item: habit(3) }))).toContain('<b>3</b><span>days</span>');
  });
});

describe('ISC-4 behind FAMILY: every control in the hosted Tasks board is a finger\'s size', () => {
  test('controls: one rule takes every control the hosted board and what it opens draw to 64 by 64 px', () => {
    const all = rule('.tasks-wall-hosted :is(button, summary, select, input, textarea, a[href])');
    expect(all).toContain('min-width: 64px;');
    expect(all).toContain('min-height: 64px;');
    // The one desk size whose selector outranks that rule: a girl's Done on her scoreboard card.
    expect(rule('.tasks-wall-hosted .zw .zw-card-end .zone-done')).toContain('min-height: 64px;');
  });

  test('controls: the parent\'s button over the open list is a button, so that rule reaches it', () => {
    const html = renderToStaticMarkup(createElement(OpenWallList, {
      session: { token: 'wall-1', parent: true, user: 'u-sam' }, person: { id: 'u-alma', name: 'Alma', glyph: '🦊' },
      request: (async () => ({})) as never, left: 60, onClose: () => {}, onEdit: () => {}, paged: true,
    }));
    expect(html).toContain('>Change family lists</button>');
  });

  test('controls: her two weeks, a finger\'s width a day, widen the editor\'s column so no day is drawn off its card', () => {
    const page = rule('.tasks-wall-hosted .tasks-wall-keeper .tasks-page:has(.tasks-record)');
    expect(page).toContain('max-width: none;');
    expect(page).toContain('width: fit-content;');
  });
});
