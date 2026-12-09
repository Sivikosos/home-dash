/**
 * Weather detail overlay for the wall (approved mockup var/mockup-weather-detail.html).
 * Opens when the user taps the weather pill in the header — from both the front
 * page (FrontPage.tsx) and the main home board (WallHeader.tsx).
 *
 * Left: 7-day forecast cards + hourly strip (every 2 h, tap a day to reveal).
 * Right: search another city, recent city chips (localStorage), compact result.
 */
import { useCallback, useEffect, useState } from 'react';
import type { WeatherLookupView } from '../api.ts';
import type { WallPanel } from './contract.ts';
import { houseDay } from './home/header.ts';
import { degrees, skyWord } from './weather/sky.ts';
import './weather-overlay.css';

const RECENTS_KEY = 'burrow.weather.recents';
const MAX_RECENTS = 5;

const CONDITION_EMOJI: Record<string, string> = {
  'clear-night': '🌙', sunny: '☀️', partlycloudy: '⛅', cloudy: '☁️',
  fog: '🌫', rainy: '🌧', pouring: '🌧', hail: '🌨', lightning: '⛈',
  'lightning-rainy': '⛈', snowy: '❄️', 'snowy-rainy': '🌨', windy: '💨',
  'windy-variant': '💨', exceptional: '⚡',
};

function conditionEmoji(condition: string): string {
  return CONDITION_EMOJI[condition] ?? '🌡';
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

type AltState = WeatherLookupView | 'loading' | 'not-found';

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
  const [defaultLookup, setDefaultLookup] = useState<WeatherLookupView | null>(null);
  const [lookupFailed, setLookupFailed] = useState(false);
  const [altState, setAltState] = useState<AltState | null>(null);
  const [searchText, setSearchText] = useState('');
  const [recents, setRecents] = useState<string[]>(() => loadRecents());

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
    setAltState('loading');
    try {
      const res = await fetch(`/api/panel/m/calendar/weather/lookup?city=${encodeURIComponent(q)}`);
      if (!res.ok) { setAltState('not-found'); return; }
      const data = await res.json() as WeatherLookupView;
      setAltState(data);
      saveRecent(data.cityName);
      setRecents(loadRecents());
    } catch { setAltState('not-found'); }
  }, []);

  const handleSearch = useCallback(() => { void lookupCity(searchText); }, [lookupCity, searchText]);

  // Use freshly-fetched lookup forecast (always 7 days) once loaded; fall back to panel forecast.
  const activeForecast = defaultLookup?.forecast ?? forecast;
  const todayEntry = activeForecast[0] ?? null;
  const futureDays = activeForecast.slice(1, 7);
  const daysGridCols = `1.6fr ${futureDays.map(() => '1fr').join(' ')}`;

  const selectedHours = defaultLookup?.hourly.find((d) => d.day === selectedDay)?.hours ?? [];
  const selectedDayName = fullDayName(selectedDay, today);

  const stopProp = useCallback((e: React.MouseEvent | React.PointerEvent) => { e.stopPropagation(); }, []);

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
        {/* ── Left: default city forecast ── */}
        <div className="wd-left">
          {cityName ? (
            <div className="wd-city-strip">
              <span className="wd-city-name">{cityName}</span>
              <span className="wd-city-date">{cityDateStr}</span>
            </div>
          ) : null}

          <div className="wd-days" style={{ gridTemplateColumns: daysGridCols }}>
            {todayEntry ? (
              <button
                className={`wd-day wd-day--today${selectedDay === todayEntry.day && hourlyVisible ? ' wd-day--selected' : ''}`}
                onClick={() => handleDayClick(todayEntry.day)}
                aria-pressed={selectedDay === todayEntry.day && hourlyVisible}
              >
                <div className="wd-today-label">Today</div>
                <div className="wd-today-icon">{conditionEmoji(todayEntry.condition)}</div>
                <div className="wd-today-temp">{degrees(todayEntry.high) ?? '—'}</div>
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
                <div className="wd-day-icon">{conditionEmoji(day.condition)}</div>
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
                      <div className="wd-hour-icon">{conditionEmoji(h.condition)}</div>
                      <div className="wd-hour-temp">{degrees(h.temperature) ?? '—'}</div>
                      {h.precipitation_probability !== null
                        ? <div className="wd-hour-rain">{h.precipitation_probability}%</div>
                        : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : lookupFailed ? (
              <div className="wd-hourly-loading">Hourly unavailable</div>
            ) : !defaultLookup ? (
              <div className="wd-hourly-loading">Loading hourly…</div>
            ) : null
          ) : null}
        </div>

        {/* ── Divider ── */}
        <div className="wd-rule" aria-hidden="true" />

        {/* ── Right: city search ── */}
        <div className="wd-right">
          <div className="wd-right-kicker">Check another city</div>
          <div className="wd-form">
            <input
              className="wd-input"
              type="text"
              placeholder="City name…"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleSearch(); }}
              aria-label="City name"
            />
            <button className="wd-btn" onClick={handleSearch}>Go</button>
          </div>

          {recents.length > 0 ? (
            <>
              <div className="wd-recents-label">Recent</div>
              <div className="wd-recents">
                {recents.map((city) => (
                  <button
                    key={city}
                    className="wd-chip"
                    onClick={() => { setSearchText(city); void lookupCity(city); }}
                  >
                    {city}
                  </button>
                ))}
              </div>
            </>
          ) : null}

          {altState === 'loading' ? (
            <div className="wd-result-state">Loading…</div>
          ) : altState === 'not-found' ? (
            <div className="wd-result-empty">
              <p>City not found</p>
            </div>
          ) : altState ? (
            <div className="wd-result">
              <div className="wd-result-city">{altState.cityName}</div>
              {altState.now ? (
                <div className="wd-result-now">
                  <div className="wd-result-icon">{conditionEmoji(altState.now.condition)}</div>
                  <div>
                    <div className="wd-result-temp">{degrees(altState.now.temperature) ?? '—'}</div>
                    <div className="wd-result-cond">{skyWord(altState.now.condition) ?? altState.now.condition}</div>
                  </div>
                </div>
              ) : null}
              <div className="wd-mini-forecast">
                {altState.forecast.slice(0, 7).map((d) => (
                  <div
                    key={d.day}
                    className="wd-mini-day"
                    data-today={d.day === today ? '' : undefined}
                  >
                    <div className="wd-mini-name">
                      {new Date(d.day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })}
                    </div>
                    <div className="wd-mini-icon">{conditionEmoji(d.condition)}</div>
                    <div className="wd-mini-high">{degrees(d.high) ?? '—'}</div>
                    <div className="wd-mini-low">{degrees(d.low) ?? '—'}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="wd-result-empty">
              {recents.length > 0 ? (
                <p>Tap a recent city<br />or search a new one</p>
              ) : (
                <>
                  <p>Type a city name<br />to see its forecast</p>
                  <small>e.g. London · Berlin · Tokyo</small>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
