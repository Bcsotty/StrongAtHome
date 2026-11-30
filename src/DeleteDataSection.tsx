import { useState } from 'react'
import { useConfirm } from './ConfirmDialog'
import type { WorkoutRepository } from './storage/repository'

interface DeleteDataSectionProps {
  repository: WorkoutRepository
  /** Injectable for tests; defaults to reloading the page into a clean first-run state. */
  reload?: () => void
}

/** "Delete all data" action for the bottom of the Settings "Your data" card. */
export function DeleteDataSection({ repository, reload = () => window.location.reload() }: DeleteDataSectionProps) {
  const { confirm, dialog } = useConfirm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function deleteEverything() {
    if (busy) return
    setError(undefined)
    if (!await confirm({
      title: 'Delete all data?',
      message: 'This permanently deletes all workouts, templates, folders, exercises and settings stored on this device. This cannot be undone.',
      confirmLabel: 'Delete everything',
      destructive: true,
    })) return

    setBusy(true)
    try {
      await repository.deleteAllData()
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : 'Could not delete your data. Nothing was changed.')
      setBusy(false)
      return
    }
    reload() // Stay busy: the page is about to restart from a clean first-run state.
  }

  return (
    <div className="settings-delete">
      <p className="settings-copy">Removes every workout, template, folder, custom exercise and setting from this device. Download a backup first if you want to keep anything.</p>
      {error && <p className="catalog-error" role="alert">{error}</p>}
      <button className="settings-delete-button" type="button" disabled={busy} onClick={() => void deleteEverything()}>Delete all data</button>
      {dialog}
    </div>
  )
}
