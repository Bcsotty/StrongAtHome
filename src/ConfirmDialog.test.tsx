import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { useConfirm } from './ConfirmDialog'

afterEach(cleanup)

function Harness() {
  const { confirm, prompt, dialog } = useConfirm()
  const [result, setResult] = useState('none')
  return (
    <div>
      <button type="button" onClick={() => void confirm({ title: 'Delete it?', message: 'This cannot be undone.', confirmLabel: 'Delete', destructive: true }).then((ok) => setResult(`confirm:${ok}`))}>Open confirm</button>
      <button type="button" onClick={() => void prompt({ title: 'Name it', label: 'Template name', defaultValue: 'Push day', confirmLabel: 'Save' }).then((value) => setResult(`prompt:${value}`))}>Open prompt</button>
      <p data-testid="result">{result}</p>
      {dialog}
    </div>
  )
}

const open = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))

describe('useConfirm dialog', () => {
  it('exposes a labelled, described modal dialog with focus on the least-destructive button', async () => {
    render(<Harness />)
    open(/open confirm/i)

    const dialog = await screen.findByRole('dialog', { name: 'Delete it?' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('This cannot be undone.')
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toHaveClass('confirm-danger')
  })

  it('resolves true on confirm and false on Cancel', async () => {
    render(<Harness />)
    open(/open confirm/i)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('confirm:true'))
    expect(screen.queryByRole('dialog')).toBeNull()

    open(/open confirm/i)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('confirm:false'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('cancels on Escape and returns focus to the trigger', async () => {
    render(<Harness />)
    const trigger = screen.getByRole('button', { name: /open confirm/i })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog')

    fireEvent.keyDown(dialog, { key: 'Escape' })

    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('confirm:false'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('returns focus to the trigger after confirming', async () => {
    render(<Harness />)
    const trigger = screen.getByRole('button', { name: /open confirm/i })
    trigger.focus()
    fireEvent.click(trigger)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(trigger).toHaveFocus()
  })

  it('traps Tab and Shift+Tab inside the dialog', async () => {
    render(<Harness />)
    open(/open confirm/i)
    const dialog = await screen.findByRole('dialog')
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' })
    const confirm = within(dialog).getByRole('button', { name: 'Delete' })

    confirm.focus()
    fireEvent.keyDown(confirm, { key: 'Tab' })
    expect(cancel).toHaveFocus()

    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })
    expect(confirm).toHaveFocus()

    // Focus that escapes (e.g. a screen-reader swipe to the page behind) is pulled back in.
    screen.getByRole('button', { name: /open prompt/i }).focus()
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
  })

  it('prompt variant returns the entered text, or null when cancelled', async () => {
    render(<Harness />)
    open(/open prompt/i)
    let dialog = await screen.findByRole('dialog', { name: 'Name it' })
    const input = within(dialog).getByLabelText('Template name')
    expect(input).toHaveValue('Push day')
    expect(input).toHaveFocus()
    fireEvent.change(input, { target: { value: 'Pull day' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('prompt:Pull day'))

    open(/open prompt/i)
    dialog = await screen.findByRole('dialog', { name: 'Name it' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('prompt:null'))
  })

  it('submits the prompt with Enter', async () => {
    render(<Harness />)
    open(/open prompt/i)
    const dialog = await screen.findByRole('dialog', { name: 'Name it' })
    fireEvent.submit(within(dialog).getByLabelText('Template name'))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('prompt:Push day'))
  })

  it('locks background scrolling while open and releases it once settled', async () => {
    render(<Harness />)
    open(/open confirm/i)
    await screen.findByRole('dialog')
    expect(document.body.style.position).toBe('fixed')

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.body.style.position).toBe('')
  })
})

describe('useConfirm focus return after an async gap', () => {
  // Mirrors the finish flow: the trigger disables itself while busy, awaits some work, then asks to confirm.
  function AsyncHarness({ disableWhileBusy }: { disableWhileBusy: boolean }) {
    const { confirm, dialog } = useConfirm()
    const [busy, setBusy] = useState(false)
    const [result, setResult] = useState('none')
    async function run() {
      setBusy(true)
      try {
        await Promise.resolve()
        await new Promise((resolve) => setTimeout(resolve, 0))
        setResult(`confirm:${await confirm({ title: 'Finish this workout?', confirmLabel: 'Finish workout' })}`)
      } finally {
        setBusy(false)
      }
    }
    return (
      <div>
        <button type="button" disabled={disableWhileBusy && busy} onClick={() => void run()}>Finish</button>
        <p data-testid="result">{result}</p>
        {dialog}
      </div>
    )
  }

  it('returns focus to the trigger on Escape when the confirm opens after an await', async () => {
    render(<AsyncHarness disableWhileBusy={false} />)
    const trigger = screen.getByRole('button', { name: 'Finish' })
    trigger.focus()
    fireEvent.click(trigger)
    trigger.blur() // focus is lost during the async gap, so the dialog sees activeElement === body
    const dialog = await screen.findByRole('dialog')

    fireEvent.keyDown(dialog, { key: 'Escape' })

    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('confirm:false'))
    expect(trigger).toHaveFocus()
  })

  it('returns focus to a trigger that was disabled while the dialog was open once it is enabled again', async () => {
    render(<AsyncHarness disableWhileBusy />)
    const trigger = screen.getByRole('button', { name: 'Finish' })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog')
    expect(trigger).toBeDisabled()

    fireEvent.keyDown(dialog, { key: 'Escape' })

    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('confirm:false'))
    await waitFor(() => expect(trigger).toBeEnabled())
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it('does not steal focus back if the user has since moved focus elsewhere', async () => {
    render(<><AsyncHarness disableWhileBusy /><button type="button">Elsewhere</button></>)
    const trigger = screen.getByRole('button', { name: 'Finish' })
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    screen.getByRole('button', { name: 'Elsewhere' }).focus()

    await waitFor(() => expect(trigger).toBeEnabled())
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus()
  })
})
