import { describe, expect, it, vi } from 'vitest'
import { createId } from './ids'

describe('createId', () => {
  it('uses the native UUID API when available', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'native-uuid' })
    expect(createId()).toBe('native-uuid')
    vi.unstubAllGlobals()
  })

  it('creates a UUID when randomUUID is unavailable on an insecure origin', () => {
    vi.stubGlobal('crypto', {
      getRandomValues<T extends ArrayBufferView>(array: T): T {
        new Uint8Array(array.buffer, array.byteOffset, array.byteLength).fill(0x11)
        return array
      },
    })

    const id = createId()
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    vi.unstubAllGlobals()
  })
})
