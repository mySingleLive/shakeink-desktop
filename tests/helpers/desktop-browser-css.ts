import {readFile, readdir} from 'node:fs/promises'
import {join} from 'node:path'

// Use the built application's styles, including Tailwind utilities and both themes.
export async function compiledDesktopCss() {
  const directory = '.next/static/chunks'
  const files = (await readdir(directory)).filter(file => file.endsWith('.css')).sort()
  if (!files.length) throw new Error('No compiled CSS. Run npm run build:ui first.')
  return (await Promise.all(files.map(file => readFile(join(directory, file), 'utf8')))).join('\n')
}
