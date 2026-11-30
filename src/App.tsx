import { useEffect, useState } from 'react'
import { ExerciseCatalog } from './ExerciseCatalog'
import { WorkoutHistory, formatHistoryDate, formatWorkoutDuration } from './WorkoutHistory'
import { WorkoutLogger } from './WorkoutLogger'
import { SettingsPanel } from './SettingsPanel'
import { HomeDashboard } from './HomeDashboard'
import { TemplateEditor } from './TemplateEditor'
import { displayWorkoutName } from './domain/workoutNames'
import { ActiveTimerBanner } from './ActiveTimerBanner'
import { StorageBlockedBanner } from './StorageBlockedBanner'
import { workoutRepository } from './storage/repository'
import type { HomeStats, ThemePreference, WorkoutSummary } from './domain/types'

const THEME_STORAGE_KEY = 'strong-at-home-theme'
const THEME_COLORS: Record<ThemePreference, string> = { dark: '#111712', light: '#f6f5f0' }
const RECENT_SESSION_LIMIT = 3

interface HomeData {
  stats: HomeStats
  recent: WorkoutSummary[]
}

const navItems = [
  { icon: '⌂', label: 'Home' },
  { icon: '◷', label: 'History' },
  { icon: '▦', label: 'Exercises' },
  { icon: '⚙', label: 'Settings' },
]

