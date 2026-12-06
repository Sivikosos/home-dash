/**
 * The Daily Burrow as drawn — dashboard layout (approved mockup var/mockup-idle.html).
 * A layer over the home board. Header across the full width, then two columns:
 * left (44%) — watch placeholder (rows 1-2) + countdown (row 3);
 * right (56%) — memory/photo (row 1) + day ahead (row 2) + chore tracker (row 3).
 * FrontPage.tsx holds the state and hands it in; this is a pure function of its props.
 */
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { CalendarCountdown } from '../../api.ts';
import type { WallPanel } from '../contract.ts';
import { HOUSE_TZ, houseDay } from '../home/header.ts';
import { taskRings, tasksPartLine } from '../home/tasks.ts';
import { EventPeople } from '../people/EventPeople.tsx';
import { PersonMark } from '../people/PersonMark.tsx';
import { useWallPeople } from '../people/faces.tsx';
import { workOf } from '../people/match.ts';
import { comingCountdowns } from '../countdowns/countdowns.ts';
import { currentWeather, forecastFor } from '../weather/sky.ts';
import { KitPicture } from '../kit/KitPicture.tsx';
import type { KitLists } from '../kit/kit.ts';
import type { TimerFront } from '../timers/Timers.tsx';
import { useFrontTimersRunning } from './timers-read.ts';
import { LeadPhoto, type LeadEntry } from './LeadPhoto.tsx';
import {
  agoWords, aheadHeadline, calendarHeard, captionPeople, countWords, dayAhead, frontClock, frontDate, frontEdition,
  heardAt, leadCaption, leadHeadline,
} from './front.ts';
import './wall-front.css';

export type FrontPageViewProps = {
  panel: WallPanel | null;
  now: Date;
  lost: string | null;
  lead: { shown: LeadEntry; coming: LeadEntry | null } | null;
  timers?: readonly TimerFront[];
  leaving?: boolean;
  motionHeld?: boolean;
  onOpen: (src: string) => void;
  onClipFailed?: (src: string) => void;
  kit?: KitLists;
  onWeatherClick?: () => void;
};

// ---- tick marks and numerals for the watch clock face (computed once) ----
const CLOCK_TICKS = Array.from({ length: 60 }, (_, i) => {
  const major = i % 5 === 0;
  const rad = (i * 6) * Math.PI / 180;
  const r1 = major ? 155 : 162;
  return {
    key: i, x1: 250 + r1 * Math.sin(rad), y1: 250 - r1 * Math.cos(rad),
    x2: 250 + 169 * Math.sin(rad), y2: 250 - 169 * Math.cos(rad),
    stroke: major ? '#5c4018' : '#8a652d', strokeWidth: major ? 2 : 1,
  };
});
const CLOCK_NUMERALS = Array.from({ length: 12 }, (_, i) => {
  const n = i + 1;
  const rad = n * 30 * Math.PI / 180;
  return { key: n, x: 250 + 139 * Math.sin(rad), y: 250 - 139 * Math.cos(rad) };
});

const COUNT_DATE_FMT = new Intl.DateTimeFormat('en-US', { timeZone: HOUSE_TZ, month: 'long', day: 'numeric', year: 'numeric' });

/** Format a YYYY-MM-DD countdown date without timezone ambiguity (the date is already house-local). */
function countdownDateLabel(date: string): string {
  const [y, m, d] = date.split('-');
  if (!y || !m || !d) return date;
  return COUNT_DATE_FMT.format(new Date(`${y}-${m}-${d}T12:00:00`));
}

// ---- font-size step lists for Fitted ----
const HEADLINE_SIZES = [32, 30, 28, 26, 24] as const;
const EVENT_TITLE_SIZES = [22, 20] as const;
const COUNT_NAME_SIZES = [32, 30, 28, 26] as const;
const GIRL_SIZES = [24, 22, 20] as const;

/**
 * Steps a fitted element's font-size down until its text fits on one line,
 * then allows up to `lines` lines at the smallest step (never cuts in the middle).
 */
