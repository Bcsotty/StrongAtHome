import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { getFocusReturnTarget, useFocusTrap } from './useFocusTrap'
import { useScrollLock } from './useScrollLock'

export interface ConfirmOptions {
  title: string
  message?: string
  /** Label of the confirming button. Defaults to "Confirm". */
  confirmLabel?: string
  /** Label of the cancelling button. Defaults to "Cancel". */
  cancelLabel?: string
  /** Styles the confirm button as a red, destructive action. */
  destructive?: boolean
}

export interface PromptOptions extends Omit<ConfirmOptions, 'destructive'> {
  /** Visible label of the text field. */
  label: string
  defaultValue?: string
}

interface ConfirmDialogProps extends ConfirmOptions {
  /** When set, the dialog shows a text field with this label (prompt variant). */
  inputLabel?: string
  defaultValue?: string
  /** Element that opened the dialog; focus returns here when the dialog closes. */
  returnFocusTo?: HTMLElement | null
  onConfirm: (value: string) => void
  onCancel: () => void
}

export function ConfirmDialog({
  title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', destructive = false,
  inputLabel, defaultValue = '', returnFocusTo, onConfirm, onCancel,
}: ConfirmDialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState(defaultValue)
  const isPrompt = inputLabel !== undefined

  // Least-destructive control first: Cancel, or the text field for the (non-destructive) prompt.
  const { onKeyDown } = useFocusTrap({
    containerRef: dialogRef,
    onEscape: onCancel,
    getInitialFocus: () => (isPrompt ? inputRef.current : cancelRef.current),
    returnFocusTo,
  })

  useScrollLock()

  function submit(event: FormEvent) {
    event.preventDefault()
    onConfirm(value)
  }

  return (
    <div className="modal-backdrop confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel() }}>
      <div
        ref={dialogRef}
        className="exercise-modal confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? descriptionId : undefined}
        onKeyDown={onKeyDown}
      >
        <form onSubmit={submit}>
          <h2 id={titleId} className="confirm-title">{title}</h2>
          {message && <p id={descriptionId} className="confirm-message">{message}</p>}
          {isPrompt && (
            <label className="form-label">{inputLabel}
              <input ref={inputRef} type="text" value={value} onChange={(event) => setValue(event.target.value)} />
            </label>
          )}
          <div className="confirm-actions">
            <button ref={cancelRef} type="button" className="cancel-button" onClick={onCancel}>{cancelLabel}</button>
            <button type="submit" className={destructive ? 'confirm-danger' : 'save-button'}>{confirmLabel}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

interface PendingRequest extends ConfirmOptions {
  inputLabel?: string
  defaultValue?: string
  trigger: HTMLElement | null
  settle: (confirmed: boolean, value: string) => void
}

/**
 * Accessible replacement for window.confirm / window.prompt.
 * Render `dialog` once in the component; `confirm` and `prompt` return promises.
 * A second request dismisses (cancels) a pending one; unmounting cancels it too.
 */
export function useConfirm(): {
  confirm: (options: ConfirmOptions) => Promise<boolean>
  prompt: (options: PromptOptions) => Promise<string | null>
  dialog: ReactNode
} {
  const [request, setRequest] = useState<PendingRequest>()
  const pending = useRef<PendingRequest | undefined>(undefined)

  useEffect(() => () => pending.current?.settle(false, ''), [])

  const open = useCallback((spec: Omit<PendingRequest, 'trigger' | 'settle'>, resolve: (confirmed: boolean, value: string) => void) => {
    pending.current?.settle(false, '')
    const trigger = getFocusReturnTarget()
    const next: PendingRequest = {
      ...spec,
      trigger,
      settle: (confirmed, value) => {
        if (pending.current !== next) return
        pending.current = undefined
        setRequest(undefined)
        resolve(confirmed, value)
      },
    }
    pending.current = next
    setRequest(next)
  }, [])

  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => {
    open(options, (confirmed) => resolve(confirmed))
  }), [open])

  const prompt = useCallback((options: PromptOptions) => new Promise<string | null>((resolve) => {
    const { label, ...rest } = options
    open({ ...rest, inputLabel: label }, (confirmed, value) => resolve(confirmed ? value : null))
  }), [open])

  const dialog = request ? (
    <ConfirmDialog
      title={request.title}
      message={request.message}
      confirmLabel={request.confirmLabel}
      cancelLabel={request.cancelLabel}
      destructive={request.destructive}
      inputLabel={request.inputLabel}
      defaultValue={request.defaultValue}
      returnFocusTo={request.trigger}
      onConfirm={(value) => request.settle(true, value)}
      onCancel={() => request.settle(false, '')}
    />
  ) : null

  return { confirm, prompt, dialog }
}
