/**
 * Weather detail overlay for the wall (approved mockup var/mockup-weather-detail.html).
 * Opens when the user taps the weather pill in the header — from both the front
 * page (FrontPage.tsx) and the main home board (WallHeader.tsx).
 *
 * Left: 7-day forecast cards + hourly strip (every 2 h, tap a day to reveal).
 *   Shows the home city by default; switches to any searched city while the
 *   overlay is open. Closing and reopening always restores the home city.
 * Right: search form + recent city name chips. Tapping a chip loads that city
 *   on the left; a "← Home" link resets to the home city.
 */
import { useCallback, useEffect, useState } from 'react';
import type { WeatherLookupView } from '../api.ts';
import type { WallPanel } from './contract.ts';
import { houseDay } from './home/header.ts';
import { degrees, skyMark, skyWord } from './weather/sky.ts';
import { KitPicture } from './kit/KitPicture.tsx';
import './weather-overlay.css';

const RECENTS_KEY = 'burrow.weather.recents';
const MAX_RECENTS = 10;

function WxIcon({ condition, size }: { condition: string; size: number }) {
  const mark = skyMark(condition) ?? 'clear';
  return <KitPicture place="wx" name={mark} on="card" size={size} />;
}

/** The on-screen keyboard: German QWERTZ, with its umlauts and ß. */
const KBD_ROWS = [
  ['Q','W','E','R','T','Z','U','I','O','P','Ü'],
  ['A','S','D','F','G','H','J','K','L','Ö','Ä'],
  ['Y','X','C','V','B','N','M','ß','⌫'],
] as const;

const PRESS_MS = 120;

function kbdPress(cb: () => void) {
  return (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const btn = e.currentTarget;
    btn.setAttribute('data-pressed', '');
    setTimeout(() => btn.removeAttribute('data-pressed'), PRESS_MS);
    cb();
  };
}

function WallKeyboard({ onKey, onGo, onClose }: {
  onKey: (key: string) => void;
  onGo: () => void;
  onClose: () => void;
}) {
  return (
    <div className="wd-kbd" onPointerDown={(e) => e.stopPropagation()}>
      {KBD_ROWS.map((row, i) => (
        <div key={i} className="wd-kbd-row">
          {row.map((key) => (
            <button
              key={key}
              className={`wd-kbd-key${key === '⌫' ? ' wd-kbd-key--wide' : ''}`}
              onPointerDown={kbdPress(() => onKey(key === '⌫' ? 'Backspace' : key))}
            >
              {key}
            </button>
          ))}
        </div>
      ))}
      <div className="wd-kbd-row wd-kbd-row--bottom">
        <button className="wd-kbd-space" onPointerDown={kbdPress(() => onKey(' '))}>Space</button>
        <button className="wd-kbd-go" onPointerDown={kbdPress(onGo)}>Go</button>
        <button className="wd-kbd-close" onPointerDown={kbdPress(onClose)}>✕</button>
      </div>
    </div>
  );
}

function loadRecents(): string[] {
  try { return JSON.parse(localStorage.getItem(RECENTS_KEY) ?? '[]') as string[]; } catch { return []; }
}

function saveRecent(city: string): void {
  const prev = loadRecents().filter((c) => c.toLowerCase() !== city.toLowerCase());
  localStorage.setItem(RECENTS_KEY, JSON.stringify([city, ...prev].slice(0, MAX_RECENTS)));
}

