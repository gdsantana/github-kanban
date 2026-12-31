import { createRoot } from 'react-dom/client'
import '@radix-ui/themes/tokens/base.css'
import '@radix-ui/themes/components.css'
import '@radix-ui/themes/utilities.css'
import './styles/theme.css'
import './styles/app.css'
import { restoreSession } from './store/session'
import { App } from './ui/App'

// With a remembered account this sets it right away, before the first render.
void restoreSession()
createRoot(document.getElementById('root')!).render(<App />)
