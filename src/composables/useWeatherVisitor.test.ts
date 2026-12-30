import priestess from '@/data/pet-dialogue.json'
import uChan from '@/data/pet-dialogue-live2d.json'
import { seniverseCodeToIcon, weatherConditions } from '@/data/weatherConditions'
import nichika from '@/data/pet-dialogue-nichika.json'
import type { WeatherData } from './useWeatherVisitor'
import { beforeEach, describe, expect, it, vi } from 'vitest'

function createStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    clear: () => values.clear(),
  }
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function weatherApiResponse() {
  return {
    success: true,
    location: {
      id: 'WT7W3R63DQMH',
      city: '福州',
      region: '福建',
      country: 'CN',
      path: '福州,福建,中国',
      timezone: 'Asia/Shanghai',
    },
    now: { text: '晴', code: 0, temperature: 26 },
    tomorrow: {
      date: '2026-09-01',
      text: '多云',
      code: 4,
      low: 23,
      high: 30,
    },
    cached_at: new Date().toISOString(),
    stale: false,
  }
}

function cacheLocation(source: 'seniverse-ip' | null = 'seniverse-ip') {
  localStorage.setItem('pet_location', JSON.stringify({
    city: '福州',
    region: '福建',
    country: 'CN',
    ...(source ? { source } : { lat: 26.08, lon: 119.3 }),
    updated_at: new Date().toISOString(),
  }))
}

function cacheWeather(ageMs = 0) {
  localStorage.setItem('pet_weather_cache', JSON.stringify({
    icon: 'sunny',
    temp: 25,
    desc: '晴',
    city: '福州',
    weatherCode: 0,
    tomorrow: {
      icon: 'cloudy',
      tempMin: 22,
      tempMax: 29,
      desc: '多云',
      weatherCode: 4,
    },
    _cachedAt: Date.now() - ageMs,
  }))
}

async function loadWeatherVisitor() {
  const { useWeatherVisitor } = await import('./useWeatherVisitor')
  return useWeatherVisitor()
}

