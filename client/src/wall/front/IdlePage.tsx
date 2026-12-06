/**
 * /idle — the idle front page always visible, without the 5-minute wait.
 * Dev/testing convenience route: shows FrontPageView immediately with live
 * panel data, same 1920×1080 scale as /panel, no auth required.
 */
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { BASE_SEASON, isSeasonTheme, type SeasonPayload } from '../../../../shared/christmas.ts';
import { call } from '../../api.ts';
import type { WallPanel } from '../contract.ts';
import { WALL_H, WALL_W } from '../contract.ts';
import { CLOCK_TICK_MS } from '../home/header.ts';
import { createPanelReader, todaysPanel } from '../home/reader.ts';
import { WallFacesProvider } from '../people/faces.tsx';
import { FrontPageView } from './FrontPageView.tsx';
import '../wall.css';

function stageScale() {
  return Math.min(window.innerWidth / WALL_W, window.innerHeight / WALL_H) || 1;
}

export function IdlePage() {
  const [board, setBoard] = useState<{ panel: WallPanel; asked: number } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [scale, setScale] = useState(() => stageScale());
  const [season, setSeason] = useState<SeasonPayload>(() => {
    const theme = document.documentElement.dataset.theme;
    return isSeasonTheme(theme) ? { name: 'christmas', theme } : BASE_SEASON;
  });

  const reader = useMemo(() => createPanelReader({
    load: (signal) => call<WallPanel>('/api/panel', { signal }),
    apply: (next, asked) => {
      setBoard({ panel: next, asked });
      setSeason(next.season ?? BASE_SEASON);
    },
    now: Date.now,
    onHeard: () => {},
  }), []);

  useEffect(() => {
    void reader.read();
    return reader.start((run, ms) => window.setTimeout(run, ms), (id) => window.clearTimeout(id));
  }, [reader]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  useLayoutEffect(() => {
    const fit = () => setScale(stageScale());
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  // Apply season theme to document so CSS tokens match the panel's season.
  useEffect(() => {
    document.documentElement.dataset.theme = season.theme;
  }, [season.theme]);

  const panel = todaysPanel(board?.panel ?? null, now);

  return (
    <WallFacesProvider people={panel?.blocks.pensieve?.people}>
      <div
        className="app panel wall"
        data-wall="stage"
        data-wall-view="home"
        data-season={season.name}
        style={{ transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        <FrontPageView
          panel={panel}
          now={now}
          lost={null}
          lead={null}
          timers={[]}
          onOpen={() => {}}
        />
      </div>
    </WallFacesProvider>
  );
}