function useFit(ref: RefObject<HTMLElement | null>, sizes: readonly number[], key: string, lines = 2) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const fit = () => {
      element.removeAttribute('data-lines');
      element.removeAttribute('data-cut');
      element.style.removeProperty('-webkit-line-clamp');
      for (const size of sizes) {
        element.style.fontSize = `${size}px`;
        if (element.scrollWidth <= element.clientWidth) return;
      }
      element.setAttribute('data-lines', String(lines));
      const floor = sizes[sizes.length - 1]!;
      const wrapSizes = lines > 1 ? [floor, ...[22, 20].filter((size) => size < floor)] : [floor, ...[22].filter((size) => size < floor)];
      for (const size of wrapSizes) {
        element.style.fontSize = `${size}px`;
        const line = Number.parseFloat(getComputedStyle(element).lineHeight) || size * 1.2;
        if (element.scrollHeight <= line * lines + 2 && element.scrollWidth <= element.clientWidth) return;
      }
      element.style.setProperty('-webkit-line-clamp', String(lines));
      element.setAttribute('data-cut', 'true');
    };
    fit();
    let live = true;
    void document.fonts?.ready.then(() => { if (live) fit(); });
    return () => { live = false; };
  }, [ref, sizes, key, lines]);
}

function Fitted({ as: Tag = 'span', className, sizes, text, lines = 2 }: { as?: 'span' | 'b' | 'div'; className: string; sizes: readonly number[]; text: string; lines?: number }) {
  const ref = useRef<HTMLElement>(null);
  useFit(ref, sizes, text, lines);
  return <Tag ref={ref as never} className={className} data-front-fit="">{text}</Tag>;
}

/** The day ahead keeps whole event cards only: when titles run long, the last cards go. */
function useWholeRows(ref: RefObject<HTMLElement | null>, key: string) {
  useLayoutEffect(() => {
    const column = ref.current;
    if (!column) return;
    const fit = () => {
      const rows = [...column.querySelectorAll<HTMLElement>('[data-front-event]')];
      for (const row of rows) { row.style.removeProperty('display'); row.removeAttribute('data-front-dropped'); }
      for (let shown = rows.length; shown > 1 && column.scrollHeight > column.clientHeight + 1; shown--) {
        rows[shown - 1]!.style.setProperty('display', 'none');
        rows[shown - 1]!.setAttribute('data-front-dropped', '');
      }
    };
    fit();
    let live = true;
    void document.fonts?.ready.then(() => { if (live) fit(); });
    return () => { live = false; };
  }, [ref, key]);
}

/** Shares the smallest name size across all rings so they read as one row. */
function useOneSize(ref: RefObject<HTMLElement | null>, key: string) {
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return;
    const even = () => {
      const names = [...row.querySelectorAll<HTMLElement>('.wall-front-gname')];
      const size = Math.min(...names.map((name) => Number.parseFloat(name.style.fontSize) || 24));
      if (Number.isFinite(size)) for (const name of names) name.style.fontSize = `${size}px`;
    };
    even();
    let live = true;
    void document.fonts?.ready.then(() => { if (live) even(); });
    return () => { live = false; };
  }, [ref, key]);
}

/** A held story: the wall will not print it stale. */
function Held({ head, lines, when }: { head: string; lines: string[]; when: string | null }) {
  return (
    <div className="wall-front-heldbox" data-front-held="">
      <div className="wall-front-h2">{head}</div>
      {lines.map((line) => <p key={line}>{line}</p>)}
      {when ? <div className="wall-front-when">{when}</div> : null}
    </div>
  );
}


/**
 * STOP PRESS: the soonest running timer replaces the date block; with none, the date is shown.
 * Renders inside the header where the date normally sits.
 */
function StopOrHeadline({ running, headline, kit }: { running: readonly TimerFront[]; headline: ReactNode; kit?: KitLists }) {
  const timer = running[0];
  if (!timer) return <>{headline}</>;
  return (
    <div className="wall-front-stop" data-front-timer={timer.id}>
      <span className="wall-front-sp">STOP PRESS</span>
      <KitPicture place="mark" name="timer" on="ground" size={44} kit={kit} />
      <Fitted className="wall-front-what" sizes={[34, 32, 30, 28, 26]} text={timer.label} lines={1} />
      <span className="wall-front-bar" aria-hidden="true"><i style={{ '--p': timer.share } as CSSProperties} /></span>
      <span className="wall-front-left">{timer.clock}<small>left</small></span>
      {running.length > 1 ? <span className="wall-front-more">{`+${running.length - 1} more`}</span> : null}
    </div>
  );
}

