// 心知天气 V3 https://docs.seniverse.com/api/start/code.html
// 同一图标下保留原始天气描述和强度。0/1 与 2/3 分别是国内、国外的晴天昼夜码。
export const weatherConditions = {
  0: { icon: 'sunny', desc: '晴' },
  1: { icon: 'clear-night', desc: '晴' },
  2: { icon: 'sunny', desc: '晴' },
  3: { icon: 'clear-night', desc: '晴' },
  4: { icon: 'cloudy', desc: '多云' },
  5: { icon: 'partly-cloudy', desc: '晴间多云' },
  6: { icon: 'partly-cloudy-night', desc: '晴间多云' },
  7: { icon: 'mostly-cloudy', desc: '大部多云' },
  8: { icon: 'mostly-cloudy-night', desc: '大部多云' },
  9: { icon: 'overcast', desc: '阴' },
  10: { icon: 'shower', desc: '阵雨' },
  11: { icon: 'thunder', desc: '雷阵雨' },
  12: { icon: 'hail', desc: '雷阵雨伴有冰雹' },
  13: { icon: 'rain', desc: '小雨' },
  14: { icon: 'rain', desc: '中雨' },
  15: { icon: 'heavy-rain', desc: '大雨' },
  16: { icon: 'rainstorm', desc: '暴雨' },
  17: { icon: 'rainstorm', desc: '大暴雨' },
  18: { icon: 'rainstorm', desc: '特大暴雨' },
  19: { icon: 'freezing-rain', desc: '冻雨' },
  20: { icon: 'sleet', desc: '雨夹雪' },
  21: { icon: 'snow-shower', desc: '阵雪' },
  22: { icon: 'snow', desc: '小雪' },
  23: { icon: 'snow', desc: '中雪' },
  24: { icon: 'heavy-snow', desc: '大雪' },
  25: { icon: 'blizzard', desc: '暴雪' },
  26: { icon: 'dust', desc: '浮尘' },
  27: { icon: 'dust', desc: '扬沙' },
  28: { icon: 'sandstorm', desc: '沙尘暴' },
  29: { icon: 'sandstorm', desc: '强沙尘暴' },
  30: { icon: 'fog', desc: '雾' },
  31: { icon: 'haze', desc: '霾' },
  32: { icon: 'wind', desc: '风' },
  33: { icon: 'strong-wind', desc: '大风' },
  34: { icon: 'cyclone', desc: '飓风' },
  35: { icon: 'cyclone', desc: '热带风暴' },
  36: { icon: 'tornado', desc: '龙卷风' },
  37: { icon: 'cold', desc: '冷' },
  38: { icon: 'hot', desc: '热' },
  99: { icon: 'unknown', desc: '未知' },
} as const

type WeatherCode = keyof typeof weatherConditions
export type WeatherIcon = typeof weatherConditions[WeatherCode]['icon']

export function seniverseCodeToIcon(code: number): WeatherIcon {
  return Number.isInteger(code) ? weatherConditions[code as WeatherCode]?.icon ?? 'unknown' : 'unknown'
}
