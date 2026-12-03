import { build } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const dist = join(root, 'dist')
const wasm = require.resolve('markdown-academic/pkg/markdown_academic_bg.wasm')
const katex = join(dirname(require.resolve('katex/package.json')), 'dist')
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'))
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
if (pkg.version !== manifest.version) throw new Error('package.json and manifest.json versions must match')
const license = await readFile(join(root, 'LICENSE'), 'utf8')
const notices = await readFile(join(root, 'THIRD-PARTY-NOTICES.md'), 'utf8')
const legal = '/*!\n' + (license + '\n' + notices).replaceAll('*/', '* /') + '\n*/'
await mkdir(dist, { recursive: true })

// This CodeMirror editor owns its extensions; do not mix its modules with the host editor.
await build({
  entryPoints: [join(root, 'src/main.js')],
  outfile: join(dist, 'main.js'),
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2020',
  legalComments: 'eof',
  minify: true,
  banner: { js: legal },
  external: ['obsidian', 'electron', 'fs', 'path', 'os', 'child_process', 'crypto', 'url'],
  define: { 'import.meta.url': '""' }, // the WASM loader is always given explicit bytes
  plugins: [{
    name: 'embedded-wasm',
    setup(b) {
      b.onResolve({ filter: /^mda:wasm$/ }, () => ({ path: wasm, namespace: 'embedded' }))
      b.onLoad({ filter: /.*/, namespace: 'embedded' }, async () => ({ contents: await readFile(wasm), loader: 'base64' }))
    }
  }]
})
const css = await readFile(join(katex, 'katex.min.css'), 'utf8')
const fonts = new Map()
for (const [, name] of css.matchAll(/url\(fonts\/([\w-]+\.woff2)\)/g)) {
  if (!fonts.has(name)) fonts.set(name, (await readFile(join(katex, 'fonts', name))).toString('base64'))
}
if (!fonts.size) throw new Error('No KaTeX WOFF2 fonts found')
const inline = css.replace(/url\(fonts\/([\w-]+\.woff2)\) format\("woff2"\)(?:,url\(fonts\/[^)]+\) format\("[^"]+"\))*/g,
  (_, name) => `url(data:font/woff2;base64,${fonts.get(name)}) format("woff2")`)
if (/url\(fonts\//.test(inline)) throw new Error('Unbundled KaTeX font')
const styles = await readFile(join(root, 'styles.css'), 'utf8')
await writeFile(join(dist, 'styles.css'), legal + '\n' + styles + '\n/* MDA_KATEX_CSS_BEGIN */\n' + legal + '\n' + inline + '\n/* MDA_KATEX_CSS_END */\n')
await copyFile(join(root, 'manifest.json'), join(dist, 'manifest.json'))
