import React from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './style.css'
import { App } from './App'

// Service workers are unavailable in some contexts (jsdom tests, private modes); never let
// registration problems prevent the app from rendering.
if ('serviceWorker' in navigator) {
  try {
    registerSW({ immediate: true })
  } catch (error) {
    console.warn('Service worker registration failed', error)
  }
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
