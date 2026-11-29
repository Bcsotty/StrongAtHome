import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RestAlertSettings } from './RestAlertSettings'
import { REST_NOTIFICATIONS_STORAGE_KEY, REST_SOUND_STORAGE_KEY } from './restAlertPreferences'
import * as restAlerts from './restAlerts'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function stubNotification(permission: NotificationPermission, requested: NotificationPermission = permission) {
  const requestPermission = vi.fn(() => Promise.resolve(requested))
  vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission, requestPermission }))
  return requestPermission
}

describe('RestAlertSettings sound', () => {
  it('is on by default and stores the choice on this device', () => {
    render(<RestAlertSettings />)
    const sound = screen.getByRole('checkbox', { name: 'Rest timer sound' })
    expect(sound).toBeChecked()
    fireEvent.click(sound)
    expect(sound).not.toBeChecked()
    expect(localStorage.getItem(REST_SOUND_STORAGE_KEY)).toBe('false')
    fireEvent.click(sound)
    expect(localStorage.getItem(REST_SOUND_STORAGE_KEY)).toBe('true')
  })

  it('reads a saved off value', () => {
    localStorage.setItem(REST_SOUND_STORAGE_KEY, 'false')
    render(<RestAlertSettings />)
    expect(screen.getByRole('checkbox', { name: 'Rest timer sound' })).not.toBeChecked()
  })

  it('plays a test chime from the button, even when the sound is off, and says so when it cannot', async () => {
    const preview = vi.spyOn(restAlerts, 'previewRestChime').mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    render(<RestAlertSettings />)
    fireEvent.click(screen.getByRole('button', { name: 'Test sound' }))
    await waitFor(() => expect(preview).toHaveBeenCalledOnce())
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Test sound' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not play/i)
  })
})

describe('RestAlertSettings notifications', () => {
  it('is off by default', () => {
    stubNotification('default')
    render(<RestAlertSettings />)
    expect(screen.getByRole('checkbox', { name: 'Rest timer notifications' })).not.toBeChecked()
  })

  it('requests permission from the click and turns on when granted', async () => {
    const request = stubNotification('default', 'granted')
    render(<RestAlertSettings />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rest timer notifications' }))
    expect(request).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Rest timer notifications' })).toBeChecked())
    expect(localStorage.getItem(REST_NOTIFICATIONS_STORAGE_KEY)).toBe('true')
  })

  it('stays off and explains how to recover when permission is denied', async () => {
    stubNotification('default', 'denied')
    render(<RestAlertSettings />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rest timer notifications' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/blocked/i)
    expect(screen.getByRole('checkbox', { name: 'Rest timer notifications' })).not.toBeChecked()
    expect(localStorage.getItem(REST_NOTIFICATIONS_STORAGE_KEY)).not.toBe('true')
  })

  it('does not ask again when permission was already granted, and turns off without asking', async () => {
    const request = stubNotification('granted')
    render(<RestAlertSettings />)
    const notifications = screen.getByRole('checkbox', { name: 'Rest timer notifications' })
    fireEvent.click(notifications)
    await waitFor(() => expect(notifications).toBeChecked())
    expect(request).not.toHaveBeenCalled()
    fireEvent.click(notifications)
    expect(notifications).not.toBeChecked()
    expect(localStorage.getItem(REST_NOTIFICATIONS_STORAGE_KEY)).toBe('false')
  })

  it('shows a saved on choice as off when permission is no longer granted', () => {
    stubNotification('denied')
    localStorage.setItem(REST_NOTIFICATIONS_STORAGE_KEY, 'true')
    render(<RestAlertSettings />)
    expect(screen.getByRole('checkbox', { name: 'Rest timer notifications' })).not.toBeChecked()
  })

  it('is disabled with an explanation when the browser has no Notification API', () => {
    vi.stubGlobal('Notification', undefined)
    render(<RestAlertSettings />)
    expect(screen.getByRole('checkbox', { name: 'Rest timer notifications' })).toBeDisabled()
    expect(screen.getByText(/notifications are not available in this browser/i)).toBeTruthy()
  })

  it('is disabled and asks for the Home Screen app on iPhone Safari', () => {
    vi.spyOn(restAlerts, 'notificationAvailability').mockReturnValue('needs-install')
    render(<RestAlertSettings />)
    expect(screen.getByRole('checkbox', { name: 'Rest timer notifications' })).toBeDisabled()
    expect(screen.getByText(/add .* to your home screen/i)).toBeTruthy()
  })

  it('explains the background limits', () => {
    stubNotification('default')
    render(<RestAlertSettings />)
    expect(screen.getByText(/only appear while the app is still running in the background/i)).toBeTruthy()
    expect(screen.getByText(/home screen/i)).toBeTruthy()
  })
})
