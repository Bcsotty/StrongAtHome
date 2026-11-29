import { useEffect, useState } from 'react'
import { ExerciseCatalog } from './ExerciseCatalog'
import { WorkoutLogger } from './WorkoutLogger'
import { ActiveTimerBanner } from './ActiveTimerBanner'
import { workoutRepository } from './storage/repository'
import type { ThemePreference } from './domain/types'

const navItems = [
  { icon: '⌂', label: 'Home' },
  { icon: '◷', label: 'History' },
  { icon: '▦', label: 'Exercises' },
]

export function App() {
  const [activePage, setActivePage] = useState('Home')
  const [theme, setTheme] = useState<ThemePreference>(() => localStorage.getItem('strong-at-home-theme') === 'dark' ? 'dark' : 'light')

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    void workoutRepository.getPreferences()
      .then((preferences) => {
        if (preferences.theme) setTheme(preferences.theme)
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  function toggleTheme() {
    const nextTheme = theme === 'dark' ? 'light' : 'dark'
    setTheme(nextTheme)
    localStorage.setItem('strong-at-home-theme', nextTheme)
    void workoutRepository.saveTheme(nextTheme).catch(() => undefined)
  }

  return (
    <main className="app-shell" data-theme={theme}>
      <header className="topbar">
        <a className="brand" href="#home" aria-label="Strong at Home home">
          <span className="brand-mark" aria-hidden="true">S</span>
          <span>strong<span className="brand-light">athome</span></span>
        </a>
        <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} aria-pressed={theme === 'dark'}>
          <span aria-hidden="true">{theme === 'dark' ? '☼' : '☾'}</span>
        </button>
      </header>

      {activePage === 'Exercises' ? <ExerciseCatalog /> : activePage === 'Workout' ? <WorkoutLogger onExit={() => setActivePage('Home')} /> : <>
      <section className="welcome" id="home" aria-labelledby="welcome-title">
        <p className="eyebrow"><span className="status-dot" /> YOUR TRAINING, YOUR PACE</p>
        <h1 id="welcome-title" aria-label="A little stronger, every day.">A little stronger,<br /><span>every day.</span></h1>
        <p className="welcome-copy">Your personal space to show up, put in the work, and keep track of it all.</p>
        <button className="start-button" type="button" onClick={() => setActivePage('Workout')}>
          <span className="play-icon" aria-hidden="true">▶</span>
          Start or resume workout
          <span className="button-arrow" aria-hidden="true">↗</span>
        </button>
        <p className="coming-soon">Your session saves on this device as you go.</p>
      </section>

      <section className="summary-card" aria-label="Workout summary">
        <div className="summary-heading">
          <div>
            <p className="eyebrow">YOUR JOURNEY</p>
            <h2>Building your rhythm</h2>
          </div>
          <span className="sparkle" aria-hidden="true">✳</span>
        </div>
        <div className="summary-stats">
          <div className="stat"><strong>—</strong><span>workouts</span></div>
          <div className="stat-divider" />
          <div className="stat"><strong>—</strong><span>this week</span></div>
          <div className="stat-divider" />
          <div className="stat"><strong>—</strong><span>day streak</span></div>
        </div>
        <p className="empty-note">Your first session is waiting whenever you are.</p>
      </section>

      <section className="privacy-note" aria-label="Privacy information">
        <span className="lock-icon" aria-hidden="true">♧</span>
        <p><strong>Just for you.</strong> Your workout data will stay on this device.</p>
        <span className="privacy-arrow" aria-hidden="true">↗</span>
      </section>

      <footer className="footer-note">MADE FOR THE WORK YOU PUT IN <span>✳</span></footer>
      </>}

      <nav className="bottom-nav" aria-label="Main navigation">
        {navItems.map(({ icon, label }) => (
          <button key={label} type="button" className={`nav-item${activePage === label ? ' active' : ''}`} aria-current={activePage === label ? 'page' : undefined} disabled={label === 'History'} onClick={() => setActivePage(label)}>
            <span className="nav-icon" aria-hidden="true">{icon}</span>
            <span>{label}</span>
          </button>
        ))}
        <button type="button" className="nav-item" aria-label="Settings" disabled>
          <span className="nav-icon" aria-hidden="true">⚙</span>
          <span>Settings</span>
        </button>
      </nav>
      <ActiveTimerBanner onOpenWorkout={() => setActivePage('Workout')} />
    </main>
  )
}
