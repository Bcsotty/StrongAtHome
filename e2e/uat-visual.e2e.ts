import { expect, test, type Page } from '@playwright/test'
import { benchPress, goHome, plank } from './helpers'

/*
 * Visual / accessibility audit for the UAT screens. Runs on the iphone project only (375-390px portrait).
 * Each check is recorded and printed as a summary table. Violations are asserted, so they fail the test;
 * affected tests are marked test.fail() with the measured values so the implementer can fix them.
 */

type Theme = 'light' | 'dark'

interface Violation {
  screen: string
  theme: Theme
  kind: 'overflow' | 'target' | 'contrast'
  selector: string
  detail: string
}

// The visual audit runs on the iphone project only; each test below skips itself on other projects.

/** Shape of one audit run in the page: the measured violations and how many elements were inspected. */
interface AuditResult {
  out: Array<{ kind: 'overflow' | 'target' | 'contrast'; selector: string; detail: string }>
  controls: number
  texts: number
}

/**
 * The page-side audit. Passed to page.evaluate as a function so the negative control can run the exact same
 * code against injected elements. Returns violations plus how many controls and text elements it looked at.
 */
function runAuditInPage(): AuditResult {
  type Found = AuditResult['out'][number]
  const out: Found[] = []

  const selectorFor = (el: Element): string => {
    if (el.id) return `#${el.id}`
    const cls = (el as HTMLElement).className
    const first = typeof cls === 'string' && cls.trim() ? `.${cls.trim().split(/\s+/)[0]}` : ''
    const label = el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 24)
    return `${el.tagName.toLowerCase()}${first}${label ? ` "${label}"` : ''}`
  }

  // 1. Horizontal overflow of the document.
  const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth
  if (docOverflow > 0) out.push({ kind: 'overflow', selector: 'html', detail: `scrollWidth exceeds clientWidth by ${docOverflow}px` })

  // Visually hidden (.sr-only) elements are clipped to 1px and are not touch targets or readable text.
  const isVisible = (el: Element) => {
    if (el.closest('.sr-only')) return false
    const r = el.getBoundingClientRect()
    const s = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
  }

  // 2. Touch targets. The effective target is the element's own box, or for an input that sits inside a
  // <label> or is pointed at by a label[for], the larger of the input and label boxes (tapping the label toggles
  // the input, so the row is the hit area). Controls must be >= 44x44, or >= 44px tall when full width.
  const labelFor = (input: HTMLElement): HTMLElement | null => {
    const wrapping = input.closest('label')
    if (wrapping) return wrapping
    if (input.id) return document.querySelector<HTMLElement>(`label[for="${CSS.escape(input.id)}"]`)
    return null
  }
  const effectiveBox = (el: HTMLElement): { width: number; height: number } => {
    const own = el.getBoundingClientRect()
    const isInput = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement
    const label = isInput ? labelFor(el) : null
    if (!label) return { width: own.width, height: own.height }
    const lb = label.getBoundingClientRect()
    return { width: Math.max(own.width, lb.width), height: Math.max(own.height, lb.height) }
  }

  const controls = Array.from(document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea'))
    .filter((el) => isVisible(el) && !(el instanceof HTMLInputElement && el.type === 'hidden'))
  for (const el of controls) {
    const box = effectiveBox(el)
    const fullWidth = box.width >= window.innerWidth * 0.8
    const minOk = fullWidth ? box.height >= 44 : box.width >= 44 && box.height >= 44
    if (!minOk) out.push({ kind: 'target', selector: selectorFor(el), detail: `${Math.round(box.width)}×${Math.round(box.height)}px` })
  }

  // 3. Text contrast against the first opaque background found walking up the tree.
  // Accepts rgb()/rgba() and color(srgb r g b / a) (0..1 channels), which Chromium uses for color-mix().
  const parse = (value: string): [number, number, number, number] | null => {
    const srgb = value.match(/^color\(srgb\s+([^)]+)\)$/)
    if (srgb) {
      const parts = srgb[1].split(/[ ,/]+/).filter(Boolean).map(Number)
      return [parts[0] * 255, parts[1] * 255, parts[2] * 255, parts.length > 3 ? parts[3] : 1]
    }
    const m = value.match(/^rgba?\(([^)]+)\)$/)
    if (!m) return null
    const parts = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
    return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1]
  }
  const lum = ([r, g, b]: [number, number, number]) => {
    const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const bgOf = (el: Element): [number, number, number] => {
    let node: Element | null = el
    while (node) {
      const c = parse(getComputedStyle(node).backgroundColor)
      if (c && c[3] > 0.99) return [c[0], c[1], c[2]]
      node = node.parentElement
    }
    return [255, 255, 255]
  }

  const textNodes = Array.from(document.querySelectorAll<HTMLElement>('body *'))
    .filter((el) => isVisible(el) && Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim()))
  for (const el of textNodes) {
    const s = getComputedStyle(el)
    const fg = parse(s.color)
    if (!fg) continue
    const bg = bgOf(el)
    const fgRgb: [number, number, number] = [fg[0], fg[1], fg[2]]
    const L1 = lum(fgRgb)
    const L2 = lum(bg)
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)
    const size = parseFloat(s.fontSize)
    const bold = parseInt(s.fontWeight, 10) >= 700
    const required = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5
    if (ratio < required) {
      out.push({ kind: 'contrast', selector: selectorFor(el), detail: `${ratio.toFixed(2)}:1 (need ${required}:1), ${size}px` })
    }
  }
  return { out, controls: controls.length, texts: textNodes.length }
}

