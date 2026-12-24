import type { Page } from '@playwright/test'

function base64url(obj: object) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url')
}

const agora = Math.floor(Date.now() / 1000)
export const usuario = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'leitora@exemplo.com',
  app_metadata: { provider: 'google', providers: ['google'] },
  user_metadata: { full_name: 'Ana Teste' },
  created_at: new Date().toISOString(),
}
export const sessaoFalsa = {
  access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: usuario.id, exp: agora + 3600, role: 'authenticated' })}.assinatura`,
  refresh_token: 'refresh-falso',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: agora + 3600,
  user: usuario,
}

export async function entrarComSessaoFalsa(page: Page) {
  await page.route('https://exemplo.supabase.co/**', async (route) => {
    const url = route.request().url()
    if (url.includes('/auth/v1/logout')) return route.fulfill({ status: 204 })
    if (url.includes('/auth/v1/user')) return route.fulfill({ json: usuario })
    if (url.includes('/auth/v1/token')) return route.fulfill({ json: sessaoFalsa })
    // REST/Storage/Realtime: responde vazio
    return route.fulfill({ json: [] })
  })
  await page.addInitScript((sessao) => {
    if (!sessionStorage.getItem('e2e-sessao-injetada')) {
      localStorage.setItem('sb-exemplo-auth-token', JSON.stringify(sessao))
      sessionStorage.setItem('e2e-sessao-injetada', '1')
    }
  }, sessaoFalsa)
}

