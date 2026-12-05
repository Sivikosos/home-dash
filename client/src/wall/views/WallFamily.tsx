/**
 * FAMILY (ISC-21, ISC-29, ISC-32): the tasks board for every child, ticking
 * behind each child's own PIN, then a second page with typing and the Telly.
 * Two pages, so neither scrolls (ISC-2).
 */
import { useEffect, useState } from 'react';
import { TasksWall } from '../../screens/TasksWall.tsx';
import { TellyPanelSection } from '../../screens/Panel.tsx';
import type { WallPanel } from '../contract.ts';
import { WallFit } from './WallFit.tsx';
import { WallViewBar, type WallPage } from './WallViewBar.tsx';

export const FAMILY_PAGES: readonly WallPage[] = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'more', label: 'Typing · TV' },
];

export function WallFamily({
  panel,
  panelAsked = 0,
  reload,
  onHome,
  focusPerson,
}: {
  panel: WallPanel;
  panelAsked?: number;
  reload: () => Promise<void>;
  onHome: () => void;
  focusPerson: string | null;
}) {
  const blocks = panel.blocks;
  const [page, setPage] = useState('tasks');
  useEffect(() => { if (focusPerson) setPage('tasks'); }, [focusPerson]);
  return (
    <div className="wall-family">
      <WallViewBar door="family" onHome={onHome} pages={FAMILY_PAGES} page={page} onPage={setPage} />
      <div className="wall-view-body wall-family-tasks" hidden={page !== 'tasks'}>
        {blocks.tasks ? (
          <TasksWall
            initial={blocks.tasks}
            hosted
            initialAsked={panelAsked}
            focusPerson={focusPerson}
            onTicked={() => { void reload(); }}
          />
        ) : <p className="wall-pane-empty">No task lists are on the wall today.</p>}
      </div>
      <div className="wall-view-body wall-family-more" hidden={page !== 'more'}>
        <div className="wall-family-side">
          <WallFit className="wall-family-typing" label="Typing">
            <p className="wall-pane-empty">No typing runs this week.</p>
          </WallFit>
          <WallFit className="wall-family-telly" label="The Telly">
            {blocks.telly ? <TellyPanelSection block={blocks.telly} /> : <p className="wall-pane-empty">The Telly is not on the wall.</p>}
          </WallFit>
        </div>
      </div>
    </div>
  );
}