describe('useWeatherVisitor secure backend weather flow', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.restoreAllMocks()
    vi.stubGlobal('localStorage', createStorage())
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  it('loads location, current weather and tomorrow forecast in one same-origin request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(weatherApiResponse()))
    vi.stubGlobal('fetch', fetchMock)

    const visitor = await loadWeatherVisitor()
    await visitor.ensureLoaded()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/weather', expect.objectContaining({
      credentials: 'omit',
      signal: expect.any(AbortSignal),
    }))
    expect(visitor.getLocationData()).toMatchObject({
      city: '福州',
      region: '福建',
      country: 'CN',
      source: 'seniverse-ip',
    })
    expect(visitor.getWeatherData()).toMatchObject({
      city: '福州',
      desc: '晴',
      temp: 26,
      tomorrow: { desc: '多云', tempMin: 23, tempMax: 30 },
    })
    const cachedLocation = JSON.parse(localStorage.getItem('pet_location') || '{}')
    expect(cachedLocation).not.toHaveProperty('ip')
    expect(cachedLocation).not.toHaveProperty('lat')
    expect(cachedLocation).not.toHaveProperty('lon')
  })

  it('covers the Seniverse V3 codes and keeps unknown weather distinct', () => {
    const expected = [
      'sunny', 'clear-night', 'sunny', 'clear-night', 'cloudy', 'partly-cloudy', 'partly-cloudy-night',
      'mostly-cloudy', 'mostly-cloudy-night', 'overcast', 'shower', 'thunder', 'hail', 'rain', 'rain',
      'heavy-rain', 'rainstorm', 'rainstorm', 'rainstorm', 'freezing-rain', 'sleet', 'snow-shower',
      'snow', 'snow', 'heavy-snow', 'blizzard', 'dust', 'dust', 'sandstorm', 'sandstorm', 'fog',
      'haze', 'wind', 'strong-wind', 'cyclone', 'cyclone', 'tornado', 'cold', 'hot',
    ]
    expect(expected.map((_, code) => seniverseCodeToIcon(code))).toEqual(expected)
    expect(Object.keys(weatherConditions).map(Number)).toEqual([...expected.keys(), 99])
    for (const code of [39, 98, 99, -1, 1.5, NaN]) expect(seniverseCodeToIcon(code)).toBe('unknown')
  })

  it('reclassifies both icons from old cached codes without a network request', async () => {
    cacheLocation()
    cacheWeather()
    const old = JSON.parse(localStorage.getItem('pet_weather_cache')!)
    old.weatherCode = 1
    Object.assign(old.tomorrow, { desc: '沙尘暴', weatherCode: 28 })
    localStorage.setItem('pet_weather_cache', JSON.stringify(old))
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const visitor = await loadWeatherVisitor()
    await visitor.ensureLoaded()
    expect(visitor.getFreshWeatherData()).toMatchObject({ icon: 'clear-night', tomorrow: { icon: 'sandstorm' } })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('selects a dedicated line for every pet and condition, even during temperature extremes', async () => {
    const { pickWeatherCareLine } = await loadWeatherVisitor()
    const talks: Record<string, string[]>[] = [priestess.weather_talk, uChan.weather_talk, nichika.weather_talk]
    for (const [code, { icon, desc }] of Object.entries(weatherConditions)) {
      const weatherCode = Number(code)
      const key = icon.replace(/-/g, '_')
      const forecast = {
        city: '成都', icon, desc, weatherCode,
        tomorrow: { icon, desc, weatherCode, tempMin: 0, tempMax: 8 },
      }
      for (const talk of talks) {
        expect(new Set(talk[key]).size).toBeGreaterThanOrEqual(2)
        for (const temp of weatherCode < 10 ? [18] : [-5, 18, 35]) {
          const candidates = talk[key].map(line => line.replace(/{{city}}/g, forecast.city)
            .replace(/{{desc}}/g, desc).replace(/{{temp}}/g, String(temp)))
          expect(candidates.every(line => !!line.trim() && !line.includes('{{'))).toBe(true)
          expect(candidates).toContain(pickWeatherCareLine(talk, { ...forecast, temp }))
        }
      }
    }
  })

  it('uses fresh local caches without another request', async () => {
    cacheLocation()
    cacheWeather()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const visitor = await loadWeatherVisitor()
    await visitor.ensureLoaded()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(visitor.getWeatherData()).toMatchObject({ city: '福州', desc: '晴' })
  })

  it('invalidates the legacy multi-provider location cache once', async () => {
    cacheLocation(null)
    cacheWeather()
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(weatherApiResponse()))
    vi.stubGlobal('fetch', fetchMock)

    const visitor = await loadWeatherVisitor()
    await visitor.ensureLoaded()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(visitor.getLocationData()).toMatchObject({ source: 'seniverse-ip' })
    expect(JSON.parse(localStorage.getItem('pet_location') || '{}')).not.toHaveProperty('lat')
  })

  it('keeps a recent stale cache when the backend is temporarily unavailable', async () => {
    cacheLocation()
    cacheWeather(2 * 60 * 60 * 1000)
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}, 502))
    vi.stubGlobal('fetch', fetchMock)

    const visitor = await loadWeatherVisitor()
    await visitor.ensureLoaded()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(visitor.getLocationData()).toMatchObject({ city: '福州' })
    expect(visitor.getWeatherData()).toMatchObject({ city: '福州', desc: '晴' })
    expect(visitor.getFreshWeatherData()).toBeNull()
    expect(localStorage.getItem('pet_weather_cache')).not.toBeNull()
  })

  it('selects a remark for the displayed forecast even when the cached weather is different', async () => {
    cacheLocation()
    cacheWeather()
    const { pickWeatherCareLine } = await loadWeatherVisitor()
    const forecast: WeatherData = {
      icon: 'cloudy', weatherCode: 4, city: '成都', desc: '多云', temp: 8,
      tomorrow: { icon: 'sunny', tempMin: 3, tempMax: 13, desc: '晴', weatherCode: 0 },
    }
    const talk = { sunny: ['晴'], cloudy: ['{{city}} {{desc}} {{temp}}℃'], rain: ['雨'], cold: ['冷'], hot: ['热'] }
    expect(pickWeatherCareLine(talk)).toBe('晴')
    expect(pickWeatherCareLine(talk, null)).toBe('')
    expect(pickWeatherCareLine(talk, forecast)).toBe('成都 多云 8℃')
    expect(pickWeatherCareLine(talk, { ...forecast, temp: 5 })).toBe('冷')
    expect(pickWeatherCareLine(talk, { ...forecast, temp: 30 })).toBe('热')
    for (const icon of ['shower', 'thunder'] as const) {
      const storm = { ...forecast, icon, temp: 31 }
      expect(pickWeatherCareLine(talk, storm)).toBe('雨')
      expect(nichika.weather_talk[icon]).toContain(pickWeatherCareLine(nichika.weather_talk, storm))
    }
    for (const icon of ['sunny', 'partly-cloudy', 'cloudy', 'rain', 'snow', 'fog'] as const) {
      const line = pickWeatherCareLine(nichika.weather_talk, { ...forecast, icon })
      expect(line).toBeTruthy()
      expect(line).not.toContain('{{')
    }
  })

  it('shares the welcome request with the pet and keeps a skipped-ahead page stable', async () => {
    let release!: (value: Response) => void
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { release = resolve }))
    vi.stubGlobal('fetch', fetchMock)

    const { prepareWelcomeWeather, getWelcomeWeather } = await import('@/components/layout/welcome/weather')
    const visitor = await loadWeatherVisitor()
    prepareWelcomeWeather()
    const first = getWelcomeWeather()
    const pending = visitor.ensureLoaded()
    expect(first.kind).toBe('unavailable')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    release(jsonResponse(weatherApiResponse()))
    await pending
    expect(first.kind).toBe('unavailable')
    expect(getWelcomeWeather()).toMatchObject({ kind: 'sun', text: expect.stringContaining('26℃') })
    expect(visitor.isDailyWeatherShown()).toBe(false)
    await visitor.ensureLoaded()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('retains server fallback weather without presenting it as current', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ ...weatherApiResponse(), stale: true })))
    const visitor = await loadWeatherVisitor()
    await visitor.ensureLoaded()
    expect(visitor.getWeatherData()?.temp).toBe(26)
    expect(visitor.getFreshWeatherData()).toBeNull()
  })

  it('falls back on timeout without immediately retrying when the pet appears', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new DOMException('Timed out', 'TimeoutError'))
    vi.stubGlobal('fetch', fetchMock)
    const visitor = await loadWeatherVisitor()
    await visitor.ensureLoaded()
    await visitor.ensureLoaded()
    expect(visitor.getFreshWeatherData()).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('still has current weather when browser storage is disabled', async () => {
    vi.stubGlobal('localStorage', undefined)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(weatherApiResponse())))
    const visitor = await loadWeatherVisitor()
    await visitor.ensureLoaded()
    expect(visitor.getFreshWeatherData()?.temp).toBe(26)
  })

  it('rejects malformed backend data without poisoning caches', async () => {
    const invalid = { ...weatherApiResponse(), tomorrow: null }
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(invalid))
    vi.stubGlobal('fetch', fetchMock)

    const visitor = await loadWeatherVisitor()
    await visitor.ensureLoaded()

    expect(visitor.getLocationData()).toBeNull()
    expect(visitor.getWeatherData()).toBeNull()
    expect(localStorage.getItem('pet_location')).toBeNull()
    expect(localStorage.getItem('pet_weather_cache')).toBeNull()
  })
})
