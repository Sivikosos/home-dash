/**
 * Weather detail overlay for the wall (approved mockup var/mockup-weather-detail.html).
 * Opens when the user taps the weather pill in the header.
 *
 * Left column (~70%): 7-day forecast cards + hourly strip (every 2 h) for the
 *   selected day, all from the default city (BURROW_WEATHER_CITY).
 * Right column (480px): search another city, recent city chips, compact result.
 *
 * Uses data-front-interact="" so the FrontPage dismiss handler ignores it.
 */
import { useCallback, useEffect, useState } from 'react';
import type { WeatherLookupView } from '../api.ts';
import type { WallPanel } from './contract.ts';
import { houseDay } from './home/header.ts';
import { degrees, skyWord } from './weather/sky.ts';
import './weather-overlay.css';

const RECENTS_KEY = 'burrow.weather.recents';
const MAX_RECENTS = 5;

function loadRecents(): string[] {
  try { return JSON.parse(localStorage.getItem(RECENTS_KEY) ?? '[]') as string[]; } catch { return []; }
}

function saveRecent(city: string): void {
  const prev = loadRecents().filter((c) => c.toLowerCase() !== city.toLowerCase());
  localStorage.setItem(RECENTS_KEY, JSON.stringify([city, ...prev].slice(0, MAX_RECENTS)));
}

function dayLabel(day: string, today: string): string {
  if (day === today) return 'Today';
  const diff = Math.round(
    (new Date(day + 'T12:00:00').getTime() - new Date(today + 'T12:00:00').getTime()) / 86_400_000,
  );
  if (diff === 1) return 'Tomorrow';
  return new Date(day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' });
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

  const [selectedDay, setSelectedDay] = useState<string>(() => forecast[0]?.day ?? today);
  const [defaultLookup, setDefaultLookup] = useState<WeatherLookupView | null>(null);
  const [altState, setAltState] = useState<AltState | null>(null);
  const [searchText, setSearchText] = useState('');
  const [recents, setRecents] = useState<string[]>(() => loadRecents());

  // Fetch hourly data for the default city on mount.
  useEffect(() => {
    if (!cityName) return;
    void (async () => {
      const res = await fetch(`/api/panel/m/calendar/weather/lookup?city=${encodeURIComponent(cityName)}`);
      if (!res.ok) return;
      const data = await res.json() as WeatherLookupView;
      setDefaultLookup(data);
    })();
  }, [cityName]);

  // Auto-select first forecast day once available.
  useEffect(() => {
    if (forecast.length > 0) setSelectedDay((prev) => prev || forecast[0]!.day);
  }, [forecast.length]);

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

  // Hourly data: use defaultLookup for the main city.
  const selectedHours = defaultLookup?.hourly.find((d) => d.day === selectedDay)?.hours ?? [];

  // Stop propagation so the FrontPage dismiss handler (letGo/lifted) is never reached.
  const stopProp = useCallback((e: React.MouseEvent | React.PointerEvent) => { e.stopPropagation(); }, []);

  return (
    <div
      className="wd-overlay"
      data-front-interact=""
      onClick={stopProp}
      onPointerUp={stopProp}
    >
      <div className="wd-inner">
        <button className="wd-close" onClick={onClose} aria-label="Close weather overlay">×</button>

        <div className="wd-body">
          {/* ── Left: default city forecast ── */}
          <div className="wd-left">
            {cityName ? <div className="wd-city-name">{cityName}</div> : null}

            <div className="wd-days">
              {forecast.slice(0, 7).map((day) => {
                const word = skyWord(day.condition);
                const high = degrees(day.high);
                const low = degrees(day.low);
                return (
                  <button
                    key={day.day}
                    className="wd-day-card"
                    data-selected={selectedDay === day.day ? 'true' : undefined}
                    onClick={() => setSelectedDay(day.day)}
                    aria-pressed={selectedDay === day.day}
                  >
                    <div className="wd-day-label">{dayLabel(day.day, today)}</div>
                    <div className="wd-day-condition">{word ?? day.condition}</div>
                    <div className="wd-day-temps">
                      {high ? <span className="wd-day-high">{high}</span> : null}
                      {low ? <span className="wd-day-low">{low}</span> : null}
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedHours.length > 0 ? (
              <div className="wd-hourly">
                {selectedHours.map((h) => (
                  <div key={h.time} className="wd-hour">
                    <div className="wd-hour-time">{h.time}</div>
                    <div className="wd-hour-cond">{skyWord(h.condition) ?? h.condition}</div>
                    <div className="wd-hour-temp">{h.temperature !== null ? degrees(h.temperature) : '—'}</div>
                    {h.precipitation_probability !== null
                      ? <div className="wd-hour-rain">{h.precipitation_probability}%</div>
                      : null}
                  </div>
                ))}
              </div>
            ) : cityName && !defaultLookup ? (
              <div className="wd-hourly-loading">Loading hourly…</div>
            ) : null}
          </div>

          {/* ── Divider ── */}
          <div className="wd-divider" aria-hidden="true" />

          {/* ── Right: city search ── */}
          <div className="wd-right">
            <div className="wd-search-kicker">Check another city</div>
            <div className="wd-search-row">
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
            ) : null}

            {altState === 'loading' ? (
              <div className="wd-result-state">Loading…</div>
            ) : altState === 'not-found' ? (
              <div className="wd-result-state">City not found.</div>
            ) : altState ? (
              <div className="wd-result-card">
                <div className="wd-result-city">{altState.cityName}</div>
                {altState.now ? (
                  <div className="wd-result-now">
                    {altState.now.temperature !== null ? degrees(altState.now.temperature) : null}
                    {altState.now.temperature !== null && altState.now.condition ? ' · ' : null}
                    {skyWord(altState.now.condition) ?? altState.now.condition}
                  </div>
                ) : null}
                <div className="wd-result-forecast">
                  {altState.forecast.slice(0, 4).map((d) => (
                    <div key={d.day} className="wd-result-day">
                      <div className="wd-result-day-label">
                        {new Date(d.day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })}
                      </div>
                      <div className="wd-result-day-temps">
                        {d.high !== null ? degrees(d.high) : '—'}
                        {' / '}
                        {d.low !== null ? degrees(d.low) : '—'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
