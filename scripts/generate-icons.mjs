// Generates PNG install icons from scripts/icon-source.svg using a locally installed
// Chromium-based browser (Edge/Chrome) in headless mode. No npm dependencies.
// Usage: node scripts/generate-icons.mjs   (set BROWSER_PATH to override the browser executable)
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = readFileSync(join(root, 'scripts', 'icon-source.svg'), 'utf8')
const inner = source.replace(/<svg[^>]*>/, '').replace('</svg>', '')
const BG = '#355b42'

const candidates = [
  process.env.BROWSER_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]
const browser = candidates.find((p) => p && existsSync(p))
if (!browser) throw new Error('No Chromium-based browser found. Set BROWSER_PATH.')

// scale < 1 shrinks the artwork inside the canvas (maskable safe zone); the solid
// background always fills the full square so OS masks never reveal transparency.
const targets = [
  { file: 'apple-touch-icon-180x180.png', size: 180, scale: 1 },
  { file: 'pwa-192x192.png', size: 192, scale: 1 },
  { file: 'pwa-512x512.png', size: 512, scale: 1 },
  { file: 'maskable-icon-512x512.png', size: 512, scale: 0.72 },
]

const tmp = mkdtempSync(join(tmpdir(), 'icons-'))
try {
  for (const { file, size, scale } of targets) {
    const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:${BG};overflow:hidden}svg{display:block}</style>
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 192 192"><rect width="192" height="192" fill="${BG}"/><g transform="translate(96 96) scale(${scale}) translate(-96 -96)">${inner}</g></svg>`
    const page = join(tmp, 'icon.html')
    writeFileSync(page, html)
    const out = join(root, 'public', file)
    execFileSync(
      browser,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        `--user-data-dir=${join(tmp, 'profile')}`,
        `--window-size=${size},${size}`,
        `--screenshot=${out}`,
        pathToFileURL(page).href,
      ],
      { stdio: 'ignore' },
    )
    const png = readFileSync(out)
    const w = png.readUInt32BE(16)
    const h = png.readUInt32BE(20)
    if (w !== size || h !== size) throw new Error(`${file}: expected ${size}x${size}, got ${w}x${h}`)
    process.stdout.write(`${file} ${w}x${h}\n`)
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
