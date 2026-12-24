import { useWeatherVisitor } from '@/composables/useWeatherVisitor'

export type WelcomeWeather = {
  kind: 'sun' | 'cloud' | 'rain' | 'snow' | 'other' | 'unavailable'
  text: string
  clip?: 'cold' | 'hot'
}

// 和常驻桌宠共用同一份数据与在途请求。只有实际播放公告时才调用。
export function prepareWelcomeWeather(): void {
  void useWeatherVisitor().ensureLoaded()
}

// 翻到天气页时取一次快照。慢请求可以继续更新桌宠，不能替换正在打字的台词。
export function getWelcomeWeather(): WelcomeWeather {
  const weather = useWeatherVisitor().getFreshWeatherData()
  const desc = typeof weather?.desc === 'string' ? weather.desc.trim() : ''
  if (!weather || !desc || desc.length > 10 || weather.weatherCode === 99
    || !Number.isFinite(weather.temp) || Math.abs(weather.temp) > 80) {
    return { kind: 'unavailable', text: '咦？这次没看清。下次再帮你看看吧！' }
  }

  const forecast = `${desc}，${weather.temp}℃。`
  // 中文实况比桌宠图标更细，可以区分雨夹雪、夜间晴、沙尘等情况。
  if (desc.includes('雪')) return { kind: 'snow', text: forecast + '走路小心，别滑倒了哦。' }
  if (/雨|雷/.test(desc)) return { kind: 'rain', text: forecast + '出门别忘了带伞呀。' }
  const kind = /云|阴/.test(desc) ? 'cloud' : desc.includes('晴') ? 'sun' : 'other'
  if (weather.temp >= 30) return { kind, clip: 'hot', text: forecast + '好热！想喝点冰的了。' }
  if (weather.temp <= 5) return { kind, clip: 'cold', text: forecast + '外套穿好了吗？' }
  if (kind === 'sun') return { kind, text: forecast + '有点想出去走走了。' }
  if (kind === 'cloud') return { kind, text: forecast + '云把天空藏起来了呢。' }
  return { kind, text: forecast + '跟你窗外的一样吗？' }
}
