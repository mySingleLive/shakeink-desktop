import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'

/* docs/639 WIRE-01: the root fallback boundary really wraps the providers in the app layout. */
test('WIRE-01: src/app/layout.tsx renders <Providers> inside <RootErrorBoundary>', async () => {
  const source = await readFile(resolve('src/app/layout.tsx'), 'utf8')
  const open = source.indexOf('<RootErrorBoundary')
  const providers = source.indexOf('<Providers>')
  const close = source.lastIndexOf('</RootErrorBoundary>')
  assert.ok(source.includes('RootErrorBoundary'), 'layout uses RootErrorBoundary')
  assert.ok(open >= 0 && providers > open && close > providers, `open=${open} providers=${providers} close=${close}`)
})
