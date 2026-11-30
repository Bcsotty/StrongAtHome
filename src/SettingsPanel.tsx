import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import './settings.css'
import { downloadTextFile } from './download'
import type { BackupFile, BackupPreview, ImportMode, LoadUnit, ThemePreference } from './domain/types'
import { MAX_DEFAULT_REST_SECONDS } from './domain/validation'
import { backupFileName, buildWorkoutCsv, parseBackup, previewBackup, serializeBackup } from './storage/backup'
import { useConfirm } from './ConfirmDialog'
import { DeleteDataSection } from './DeleteDataSection'
import { RestAlertSettings } from './RestAlertSettings'
import { workoutRepository, type WorkoutRepository } from './storage/repository'

export interface SettingsPanelProps {
  repository?: WorkoutRepository
  theme: ThemePreference
  onThemeChange: (theme: ThemePreference) => void
  onDataChanged?: () => void
}

const lastExportKey = 'strong-at-home-last-export'
const maxImportBytes = 20 * 1024 * 1024
const reminderAfterMs = 7 * 24 * 60 * 60 * 1000

type PendingImport = { backup: BackupFile; preview: BackupPreview; fileName: string }
type PersistState = 'unknown' | 'granted' | 'denied'

function readLastExport(): string | null {
  try {
    return localStorage.getItem(lastExportKey)
  } catch {
    return null
  }
}

