/**
 * Open-Meteo weather integration: when BURROW_WEATHER_CITY is set
 * and no Home Assistant weather entity is in use, the wall reads
 * the city's weather from open-meteo.com and geocoding-api.open-meteo.com.
 * Both APIs are free and require no key.
 *
 * The city is geocoded once (on first use) and the coordinates are kept
 * in memory. The weather is fetched every FETCH_EVERY_MS (30 minutes)
 * while the wall is read; each panel read gets what is held immediately
 * and the next one carries fresh data. No table, no route, no export.
 */

import type { WeatherView } from './weather.ts';

export const READY: boolean = true;

/** How long to wait between successful weather fetches. */
const FETCH_EVERY_MS = 30 * 60_000;
/** How long to wait before retrying after a failed fetch. */
const RETRY_MS = 5 * 60_000;

// ---------------------------------------------------------------- WMO mapping

/**
 * WMO weather interpretation code (Open-Meteo) → HA condition string.
 * Uses the fifteen conditions Home Assistant defines in
 * homeassistant/components/weather/const.py (server/ha.ts HA_WEATHER_CONDITIONS).
 * `isDay` only matters for code 0 (clear sky → sunny vs. clear-night).
 */
export function wmoCondition(code: number, isDay: boolean): string {
  if (code === 0)   return isDay ? 'sunny' : 'clear-night';
  if (code <= 2)    return 'partlycloudy';    // 1 mainly clear, 2 partly cloudy
  if (code === 3)   return 'cloudy';          // overcast
  if (code <= 48)   return 'fog';             // 45 fog, 48 icing fog
  if (code <= 55)   return 'rainy';           // 51–55 drizzle
  if (code <= 57)   return 'snowy-rainy';     // 56–57 freezing drizzle
  if (code <= 63)   return 'rainy';           // 61–63 rain slight/moderate
  if (code === 65)  return 'pouring';         // heavy rain
  if (code <= 67)   return 'snowy-rainy';     // 66–67 freezing rain
  if (code <= 77)   return 'snowy';           // 71–77 snow / snow grains
  if (code <= 81)   return 'rainy';           // 80–81 rain showers slight/moderate
  if (code === 82)  return 'pouring';         // violent rain showers
  if (code <= 86)   return 'snowy';           // 85–86 snow showers
  if (code === 95)  return 'lightning';       // thunderstorm
  return 'lightning-rainy';                   // 96, 99 thunderstorm with hail
}

// ---------------------------------------------------------------- city config

/** The city name from BURROW_WEATHER_CITY, trimmed, or null when not set. */
export function weatherCity(env: Record<string, string | undefined> = process.env): string | null {
  const city = env.BURROW_WEATHER_CITY?.trim();
  return city && city.length > 0 ? city : null;
}

// ---------------------------------------------------------------- in-memory state

type Coords = { lat: number; lon: number; name: string };

type State = {
  city: string;
  coords: Coords | null;
  coordsErr: boolean;
  view: WeatherView | null;
  fetchedAt: number | null;
  triedAt: number | null;
  ok: boolean;
  reading: Promise<void> | undefined;
};

let gState: State | null = null;

function getState(city: string): State {
  if (!gState || gState.city !== city) {
    gState = { city, coords: null, coordsErr: false, view: null, fetchedAt: null, triedAt: null, ok: false, reading: undefined };
  }
  return gState;
}

function fetchDue(s: State, at: number): boolean {
  if (s.reading) return false;
  if (s.triedAt === null) return true;
  return at - s.triedAt >= (s.ok ? FETCH_EVERY_MS : RETRY_MS);
}

// ---------------------------------------------------------------- network

async function geocode(city: string): Promise<Coords | null> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const json = await res.json() as { results?: { name: string; latitude: number; longitude: number }[] };
  const r = json.results?.[0];
  if (!r || typeof r.latitude !== 'number' || typeof r.longitude !== 'number') return null;
  return { lat: r.latitude, lon: r.longitude, name: r.name };
}

