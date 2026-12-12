import { api } from './index'

export interface ContributionDay {
  date: string
  count: number
  level: 0 | 1 | 2 | 3 | 4
}

export interface TopLanguage {
  name: string
  color: string
  repoCount?: number
  /** @deprecated Compatibility field from the old API. */
  stars: number
}

export interface GitHubStatsResponse {
  success: boolean
  username: string
  totalContributions: number
  days: ContributionDay[]
  topLanguages: TopLanguage[]
  error?: string
}

// The language chart and the heatmap mount together. Share only the in-flight read.
let pending: Promise<GitHubStatsResponse> | undefined
export function getGitHubStats() {
  pending ??= api.get<GitHubStatsResponse>('/github/stats')
    .then((r) => r.data)
    .finally(() => { pending = undefined })
  return pending
}
