import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadTextFile } from './download'

const originalCreate = URL.createObjectURL
const originalRevoke = URL.revokeObjectURL

function stubNavigator(value: Partial<Navigator>) {
  vi.stubGlobal('navigator', { ...value })
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:strong-at-home-test')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  URL.createObjectURL = originalCreate
  URL.revokeObjectURL = originalRevoke
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('downloadTextFile', () => {
  it('shares the file when the browser can share files', async () => {
    const share = vi.fn(async () => undefined)
    stubNavigator({ canShare: vi.fn(() => true), share })

    const result = await downloadTextFile('backup.json', '{"a":1}', 'application/json')

    expect(result).toBe('shared')
    expect(share).toHaveBeenCalledTimes(1)
    const [data] = share.mock.calls[0] as unknown as [ShareData]
    expect(data.files).toHaveLength(1)
    expect(data.files?.[0].name).toBe('backup.json')
    expect(data.files?.[0].type).toBe('application/json')
    expect(await data.files?.[0].text()).toBe('{"a":1}')
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('swallows an AbortError when the user dismisses the share sheet', async () => {
    const share = vi.fn(async () => { throw new DOMException('Share canceled', 'AbortError') })
    stubNavigator({ canShare: () => true, share })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    await expect(downloadTextFile('backup.json', '{}', 'application/json')).resolves.toBe('cancelled')
    expect(click).not.toHaveBeenCalled()
  })

  it('falls back to a temporary link and revokes the object URL', async () => {
    vi.useFakeTimers()
    stubNavigator({})
    const attachedDuringClick: boolean[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      attachedDuringClick.push(document.body.contains(this))
    })

    const result = await downloadTextFile('workouts.csv', 'a,b', 'text/csv')

    const clicked = click.mock.contexts[0] as HTMLAnchorElement | undefined
    expect(result).toBe('downloaded')
    expect(attachedDuringClick).toEqual([true])
    expect(clicked?.download).toBe('workouts.csv')
    expect(clicked?.getAttribute('href')).toBe('blob:strong-at-home-test')
    expect(document.body.contains(clicked ?? null)).toBe(false)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:strong-at-home-test')
  })

  it('falls back to a link when sharing fails for a non-abort reason', async () => {
    vi.useFakeTimers()
    stubNavigator({ canShare: () => true, share: vi.fn(async () => { throw new DOMException('No gesture', 'NotAllowedError') }) })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    await expect(downloadTextFile('backup.json', '{}', 'application/json')).resolves.toBe('downloaded')
    expect(click).toHaveBeenCalledTimes(1)
  })

  it('uses the link fallback when files cannot be shared', async () => {
    vi.useFakeTimers()
    const share = vi.fn()
    stubNavigator({ canShare: () => false, share })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    await expect(downloadTextFile('backup.json', '{}', 'application/json')).resolves.toBe('downloaded')
    expect(share).not.toHaveBeenCalled()
  })
})
