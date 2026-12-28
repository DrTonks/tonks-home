import recordings from '@/assets/welcome-voice/cues.json'
import type { WelcomeWeather } from './weather'

// 每项一页。保留 cue 以触发对应场景，\n 可手动分行，{weather} 替换为本次天气。
export const lines = [
  {
    cue: 'welcome',
    text: '欢迎来访！很高兴见到你。\n你能来到这里，说明我的信号已经十分强大，足以突破大气层、将我的喜悦传达给你了。',
  },
  {
    cue: 'interaction',
    text: '想跟我互动吗？试着对我左键、右键或拖拽，或者在空白处双击看看？',
  },
  {
    cue: 'farewell',
    text: '呵呵...今天就到这里吧。',
  },
  {
    cue: 'hello',
    text: '我是七草日花，请多指教！\n画风是有点不一样啦...不过你终于有空来找我说话了，嘿嘿~\n要我带你逛逛吗？',
    pose: 'smile1', lip: 'smile',
  },
  {
    cue: 'tour',
    text: '点击中间的头像就能展开站点的全貌喔。\n可以在这里评论、留言，右下角还能打开手势控制哦，挺好玩的吧！',
    pose: 'surp1', lip: 'surp',
  },
  {
    cue: 'ai',
    text: '我们闲聊偶尔会启用AI对话哦\n要是没回你，可能是额度用完了，或者问得太快了……我可没装听不见。',
    pose: 'think1', lip: 'wait',
  },
  {
    cue: 'weather',
    text: '你那边天气怎么样？让我看看～嗯……{weather}\n……我怎么知道？嘿嘿~我当然看得见啦～',
    unavailable: '你那边天气怎么样？让我看看～\n咦，今天看不清呢……那就拜托你替我看看窗外啦。',
    pose: 'smile3', lip: 'smile',
  },
  {
    cue: 'cookies',
    text: '最后，可以借用一下 Cookie 吗？用来同步主页和博客的主题、记住评论身份和资料、还能查询友链申请进度。\n呼……说完了。怎么样？还挺流利的吧？',
    pose: 'smile1', lip: 'smile',
  },
  {
    cue: 'declined',
    text: '好吧...我知道了，逛得开心！',
    pose: 'smile3', lip: 'smile',
  },
] as const

// One publication list controls the switch, playback, prefetch and Vite output.
export function recordingFor(cue: typeof lines[number]['cue'], weather?: WelcomeWeather) {
  const name = cue === 'weather' ? weather?.clip ?? weather?.kind ?? 'unavailable' : cue
  return recordings.includes(name) ? name : undefined
}

export const firstRecordedLine = lines.findIndex(line => recordingFor(line.cue) !== undefined)
