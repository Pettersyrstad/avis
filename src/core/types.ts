export interface Feed {
  id: string
  name: string
  url: string
  local: boolean
}
export interface Article {
  title: string
  description: string
  url: string
  published: number
  source: string
  feedId: string
  local: boolean
  category: string
  paywall: boolean
  body?: string[]
  image?: string
  imageCaption?: string
}
export const sections = ['Viktig for deg', 'Norge', 'Trondheim', 'Verden'] as const
export type Section = (typeof sections)[number]
export interface Arguments {
  for: string
  against: string
}
export interface Summary {
  title: string
  lead: string
  paragraphs: string[]
  section: Section
  arguments?: Arguments
  factNote?: string
}
export interface Story extends Summary {
  id: string
  published: number
  links: Pick<Article, 'source' | 'url' | 'paywall' | 'feedId'>[]
  local: boolean
  ai: boolean
  image?: string
  imageCaption?: string
  contextNote?: string
}
export interface OverlookedItem {
  title: string
  points?: string[]
  summary?: string
  source: string
  url: string
}
export interface Edition {
  stories: Story[]
  updated: number
  feeds: { id: string; name: string; count: number; fetched: number; error?: string }[]
  ai: 'off' | 'active' | 'pending' | 'error'
  refreshing: boolean
  aiSpotlight?: Story
  overlooked?: OverlookedItem[]
}