function dayLabel(day: string, today: string): string {
  if (day === today) return 'Today';
  return new Date(day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' });
}

function fullDayName(day: string, today: string): string {
  if (day === today) return 'Today';
  return new Date(day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' });
}

function isCurrentHour(time: string, now: Date, selectedDay: string, today: string): boolean {
  if (selectedDay !== today) return false;
  const currentHour = now.getHours();
  const slotHour = parseInt(time.split(':')[0] ?? '0', 10);
  return currentHour >= slotHour && currentHour < slotHour + 2;
}

export function WeatherOverlay({ panel, now, onClose }: {
  panel: WallPanel | null;
  now: Date;
  onClose: () => void;
}) {
  const weather = panel?.blocks.calendar?.weather ?? null;
  const forecast = weather?.forecast ?? [];
  const cityName = weather?.cityName ?? '';
  const today = houseDay(now);
  const cityDateStr = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  const [selectedDay, setSelectedDay] = useState<string>(() => forecast[0]?.day ?? today);
  const [hourlyVisible, setHourlyVisible] = useState(false);
  // Home city data fetched once on open (provides hourly for Nuremberg)
  const [defaultLookup, setDefaultLookup] = useState<WeatherLookupView | null>(null);
  const [lookupFailed, setLookupFailed] = useState(false);
  // Searched city — when set, its data drives the left panel instead of the home city
  const [altCity, setAltCity] = useState<WeatherLookupView | null>(null);
  const [searchStatus, setSearchStatus] = useState<'idle' | 'loading' | 'not-found'>('idle');
  const [searchText, setSearchText] = useState('');
  const [recents, setRecents] = useState<string[]>(() => loadRecents());
  const [kbdVisible, setKbdVisible] = useState(false);

  useEffect(() => {
    if (!cityName) return;
    setLookupFailed(false);
    void (async () => {
      try {
        const res = await fetch(`/api/panel/m/calendar/weather/lookup?city=${encodeURIComponent(cityName)}`);
        if (!res.ok) { setLookupFailed(true); return; }
        const data = await res.json() as WeatherLookupView;
        setDefaultLookup(data);
      } catch { setLookupFailed(true); }
    })();
  }, [cityName]);

  const handleDayClick = useCallback((day: string) => {
    setSelectedDay(day);
    setHourlyVisible(true);
  }, []);

  const lookupCity = useCallback(async (city: string) => {
    const q = city.trim();
    if (!q) return;
    setSearchStatus('loading');
    setHourlyVisible(false);
    try {
      const res = await fetch(`/api/panel/m/calendar/weather/lookup?city=${encodeURIComponent(q)}`);
      if (!res.ok) { setSearchStatus('not-found'); return; }
      const data = await res.json() as WeatherLookupView;
      setAltCity(data);
      setSearchStatus('idle');
      setSelectedDay(data.forecast[0]?.day ?? today);
      saveRecent(data.cityName);
      setRecents(loadRecents());
    } catch { setSearchStatus('not-found'); }
  }, [today]);

  const handleSearch = useCallback(() => { setKbdVisible(false); void lookupCity(searchText); }, [lookupCity, searchText]);

  const handleKbdKey = useCallback((key: string) => {
    if (key === 'Backspace') setSearchText((prev) => prev.slice(0, -1));
    else setSearchText((prev) => prev.length < 17 ? prev + key : prev);
  }, []);

  const resetToHome = useCallback(() => {
    setAltCity(null);
    setSearchStatus('idle');
    setHourlyVisible(false);
    setSelectedDay((defaultLookup?.forecast ?? forecast)[0]?.day ?? today);
  }, [defaultLookup, forecast, today]);

  // The city whose data is shown on the left
  const displayLookup = altCity ?? defaultLookup;
  const activeForecast = displayLookup?.forecast ?? forecast;
  const activeCityName = displayLookup?.cityName ?? cityName;
  // Current temperature for the Today card — prefer live reading over daily high
  const currentTemp = displayLookup?.now?.temperature ?? weather?.now?.temperature ?? null;
  const todayEntry = activeForecast[0] ?? null;
  const futureDays = activeForecast.slice(1, 7);
  const daysGridCols = `1.6fr ${futureDays.map(() => '1fr').join(' ')}`;

  const selectedHours = (displayLookup?.hourly ?? []).find((d) => d.day === selectedDay)?.hours ?? [];
  const selectedDayName = fullDayName(selectedDay, today);

  const stopProp = useCallback((e: React.MouseEvent | React.PointerEvent) => { e.stopPropagation(); }, []);

  const activeChipCity = altCity?.cityName ?? null;

  return (
    <div
      className="wd-overlay"
      data-front-interact=""
      onClick={stopProp}
      onPointerUp={stopProp}
    >
      <div className="wd-topbar">
        <span className="wd-title">Weather</span>
        <button className="wd-close" onClick={onClose} aria-label="Close weather overlay">×</button>
      </div>

      <div className="wd-body">
        {/* ── Left: active city forecast ── */}
        <div className="wd-left">
          <div className="wd-city-strip">
            {activeCityName ? <span className="wd-city-name">{activeCityName}</span> : null}
            <span className="wd-city-date">{cityDateStr}</span>
            {altCity && cityName ? (
              <button className="wd-city-home" onClick={resetToHome} aria-label={`Back to ${cityName}`}>
                ← {cityName}
              </button>
            ) : null}
          </div>

          <div className="wd-days" style={{ gridTemplateColumns: daysGridCols }}>
            {todayEntry ? (
              <button
                className={`wd-day wd-day--today${selectedDay === todayEntry.day && hourlyVisible ? ' wd-day--selected' : ''}`}
                onClick={() => handleDayClick(todayEntry.day)}
                aria-pressed={selectedDay === todayEntry.day && hourlyVisible}
              >
                <div className="wd-today-label">Today</div>
                <div className="wd-today-icon"><WxIcon condition={todayEntry.condition} size={56} /></div>
                <div className="wd-today-temp">{degrees(currentTemp) ?? '—'}</div>
                <div className="wd-today-cond">{skyWord(todayEntry.condition) ?? todayEntry.condition}</div>
              </button>
            ) : null}
            {futureDays.map((day) => (
              <button
                key={day.day}
                className={`wd-day${selectedDay === day.day && hourlyVisible ? ' wd-day--selected' : ''}`}
                onClick={() => handleDayClick(day.day)}
                aria-pressed={selectedDay === day.day && hourlyVisible}
              >
                <div className="wd-day-name">{dayLabel(day.day, today)}</div>
                <div className="wd-day-icon"><WxIcon condition={day.condition} size={40} /></div>
                <div className="wd-day-high">{degrees(day.high) ?? '—'}</div>
                <div className="wd-day-low">{degrees(day.low) ?? '—'}</div>
              </button>
            ))}
          </div>

          {hourlyVisible ? (
            selectedHours.length > 0 ? (
              <div className="wd-hourly">
                <div className="wd-hourly-label">{selectedDayName} · Hourly</div>
                <div className="wd-hourly-row">
                  {selectedHours.map((h) => (
                    <div
                      key={h.time}
                      className="wd-hour"
                      data-now={isCurrentHour(h.time, now, selectedDay, today) ? '' : undefined}
                    >
                      <div className="wd-hour-time">{h.time}</div>
                      <div className="wd-hour-icon"><WxIcon condition={h.condition} size={24} /></div>
                      <div className="wd-hour-temp">{degrees(h.temperature) ?? '—'}</div>
                      {h.precipitation_probability !== null
                        ? <div className="wd-hour-rain">{h.precipitation_probability}%</div>
                        : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : !altCity && lookupFailed ? (
              <div className="wd-hourly-loading">Hourly unavailable</div>
            ) : !altCity && !defaultLookup ? (
              <div className="wd-hourly-loading">Loading hourly…</div>
            ) : null
          ) : null}
        </div>

        {/* ── Divider ── */}
        <div className="wd-rule" aria-hidden="true" />

        {/* ── Right: search + recent city names ── */}
        <div className="wd-right">
          <div className="wd-right-kicker">Check another city</div>
          <div className="wd-form">
            <input
              className="wd-input"
              type="text"
              placeholder="City name…"
              value={searchText}
              maxLength={17}
              readOnly
              onPointerDown={() => setKbdVisible(true)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleSearch(); }}
              aria-label="City name"
            />
            <button className="wd-btn" onClick={handleSearch}>Go</button>
          </div>

          {searchStatus === 'loading' ? (
            <div className="wd-result-state">Searching…</div>
          ) : searchStatus === 'not-found' ? (
            <div className="wd-result-state wd-result-state--error">City not found</div>
          ) : null}

          {recents.length > 0 ? (
            <>
              <div className="wd-recents-label">Recent</div>
              <div className="wd-recents">
                {recents.map((city) => (
                  <button
                    key={city}
                    className={`wd-chip${activeChipCity?.toLowerCase() === city.toLowerCase() ? ' wd-chip--active' : ''}`}
                    onClick={() => { void lookupCity(city); }}
                  >
                    {city}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="wd-result-empty">
              <p>Type a city name<br />to see its forecast</p>
              <small>e.g. London · Berlin · Tokyo</small>
            </div>
          )}
        </div>
      </div>

      {kbdVisible ? (
        <WallKeyboard
          onKey={handleKbdKey}
          onGo={handleSearch}
          onClose={() => setKbdVisible(false)}
        />
      ) : null}
    </div>
  );
}
