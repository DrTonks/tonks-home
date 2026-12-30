import type { Pose } from './phone/usePhone'

type Line = readonly [text: string, face: Pose]
export function meetingStage(count: number) {
  return count >= 10 ? 3 : count >= 5 ? 2 : count >= 2 ? 1 : 0
}
const arrivals: Line[][] = [
  [
    ['怎么，换个样子就认不出我了？', 'smile2'],
    ['你好像有些惊讶。……是我，普瑞赛斯。', 'surp1'],
  ],
  [
    ['这次倒是认出来得很快。', 'smile1'],
    ['又见面了。还是说，你一直在等我？', 'think2'],
    ['小小的那个我，今天没有给你添麻烦吧？', 'smile2'],
  ],
  [
    ['你似乎很喜欢我现在的样子。', 'shy1'],
    ['今天想听什么？这回换你来选。', 'smile1'],
    ['……只是过来看看你在做什么。', 'think1'],
    ['这次，让我多待一会儿吧。', 'smile2'],
  ],
  [
    ['好久不见。……其实也没有那么久。', 'smile1'],
    ['今天没什么特别的事。只是想见你。', 'shy1'],
    ['这里的位置，还是给我留着的吧？', 'think2'],
    ['你来了。我刚好也想和你说说话。', 'smile1'],
  ],
]
const about: Line[] = [
  ['一直仰着头看你，有点累了。这样，刚刚好。', 'think1'],
  ['你上次见到我时，也是这样仔细地看着我。', 'smile2'],
  ['我还记得第一次站在这里，你看了我好一会儿。', 'smile1'],
  ['变小一点，能坐在你身边。这样呢，能看清你的眼睛。', 'shy1'],
]
const quiet: Line[] = [
  ['你在忙吗？那我安静一点。', 'smile1'],
  ['有一会儿没听见你的声音了。……我还在。', 'think1'],
  ['偶尔这样，什么都不做，也很好。', 'smile1'],
  ['刚才在想，时间过得真快。', 'think1'],
]
const farewell: Line[] = [
  ['还是变小一点吧。这样就能坐在你身边了。', 'smile1'],
  ['我该回去了。……你还有话想对我说吗？', 'think1'],
  ['差不多该走了。虽然，再待一会儿也可以。', 'shy1'],
  ['下次想见我的时候，记得叫我。', 'smile2'],
]

export function cameoLines(count: number) {
  const stage = meetingStage(count)
  const hello = arrivals[stage]!
  let idleIndex = Math.floor(Math.random() * quiet.length)
  let goodbye = Math.floor(Math.random() * farewell.length)
  let box = 0
  return {
    // Cycle between visits even when the user reloads the page.
    arrival: count === 1 ? hello[Math.floor(Math.random() * hello.length)]! : hello[count % hello.length]!,
    about: about[stage]!,
    badge: (stage < 2 ? ['工作证上的照片，还是以前那张。', 'think1']
      : ['你已经认识我这么久了，还要核对名字吗？', 'smile2']) as Line,
    suitcase(): Line {
      if (++box > 1) return ['……你听。里面那只表，还在走。', 'smile1']
      return stage ? ['还记得这只箱子吗？这次，猜猜里面有什么。', 'think2']
        : ['箱子里的东西？等你下次来，再猜猜看。', 'think2']
    },
    idle: () => quiet[idleIndex++ % quiet.length]!,
    farewell: () => farewell[goodbye++ % farewell.length]!,
  }
}
