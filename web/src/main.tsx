import '@fontsource/golos-text/400.css'
import '@fontsource/golos-text/500.css'
import '@fontsource/golos-text/600.css'
import '@fontsource/golos-text/700.css'
import '@fontsource/unbounded/500.css'
import '@fontsource/unbounded/600.css'
import '@fontsource/unbounded/700.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

const hosted = import.meta.env.VITE_STATIC === '1'
const buildId = import.meta.env.VITE_BUILD_ID

async function syncBuild() {
  if (!hosted || !buildId) return
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return
    const data = (await res.json()) as { id?: string }
    if (!data.id || data.id === buildId) return
    const key = 'aktiv-tak-reload'
    if (sessionStorage.getItem(key) === data.id) return
    sessionStorage.setItem(key, data.id)
    location.reload()
  } catch {
    // The page keeps working if the version file is temporarily unavailable.
  }
}

if (hosted) {
  void syncBuild()
  window.setInterval(() => {
    void syncBuild()
  }, 20000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncBuild()
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
