import { createHash } from 'node:crypto'
import type { Article, Summary } from '../core/types'
import { editorialPrompt, parseSummaries } from '../core/neutralizer'
import { disk } from './cache'

export type Group = { id: string; articles: Article[] }
export const storyKey = (a: Article) =>
  createHash('sha256').update(a.url.split(/[?#]/)[0]).digest('hex').slice(0, 24)

class RequestRejected extends Error {}

export async function complete(groups: Group[], key: string, request = fetch) {
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat'
  const messages = [
    { role: 'system', content: editorialPrompt },
    {
      role: 'user',
      content: JSON.stringify(
        groups.map(({ id, articles }) => ({
          id,
          sources: articles
            .slice(0, 4)
            .map((a) => ({
              source: a.source,
              title: a.title,
              ingress: a.description.slice(0, 850),
              body: (a.body ?? []).slice(0, 4).join(' ').slice(0, 1400),
            })),
        })),
      ),
    },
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
  if ([400, 401, 402, 403, 404, 422, 429].includes(response.status)) throw new RequestRejected()
  if (!response.ok) throw new Error('DeepSeek HTTP ' + response.status)
  const body = await response.json()
  return parseSummaries(
    body?.choices?.[0]?.message?.content,
    groups.map((g) => g.id),
  )
}

// Persist reservations before dispatch. A timeout can still mean a paid request.
export function summarizer(key?: string, directory?: string, run = complete) {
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
      const output = await run(batch, key)
      for (const group of batch) {
        const summary = output.get(group.id)
        if (summary) for (const id of keys(group)) memo.value[id] = summary
      }
      memo.save()
      failed = output.size !== batch.length
    } catch (error) {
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
