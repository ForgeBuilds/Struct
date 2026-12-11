/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/Lumorix-studios/Struct) for more information on permissions to use this code.
 */
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './themes/seasonal/shared/effects.css'
import './themes/seasonal/christmas/theme.css'
import './themes/seasonal/halloween/theme.css'
import './themes/seasonal/fall/theme.css'
import './themes/seasonal/thanksgiving/theme.css'
import { ErrorProvider } from './errorContext'

// Two windows share this renderer: the chat app and, opened from it, the IDE
// window (?window=ide). The query flag only changes the layout, not the app.
const App = lazy(() => import('./App.tsx'))
const ideWindow = new URLSearchParams(window.location.search).get('window') === 'ide'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorProvider>
      <Suspense fallback={null}>
        <App ide={ideWindow} />
      </Suspense>
    </ErrorProvider>
  </StrictMode>,
)