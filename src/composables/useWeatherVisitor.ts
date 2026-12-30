/**
 * useWeatherVisitor — 访客位置 + 天气数据层。
 *
 * 数据流：同源 /api/weather → sleepy 从可信代理链取得访客公网 IP
 * → 服务端以显式 IP 请求心知天气 → 返回统一的城市、实时天气和明日预报。
 * API 私钥与访客 IP 均不会进入浏览器响应。
 *
 * 缓存策略：位置 12h，天气正常使用 1h；请求失败时最多保留 6h 的旧天气兜底。
 */

import { ref, type Ref } from 'vue'
import { usePetMemory } from './usePetMemory'
import { seniverseCodeToIcon, type WeatherIcon } from '@/data/weatherConditions'

export type { WeatherIcon } from '@/data/weatherConditions'

// 晴和普通云量变化时才让气温优先。雾、风沙、降水等保留各自的提醒。
const neutralIcons = new Set<WeatherIcon>([
  'sunny', 'clear-night', 'partly-cloudy', 'partly-cloudy-night',
  'cloudy', 'mostly-cloudy', 'mostly-cloudy-night', 'overcast',
])

// ===== 类型 =====

export interface LocationData {
  city: string
  region: string
  country: string
  updated_at: string
  source: 'seniverse-ip'
  /** 兼容迁移前的本地缓存；新接口不再向浏览器返回经纬度。 */
  lat?: number
  lon?: number
}

export interface WeatherData {
  icon: WeatherIcon
  temp: number
  desc: string
  city: string
  /** 心知天气原始 weather code，用于对话类型判定 */
  weatherCode: number
  tomorrow: {
    icon: WeatherIcon
    tempMin: number
    tempMax: number
    desc: string
    weatherCode: number
  }
}

// ===== 缓存 keys =====
const LS_LOCATION = 'pet_location'
const LS_WEATHER = 'pet_weather_cache'
const LS_WEATHER_DAILY = 'weather_daily_shown'

// ===== 模块级单例 =====
interface CachedWeather extends WeatherData {
  _cachedAt: number
  _stale?: boolean
}

let _locationData: Ref<LocationData | null> | null = null
let _weatherData: Ref<CachedWeather | null> | null = null
let _retryAfter = 0
let _initPromise: Promise<void> | null = null

class WeatherHttpError extends Error {
  constructor(readonly status: number) {
    super(`Weather API returned ${status}`)
    this.name = 'WeatherHttpError'
  }
}

interface WeatherApiResponse {
  success: boolean
  location: {
    city: string
    region: string
    country: string
  }
  now: {
    text: string
    code: number
    temperature: number
  }
  tomorrow: {
    date: string
    text: string
    code: number
    low: number
    high: number
  }
  cached_at: string
  stale?: boolean
}

