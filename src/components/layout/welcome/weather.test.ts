import { describe, expect, it, vi } from 'vitest'
import { getWelcomeWeather } from './weather'

const fresh = vi.hoisted(() => vi.fn())
vi.mock('@/composables/useWeatherVisitor', () => ({
  useWeatherVisitor: () => ({ getFreshWeatherData: fresh }),
}))

describe('welcome weather lines', () => {
  it.each([
    ['晴', 1, 22, 'sun', '走走'],
    ['多云', 4, 18, 'cloud', '云'],
    ['阴', 9, 0, 'cloud', '外套'],
    ['雷阵雨', 11, 31, 'rain', '伞'],
    ['雨夹雪', 20, -3, 'snow', '滑倒'],
    ['雾', 30, 20, 'other', '窗外'],
    ['晴', 0, 37, 'sun', '好热'],
  ] as const)('gives a short reaction to %s at code %i and %i℃', (desc, weatherCode, temp, kind, detail) => {
    fresh.mockReturnValue({ desc, weatherCode, temp })
    const line = getWelcomeWeather()
    expect(line.kind).toBe(kind)
    expect(line.text).toContain(`${desc}，${temp}℃`)
    expect(line.text).toContain(detail)
    expect(line.text.length).toBeLessThan(26)
  })

  it.each([null, { desc: '未知', weatherCode: 99, temp: 20 }, { desc: '晴', weatherCode: 0, temp: NaN }])(
    'does not invent a forecast for missing or invalid data',
    (weather) => {
      fresh.mockReturnValue(weather)
      const result = getWelcomeWeather()
      expect(result.kind).toBe('unavailable')
      expect(result.text).not.toContain('℃')
    },
  )
})