async function setTheme(page: Page, theme: Theme): Promise<void> {
  await page.addInitScript((value) => localStorage.setItem('strong-at-home-theme', value), theme)
}

/** Creates a folder and two templates via the Home UI, leaving the app on Home. */
async function seedHome(page: Page): Promise<void> {
  await page.goto('/')
  await goHome(page)

  await page.getByRole('button', { name: 'New folder', exact: true }).click()
  await page.getByRole('dialog', { name: 'New folder' }).getByRole('textbox', { name: 'Folder name' }).fill('Routines')
  await page.getByRole('dialog', { name: 'New folder' }).getByRole('button', { name: 'Create folder', exact: true }).click()

  // Plank is a timed exercise (Duration), bench press is a reps exercise (Reps); each needs its own target input.
  const seeds = [
    { name: 'Push day', exercise: benchPress, field: 'Reps', value: '8' },
    { name: 'Core', exercise: plank, field: 'Duration (sec)', value: '60' },
  ] as const
  for (const { name, exercise, field, value } of seeds) {
    await page.getByRole('button', { name: '+ Template', exact: true }).click()
    await page.getByLabel('Template name', { exact: true }).fill(name)
    await page.getByRole('button', { name: 'Add exercises', exact: true }).click()
    const picker = page.getByRole('dialog')
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill(exercise)
    await picker.getByRole('checkbox', { name: exercise, exact: true }).check()
    await picker.getByRole('button', { name: 'Add (1)', exact: true }).click()
    await page.getByRole('group', { name: exercise, exact: true }).getByLabel(field, { exact: true }).fill(value)
    await page.getByRole('button', { name: 'Save template', exact: true }).click()
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  }
}

/** Runs the page-side audit on the current screen and tags each violation with its screen and theme. */
async function audit(page: Page, screen: string, theme: Theme): Promise<{ found: Violation[]; checked: { controls: number; texts: number } }> {
  const result = await page.evaluate(runAuditInPage)
  console.log(`${screen} (${theme}) audited ${result.controls} controls and ${result.texts} text elements`)
  return {
    found: result.out.map((f) => ({ screen, theme, ...f })),
    checked: { controls: result.controls, texts: result.texts },
  }
}

/** Markdown summary table of the measured violations, grouped by check, selector and measurement. */
function summaryTable(found: Violation[]): string {
  const groups = new Map<string, { screen: string; theme: Theme; kind: string; selector: string; detail: string; count: number }>()
  for (const v of found) {
    const key = `${v.screen}|${v.theme}|${v.kind}|${v.selector}|${v.detail}`
    const group = groups.get(key)
    if (group) group.count += 1
    else groups.set(key, { screen: v.screen, theme: v.theme, kind: v.kind, selector: v.selector, detail: v.detail, count: 1 })
  }
  const header = ['| Screen | Theme | Check | Selector | Measured | Count |', '| --- | --- | --- | --- | --- | --- |']
  const rows = [...groups.values()].map((g) => `| ${g.screen} | ${g.theme} | ${g.kind} | \`${g.selector}\` | ${g.detail} | ${g.count} |`)
  return [...header, ...rows].join('\n')
}

