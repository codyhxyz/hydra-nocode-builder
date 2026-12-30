import '@fontsource-variable/recursive/full.css'
import { createRoot } from 'react-dom/client'
import './ui/styles.css'
import { App } from './ui/App.tsx'
import { start } from './ui/engine.ts'
import { listen } from './ui/keys.ts'
import { setState } from './ui/store.ts'

// Nothing fails quietly: an error nobody handled is shown, not only logged.
window.addEventListener('error', (event) => setState({ problem: event.message }))
window.addEventListener('unhandledrejection', (event) => setState({ problem: event.reason instanceof Error ? event.reason.message : String(event.reason) }))

const root = document.querySelector('#app')
if (!root) throw new Error('the page has no #app')
start()
listen()
createRoot(root).render(<App />)
