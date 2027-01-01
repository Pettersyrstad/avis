import { createHash } from 'node:crypto'
import type { Article, Summary } from '../core/types'
import { editorialPrompt, parseSummaries } from '../core/neutralizer'
import { disk } from './cache'

export type Group = { id: string; articles: Article[] }
export type Provider = 'gemini' | 'deepseek'

export const storyKey = (a: Article) =>
  createHash('sha256').update(a.url.split(/[?#]/)[0]).digest('hex').slice(0, 24)

class RequestRejected extends Error {}

const rejectedStatuses = [400, 401, 402, 403, 404, 422, 429]

/** Gemini is preferred when configured; DeepSeek remains the fallback. */
export function aiSettings(env: NodeJS.ProcessEnv = process.env): { key: string; provider: Provider } {
  const gemini = (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || '').trim()
  if (gemini) return { key: gemini, provider: 'gemini' }
  const deepseek = (env.DEEPSEEK_API_KEY || '').trim()
  if (deepseek) return { key: deepseek, provider: 'deepseek' }
  const generic = (env.GIT_API_KEY || '').trim()
  if (generic) return { key: generic, provider: generic.startsWith('sk-') ? 'deepseek' : 'gemini' }
  return { key: '', provider: 'deepseek' }
}

export function detectProvider(env: NodeJS.ProcessEnv = process.env): Provider {
  return aiSettings(env).provider
}

const sourcePayload = (groups: Group[]) =>
  JSON.stringify(
    groups.map(({ id, articles }) => ({
      id,
      sources: articles.slice(0, 4).map((a) => ({
        source: a.source,
        title: a.title,
        ingress: a.description.slice(0, 850),
        body: (a.body ?? []).join(' ').slice(0, 4500),
      })),
    })),
  )

let discoveredGeminiModel: string | undefined

export async function resolveGeminiModel(key: string, request: typeof fetch = fetch): Promise<string> {
  if (process.env.GEMINI_MODEL) return process.env.GEMINI_MODEL
  if (discoveredGeminiModel) return discoveredGeminiModel
  try {
    const res = await request(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
      { signal: AbortSignal.timeout(10000) },
    )
    if (res.ok) {
      const json = (await res.json()) as {
        models?: { name?: string; supportedGenerationMethods?: string[] }[]
      }
      const models = (json.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => (m.name ?? '').replace(/^models\//, ''))
      const flash =
        models.find((m) => /^gemini-.*flash-latest$/i.test(m)) ??
        models
          .filter((m) => /^gemini-[\d.]+-flash/i.test(m) && !/image|audio|tts|live|thinking/i.test(m))
          .sort()
          .pop() ??
        models.find((m) => /flash/i.test(m) && !/image|audio|tts|live/i.test(m)) ??
        models[0]
      if (flash) {
        discoveredGeminiModel = flash
        return flash
      }
    }
  } catch {
    /* Fall tilbake til standardnavn. */
  }
  return 'gemini-2.5-flash'
}

async function completeGemini(
  groups: Group[],
  key: string,
  request: typeof fetch,
): Promise<Map<string, Summary>> {
  const aliases = groups.map((group, i) => ({ ...group, id: String.fromCharCode(97 + i) }))
  const userContent = sourcePayload(
    aliases.map((g) => ({
      ...g,
      articles: g.articles.map((a) => ({ ...a, body: [(a.body ?? []).join(' ').slice(0, 1900)] })),
    })),
  )
  const string = { type: 'STRING' }
  const responseSchema = {
    type: 'OBJECT',
    required: ['stories'],
    properties: {
      stories: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          required: ['id', 'title', 'lead', 'paragraphs', 'section'],
          properties: {
            id: { ...string, enum: aliases.map((a) => a.id) },
            title: string,
            lead: string,
            paragraphs: { type: 'ARRAY', items: string },
            section: { ...string, enum: ['Trondheim', 'Norge', 'Verden', 'Viktig for deg'] },
            arguments: {
              type: 'OBJECT',
              nullable: true,
              properties: { for: string, against: string },
              required: ['for', 'against'],
            },
            factNote: { ...string, nullable: true },
          },
        },
      },
    },
  }
  let model = process.env.GEMINI_MODEL || 'gemini-flash-lite-latest'
  const send = (name: string, simple = false) =>
    request(
      `https://generativelanguage.googleapis.com/v1beta/models/${name}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(45000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: editorialPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userContent }] }],
          generationConfig: {
            temperature: 0,
            responseMimeType: 'application/json',
            ...(simple ? {} : { responseSchema }),
            maxOutputTokens: 2500,
            ...(!simple && name === 'gemini-flash-latest'
              ? { thinkingConfig: { thinkingLevel: 'minimal' } }
              : {}),
          },
        }),
      },
    )
  let response = await send(model)
  if (!process.env.GEMINI_MODEL && response.status === 404) {
    discoveredGeminiModel = undefined
    const next = await resolveGeminiModel(key, request)
    if (next && next !== model) {
      model = next
      response = await send(model)
    }
  }
  if (!process.env.GEMINI_MODEL && (response.status === 503 || response.status === 429)) {
    const lite = model === 'gemini-flash-lite-latest' ? 'gemini-flash-latest' : 'gemini-flash-lite-latest'
    if (model !== lite) {
      model = lite
      response = await send(model)
    }
  }
  if (response.status === 400 && !process.env.GEMINI_MODEL) response = await send(model, true)
  if (!response.ok) {
    console.warn('AI HTTP', response.status)
  }
  if (rejectedStatuses.includes(response.status)) throw new RequestRejected()
  if (!response.ok) throw new Error('Gemini HTTP ' + response.status)
  const body = await response.json()
  const parts = body?.candidates?.[0]?.content?.parts ?? []
  const text = parts
    .filter((p: { thought?: boolean }) => !p.thought)
    .map((p: { text?: string }) => p.text ?? '')
    .join('')
  const ids = aliases.map((a) => a.id)
  const parsed = parseSummaries(text, ids)
  if (parsed.size !== ids.length)
    console.warn('Gemini resultat', body?.candidates?.[0]?.finishReason, 'tegn', text.length)
  return new Map([...parsed].map(([id, value]) => [groups[ids.indexOf(id)].id, value]))
}

async function completeDeepSeek(
  groups: Group[],
  key: string,
  userContent: string,
  request: typeof fetch,
): Promise<Map<string, Summary>> {
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat'
  const messages = [
    { role: 'system', content: editorialPrompt },
    { role: 'user', content: userContent },
  ]
  async function send(name: string) {
    return request('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(45000),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: name,
        messages,
        temperature: 0,
        response_format: { type: 'json_object' },
        ...(name === 'deepseek-flash' ? { thinking: { type: 'disabled' } } : {}),
      }),
    })
  }
  let response = await send(model)
  if (
    model === 'deepseek-chat' &&
    [400, 404, 422].includes(response.status) &&
    /model/i.test(await response.clone().text())
  )
    response = await send('deepseek-flash')
  if (!response.ok) {
    console.warn('AI HTTP', response.status)
  }
  if (rejectedStatuses.includes(response.status)) throw new RequestRejected()
  if (!response.ok) throw new Error('DeepSeek HTTP ' + response.status)
  const body = await response.json()
  return parseSummaries(
    body?.choices?.[0]?.message?.content,
    groups.map((g) => g.id),
  )
}

export async function complete(
  groups: Group[],
  key: string,
  request: typeof fetch = fetch,
  provider: Provider = detectProvider(),
) {
  const userContent = sourcePayload(groups)
  return provider === 'gemini'
    ? completeGemini(groups, key, request)
    : completeDeepSeek(groups, key, userContent, request)
}

// Persist reservations before dispatch. A timeout can still mean a paid request.
type Run = (
  groups: Group[],
  key: string,
  request?: typeof fetch,
  provider?: Provider,
) => Promise<Map<string, Summary>>

export function summarizer(key?: string, directory?: string, run: Run = complete, provider?: Provider) {
  const memo = disk<Record<string, Summary | null>>('summaries', {}, directory)
  let busy = false
  let failed = false
  const keys = (g: Group) => g.articles.map(storyKey)
  function lookup(group: Group) {
    if (!key) return
    for (const id of keys(group)) if (memo.value[id]) return memo.value[id]!
  }
  async function schedule(groups: Group[]) {
    if (!key || busy) return
    busy = true
    const batch: Group[] = []
    try {
      // A later feed may drop the initial article. Keep aliases for the whole event.
      let linked = false
      for (const group of groups) {
        const ids = keys(group)
        if (!ids.some((id) => id in memo.value)) {
          if (batch.length < 8) batch.push(group)
          continue
        }
        const prior = lookup(group) ?? null
        for (const id of ids) {
          if (!(id in memo.value)) {
            memo.value[id] = prior
            linked = true
          }
        }
      }
      if (!batch.length) {
        if (linked) memo.save()
        return
      }
      for (const group of batch) for (const id of keys(group)) memo.value[id] = null
      memo.save()
      const output = await run(batch, key, undefined, provider ?? detectProvider())
      for (const group of batch) {
        const summary = output.get(group.id)
        if (summary) for (const id of keys(group)) memo.value[id] = summary
      }
      memo.save()
      console.log('KI godkjente saker', output.size, 'av', batch.length)
      failed = output.size !== batch.length
    } catch (error) {
      console.warn('KI-kall feilet', error instanceof Error ? error.name : 'ukjent')
      failed = true
      if (error instanceof RequestRejected) {
        for (const group of batch) for (const id of keys(group)) delete memo.value[id]
        try {
          memo.save()
        } catch {
          /* Keep the conservative reservation on disk. */
        }
      }
    } finally {
      busy = false
    }
  }
  return {
    lookup,
    schedule,
    get status() {
      return !key
        ? ('off' as const)
        : busy
          ? ('pending' as const)
          : failed
            ? ('error' as const)
            : ('active' as const)
    },
  }
}
