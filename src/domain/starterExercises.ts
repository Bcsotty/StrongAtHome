import { bodyPartCategories } from './bodyParts'
import type { Equipment, Exercise } from './types'

export type StarterExercise = Pick<Exercise, 'name' | 'measurementMode' | 'category' | 'equipment' | 'notes'>

export const starterExercises: StarterExercise[] = [
  { name: 'Side-lying hip abduction', measurementMode: 'reps', category: 'Abductors', equipment: 'Bodyweight' },
  { name: 'Dumbbell side-lying hip abduction', measurementMode: 'reps-load', category: 'Abductors', equipment: 'Dumbell' },

  { name: 'Push-up', measurementMode: 'reps', category: 'Chest', equipment: 'Bodyweight' },
  { name: 'Dumbbell floor press', measurementMode: 'reps-load', category: 'Chest', equipment: 'Dumbell' },
  { name: 'Barbell bench press', measurementMode: 'reps-load', category: 'Chest', equipment: 'Barbell' },
  { name: 'Push-up hold', measurementMode: 'time', category: 'Chest', equipment: 'Bodyweight' },

  { name: 'Crunch', measurementMode: 'reps', category: 'Abs', equipment: 'Bodyweight' },
  { name: 'Plank', measurementMode: 'time', category: 'Abs', equipment: 'Bodyweight' },
  { name: 'Dead bug', measurementMode: 'reps', category: 'Abs', equipment: 'Bodyweight' },
  { name: 'Dumbbell weighted sit-up', measurementMode: 'reps-load', category: 'Abs', equipment: 'Dumbell' },

  { name: 'Side-lying hip adduction', measurementMode: 'reps', category: 'Adductors', equipment: 'Bodyweight' },
  { name: 'Dumbbell sumo squat', measurementMode: 'reps-load', category: 'Adductors', equipment: 'Dumbell' },

  { name: 'Dumbbell bicep curl', measurementMode: 'reps-load', category: 'Biceps', equipment: 'Dumbell' },
  { name: 'Barbell curl', measurementMode: 'reps-load', category: 'Biceps', equipment: 'Barbell' },
  { name: 'Bodyweight chin-up', measurementMode: 'reps', category: 'Biceps', equipment: 'Bodyweight' },

  { name: 'Standing calf raise', measurementMode: 'reps', category: 'Calves', equipment: 'Bodyweight' },
  { name: 'Dumbbell calf raise', measurementMode: 'reps-load', category: 'Calves', equipment: 'Dumbell' },
  { name: 'Single-leg calf raise hold', measurementMode: 'time', category: 'Calves', equipment: 'Bodyweight' },

  { name: 'Wrist curl', measurementMode: 'reps-load', category: 'Forearms', equipment: 'Dumbell' },
  { name: 'Reverse wrist curl', measurementMode: 'reps-load', category: 'Forearms', equipment: 'Barbell' },

  { name: 'Glute bridge', measurementMode: 'reps', category: 'Glutes', equipment: 'Bodyweight' },
  { name: 'Barbell hip thrust', measurementMode: 'reps-load', category: 'Glutes', equipment: 'Barbell' },
  { name: 'Dumbbell glute bridge', measurementMode: 'reps-load', category: 'Glutes', equipment: 'Dumbell' },

  { name: 'Dumbbell Romanian deadlift', measurementMode: 'reps-load', category: 'Hamstrings', equipment: 'Dumbell' },
  { name: 'Barbell Romanian deadlift', measurementMode: 'reps-load', category: 'Hamstrings', equipment: 'Barbell' },
  { name: 'Single-leg hip hinge', measurementMode: 'reps', category: 'Hamstrings', equipment: 'Bodyweight' },

  { name: 'Standing knee drive', measurementMode: 'reps', category: 'Hip Flexors', equipment: 'Bodyweight' },
  { name: 'Seated knee raise hold', measurementMode: 'time', category: 'Hip Flexors', equipment: 'Bodyweight' },

  { name: 'Side-lying leg raise', measurementMode: 'reps', category: 'IT Band', equipment: 'Bodyweight' },
  { name: 'Standing hip abduction hold', measurementMode: 'time', category: 'IT Band', equipment: 'Bodyweight' },

  { name: 'Pull-up', measurementMode: 'reps', category: 'Lats', equipment: 'Bodyweight' },
  { name: 'Dumbbell one-arm row', measurementMode: 'reps-load', category: 'Lats', equipment: 'Dumbell' },
  { name: 'Barbell pullover', measurementMode: 'reps-load', category: 'Lats', equipment: 'Barbell' },

  { name: 'Bird dog', measurementMode: 'reps', category: 'Lower Back', equipment: 'Bodyweight' },
  { name: 'Superman hold', measurementMode: 'time', category: 'Lower Back', equipment: 'Bodyweight' },
  { name: 'Barbell deadlift', measurementMode: 'reps-load', category: 'Lower Back', equipment: 'Barbell' },

  { name: 'Barbell bent-over row', measurementMode: 'reps-load', category: 'Upper Back', equipment: 'Barbell' },
  { name: 'Dumbbell reverse fly', measurementMode: 'reps-load', category: 'Upper Back', equipment: 'Dumbell' },
  { name: 'Prone shoulder blade squeeze', measurementMode: 'time', category: 'Upper Back', equipment: 'Bodyweight' },

  { name: 'Neck flexion hold', measurementMode: 'time', category: 'Neck', equipment: 'Bodyweight' },
  { name: 'Neck extension hold', measurementMode: 'time', category: 'Neck', equipment: 'Bodyweight' },

  { name: 'Bicycle crunch', measurementMode: 'reps', category: 'Obliques', equipment: 'Bodyweight' },
  { name: 'Side plank', measurementMode: 'time', category: 'Obliques', equipment: 'Bodyweight' },
  { name: 'Dumbbell side bend', measurementMode: 'reps-load', category: 'Obliques', equipment: 'Dumbell' },

  { name: 'Wrist extension stretch', measurementMode: 'time', category: 'Palmar Fascia', equipment: 'Bodyweight' },
  { name: 'Wrist flexion stretch', measurementMode: 'time', category: 'Palmar Fascia', equipment: 'Bodyweight' },

  { name: 'Toe curl', measurementMode: 'reps', category: 'Plantar Fascia', equipment: 'Bodyweight' },
  { name: 'Standing calf stretch', measurementMode: 'time', category: 'Plantar Fascia', equipment: 'Bodyweight' },

  { name: 'Bodyweight squat', measurementMode: 'reps', category: 'Quads', equipment: 'Bodyweight' },
  { name: 'Walking lunge', measurementMode: 'reps', category: 'Quads', equipment: 'Bodyweight' },
  { name: 'Dumbbell goblet squat', measurementMode: 'reps-load', category: 'Quads', equipment: 'Dumbell' },
  { name: 'Barbell back squat', measurementMode: 'reps-load', category: 'Quads', equipment: 'Barbell' },

  { name: 'Dumbbell shoulder press', measurementMode: 'reps-load', category: 'Shoulders', equipment: 'Dumbell' },
  { name: 'Barbell overhead press', measurementMode: 'reps-load', category: 'Shoulders', equipment: 'Barbell' },
  { name: 'Dumbbell lateral raise', measurementMode: 'reps-load', category: 'Shoulders', equipment: 'Dumbell' },
  { name: 'Pike push-up', measurementMode: 'reps', category: 'Shoulders', equipment: 'Bodyweight' },

  { name: 'Dumbbell shrug', measurementMode: 'reps-load', category: 'Traps', equipment: 'Dumbell' },
  { name: 'Barbell shrug', measurementMode: 'reps-load', category: 'Traps', equipment: 'Barbell' },
  { name: 'Shoulder blade push-up', measurementMode: 'reps', category: 'Traps', equipment: 'Bodyweight' },

  { name: 'Close-grip push-up', measurementMode: 'reps', category: 'Triceps', equipment: 'Bodyweight' },
  { name: 'Dumbbell overhead triceps extension', measurementMode: 'reps-load', category: 'Triceps', equipment: 'Dumbell' },
  { name: 'Barbell lying triceps extension', measurementMode: 'reps-load', category: 'Triceps', equipment: 'Barbell' },
]

export function buildStarterExerciseRecords(createdAt: string): Exercise[] {
  return starterExercises.map((starter) => ({
    ...starter,
    id: `starter-${starter.name.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    archived: false,
    createdAt,
    updatedAt: createdAt,
  }))
}

export const legacyStarterCategories: Readonly<Record<string, string>> = {
  'starter-bodyweight-squat': 'Legs',
  'starter-pull-up': 'Back',
  'starter-plank': 'Core',
  'starter-walking-lunge': 'Legs',
  'starter-mountain-climber': 'Core',
  'starter-dumbbell-goblet-squat': 'Legs',
  'starter-dumbbell-one-arm-row': 'Back',
  'starter-dumbbell-bicep-curl': 'Arms',
  'starter-barbell-back-squat': 'Legs',
  'starter-barbell-deadlift': 'Posterior chain',
  'starter-barbell-bent-over-row': 'Back',
}

export const equipmentOptions: readonly Equipment[] = ['Dumbell', 'Barbell', 'Bodyweight']
export { bodyPartCategories }