const screens: Array<{ name: string; open: (page: Page) => Promise<void> }> = [
  {
    name: 'Home dashboard',
    open: async (page) => { await goHome(page) },
  },
  {
    name: 'Template preview',
    open: async (page) => {
      await goHome(page)
      await page.getByRole('button', { name: 'Push day', exact: true }).click()
      await expect(page.getByRole('dialog', { name: 'Push day' })).toBeVisible()
    },
  },
  {
    name: 'Template editor',
    open: async (page) => {
      await goHome(page)
      await page.getByRole('button', { name: 'Actions for Push day' }).click()
      await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Edit template' })).toBeVisible()
    },
  },
  {
    name: 'Exercise picker',
    open: async (page) => {
      await goHome(page)
      await page.getByRole('button', { name: 'Push day', exact: true }).click()
      await page.getByRole('dialog', { name: 'Push day' }).getByRole('button', { name: 'Start workout', exact: true }).click()
      await page.getByRole('button', { name: 'Add exercises', exact: true }).click()
      await expect(page.getByRole('dialog', { name: 'Add exercises' })).toBeVisible()
    },
  },
  {
    name: 'Card actions menu',
    open: async (page) => {
      await goHome(page)
      await page.getByRole('button', { name: 'Actions for Push day' }).click()
      await expect(page.getByRole('menu', { name: 'Actions for Push day' })).toBeVisible()
    },
  },
]

for (const theme of ['light', 'dark'] as const) {
  test.describe(`visual audit (${theme})`, () => {
    test.beforeEach(async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'iphone', 'The visual audit runs on the iphone project only.')
      await setTheme(page, theme)
      await seedHome(page)
    })

    for (const screen of screens) {
      test(`${screen.name} has no overflow, small targets, or low contrast`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'iphone', 'The visual audit runs on the iphone project only.')
        await screen.open(page)
        const { found, checked } = await audit(page, screen.name, theme)
        // Guard against a vacuous pass: the audit must have looked at real controls and text.
        expect(checked.controls, 'controls audited').toBeGreaterThan(0)
        expect(checked.texts, 'text elements audited').toBeGreaterThan(0)
        console.log(found.length ? summaryTable(found) : `${screen.name} (${theme}): no violations`)
        expect(found, summaryTable(found)).toEqual([])
      })
    }

    test('negative control: the audit flags a 20x20 button and low-contrast text', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'iphone', 'The visual audit runs on the iphone project only.')
      await page.goto('/')
      await goHome(page)

      // Inject a known-bad 20x20 button and a known-bad low-contrast paragraph into the live DOM.
      await page.evaluate(() => {
        const host = document.createElement('div')
        host.id = 'audit-negative-control'
        host.innerHTML = `
          <button type="button" id="audit-small-button" style="width:20px;height:20px;padding:0;border:0">x</button>
          <p id="audit-low-contrast" style="color:#c8c8c8;background:#ffffff;font-size:16px;margin:0">low contrast text</p>`
        document.querySelector('main')?.appendChild(host)
      })

      const result = await page.evaluate(runAuditInPage)
      const flagged = result.out.map((v) => `${v.kind} ${v.selector} ${v.detail}`)
      expect(flagged.some((line) => line.startsWith('target') && line.includes('#audit-small-button') && line.includes('20×20px')), flagged.join('\n')).toBe(true)
      expect(flagged.some((line) => line.startsWith('contrast') && line.includes('#audit-low-contrast')), flagged.join('\n')).toBe(true)
    })

    test('negative control: a 24px checkbox inside a 56px label counts as its label box, so it passes', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'iphone', 'The visual audit runs on the iphone project only.')
      await page.goto('/')
      await goHome(page)

      // The picker row pattern: a 24px checkbox wrapped in a full-width label that is 56px tall.
      await page.evaluate(() => {
        const host = document.createElement('div')
        host.id = 'audit-row-control'
        host.innerHTML = `
          <label id="audit-row" style="display:flex;align-items:center;width:100%;min-height:56px;margin:0">
            <input id="audit-row-input" type="checkbox" style="width:24px;height:24px;margin:0" />
            <span>Row label</span>
          </label>`
        document.querySelector('main')?.appendChild(host)
      })

      const result = await page.evaluate(runAuditInPage)
      const flagged = result.out.filter((v) => v.selector.includes('audit-row-input'))
      expect(flagged, flagged.map((v) => `${v.kind} ${v.selector} ${v.detail}`).join('\n')).toEqual([])
    })
  })
}
