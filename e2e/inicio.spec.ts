import { expect, test } from '@playwright/test'

test('sem sessão, abre a tela de login', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/entrar$/)
  await expect(page.getByRole('heading', { name: 'Trama' })).toBeVisible()
})

test('manifesto do PWA está disponível', async ({ request }) => {
  const resp = await request.get('/manifest.webmanifest')
  expect(resp.ok()).toBe(true)
  expect((await resp.json()).lang).toBe('pt-BR')
})
