import { describe, expect, it } from 'vitest'
import {
  AUTOSCROLL_EDGE_PX, AUTOSCROLL_MAX_STEP_PX, CANCEL_DISTANCE_PX, UNFILED_DROP_KEY,
  autoScrollStep, dropKeyAt, dropKeyFor, dropStateFor, folderIdForDropKey, movedBeyond, moveAnnouncement, resolveDrop,
} from './templateDrag'

describe('movedBeyond', () => {
  it('ignores jitter up to the threshold and trips just past it, in any direction', () => {
    const origin = { x: 100, y: 100 }
    expect(movedBeyond(origin, { x: 100, y: 100 })).toBe(false)
    expect(movedBeyond(origin, { x: 100 + CANCEL_DISTANCE_PX, y: 100 })).toBe(false)
    expect(movedBeyond(origin, { x: 100, y: 100 - CANCEL_DISTANCE_PX - 1 })).toBe(true)
    expect(movedBeyond(origin, { x: 106, y: 106 })).toBe(true)
  })
})

describe('drop keys', () => {
  it('maps the unfiled group to the empty key and back', () => {
    expect(dropKeyFor(undefined)).toBe(UNFILED_DROP_KEY)
    expect(dropKeyFor('f1')).toBe('f1')
    expect(folderIdForDropKey(UNFILED_DROP_KEY)).toBeUndefined()
    expect(folderIdForDropKey('f1')).toBe('f1')
  })
})

describe('dropKeyAt', () => {
  const section = (key: string) => {
    const el = document.createElement('section')
    el.setAttribute('data-drop-folder-id', key)
    const inner = document.createElement('button')
    el.append(inner)
    return { el, inner }
  }

  it('finds the enclosing drop target of the element under the point', () => {
    const { inner } = section('f1')
    expect(dropKeyAt({ x: 1, y: 2 }, () => inner)).toBe('f1')
  })

  it('returns the empty key for the unfiled target and undefined outside any target', () => {
    expect(dropKeyAt({ x: 0, y: 0 }, () => section('').inner)).toBe('')
    expect(dropKeyAt({ x: 0, y: 0 }, () => document.createElement('div'))).toBeUndefined()
    expect(dropKeyAt({ x: 0, y: 0 }, () => null)).toBeUndefined()
  })

  it('passes the point through to the injected hit-test', () => {
    const seen: Array<[number, number]> = []
    dropKeyAt({ x: 12, y: 34 }, (x, y) => { seen.push([x, y]); return null })
    expect(seen).toEqual([[12, 34]])
  })
})

describe('resolveDrop', () => {
  it('cancels outside any target and on the origin section, otherwise yields the target', () => {
    expect(resolveDrop('a', undefined)).toBeUndefined()
    expect(resolveDrop('a', 'a')).toBeUndefined()
    expect(resolveDrop('a', 'b')).toBe('b')
    expect(resolveDrop('a', UNFILED_DROP_KEY)).toBe(UNFILED_DROP_KEY)
    expect(resolveDrop(UNFILED_DROP_KEY, 'b')).toBe('b')
  })
})

describe('dropStateFor', () => {
  it('is idle without a drag, then marks target, origin and other sections', () => {
    expect(dropStateFor(undefined, 'a')).toBe('idle')
    const drag = { originKey: 'a', targetKey: 'b' }
    expect(dropStateFor(drag, 'b')).toBe('target')
    expect(dropStateFor(drag, 'a')).toBe('origin')
    expect(dropStateFor(drag, 'c')).toBe('available')
    expect(dropStateFor({ originKey: 'a' }, 'b')).toBe('available')
  })

  it('treats the unfiled (empty) key as a valid target', () => {
    expect(dropStateFor({ originKey: 'a', targetKey: '' }, '')).toBe('target')
  })
})

describe('autoScrollStep', () => {
  const height = 800
  it('is zero away from the edges', () => {
    expect(autoScrollStep(height / 2, height)).toBe(0)
    expect(autoScrollStep(AUTOSCROLL_EDGE_PX, height)).toBe(0)
    expect(autoScrollStep(height - AUTOSCROLL_EDGE_PX, height)).toBe(0)
  })

  it('scrolls up near the top and down near the bottom', () => {
    expect(autoScrollStep(AUTOSCROLL_EDGE_PX - 10, height)).toBeLessThan(0)
    expect(autoScrollStep(height - AUTOSCROLL_EDGE_PX + 10, height)).toBeGreaterThan(0)
  })

  it('speeds up toward the edge and caps at the maximum, even past the viewport', () => {
    expect(Math.abs(autoScrollStep(10, height))).toBeGreaterThan(Math.abs(autoScrollStep(60, height)))
    expect(autoScrollStep(0, height)).toBe(-AUTOSCROLL_MAX_STEP_PX)
    expect(autoScrollStep(-200, height)).toBe(-AUTOSCROLL_MAX_STEP_PX)
    expect(autoScrollStep(height + 200, height)).toBe(AUTOSCROLL_MAX_STEP_PX)
  })
})

describe('moveAnnouncement', () => {
  it('names the template and destination', () => {
    expect(moveAnnouncement('Push day', '5-day')).toBe('Moved Push day to 5-day')
  })
})
