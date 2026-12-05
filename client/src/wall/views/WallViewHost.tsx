/**
 * What the wall's two doors open (run ISA burrow-wall-command-center, F2):
 * THE DAY and FAMILY, each filling the 1920x1080 stage with one Home
 * control, hosting the Burrow's existing wall sections rather than redrawing
 * them. `WALL_BLOCK_PLACES` in the contract says which block sits behind which
 * door; `WALL_DOOR_BLOCKS` below is the same list, read from it, so a block the
 * contract moves moves here too.
 *
 * `useWallAutoView` is the wall's own clock on top of the shell's view: the idle
 * return (ISC-31).
 */
import { useEffect, useRef } from 'react';
import { WALL_BLOCK_PLACES, type WallAutoViewArgs, type WallDoor, type WallPanel, type WallViewHostProps } from '../contract.ts';
import { createWallAutoView, type WallAutoView } from './auto-view.ts';
import { WallDayDoor } from './WallDayDoor.tsx';
import { WallFamily } from './WallFamily.tsx';
import { WallNote } from '../note/WallNote.tsx';
import { wallNoteUse } from '../note/use.ts';
import '../wall-views.css';

/** The /api/panel blocks each door hosts, from the contract. */
export function wallDoorBlocks(door: WallDoor): string[] {
  return Object.entries(WALL_BLOCK_PLACES).filter(([, places]) => places.includes(door)).map(([block]) => block);
}

/**
 * What a door is handed before the house has first answered: no block. The
 * door still opens, starts its own reads and says in its own words what it
 * does not have, and the first panel fills the rest in (ISC-197).
 */
const NO_PANEL: WallPanel = { today: '', blocks: {} };

export function WallViewHost({ view, panel: given, panelAsked = 0, reload, onHome, focusPerson, onMemories, under = false }: Omit<WallViewHostProps, 'houseAnswer'>) {
  const panel = given ?? NO_PANEL;
  return (
    <div className={`wall-view wall-view-${view}`} data-wall-view-root={view} data-wall-blocks={view === 'note' ? '' : wallDoorBlocks(view).join(' ')} inert={under}>
      {view === 'note' ? (
        <WallNote panel={panel} reload={reload} onHome={onHome} />
      ) : view === 'day' ? (
        <WallDayDoor panel={panel} onHome={onHome} onMemories={onMemories} />
      ) : (
        <WallFamily panel={panel} panelAsked={panelAsked} reload={reload} onHome={onHome} focusPerson={focusPerson} />
      )}
    </div>
  );
}

/**
 * The idle return, called by the shell on every render.
 * A finger anywhere on the wall restarts the untouched count, and the note
 * board is left only once its own note-in-use says it is free (note/use.ts).
 */
export function useWallAutoView({ view, setView, patActive }: WallAutoViewArgs): void {
  const go = useRef(setView);
  go.current = setView;
  const auto = useRef<WallAutoView | null>(null);
  useEffect(() => {
    const controller = createWallAutoView({
      now: Date.now,
      schedule: (run, ms) => window.setTimeout(run, ms),
      cancel: (timer) => window.clearTimeout(timer),
      go: (next) => go.current(next, null),
      stay: (shown) => (shown === 'note' ? wallNoteUse().stayFor() : 0),
    });
    auto.current = controller;
    const touch = () => controller.touch();
    const events = ['pointerdown', 'touchstart', 'keydown', 'wheel'] as const;
    for (const name of events) window.addEventListener(name, touch, { capture: true, passive: true });
    return () => {
      for (const name of events) window.removeEventListener(name, touch, { capture: true });
      controller.stop();
      auto.current = null;
    };
  }, []);
  useEffect(() => {
    auto.current?.update({ view, patActive });
  }, [view, patActive]);
}