export function useWeatherVisitor() {
  if (!_locationData) _locationData = ref(loadCachedLocation())
  if (!_weatherData) _weatherData = ref(loadCachedWeather())
  const locationData = _locationData!
  const weatherData = _weatherData!

  // ===== 缓存读写 =====
  function loadCachedLocation(): LocationData | null {
    try {
      const raw = localStorage.getItem(LS_LOCATION)
      if (!raw) return null
      const data = JSON.parse(raw) as LocationData
      // 旧链路使用 ip-api/ip.sb，迁移后强制刷新一次以免继续展示错误城市。
      if (data.source !== 'seniverse-ip' || !data.city?.trim()) {
        localStorage.removeItem(LS_LOCATION)
        localStorage.removeItem(LS_WEATHER)
        return null
      }
      const age = Date.now() - new Date(data.updated_at).getTime()
      if (age > 12 * 60 * 60 * 1000) return null
      return data
    } catch { return null }
  }

  function saveCachedLocation(data: LocationData) {
    try { localStorage.setItem(LS_LOCATION, JSON.stringify(data)) } catch { /* ignore */ }
  }

  function loadCachedWeather(): CachedWeather | null {
    try {
      const raw = localStorage.getItem(LS_WEATHER)
      if (!raw) return null
      const data = JSON.parse(raw)
      // 最多保留 6 小时旧数据；超过 1 小时时仍会请求刷新，失败才继续显示旧值。
      if (!Number.isFinite(data?._cachedAt) || Date.now() - data._cachedAt > 6 * 60 * 60 * 1000) return null
      if (!data.tomorrow) return null
      // 缓存可能由旧版写入，不能沿用当时的图标分类。
      data.icon = seniverseCodeToIcon(data.weatherCode)
      data.tomorrow.icon = seniverseCodeToIcon(data.tomorrow.weatherCode)
      return data as CachedWeather
    } catch { return null }
  }

  // 公告只播报当前天气。桌宠原有的 getWeatherData 仍可读取故障时保留的旧值。
  function getFreshWeatherData(): WeatherData | null {
    const data = weatherData.value
    if (!data || data._stale || !locationData.value || data.city !== locationData.value.city) return null
    return Date.now() - data._cachedAt <= 60 * 60 * 1000 ? data : null
  }

  function saveCachedWeather(data: CachedWeather) {
    try { localStorage.setItem(LS_WEATHER, JSON.stringify(data)) } catch { /* ignore */ }
  }

  // ===== API 调用 =====

  function assertWeatherResponse(value: unknown): asserts value is WeatherApiResponse {
    const data = value as Partial<WeatherApiResponse> | null
    if (
      !data?.success
      || !data.location?.city
      || typeof data.now?.text !== 'string'
      || !data.now.text.trim()
      || !Number.isFinite(data.now?.code)
      || !Number.isFinite(data.now?.temperature)
      || !data.tomorrow?.date
      || !data.tomorrow?.text
      || !Number.isFinite(data.tomorrow?.code)
      || !Number.isFinite(data.tomorrow?.low)
      || !Number.isFinite(data.tomorrow?.high)
      || !data.cached_at
      || !Number.isFinite(Date.parse(data.cached_at))
    ) {
      throw new Error('天气接口返回了无效数据')
    }
  }

  async function fetchWeatherBundle(): Promise<{
    location: LocationData
    weather: CachedWeather
  }> {
    const resp = await fetch('/api/weather', {
      credentials: 'omit',
      signal: AbortSignal.timeout(10_000),
    })
    if (!resp.ok) throw new WeatherHttpError(resp.status)
    const data: unknown = await resp.json()
    assertWeatherResponse(data)

    const code = data.now.code
    const tomorrowCode = data.tomorrow.code
    return {
      location: {
        city: data.location.city,
        region: data.location.region || '',
        country: data.location.country || '',
        updated_at: data.cached_at,
        source: 'seniverse-ip',
      },
      weather: {
        _cachedAt: Date.parse(data.cached_at),
        _stale: data.stale === true,
        icon: seniverseCodeToIcon(code),
        temp: data.now.temperature,
        desc: data.now.text,
        city: data.location.city,
        weatherCode: code,
        tomorrow: {
          icon: seniverseCodeToIcon(tomorrowCode),
          tempMin: data.tomorrow.low,
          tempMax: data.tomorrow.high,
          desc: data.tomorrow.text,
          weatherCode: tomorrowCode,
        },
      },
    }
  }

  // ===== 初始化 =====
  async function ensureLoaded(): Promise<void> {
    if (_initPromise) return _initPromise
    if (getFreshWeatherData() || Date.now() < _retryAfter) return

    // 与后端同一访客的重试窗口一致，预读失败后立即展开主页不会重复请求。
    _retryAfter = Date.now() + 10_000
    _initPromise = (async () => {
      try {
        const bundle = await fetchWeatherBundle()
        locationData.value = bundle.location
        weatherData.value = bundle.weather
        saveCachedLocation(bundle.location)
        saveCachedWeather(bundle.weather)
      } catch (e) {
        // 保留最多 6 小时的旧天气。后端也会在心知短暂故障时返回陈旧缓存。
        console.warn('[useWeatherVisitor] 获取失败:', e)
      } finally {
        _initPromise = null
      }
    })()

    return _initPromise
  }

  // ===== 位置变更检测 =====
  function hasLocationChanged(): boolean {
    const memory = usePetMemory()
    const prev = memory.getLocation()
    const cur = locationData.value
    if (!cur || !cur.city) return false
    if (!prev) { memory.saveLocation(cur); return false }
    if (prev.city !== cur.city || prev.country !== cur.country) {
      memory.saveLocation(cur)
      return true
    }
    return false
  }

  function getWeatherData(): WeatherData | null { return weatherData.value }
  function getLocationData(): LocationData | null { return locationData.value }

  // ===== 每日天气展示标记 =====
  function isDailyWeatherShown(): boolean {
    try {
      return localStorage.getItem(LS_WEATHER_DAILY) === new Date().toISOString().slice(0, 10)
    } catch { return false }
  }
  function markDailyWeatherShown(): void {
    try { localStorage.setItem(LS_WEATHER_DAILY, new Date().toISOString().slice(0, 10)) } catch { /* ignore */ }
  }

  // ===== 对话句选取 =====

  function pickWeatherLine(weatherTalk?: Record<string, string[]>, w: WeatherData | null = weatherData.value): string | null {
    if (!weatherTalk || !w) return null

    const temperature = w.temp >= 30 ? 'hot' : w.temp <= 5 ? 'cold' : null
    const key = w.icon.replace(/-/g, '_')
    const fallback = w.icon === 'shower' || w.icon === 'thunder' ? 'rain' : 'default'
    const lines = (temperature && neutralIcons.has(w.icon) && weatherTalk[temperature]?.length)
      ? weatherTalk[temperature]
      : weatherTalk[key] ?? weatherTalk[fallback] ?? weatherTalk.default
    if (!lines?.length) return null
    const line = lines[Math.floor(Math.random() * lines.length)]
    return line
      .replace(/\{\{city\}\}/g, w.city)
      .replace(/\{\{desc\}\}/g, w.desc)
      .replace(/\{\{temp\}\}/g, String(w.temp))
  }

  function pickLocationChangeLine(locationChange?: string[]): string | null {
    if (!locationChange?.length || !locationData.value) return null
    const line = locationChange[Math.floor(Math.random() * locationChange.length)]
    return line.replace(/\{\{city\}\}/g, locationData.value.city)
  }

  function pickWeatherCareLine(weatherTalk?: Record<string, string[]>, forecast?: WeatherData | null): string {
    return pickWeatherLine(weatherTalk, forecast) || ''
  }

  return {
    locationData,
    weatherData,
    ensureLoaded,
    hasLocationChanged,
    getWeatherData,
    getFreshWeatherData,
    getLocationData,
    pickWeatherLine,
    pickLocationChangeLine,
    pickWeatherCareLine,
    isDailyWeatherShown,
    markDailyWeatherShown,
  }
}