async function fetchWeather(coords: Coords, at: number): Promise<WeatherView | null> {
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${coords.lat}&longitude=${coords.lon}` +
    `&current=temperature_2m,weather_code,is_day` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min` +
    `&temperature_unit=celsius&timezone=auto&forecast_days=7&timeformat=iso8601`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const json = await res.json() as {
    current?: { time?: string; temperature_2m?: number | null; weather_code?: number | null; is_day?: number | null };
    daily?: { time?: string[]; weather_code?: (number | null)[]; temperature_2m_max?: (number | null)[]; temperature_2m_min?: (number | null)[] };
  };

  const cur = json.current;
  const daily = json.daily;
  if (!cur || !daily) return null;

  const code = typeof cur.weather_code === 'number' ? cur.weather_code : null;
  const isDay = cur.is_day !== 0;
  const observedAt = new Date(at).toISOString();

  const now: WeatherView['now'] = code !== null ? {
    condition: wmoCondition(code, isDay),
    temperature: typeof cur.temperature_2m === 'number' ? cur.temperature_2m : null,
    unit: '°C',
    observed_at: observedAt,
    stale: false,
  } : null;

  const times = daily.time ?? [];
  const codes = daily.weather_code ?? [];
  const highs = daily.temperature_2m_max ?? [];
  const lows  = daily.temperature_2m_min ?? [];

  const forecast = times.map((day, i) => ({
    day,
    condition: typeof codes[i] === 'number' ? wmoCondition(codes[i] as number, true) : '',
    high: typeof highs[i] === 'number' ? highs[i] as number : null,
    low:  typeof lows[i]  === 'number' ? lows[i]  as number : null,
  })).filter((d) => d.condition || d.high !== null || d.low !== null);

  return { now, forecast, forecast_at: observedAt };
}

async function doRefresh(s: State, at: number): Promise<void> {
  try {
    if (!s.coords && !s.coordsErr) {
      const coords = await geocode(s.city);
      if (coords) s.coords = coords;
      else { s.coordsErr = true; return; }
    }
    if (!s.coords) return;
    const view = await fetchWeather(s.coords, at);
    if (view) { s.view = view; s.fetchedAt = at; s.ok = true; }
    else s.ok = false;
  } catch { s.ok = false; } finally { s.reading = undefined; }
}

// ---------------------------------------------------------------- public

/**
 * The wall's weather from Open-Meteo for BURROW_WEATHER_CITY, or undefined
 * when not configured. Triggers a background refresh when data is due;
 * returns what is held immediately so panel reads never wait on the network.
 */
export function panelWeatherOpenMeteo(at: Date): WeatherView | undefined {
  const city = weatherCity();
  if (!city) return undefined;
  const s = getState(city);
  if (fetchDue(s, at.getTime())) {
    s.triedAt = at.getTime();
    s.reading = doRefresh(s, at.getTime());
  }
  if (!s.view) return undefined;
  return { ...s.view, cityName: s.coords?.name ?? city };
}

// ---------------------------------------------------------------- weather lookup with hourly

/** One hour's forecast in the lookup view: every two hours for the selected day. */
export type WeatherHour = {
  time: string;   // "HH:MM"
  condition: string;
  temperature: number | null;
  precipitation_probability: number | null;
};

/** One day's worth of two-hourly forecast entries. */
export type WeatherDayHourly = { day: string; hours: WeatherHour[] };

/** Full lookup result: current + 7-day daily + 7-day hourly (every 2 h), plus the geocoded city name. */
export type WeatherLookupView = {
  cityName: string;
  now: WeatherView['now'];
  forecast: WeatherView['forecast'];
  forecast_at: string;
  hourly: WeatherDayHourly[];
};

type LookupCacheEntry = { coords: Coords; view: WeatherLookupView; fetchedAt: number };
const lookupCache = new Map<string, LookupCacheEntry>();
const LOOKUP_TTL_MS = 30 * 60_000;

