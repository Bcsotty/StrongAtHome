import type { MeasurementMode } from './domain/types'

const modeLabels: Record<MeasurementMode, string> = {
  reps: 'Reps',
  time: 'Time',
  'reps-load': 'Reps + load',
  'time-load': 'Time + load',
}

export const measurementModeLabel = (mode: MeasurementMode): string => modeLabels[mode]

export const usesReps = (mode: MeasurementMode) => mode === 'reps' || mode === 'reps-load'
export const usesTime = (mode: MeasurementMode) => mode === 'time' || mode === 'time-load'
export const usesLoad = (mode: MeasurementMode) => mode === 'reps-load' || mode === 'time-load'
