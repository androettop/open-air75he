import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './i18n'
import { Provider } from './components/ui/provider'
import { Toaster } from './components/ui/toaster'
import { KeyboardProvider } from './state/KeyboardProvider'
import { LiveLayerProvider } from './state/LiveLayerProvider'
import { App } from './App'
import { UpdateWizard } from './components/firmware/UpdateWizard'

const root = document.getElementById('root')
if (!root) throw new Error('#root element not found')

createRoot(root).render(
  <StrictMode>
    <Provider defaultTheme="dark">
      <KeyboardProvider>
        <LiveLayerProvider>
          <App />
          <UpdateWizard />
          <Toaster />
        </LiveLayerProvider>
      </KeyboardProvider>
    </Provider>
  </StrictMode>,
)
