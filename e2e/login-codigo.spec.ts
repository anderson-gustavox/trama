import { expect, test, type Page } from '@playwright/test'
import { sessaoFalsa, usuario } from './sessaoFalsa'

// Plano B do login no PWA do iPhone: código de 6 dígitos por e-mail (Supabase OTP).
// Sem sessão injetada: a tela de login aparece; /auth/v1/otp e /auth/v1/verify são simulados.

interface Pedidos { otp: unknown[]; verify: unknown[] }

async function simularAuth(page: Page, codigoCerto = '123456'): Promise<Pedidos> {
  const pedidos: Pedidos = { otp: [], verify: [] }
  await page.route('https://exemplo.supabase.co/**', async (route) => {
    const req = route.request()
    const url = req.url()
    if (url.includes('/auth/v1/otp')) {
      pedidos.otp.push(req.postDataJSON())
      return route.fulfill({ json: {} })
    }
    if (url.includes('/auth/v1/verify')) {
      const corpo = req.postDataJSON() as { token: string }
      pedidos.verify.push(corpo)
      if (corpo.token !== codigoCerto) {
        return route.fulfill({ status: 403, json: { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' } })
      }
      return route.fulfill({ json: sessaoFalsa })
    }
    if (url.includes('/auth/v1/user')) return route.fulfill({ json: usuario })
    return route.fulfill({ json: [] })
  })
  return pedidos
}

test('entra com o código enviado por e-mail', async ({ page }) => {
  const pedidos = await simularAuth(page)
  await page.goto('/')
  await expect(page).toHaveURL(/\/entrar$/)
  await page.getByRole('button', { name: 'Entrar com código por e-mail' }).click()

  const email = page.getByLabel('Seu e-mail')
  await expect(email).toBeFocused()
  await email.fill('ana@exemplo')
  await page.getByRole('button', { name: 'Enviar código' }).click()
  await expect(page.getByRole('alert')).toHaveText('Digite um e-mail válido.')
  await email.fill('Ana@Exemplo.com')
  await page.getByRole('button', { name: 'Enviar código' }).click()

  await expect(page.getByText(/Enviamos um código para/)).toContainText('ana@exemplo.com')
  expect(pedidos.otp[0]).toMatchObject({ email: 'ana@exemplo.com', create_user: true })
  const reenviar = page.getByRole('button', { name: /Reenviar em \d+ s/ })
  await expect(reenviar).toBeDisabled()

  const codigo = page.getByLabel('Código de 6 dígitos')
  await expect(codigo).toHaveAttribute('inputmode', 'numeric')
  await expect(codigo).toHaveAttribute('autocomplete', 'one-time-code')
  await codigo.fill('000000') // errado: confirma sozinho ao completar 6 dígitos
  await expect(page.getByRole('alert')).toContainText('Código inválido ou expirado')

  await codigo.fill('123 456') // colado com espaço
  await expect(page).not.toHaveURL(/\/entrar$/)
  await expect(page.getByRole('navigation').first()).toBeVisible()
  expect(pedidos.verify.at(-1)).toMatchObject({ email: 'ana@exemplo.com', token: '123456', type: 'email' })

  // alvos de toque ≥ 44 px foram checados na tela de login
})

test('alvos de toque da tela de login têm pelo menos 44 px', async ({ page }) => {
  await simularAuth(page)
  await page.goto('/entrar')
  await page.getByRole('button', { name: 'Entrar com código por e-mail' }).click()
  for (const alvo of [page.getByRole('button', { name: 'Entrar com Google' }), page.getByLabel('Seu e-mail'), page.getByRole('button', { name: 'Enviar código' })]) {
    const caixa = (await alvo.boundingBox())!
    expect(caixa.height).toBeGreaterThanOrEqual(44)
  }
})

test('sem internet mostra mensagem clara', async ({ page, context }) => {
  await simularAuth(page)
  await page.goto('/entrar')
  await page.getByRole('button', { name: 'Entrar com código por e-mail' }).click()
  await page.getByLabel('Seu e-mail').fill('ana@exemplo.com')
  await page.unroute('https://exemplo.supabase.co/**')
  await page.route('https://exemplo.supabase.co/**', (r) => r.abort('internetdisconnected'))
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Enviar código' }).click()
  await expect(page.getByRole('alert')).toContainText('Sem internet')
  await context.setOffline(false)
})

test('no app instalado do iPhone o código vem primeiro, com o Google como alternativa', async ({ page }) => {
  await simularAuth(page)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15' })
    Object.defineProperty(navigator, 'standalone', { get: () => true })
  })
  await page.goto('/entrar')
  await expect(page.getByLabel('Seu e-mail')).toBeVisible() // já aberto, sem clicar
  await expect(page.getByRole('button', { name: 'Entrar com código por e-mail' })).toHaveCount(0)
  await expect(page.getByText('No iPhone, o Google pode abrir o Safari')).toBeVisible()
  const ordem = await page.evaluate(() => {
    const email = document.querySelector('input[type="email"]')!
    const google = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Entrar com Google'))!
    return email.compareDocumentPosition(google) & Node.DOCUMENT_POSITION_FOLLOWING ? 'codigo-primeiro' : 'google-primeiro'
  })
  expect(ordem).toBe('codigo-primeiro')
})