function LiveStopOrHeadline({ headline, kit }: { headline: ReactNode; kit?: KitLists }) {
  return <StopOrHeadline running={useFrontTimersRunning()} headline={headline} kit={kit} />;
}

export function FrontPageView({ panel, now, lost, lead, timers, leaving = false, motionHeld = false, onOpen, onClipFailed, kit, onWeatherClick }: FrontPageViewProps) {
  const blocks = panel?.blocks;
  const people = useWallPeople();
  const day = houseDay(now);
  const clock = frontClock(now);

  const sky = lost ? null : currentWeather(blocks?.calendar?.weather, now);
  const today = lost ? null : forecastFor(blocks?.calendar?.weather, day, now);
  const calendar = blocks?.calendar;
  const calendarHeld = lost !== null || !calendarHeard(calendar, now);
  const ahead = calendarHeld ? { rows: [], more: 0 } : dayAhead(calendar, now);
  const lastHeard = heardAt(calendar);

  const held = calendarHeld ? 1 : 0;

  const countdown = comingCountdowns(blocks?.calendar?.countdowns, day)[0] ?? null;
  const board = blocks?.tasks;
  const rings = board ? taskRings(board) : [];

  const caption = lead ? leadCaption(lead.shown.slide, now) : null;
  const faces = lead ? captionPeople(lead.shown.slide, people) : [];

  const houseName = panel?.branding?.houseName ?? 'The Burrow';
  const dailyTitle = panel?.branding?.dailyTitle ?? 'The Daily Burrow';

  const aheadRef = useRef<HTMLDivElement>(null);
  const girlsRef = useRef<HTMLDivElement>(null);
  useOneSize(girlsRef, rings.map((ring) => ring.name).join('|'));
  useWholeRows(aheadRef, ahead.rows.map((row) => `${row.id}:${row.title}`).join('|'));

  const heldWords = held > 0
    ? `${countWords(held)[0]!.toUpperCase()}${countWords(held).slice(1)} ${held === 1 ? 'story' : 'stories'} held · see within`
    : null;

  const dateBlock = (
    <div className="wf-hdr-date">
      <div className="wf-hdr-dateline">{frontDate(now)}</div>
      {heldWords
        ? <div className="wf-hdr-datekw wf-hdr-held" data-front-held="">{heldWords}</div>
        : <div className="wf-hdr-datekw">{frontEdition(now)}</div>}
    </div>
  );

  return (
    <div className="wall-front" data-front="layer" data-front-leaving={leaving ? 'true' : undefined} role="region" aria-label="The Daily Burrow">
      <div className="wf-layout">

        {/* ── Header ── */}
        <header className="wf-header">
          <div className="wf-hdr-icon" aria-hidden="true">
            <KitPicture place="root" name="icon" on="ground" size={36} kit={kit} />
          </div>
          <div className="wf-hdr-brand">
            <div className="wf-hdr-name">{houseName}</div>
          </div>
          <div className="wf-hdr-sep" aria-hidden="true" />
          {sky ? (
            <button className="wf-hdr-weather" onClick={onWeatherClick} data-front-interact="" aria-label="Open weather detail">
              <KitPicture place="wx" name={sky.mark} on="card" size={32} kit={kit} />
              <div className="wf-hdr-weather-info">
                <div className="wf-hdr-weather-main">
                  {[sky.temperature, sky.kind === 'old' ? `${sky.word}, ${sky.age}` : sky.word].filter(Boolean).join(' · ')}
                </div>
                {today?.high || today?.low ? (
                  <div className="wf-hdr-weather-sub">
                    {[today.high ? `High ${today.high}` : null, today.low ? `Low ${today.low}` : null].filter(Boolean).join(' · ')}
                  </div>
                ) : null}
              </div>
            </button>
          ) : null}
          <div className="wf-hdr-spacer" />
          {dateBlock}
          <div className="wf-hdr-balancer" aria-hidden="true" />
        </header>

        {/* ── Main grid ── */}
        <main className="wf-main">

          {/* Watch — col 1, rows 1–2 */}
          <div className="wf-card wf-watch">
            <div className="wf-watch-top">
              <span className="wf-kicker-gold">The Watch</span>
              <span className="wf-watch-coming">Coming Soon · Where is everyone?</span>
            </div>
            <div className="wf-watch-clock">
              <svg viewBox="0 0 500 500" xmlns="http://www.w3.org/2000/svg" aria-label="The Watch — coming soon" role="img">
                <defs>
                  <radialGradient id="wf-dialFace" cx="50%" cy="45%" r="55%">
                    <stop offset="0%" stopColor="#f7ebd2" />
                    <stop offset="68%" stopColor="#e5cfa4" />
                    <stop offset="100%" stopColor="#c4a66e" />
                  </radialGradient>
                  <linearGradient id="wf-brassRim" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#f6d893" />
                    <stop offset="45%" stopColor="#b98a3e" />
                    <stop offset="100%" stopColor="#6e4b19" />
                  </linearGradient>
                </defs>
                <circle cx="250" cy="250" r="242" fill="#181411" stroke="url(#wf-brassRim)" strokeWidth="5" />
                <circle cx="250" cy="250" r="231" fill="url(#wf-dialFace)" stroke="#7c5823" strokeWidth="2.5" />
                <circle cx="250" cy="250" r="174" fill="none" stroke="#8a652d" strokeWidth="1.5" strokeDasharray="4 3" opacity=".7" />
                <circle cx="250" cy="250" r="164" fill="none" stroke="#5c4018" strokeWidth="2" />
                <circle cx="250" cy="250" r="95" fill="none" stroke="#8a652d" strokeWidth="1" opacity=".4" />
                <g aria-hidden="true">
                  {CLOCK_TICKS.map((t) => <line key={t.key} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke={t.stroke} strokeWidth={t.strokeWidth} />)}
                  {CLOCK_NUMERALS.map((n) => <text key={n.key} x={n.x} y={n.y} textAnchor="middle" dominantBaseline="middle" fontFamily="Georgia,serif" fontSize="15" fontWeight="700" fill="#5c4018">{n.key}</text>)}
                </g>
                <text x="250" y="62" textAnchor="middle" dominantBaseline="middle" fontFamily="Georgia,serif" fontSize="10.5" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">Home</text>
                <text x="358" y="93" textAnchor="middle" dominantBaseline="middle" transform="rotate(30,358,93)" fontFamily="Georgia,serif" fontSize="10.5" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">School</text>
                <text x="427" y="193" textAnchor="middle" dominantBaseline="middle" transform="rotate(60,427,193)" fontFamily="Georgia,serif" fontSize="10.5" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">Work</text>
                <text x="440" y="310" textAnchor="middle" dominantBaseline="middle" transform="rotate(90,440,310)" fontFamily="Georgia,serif" fontSize="10.5" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">Garden</text>
                <text x="393" y="413" textAnchor="middle" dominantBaseline="middle" transform="rotate(120,393,413)" fontFamily="Georgia,serif" fontSize="10.5" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">Sports</text>
                <text x="300" y="468" textAnchor="middle" dominantBaseline="middle" transform="rotate(150,300,468)" fontFamily="Georgia,serif" fontSize="10.5" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">Away</text>
                <text x="197" y="468" textAnchor="middle" dominantBaseline="middle" transform="rotate(210,197,468)" fontFamily="Georgia,serif" fontSize="9" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">Holiday</text>
                <text x="107" y="413" textAnchor="middle" dominantBaseline="middle" transform="rotate(240,107,413)" fontFamily="Georgia,serif" fontSize="10.5" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">Bed</text>
                <text x="60" y="307" textAnchor="middle" dominantBaseline="middle" transform="rotate(270,60,307)" fontFamily="Georgia,serif" fontSize="10.5" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">Friends</text>
                <text x="73" y="193" textAnchor="middle" dominantBaseline="middle" transform="rotate(300,73,193)" fontFamily="Georgia,serif" fontSize="9" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">Dentist</text>
                <text x="142" y="93" textAnchor="middle" dominantBaseline="middle" transform="rotate(330,142,93)" fontFamily="Georgia,serif" fontSize="10.5" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">Shop</text>
                <text x="200" y="468" textAnchor="middle" dominantBaseline="middle" transform="rotate(180,200,468)" fontFamily="Georgia,serif" fontSize="9" fontWeight="700" letterSpacing=".08em" fill="#2e1d09">Notfall</text>
                <circle cx="250" cy="250" r="82" fill="url(#wf-dialFace)" stroke="#8a652d" strokeWidth="1.5" />
                <text x="250" y="244" textAnchor="middle" fontFamily="Georgia,serif" fontSize="13" fontWeight="700" letterSpacing=".1em" fill="#5c4018">COMING</text>
                <text x="250" y="262" textAnchor="middle" fontFamily="Georgia,serif" fontSize="13" fontWeight="700" letterSpacing=".1em" fill="#5c4018">SOON</text>
                <circle cx="250" cy="250" r="13" fill="url(#wf-brassRim)" stroke="#291c0b" strokeWidth="2" />
                <circle cx="250" cy="250" r="5" fill="#291c0b" />
              </svg>
            </div>
            <div className="wf-watch-legend" aria-hidden="true">
              {people.slice(0, 8).map((person) => (
                <div key={person.id} className="wf-watch-pill">
                  <div className="wf-watch-dot" />
                  <div>
                    <div className="wf-watch-pill-name">{person.name}</div>
                    <div className="wf-watch-pill-loc">Home</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Countdown — col 1, row 3 */}
          <div className="wf-card wf-countdown">
            {countdown ? (
              <>
                <div className="wf-countdown-top">
                  <span className="wall-front-kick">Counting down</span>
                  <span className="wf-countdown-date">{countdownDateLabel(countdown.date)}</span>
                </div>
                <div className="wf-countdown-main" data-front-countdown={countdown.id} aria-label={`${countdown.label}: ${countdown.words}`}>
                  {countdown.days_left >= 1 ? (
                    <div className="wf-countdown-row">
                      <b className="wf-countdown-num">{countdown.days_left}</b>
                      <span className="wf-countdown-until">{countdown.days_left === 1 ? 'day' : 'days'} until</span>
                    </div>
                  ) : (
                    <span className="wf-countdown-num wf-countdown-today">{countdown.words}</span>
                  )}
                  <Fitted as="b" className="wf-countdown-name" sizes={COUNT_NAME_SIZES} text={countdown.label} lines={1} />
                </div>
                <span className="wf-countdown-bar" aria-hidden="true">
                  <i style={{ '--p': Math.max(0, Math.min(100, Math.round((60 - countdown.days_left) / 60 * 100))) } as CSSProperties} />
                </span>
              </>
            ) : (
              <span className="wf-countdown-none">No countdowns upcoming</span>
            )}
          </div>

          {/* Memory row — col 2, row 1 */}
          <div className="wf-memory">
            {/* Photo half (3fr) */}
            <div className="wf-photo">
              {lead ? (
                <LeadPhoto shown={lead.shown} coming={lead.coming} held={motionHeld} onOpen={onOpen} onClipFailed={onClipFailed} />
              ) : (
                <div className="wall-front-nophoto" data-front-nophoto="">
                  <p>No Live Photos from this day in earlier years</p>
                </div>
              )}
            </div>
            {/* Info half (2fr) */}
            <div className="wf-card wf-meminfo">
              <div className="wf-mem-top">
                <span className="wf-kicker">From the album</span>
                {timers != null ? (
                  <StopOrHeadline running={timers} headline={<Fitted as="div" className="wf-mem-headline" sizes={HEADLINE_SIZES} text={lead ? leadHeadline(lead.shown.slide.year, now) : 'No Live Photos Today'} />} kit={kit} />
                ) : (
                  <LiveStopOrHeadline headline={<Fitted as="div" className="wf-mem-headline" sizes={HEADLINE_SIZES} text={lead ? leadHeadline(lead.shown.slide.year, now) : 'No Live Photos Today'} />} kit={kit} />
                )}
              </div>
              <div className="wf-mem-pull">
                {caption?.when ?? 'No memories from this day in earlier years'}
              </div>
              <div className="wf-mem-bottom">
                {faces.length ? (
                  <div className="wf-mem-faces">
                    {faces.slice(0, 3).map((person) => <PersonMark key={person.id} shape="event" id={person.id} size="avatar" />)}
                  </div>
                ) : null}
                <div className="wf-mem-byline">
                  {caption?.who ? <div className="wf-mem-names">{caption.who}</div> : null}
                  {lead ? <div className="wf-mem-when">{agoWords(lead.shown.slide.year, now)}</div> : null}
                </div>
                {lead ? <span className="wf-mem-archive" aria-hidden="true">View album →</span> : null}
              </div>
            </div>
          </div>

          {/* Day ahead — col 2, row 2 */}
          <div className="wf-card wf-dayahead">
            <div className="wf-dayahead-hdr">
              <span className="wf-kicker">The Day Ahead</span>
              {!calendarHeld ? (
                <Fitted as="div" className="wf-dayahead-title" sizes={[26, 24, 22, 20]} text={aheadHeadline(ahead.rows.length + ahead.more)} />
              ) : null}
            </div>
            {calendarHeld ? (
              <Held
                head="The Calendar Has Not Called In"
                lines={[lost ? "The wall has lost the house, so the day’s events are not printed." : `The family calendar has not reached the Burrow${lastHeard ? ` since ${lastHeard}` : ' today'}.`]}
                when={lost ?? (lastHeard ? `Last heard from at ${lastHeard}` : null)}
              />
            ) : (
              <div className="wf-events" ref={aheadRef}>
                {ahead.rows.length ? ahead.rows.map((row) => (
                  <div key={row.id} className={`wf-event${row.kind === 'next' ? ' wf-event-next' : ''}`} data-front-event={row.kind}>
                    <div className="wf-ev-top">
                      <time className="wf-ev-time">
                        {row.time}
                        {row.kind === 'next' ? <span className="wall-front-soon">{row.flag === 'Happening now' ? 'now' : 'next'}</span> : null}
                      </time>
                      <EventPeople title={row.title} past={false} work={workOf(calendar, row.id)} />
                    </div>
                    <Fitted className="wf-ev-title" sizes={EVENT_TITLE_SIZES} text={row.title} />
                  </div>
                )) : (
                  <div className="wf-events-empty">
                    <Fitted as="div" className="wf-dayahead-title" sizes={[26, 24, 22, 20]} text={aheadHeadline(0)} />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Chore tracker — col 2, row 3 */}
          <div className="wf-card wf-chore">
            {rings.length ? (
              <>
                <div className="wf-chore-hdr">
                  <span className="wall-front-kick">Chores</span>
                  {board ? <span className="wf-chore-sub">{`${tasksPartLine(board)} · ${clock.time} ${clock.half}`}</span> : null}
                </div>
                <div className="wall-front-girls wf-chore-rings" data-count={rings.length} ref={girlsRef}>
                  {rings.map((ring) => (
                    <div key={ring.id} className="wall-front-girl" data-done={ring.finished ? 'true' : 'false'}>
                      <span className="wall-ring" style={{ '--p': ring.finished ? 100 : ring.pct } as CSSProperties}>
                        <PersonMark shape="ring" id={ring.id} initial={ring.initial} />
                        {ring.finished ? <s className="wall-front-tick" aria-hidden="true" /> : null}
                      </span>
                      <div className="wf-ch-info">
                        <Fitted as="b" className="wall-front-gname" sizes={GIRL_SIZES} text={ring.name} lines={1} />
                        <span className="wall-front-gcount">{ring.words}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <span className="wf-chore-empty">{board ? 'No task lists today' : 'No task lists are on the wall today'}</span>
            )}
          </div>

        </main>
      </div>
    </div>
  );
}
