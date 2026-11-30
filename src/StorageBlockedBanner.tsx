import './storageBanner.css'
import { useStorageBlocked } from './storageErrors'

/** App-wide notice shown when the database is blocked by another open tab. */
export function StorageBlockedBanner({ reload = () => window.location.reload() }: { reload?: () => void }) {
  const { message, dismiss } = useStorageBlocked()
  if (!message) return null
  return (
    <div className="storage-banner" role="alert">
      <p>{message}</p>
      <div className="storage-banner-actions">
        <button type="button" className="storage-banner-reload" onClick={reload}>Reload</button>
        <button type="button" className="storage-banner-dismiss" onClick={dismiss}>Dismiss</button>
      </div>
    </div>
  )
}
