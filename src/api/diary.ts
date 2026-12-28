import { createHttpClient } from './httpClient'

export interface DiaryPage {
  day: string
  content: string
  revision: number
}
export interface DiaryIndex {
  dates: string[]
  entry: DiaryPage | null
  today: string
}
const diary = createHttpClient({ baseURL: '/api/diary', timeout: 10000 })

export async function readDiary(signal: AbortSignal) {
  return (await diary.get<DiaryIndex>('', { signal })).data
}

export async function readDiaryPage(day: string, signal: AbortSignal) {
  return (await diary.get<DiaryPage>(day, { signal })).data
}

export async function saveDiary(page: DiaryPage, secret: string) {
  return (await diary.post<DiaryPage>(page.day, { content: page.content, revision: page.revision },
    { headers: { 'X-Admin-Secret': secret } })).data
}
