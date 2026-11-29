export type DownloadResult = 'shared' | 'downloaded' | 'cancelled'

function isAbortError(error: unknown): boolean {
  // DOMException is not always an `instanceof Error` across realms, so check the name only.
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError'
}

function downloadWithLink(fileName: string, file: File): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.hidden = true
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    // Give the browser a tick to start the download before releasing the blob.
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

/**
 * Saves text as a file. Prefers the native share sheet (lets iOS standalone users save to Files)
 * and falls back to a temporary download link. Resolves 'cancelled' if the user dismisses the share sheet.
 */
export async function downloadTextFile(fileName: string, text: string, mimeType: string): Promise<DownloadResult> {
  const file = new File([text], fileName, { type: mimeType })
  if (navigator.canShare?.({ files: [file] }) && typeof navigator.share === 'function') {
    try {
      await navigator.share({ files: [file], title: fileName })
      return 'shared'
    } catch (error) {
      if (isAbortError(error)) return 'cancelled'
      // Sharing can be refused (for example without a user gesture); fall back to a normal download.
    }
  }
  downloadWithLink(fileName, file)
  return 'downloaded'
}
