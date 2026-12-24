import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import './tema/tema.css'
import { aplicarPreferenciaDeEfeitos } from './tema/efeitos'
import { ProvedorSessao } from './auth/sessao'
import { App } from './app/App'

aplicarPreferenciaDeEfeitos()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* reducedMotion="user": respeita a preferência de movimento reduzido do sistema */}
    <MotionConfig reducedMotion="user">
      <ProvedorSessao>
        <App />
      </ProvedorSessao>
    </MotionConfig>
  </StrictMode>,
)
