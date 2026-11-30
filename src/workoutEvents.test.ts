import { describe, expect, it, vi } from 'vitest'
import { notifyWorkoutChanged, onWorkoutChanged } from './workoutEvents'

describe('workoutEvents', () => {
  it('calls every subscriber when the workout changes', () => {
    const first = vi.fn()
    const second = vi.fn()
    const offFirst = onWorkoutChanged(first)
    const offSecond = onWorkoutChanged(second)
    notifyWorkoutChanged()
    notifyWorkoutChanged()
    expect(first).toHaveBeenCalledTimes(2)
    expect(second).toHaveBeenCalledTimes(2)
    offFirst()
    offSecond()
  })

  it('stops calling a subscriber after it unsubscribes', () => {
    const callback = vi.fn()
    const off = onWorkoutChanged(callback)
    off()
    notifyWorkoutChanged()
    expect(callback).not.toHaveBeenCalled()
  })
})