async function fetchLookupWeather(coords: Coords, at: number): Promise<WeatherLookupView | null> {
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${coords.lat}&longitude=${coords.lon}` +
    `&current=temperature_2m,weather_code,is_day` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min` +
    `&hourly=temperature_2m,weather_code,precipitation_probability,is_day` +
    `&temperature_unit=celsius&timezone=auto&forecast_days=7&timeformat=iso8601`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const json = await res.json() as {
    current?: { weather_code?: number | null; temperature_2m?: number | null; is_day?: number | null };
    daily?: { time?: string[]; weather_code?: (number | null)[]; temperature_2m_max?: (number | null)[]; temperature_2m_min?: (number | null)[] };
    hourly?: { time?: string[]; weather_code?: (number | null)[]; temperature_2m?: (number | null)[]; precipitation_probability?: (number | null)[]; is_day?: (number | null)[] };
  };

  const cur = json.current;
  const code = typeof cur?.weather_code === 'number' ? cur.weather_code : null;
  const isDay = cur?.is_day !== 0;
  const observedAt = new Date(at).toISOString();

  const now: WeatherView['now'] = code !== null ? {
    condition: wmoCondition(code, isDay),
    temperature: typeof cur?.temperature_2m === 'number' ? cur.temperature_2m : null,
    unit: '°C',
    observed_at: observedAt,
    stale: false,
  } : null;

  const daily = json.daily;
  const times = daily?.time ?? [];
  const codes = daily?.weather_code ?? [];
  const highs = daily?.temperature_2m_max ?? [];
  const lows = daily?.temperature_2m_min ?? [];
  const forecast = times
    .map((day, i) => ({
      day,
      condition: typeof codes[i] === 'number' ? wmoCondition(codes[i] as number, true) : '',
      high: typeof highs[i] === 'number' ? highs[i] as number : null,
      low: typeof lows[i] === 'number' ? lows[i] as number : null,
    }))
    .filter((d) => d.condition || d.high !== null || d.low !== null);

  const hTimes = json.hourly?.time ?? [];
  const hCodes = json.hourly?.weather_code ?? [];
  const hTemps = json.hourly?.temperature_2m ?? [];
  const hRain = json.hourly?.precipitation_probability ?? [];
  const hIsDay = json.hourly?.is_day ?? [];

  const dayMap = new Map<string, WeatherHour[]>();
  for (let i = 0; i < hTimes.length; i++) {
    const timeStr = hTimes[i] as string;
    const hour = parseInt(timeStr.slice(11, 13), 10);
    if (hour % 2 !== 0) continue;
    const day = timeStr.slice(0, 10);
    const hCode = typeof hCodes[i] === 'number' ? hCodes[i] as number : null;
    if (!dayMap.has(day)) dayMap.set(day, []);
    dayMap.get(day)!.push({
      time: timeStr.slice(11, 16),
      condition: hCode !== null ? wmoCondition(hCode, hIsDay[i] !== 0) : '',
      temperature: typeof hTemps[i] === 'number' ? hTemps[i] as number : null,
      precipitation_probability: typeof hRain[i] === 'number' ? hRain[i] as number : null,
    });
  }

  const hourly: WeatherDayHourly[] = [...dayMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, hours]) => ({ day, hours }));

  return { cityName: coords.name, now, forecast, forecast_at: observedAt, hourly };
}

/**
 * Look up current + 7-day daily + 7-day hourly (every 2 h) for any city name.
 * Results are cached 30 minutes. Returns null when the city cannot be geocoded
 * or the network request fails.
 */
export async function lookupCityWeather(city: string, at: Date): Promise<WeatherLookupView | null> {
  const key = city.toLowerCase().trim();
  if (!key) return null;
  const cached = lookupCache.get(key);
  if (cached && at.getTime() - cached.fetchedAt < LOOKUP_TTL_MS) return cached.view;
  const coords = cached?.coords ?? await geocode(city);
  if (!coords) return null;
  const view = await fetchLookupWeather(coords, at.getTime());
  if (!view) return null;
  lookupCache.set(key, { coords, view, fetchedAt: at.getTime() });
  return view;
}