export function App() {
  const [activePage, setActivePage] = useState('Home')
  const [historyWorkoutId, setHistoryWorkoutId] = useState<string>()
  const [historyVisit, setHistoryVisit] = useState(0)
  const [editingTemplateId, setEditingTemplateId] = useState<string>()
  const [homeData, setHomeData] = useState<HomeData>()
  const [theme, setTheme] = useState<ThemePreference>(() => localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light')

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
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => { meta.content = THEME_COLORS[theme] })
  }, [theme])

  useEffect(() => {
    if (activePage !== 'Home') return
    let active = true
    void Promise.all([workoutRepository.getHomeStats(), workoutRepository.listCompletedWorkoutSummaries()])
      .then(([stats, summaries]) => { if (active) setHomeData({ stats, recent: summaries.slice(0, RECENT_SESSION_LIMIT) }) })
      .catch(() => undefined)
    return () => { active = false }
  }, [activePage])

  function navigate(page: string) {
    if (page === 'History') {
      setHistoryWorkoutId(undefined)
      setHistoryVisit((visit) => visit + 1)
    }
    setActivePage(page)
  }

  function openTemplateEditor(templateId?: string) {
    setEditingTemplateId(templateId)
    setActivePage('Template')
  }

  function openHistoryWorkout(workoutId: string) {
    setHistoryWorkoutId(workoutId)
    setHistoryVisit((visit) => visit + 1)
    setActivePage('History')
  }

  function changeTheme(nextTheme: ThemePreference) {
    setTheme(nextTheme)
    try { localStorage.setItem(THEME_STORAGE_KEY, nextTheme) } catch { /* the repository copy below is the durable one */ }
    void workoutRepository.saveTheme(nextTheme).catch(() => undefined)
  }

  function toggleTheme() {
    changeTheme(theme === 'dark' ? 'light' : 'dark')
  }

  async function handleDataChanged() {
    setHomeData(undefined) // Home refetches its stats when next opened.
    try {
      const preferences = await workoutRepository.getPreferences()
      if (preferences.theme) {
        setTheme(preferences.theme)
        try { localStorage.setItem(THEME_STORAGE_KEY, preferences.theme) } catch { /* best effort */ }
      }
    } catch {
      // Keep the current theme if preferences cannot be re-read.
    }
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
      <StorageBlockedBanner />

      {activePage === 'Exercises' ? <ExerciseCatalog /> : activePage === 'Settings' ? <SettingsPanel theme={theme} onThemeChange={changeTheme} onDataChanged={() => void handleDataChanged()} /> : activePage === 'History' ? <WorkoutHistory key={historyVisit} initialWorkoutId={historyWorkoutId} onStartWorkout={() => setActivePage('Home')} /> : activePage === 'Workout' ? <WorkoutLogger onExit={() => setActivePage('Home')} /> : activePage === 'Template' ? <TemplateEditor templateId={editingTemplateId} onSaved={() => setActivePage('Home')} onCancel={() => setActivePage('Home')} /> : <>
      <section className="welcome" id="home" aria-labelledby="welcome-title">
        <p className="eyebrow"><span className="status-dot" /> YOUR TRAINING, YOUR PACE</p>
        <h1 id="welcome-title" aria-label="A little stronger, every day.">A little stronger,<br /><span>every day.</span></h1>
        <p className="welcome-copy">Your personal space to show up, put in the work, and keep track of it all.</p>
      </section>

      <HomeDashboard onOpenWorkout={() => setActivePage('Workout')} onCreateTemplate={() => openTemplateEditor()} onEditTemplate={openTemplateEditor} />

      <section className="summary-card" aria-label="Workout summary">
        <div className="summary-heading">
          <div>
            <p className="eyebrow">YOUR JOURNEY</p>
            <h2>Building your rhythm</h2>
          </div>
          <span className="sparkle" aria-hidden="true">✳</span>
        </div>
        <div className="summary-stats">
          <div className="stat"><strong>{homeData?.stats.completedWorkouts ?? '—'}</strong><span>workouts</span></div>
          <div className="stat-divider" />
          <div className="stat"><strong>{homeData?.stats.thisWeek ?? '—'}</strong><span>this week</span></div>
          <div className="stat-divider" />
          <div className="stat"><strong>{homeData?.stats.dayStreak ?? '—'}</strong><span>day streak</span></div>
        </div>
        <p className="empty-note">{homeData?.stats.lastCompletedAt ? `Last workout: ${formatHistoryDate(homeData.stats.lastCompletedAt)}` : 'Your first session is waiting whenever you are.'}</p>
      </section>

      {homeData && homeData.recent.length > 0 && (
        <section className="recent-sessions" aria-labelledby="recent-sessions-title">
          <div className="recent-sessions-heading">
            <h2 id="recent-sessions-title">Recent sessions</h2>
            <button className="text-action" type="button" onClick={() => navigate('History')}>See all</button>
          </div>
          <ul className="recent-sessions-list">
            {homeData.recent.map(({ workout, durationSeconds, exerciseCount }) => (
              <li key={workout.id}>
                <button className="recent-session" type="button" onClick={() => openHistoryWorkout(workout.id)}>
                  <span>
                    <span className="recent-session-title">{displayWorkoutName(workout)}</span>
                    <span className="recent-session-meta">{[formatHistoryDate(workout.completedAt), formatWorkoutDuration(durationSeconds), `${exerciseCount} ${exerciseCount === 1 ? 'exercise' : 'exercises'}`].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span aria-hidden="true">›</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="privacy-note" aria-label="Privacy information">
        <span className="lock-icon" aria-hidden="true">♧</span>
        <p><strong>Just for you.</strong> Your workout data will stay on this device.</p>
        <button className="privacy-link" type="button" onClick={() => navigate('Settings')}>Back up in Settings <span aria-hidden="true">↗</span></button>
      </section>

      <footer className="footer-note">MADE FOR THE WORK YOU PUT IN <span>✳</span></footer>
      </>}

      <nav className="bottom-nav" aria-label="Main navigation">
        {navItems.map(({ icon, label }) => (
          <button key={label} type="button" className={`nav-item${activePage === label ? ' active' : ''}`} aria-current={activePage === label ? 'page' : undefined} onClick={() => navigate(label)}>
            <span className="nav-icon" aria-hidden="true">{icon}</span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <ActiveTimerBanner activePage={activePage} onOpenWorkout={() => setActivePage('Workout')} />
    </main>
  )
}