function writeLastExport(iso: string): void {
  try {
    localStorage.setItem(lastExportKey, iso)
  } catch {
    // Storage can be unavailable (for example in private browsing); the reminder is only a convenience.
  }
}

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'an unknown date'
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString(undefined, { timeStyle: 'short' })
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function parseRestSeconds(value: string): number | undefined {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return undefined
  const seconds = Number(trimmed)
  return seconds <= MAX_DEFAULT_REST_SECONDS ? seconds : undefined
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

export function SettingsPanel({ repository = workoutRepository, theme, onThemeChange, onDataChanged }: SettingsPanelProps) {
  const { confirm, dialog } = useConfirm()
  const [loaded, setLoaded] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [loadUnit, setLoadUnit] = useState<LoadUnit>('kg')
  const [restInput, setRestInput] = useState('')
  const [restError, setRestError] = useState('')
  const [restSaved, setRestSaved] = useState('')
  const [preferenceError, setPreferenceError] = useState('')

  const [lastExport, setLastExport] = useState<string | null>(readLastExport)
  const [exportBusy, setExportBusy] = useState(false)
  const [exportStatus, setExportStatus] = useState('')
  const [exportError, setExportError] = useState('')

  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null)
  const [importBusy, setImportBusy] = useState(false)
  const [importStatus, setImportStatus] = useState('')
  const [importError, setImportError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const [counts, setCounts] = useState<{ workouts: number; exercises: number } | null>(null)
  const [usageBytes, setUsageBytes] = useState<number | null>(null)
  const [persistState, setPersistState] = useState<PersistState>('unknown')
  const canPersist = typeof navigator.storage?.persist === 'function'

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const [preferences, workouts, exercises] = await Promise.all([
          repository.getPreferences(),
          repository.listWorkouts(),
          repository.listExercises(true),
        ])
        if (!active) return
        setLoadUnit(preferences.loadUnit)
        setRestInput(preferences.defaultRestSeconds === undefined ? '' : String(preferences.defaultRestSeconds))
        setCounts({ workouts: workouts.length, exercises: exercises.length })
      } catch {
        if (active) setPreferenceError('Could not load your settings. Please try again.')
      } finally {
        if (active) setLoaded(true)
      }
    }
    void load()
    return () => { active = false }
  }, [repository, reloadKey])

  useEffect(() => {
    let active = true
    async function loadStorageInfo() {
      try {
        const estimate = await navigator.storage?.estimate?.()
        if (active && estimate?.usage !== undefined) setUsageBytes(estimate.usage)
        if (await navigator.storage?.persisted?.() && active) setPersistState('granted')
      } catch {
        // Storage details are optional; the rest of the screen still works without them.
      }
    }
    void loadStorageInfo()
    return () => { active = false }
  }, [reloadKey])

  async function changeLoadUnit(unit: LoadUnit) {
    const previous = loadUnit
    setLoadUnit(unit)
    setPreferenceError('')
    try {
      await repository.saveLoadUnit(unit)
    } catch {
      setLoadUnit(previous)
      setPreferenceError('Could not save your load unit. Please try again.')
    }
  }

  async function saveRest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRestSaved('')
    const seconds = parseRestSeconds(restInput)
    if (seconds === undefined) {
      setRestError(`Enter a whole number of seconds from 0 to ${MAX_DEFAULT_REST_SECONDS}.`)
      return
    }
    setRestError('')
    try {
      await repository.saveDefaultRestSeconds(seconds)
      setRestSaved(`Default rest saved: ${seconds} seconds.`)
    } catch (error) {
      setRestError(errorMessage(error, 'Could not save the default rest time.'))
    }
  }

  async function exportFile(kind: 'json' | 'csv') {
    setExportBusy(true)
    setExportStatus('')
    setExportError('')
    setImportStatus('')
    try {
      const now = new Date()
      const backup = await repository.exportBackup()
      const fileName = backupFileName(now, kind)
      const result = kind === 'json'
        ? await downloadTextFile(fileName, serializeBackup(backup), 'application/json')
        : await downloadTextFile(fileName, `\uFEFF${buildWorkoutCsv(backup.data, loadUnit)}`, 'text/csv;charset=utf-8')
      if (result === 'cancelled') return
      if (kind === 'json') {
        const iso = now.toISOString()
        writeLastExport(iso)
        setLastExport(iso)
      }
      setExportStatus(`Saved ${fileName} at ${formatTime(now)}.`)
    } catch {
      setExportError('Could not create the file. Please try again.')
    } finally {
      setExportBusy(false)
    }
  }

  function resetFileInput() {
    if (fileInput.current) fileInput.current.value = ''
  }

  function cancelImport() {
    setPendingImport(null)
    setImportError('')
    resetFileInput()
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    setPendingImport(null)
    setImportError('')
    setImportStatus('')
    if (!file) return
    if (file.size > maxImportBytes) {
      setImportError('That file is larger than 20 MB, so it cannot be a Strong at Home backup. No data was changed.')
      resetFileInput()
      return
    }
    try {
      const parsed = parseBackup(await file.text())
      if (!parsed.ok) {
        setImportError(`${parsed.error} No data was changed.`)
        resetFileInput()
        return
      }
      const existing = (await repository.exportBackup()).data
      setPendingImport({ backup: parsed.backup, preview: previewBackup(parsed.backup, existing), fileName: file.name })
    } catch {
      setImportError('Could not read that file. No data was changed.')
      resetFileInput()
    }
  }

  async function runImport(mode: ImportMode) {
    if (!pendingImport) return
    if (mode === 'replace' && !await confirm({ title: 'Replace all data?', message: 'Replace all data on this device with this backup? Everything currently stored here will be deleted. This cannot be undone.', confirmLabel: 'Replace all', destructive: true })) {
      return
    }
    setImportBusy(true)
    setImportError('')
    try {
      await repository.importBackup(pendingImport.backup, mode)
    } catch (error) {
      setImportError(`${errorMessage(error, 'The import failed.')} No data was changed.`)
      setImportBusy(false)
      return
    }
    setPendingImport(null)
    setExportStatus('')
    setImportStatus(mode === 'merge' ? 'Backup imported and merged with your data.' : 'Backup imported. Your data was replaced.')
    resetFileInput()
    setReloadKey((key) => key + 1)
    setImportBusy(false)
    onDataChanged?.()
  }

  async function keepDataOnDevice() {
    try {
      setPersistState(await navigator.storage.persist() ? 'granted' : 'denied')
    } catch {
      setPersistState('denied')
    }
  }

  const lastExportTime = lastExport === null ? Number.NaN : Date.parse(lastExport)
  const hasBackup = Number.isFinite(lastExportTime)
  const backupIsStale = hasBackup && Date.now() - lastExportTime > reminderAfterMs

  return (
    <section className="catalog-view settings-view" aria-labelledby="settings-title">
      <p className="eyebrow">PREFERENCES &amp; BACKUP</p>
      <h1 id="settings-title">Settings<span>.</span></h1>

      <section className="settings-card" aria-labelledby="settings-preferences-title">
        <h2 id="settings-preferences-title">Preferences</h2>
        {preferenceError && <p className="catalog-error" role="alert">{preferenceError}</p>}

        <div className="form-label">
          <label htmlFor="settings-load-unit">Load unit</label>
          <select id="settings-load-unit" value={loadUnit} disabled={!loaded} onChange={(event) => void changeLoadUnit(event.target.value as LoadUnit)}>
            <option value="kg">Kilograms (kg)</option>
            <option value="lb">Pounds (lb)</option>
          </select>
        </div>

        <form onSubmit={(event) => void saveRest(event)} noValidate>
          <div className="form-label">
            <label htmlFor="settings-default-rest">Default rest between sets (seconds)</label>
            <input
              id="settings-default-rest"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="e.g. 90"
              value={restInput}
              disabled={!loaded}
              aria-invalid={restError ? true : undefined}
              aria-describedby={restError ? 'settings-rest-error' : undefined}
              onChange={(event) => { setRestInput(event.target.value); setRestError(''); setRestSaved('') }}
            />
          </div>
          {restError && <p className="catalog-error" id="settings-rest-error" role="alert">{restError}</p>}
          <button className="secondary-action" type="submit" disabled={!loaded}>Save rest time</button>
          {restSaved && <p className="workout-message" role="status">{restSaved}</p>}
        </form>

        <fieldset className="settings-theme">
          <legend>Theme</legend>
          <div className="settings-choices">
            {(['light', 'dark'] as const).map((option) => (
              <label className="settings-choice" key={option}>
                <input type="radio" name="settings-theme" value={option} checked={theme === option} onChange={() => onThemeChange(option)} />
                <span>{option === 'light' ? 'Light' : 'Dark'}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <RestAlertSettings />
      </section>

      <section className="settings-card" aria-labelledby="settings-backup-title">
        <h2 id="settings-backup-title">Backup &amp; export</h2>
        <p className="settings-copy">Backups are plain files that you keep. Nothing is uploaded anywhere.</p>
        <p className={backupIsStale || !hasBackup ? 'settings-copy settings-reminder' : 'settings-copy'}>
          {hasBackup ? `Last backup: ${formatDateTime(lastExport as string)}` : 'No backup yet. Download a backup and keep it somewhere safe, like Files or iCloud Drive.'}
        </p>
        {backupIsStale && <p className="settings-copy settings-reminder">It has been more than a week. A fresh backup keeps your history safe.</p>}

        <div className="settings-actions">
          <button className="settings-button" type="button" disabled={exportBusy} onClick={() => void exportFile('json')}>Download backup (JSON)</button>
          <button className="secondary-action" type="button" disabled={exportBusy} onClick={() => void exportFile('csv')}>Download workout history (CSV)</button>
        </div>
        {exportStatus && <p className="workout-message" role="status">{exportStatus}</p>}
        {exportError && <p className="catalog-error" role="alert">{exportError}</p>}

        <h3 className="settings-subheading">Restore from a backup</h3>
        <div className="form-label">
          <label htmlFor="settings-import-file">Choose backup file</label>
          <input
            ref={fileInput}
            id="settings-import-file"
            type="file"
            accept="application/json,.json"
            disabled={importBusy}
            onChange={(event) => void chooseFile(event)}
          />
        </div>
        {importError && <p className="catalog-error" role="alert">{importError}</p>}
        {importStatus && <p className="workout-message" role="status">{importStatus}</p>}

        {pendingImport && (
          <section className="settings-preview" aria-labelledby="settings-preview-title">
            <h3 id="settings-preview-title">Import preview</h3>
            <p className="settings-copy">{pendingImport.fileName} · Exported {formatDateTime(pendingImport.preview.exportedAt)}</p>
            <dl className="settings-counts">
              <div><dt>Exercises</dt><dd>{pendingImport.preview.exercises}</dd></div>
              <div><dt>Workouts</dt><dd>{pendingImport.preview.workouts}</dd></div>
              <div><dt>Completed workouts</dt><dd>{pendingImport.preview.completedWorkouts}</dd></div>
              <div><dt>Sets</dt><dd>{pendingImport.preview.sets}</dd></div>
              <div><dt>Templates</dt><dd>{pendingImport.preview.templates}</dd></div>
            </dl>
            <p className="settings-copy">
              {pendingImport.preview.conflicts === 0
                ? 'No records overlap with the data on this device.'
                : `${plural(pendingImport.preview.conflicts, 'matching record')} already on this device.`}
            </p>
            <div className="settings-actions">
              <button className="settings-button" type="button" disabled={importBusy} aria-describedby="settings-merge-help" onClick={() => void runImport('merge')}>Merge into this device</button>
              <p className="settings-help" id="settings-merge-help">Adds and updates records; matching records are replaced by the backup.</p>
              <button className="settings-button settings-danger" type="button" disabled={importBusy} aria-describedby="settings-replace-help" onClick={() => void runImport('replace')}>Replace all</button>
              <p className="settings-help" id="settings-replace-help">Deletes everything on this device first, then restores the backup.</p>
              <button className="secondary-action" type="button" disabled={importBusy} onClick={cancelImport}>Cancel import</button>
            </div>
          </section>
        )}
      </section>

      <section className="settings-card" aria-labelledby="settings-data-title">
        <h2 id="settings-data-title">Your data</h2>
        <p className="settings-copy">Your workouts live only in this browser on this device. They are not synced, and they can be lost if you clear site data or delete the app.</p>
        {counts && (
          <dl className="settings-counts">
            <div><dt>Workouts</dt><dd>{counts.workouts}</dd></div>
            <div><dt>Exercises</dt><dd>{counts.exercises}</dd></div>
          </dl>
        )}
        {usageBytes !== null && <p className="settings-copy">Storage used: {formatBytes(usageBytes)}</p>}

        {canPersist && persistState !== 'granted' && (
          <button className="secondary-action" type="button" onClick={() => void keepDataOnDevice()}>Keep data on this device</button>
        )}
        {!canPersist && <p className="settings-copy">This browser does not support protected storage, so regular backups matter even more.</p>}
        {persistState === 'granted' && <p className="workout-message" role="status">Your data is protected from automatic clean-up by the browser.</p>}
        {persistState === 'denied' && <p className="workout-message" role="status">The browser did not grant extra protection. Keep a regular backup instead.</p>}

        <p className="settings-copy">On iPhone, open this site in Safari, tap the Share button, then choose Add to Home Screen. The Home Screen app can keep its data separate from Safari, so back up before switching between them.</p>
        <DeleteDataSection repository={repository} />
      </section>
      {dialog}
    </section>
  )
}
