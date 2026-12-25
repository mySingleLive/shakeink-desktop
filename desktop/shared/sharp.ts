import type sharpType from 'sharp'

export type Sharp = typeof sharpType
export type SharpLoader = () => Promise<Sharp>

let loading: Promise<Sharp> | undefined

async function importSharp(): Promise<Sharp> {
  const module = await import('sharp')
  return (module as {default?: Sharp}).default ?? (module as unknown as Sharp)
}

/** Load sharp on first use so startup does not pay for libvips. Concurrent
 * callers share one promise; a failed load is not cached, so the next call
 * retries. Callers must await it inside the same try block as their first
 * sharp(...) call, so a load failure maps exactly like a decode failure. */
export function loadSharp(loader: SharpLoader = importSharp): Promise<Sharp> {
  loading ??= loader().catch(error => {
    loading = undefined
    throw error
  })
  return loading
}
