import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function disk<T>(name: string, initial: T, directory = '.cache') {
  const file = join(directory, name + '.json')
  let value: T
  try {
    value = JSON.parse(readFileSync(file, 'utf8')) ?? initial
  } catch {
    value = initial
  }
  return {
    value,
    save() {
      mkdirSync(directory, { recursive: true })
      writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 })
      renameSync(file + '.tmp', file)
    },
  }
}
