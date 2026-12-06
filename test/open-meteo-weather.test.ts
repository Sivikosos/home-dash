/**
 * Open-Meteo weather integration: WMO-code-to-condition mapping
 * and city-name env-var reader (server/modules/calendar/open-meteo.ts).
 */
import { describe, expect, test } from 'bun:test';
import { wmoCondition, weatherCity } from '../server/modules/calendar/open-meteo.ts';

describe('wmoCondition: WMO weather code → HA condition string', () => {
  test('clear sky: sunny by day, clear-night at night', () => {
    expect(wmoCondition(0, true)).toBe('sunny');
    expect(wmoCondition(0, false)).toBe('clear-night');
  });

  test('1–2 mainly/partly cloudy → partlycloudy', () => {
    expect(wmoCondition(1, true)).toBe('partlycloudy');
    expect(wmoCondition(2, true)).toBe('partlycloudy');
  });

  test('3 overcast → cloudy', () => {
    expect(wmoCondition(3, true)).toBe('cloudy');
  });

  test('45 and 48 fog → fog', () => {
    expect(wmoCondition(45, true)).toBe('fog');
    expect(wmoCondition(48, true)).toBe('fog');
  });

  test('51–55 drizzle → rainy', () => {
    for (const code of [51, 53, 55]) expect(wmoCondition(code, true), `code ${code}`).toBe('rainy');
  });

  test('56–57 freezing drizzle → snowy-rainy', () => {
    expect(wmoCondition(56, true)).toBe('snowy-rainy');
    expect(wmoCondition(57, true)).toBe('snowy-rainy');
  });

  test('61–63 rain → rainy, 65 heavy rain → pouring', () => {
    expect(wmoCondition(61, true)).toBe('rainy');
    expect(wmoCondition(63, true)).toBe('rainy');
    expect(wmoCondition(65, true)).toBe('pouring');
  });

  test('66–67 freezing rain → snowy-rainy', () => {
    expect(wmoCondition(66, true)).toBe('snowy-rainy');
    expect(wmoCondition(67, true)).toBe('snowy-rainy');
  });

  test('71–77 snow → snowy', () => {
    for (const code of [71, 73, 75, 77]) expect(wmoCondition(code, true), `code ${code}`).toBe('snowy');
  });

  test('80–81 rain showers → rainy, 82 violent → pouring', () => {
    expect(wmoCondition(80, true)).toBe('rainy');
    expect(wmoCondition(81, true)).toBe('rainy');
    expect(wmoCondition(82, true)).toBe('pouring');
  });

  test('85–86 snow showers → snowy', () => {
    expect(wmoCondition(85, true)).toBe('snowy');
    expect(wmoCondition(86, true)).toBe('snowy');
  });

  test('95 thunderstorm → lightning, 96/99 with hail → lightning-rainy', () => {
    expect(wmoCondition(95, true)).toBe('lightning');
    expect(wmoCondition(96, true)).toBe('lightning-rainy');
    expect(wmoCondition(99, true)).toBe('lightning-rainy');
  });

  test('every returned value is a known HA condition', () => {
    const HA = new Set(['clear-night', 'cloudy', 'exceptional', 'fog', 'hail', 'lightning',
      'lightning-rainy', 'partlycloudy', 'pouring', 'rainy', 'snowy', 'snowy-rainy', 'sunny', 'windy', 'windy-variant']);
    const codes = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99];
    for (const code of codes) {
      for (const isDay of [true, false]) {
        const cond = wmoCondition(code, isDay);
        expect(HA.has(cond), `code ${code} isDay=${isDay} → "${cond}"`).toBe(true);
      }
    }
  });
});

describe('weatherCity: reads BURROW_WEATHER_CITY', () => {
  test('returns the trimmed city name when set', () => {
    expect(weatherCity({ BURROW_WEATHER_CITY: 'Nuremberg' })).toBe('Nuremberg');
    expect(weatherCity({ BURROW_WEATHER_CITY: '  Nürnberg  ' })).toBe('Nürnberg');
  });

  test('returns null when unset or blank', () => {
    expect(weatherCity({})).toBeNull();
    expect(weatherCity({ BURROW_WEATHER_CITY: '' })).toBeNull();
    expect(weatherCity({ BURROW_WEATHER_CITY: '   ' })).toBeNull();
  });
});
