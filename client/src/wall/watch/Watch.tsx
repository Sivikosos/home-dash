/**
 * THE WATCH — the Weasley-style clock on the idle front page.
 *
 * One dial, two jobs: the time (hour, minute and second hands) and where every
 * family member is (one spoon-shaped hand each, their face in the bowl). The
 * logic lives in plain functions beside this file — `places.ts` (the dial),
 * `classify.ts` (event → place), `slots.ts` (the three dynamic places),
 * `whereabouts.ts` (person → place) and `geometry.ts` (the artwork) — and this
 * component only draws their answer. It is presentational: nothing on the dial
 * is a touch target.
 *
 * A face is a crop a parent picked (`WallPerson.face`, the faces read), never a
 * Pensieve memory; with no face, or once it fails to load, the bowl shows the
 * person's initial.
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { CalendarEvent, WallPerson } from '../../api.ts';
import { houseDay } from '../home/header.ts';
import {
  ART, CENTER, DIAL_SRC, LABEL_MAX_WIDTH, LABEL_RADIUS, LABEL_SIZE, PERSON_HANDS, SIZE_ORDER, TIME_HANDS, clockAngles, labelArc, placeHands,
  type HandSize,
} from './geometry.ts';
import { watchState } from './whereabouts.ts';
import './watch.css';

export type WatchProps = {
  /** The family, in family order (the Pensieve block's people). */
  people: readonly WallPerson[];
  /** The calendar block's `watch` field: upcoming events. Absent (an older server) → everyone is Home. */
  events: readonly CalendarEvent[] | undefined;
  /** Whose work calendar the `work` feed is. */
  workPersonId: string | null;
  houseName: string;
  /** The page's clock (it ticks every CLOCK_TICK_MS); the hour and minute hands read it. */
  now: Date;
};

const NO_EVENTS: readonly CalendarEvent[] = [];
const pct = (units: number) => `${(units / ART) * 100}%`;
const turn = (deg: number): CSSProperties => ({ transform: `rotate(${deg.toFixed(2)}deg)` });

/** A rough printed width, to squeeze only the labels that would spill out of their sector. */
const estimateWidth = (label: string) => label.length * LABEL_SIZE * 0.55;

/**
 * The second hand turns by CSS alone (`watch-second` in watch.css: 60 steps a minute), started at
 * the right second when the dial mounts. No timer and no React render per second: the front page
 * keeps exactly one one-second check (test/wall-front-page.test.tsx), and the Pi only redraws
 * STOP PRESS each second. Hour and minute follow the page's own `now`.
 */
function secondsIntoMinute(): number {
  return (Date.now() % 60_000) / 1000;
}

function Face({ person }: { person: WallPerson | undefined }) {
  const [failed, setFailed] = useState<string | null>(null);
  const face = person?.face && person.face !== failed ? person.face : null;
  if (face) return <img className="watch-face-pic" src={face} alt="" draggable={false} onError={() => setFailed(face)} />;
  return <span className="watch-face-letter">{person?.name.charAt(0).toLocaleUpperCase() ?? '?'}</span>;
}

function PersonHand({ person, size, angle }: { person: WallPerson | undefined; size: HandSize; angle: number }) {
  const { src, bowl } = PERSON_HANDS[size];
  // The spire is the pointer: unturned it points to 12, so the hand turns by the place's own angle and
  // the bowl (the face) swings round opposite, as a counterweight. The face turns back by as much,
  // so it always stands upright.
  const handTurn = angle;
  return (
    <div className="watch-layer watch-person" data-watch-person={person?.id} data-watch-size={size} style={turn(handTurn)}>
      <img className="watch-layer watch-art" src={src} alt="" draggable={false} />
      <div
        className="watch-bowl"
        style={{ left: pct(CENTER - bowl.rx), top: pct(bowl.cy - bowl.ry), width: pct(bowl.rx * 2), height: pct(bowl.ry * 2) }}
      >
        <div className="watch-face" style={{ ...turn(-handTurn), width: `${(bowl.ry / bowl.rx) * 100}%` }}>
          <Face person={person} />
        </div>
      </div>
    </div>
  );
}

export function Watch({ people, events, workPersonId, houseName, now }: WatchProps) {
  const [secondDelay] = useState(() => -secondsIntoMinute());
  const minute = Math.floor(now.getTime() / 60_000);
  const slotsRef = useRef<ReadonlyMap<string, number>>(new Map());
  const arcId = useId().replace(/:/g, '');

  const state = useMemo(() => {
    const at = minute * 60_000;
    const next = watchState({
      events: events ?? NO_EVENTS,
      people,
      now: at,
      today: houseDay(new Date(at)),
      houseName,
      workPersonId,
      previousSlots: slotsRef.current,
    });
    return next;
  }, [events, people, minute, houseName, workPersonId]);
  useEffect(() => { slotsRef.current = state.slots; }, [state.slots]);

  const hands = useMemo(() => placeHands(state.people), [state.people]);
  const time = clockAngles(now);
  const byId = new Map(people.map((person) => [person.id, person]));
  const summary = state.people
    .map((spot) => `${byId.get(spot.personId)?.name ?? 'Someone'}: ${spot.label}`)
    .join(', ');

  return (
    <div className="watch" data-watch="">
      <div className="watch-dial" role="img" aria-label={summary ? `The Watch. ${summary}` : 'The Watch'}>
        <img className="watch-layer watch-art" src={DIAL_SRC} alt="" draggable={false} />
        <svg className="watch-layer watch-labels" viewBox={`0 0 ${ART} ${ART}`} aria-hidden="true">
          <defs>
            {state.dial.map((place) => <path key={place.hour} id={`${arcId}-${place.hour}`} d={labelArc(place.hour).d} />)}
          </defs>
          {state.dial.map((place) => {
            if (place.kind === 'open') {
              const rad = (place.hour * 30 * Math.PI) / 180;
              return <circle key={place.hour} className="watch-open" cx={CENTER + LABEL_RADIUS * Math.sin(rad)} cy={CENTER - LABEL_RADIUS * Math.cos(rad)} r={9} />;
            }
            const squeeze = estimateWidth(place.label) > LABEL_MAX_WIDTH;
            return (
              <text
                key={place.hour}
                className="watch-label"
                data-watch-kind={place.kind}
                fontSize={LABEL_SIZE}
                dominantBaseline="central"
                textLength={squeeze ? LABEL_MAX_WIDTH : undefined}
                lengthAdjust={squeeze ? 'spacingAndGlyphs' : undefined}
              >
                <textPath href={`#${arcId}-${place.hour}`} startOffset="50%" textAnchor="middle">{place.label}</textPath>
              </text>
            );
          })}
        </svg>
        <img className="watch-layer watch-art watch-time" src={TIME_HANDS.hour} alt="" draggable={false} style={turn(time.hour)} />
        <img className="watch-layer watch-art watch-time" src={TIME_HANDS.minute} alt="" draggable={false} style={turn(time.minute)} />
        {[...hands].sort((a, b) => SIZE_ORDER.indexOf(a.size) - SIZE_ORDER.indexOf(b.size)).map((hand) => <PersonHand key={hand.personId} person={byId.get(hand.personId)} size={hand.size} angle={hand.angle} />)}
        <img className="watch-layer watch-art watch-time watch-second" src={TIME_HANDS.second} alt="" draggable={false} style={{ animationDelay: `${secondDelay.toFixed(3)}s` }} />
      </div>
    </div>
  );
}
