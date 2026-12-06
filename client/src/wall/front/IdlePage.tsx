/**
 * /idle — the idle front page always visible, without the 5-minute wait.
 * Dev/testing convenience route: shows FrontPageView immediately with live
 * panel data, same 1920×1080 scale as /panel, no auth required.
 *
 * Mirrors FrontPage.tsx for lead-photo cycling and clip management, but
 * skips the idle-timer state machine (the page is always "front").
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BASE_SEASON, isSeasonTheme, type SeasonPayload } from '../../../../shared/christmas.ts';
import { call } from '../../api.ts';
import { wallSlides } from '../../screens/PensieveWall.tsx';
import type { WallPanel } from '../contract.ts';
import { WALL_H, WALL_W } from '../contract.ts';
import { CLOCK_TICK_MS } from '../home/header.ts';
import { createPanelReader, todaysPanel } from '../home/reader.ts';
import { WallFacesProvider } from '../people/faces.tsx';
import { CLIP_RETRY_AFTER_MS, clipMayTry, refusedClips } from './clip.ts';
import { leadOrder, LEAD_TURN_MS, TURN_MS } from './front.ts';
import { FrontPageView } from './FrontPageView.tsx';
import { WeatherOverlay } from '../WeatherOverlay.tsx';
import '../wall.css';

type LeadTurn = { at: number; shownSrc: string | null; comingSrc: string | null; turning: boolean };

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

  useEffect(() => {
    document.documentElement.dataset.theme = season.theme;
  }, [season.theme]);

  const panel = todaysPanel(board?.panel ?? null, now);

  // ---- lead-photo management (mirrors FrontPage.tsx) ----------------------

  const [, bumpClips] = useState(0);
  const liveEntries = panel?.blocks.pensieve?.front?.live;
  const onClipFailed = useCallback(() => bumpClips((n) => n + 1), []);
  const order = leadOrder(wallSlides(panel?.blocks.pensieve), panel?.blocks.pensieve?.front);

  // Schedule a re-try bump when a refused clip becomes eligible again.
  useEffect(() => {
    if (!liveEntries?.length) return undefined;
    const nowMs = Date.now();
    let soonest: { motion: string; wait: number } | null = null;
    for (const entry of liveEntries) {
      const failedAt = refusedClips.get(entry.motion);
      if (failedAt === undefined || clipMayTry(failedAt, nowMs)) continue;
      const wait = Math.max(1, CLIP_RETRY_AFTER_MS - (nowMs - failedAt));
      if (!soonest || wait < soonest.wait) soonest = { motion: entry.motion, wait };
    }
    if (!soonest) return undefined;
    const target = soonest.motion;
    const timer = window.setTimeout(() => { refusedClips.delete(target); bumpClips((n) => n + 1); }, soonest.wait);
    return () => window.clearTimeout(timer);
  }, [liveEntries, order.length]);

  const [turn, setTurn] = useState<LeadTurn>({ at: 0, shownSrc: null, comingSrc: null, turning: false });
  const orderRef = useRef(order);
  orderRef.current = order;
  const lastDrawnSrc = useRef<string | null>(null);
  const count = order.length;

  let shownIdx = -1;
  if (count > 0) {
    const anchor = turn.shownSrc ?? lastDrawnSrc.current;
    const found = anchor ? order.findIndex((entry) => entry.slide.src === anchor) : -1;
    shownIdx = found >= 0 ? found : turn.at % count;
  }
  const shown = shownIdx >= 0 ? order[shownIdx]! : null;
  let coming: (typeof order)[number] | null = null;
  if (shown && count > 1 && turn.turning) {
    const dest = turn.comingSrc ? order.findIndex((entry) => entry.slide.src === turn.comingSrc) : -1;
    coming = dest >= 0 && dest !== shownIdx ? order[dest]! : order[(shownIdx + 1) % count]!;
  }

  useEffect(() => {
    lastDrawnSrc.current = shown?.slide.src ?? null;
    if (turn.turning && count < 2) {
      setTurn((c) => (c.turning ? { ...c, shownSrc: shown?.slide.src ?? null, comingSrc: null, turning: false } : c));
    } else if (turn.shownSrc !== null && turn.shownSrc !== (shown?.slide.src ?? null)) {
      setTurn((c) => (c.shownSrc === (shown?.slide.src ?? null) ? c : { ...c, shownSrc: shown?.slide.src ?? null }));
    }
  }, [turn.turning, turn.shownSrc, count, shown?.slide.src]);

  // The page is always "up" here — turn interval runs unconditionally once there are photos.
  useEffect(() => {
    if (count < 2) return undefined;
    const every = window.setInterval(() => setTurn((c) => {
      if (c.turning) return c;
      const list = orderRef.current;
      if (list.length < 2) return c;
      const anchor = c.shownSrc ?? lastDrawnSrc.current;
      const cur = anchor ? list.findIndex((entry) => entry.slide.src === anchor) : -1;
      const from = cur >= 0 ? cur : c.at % list.length;
      const next = (from + 1) % list.length;
      return { at: from, shownSrc: list[from]!.slide.src, comingSrc: list[next]!.slide.src, turning: true };
    }), LEAD_TURN_MS);
    return () => window.clearInterval(every);
  }, [count]);

  useEffect(() => {
    if (!turn.turning) return undefined;
    const done = window.setTimeout(() => setTurn((c) => {
      const list = orderRef.current;
      if (!list.length) return { at: 0, shownSrc: null, comingSrc: null, turning: false };
      const dest = c.comingSrc ? list.findIndex((entry) => entry.slide.src === c.comingSrc) : -1;
      const next = dest >= 0 ? dest : (c.at + 1) % list.length;
      return { at: next, shownSrc: list[next]!.slide.src, comingSrc: null, turning: false };
    }), TURN_MS);
    return () => window.clearTimeout(done);
  }, [turn.turning]);

  // Open the photo in the pensieve viewer (new tab on /idle since there's no wall shell).
  const onOpen = useCallback((src: string) => { window.open(src, '_blank'); }, []);

  const [showWeatherOverlay, setShowWeatherOverlay] = useState(false);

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
          lead={shown ? { shown, coming } : null}
          timers={[]}
          onOpen={onOpen}
          onClipFailed={onClipFailed}
          onWeatherClick={() => setShowWeatherOverlay(true)}
        />
        {showWeatherOverlay
          ? <WeatherOverlay panel={panel} now={now} onClose={() => setShowWeatherOverlay(false)} />
          : null}
      </div>
    </WallFacesProvider>
  );
}
