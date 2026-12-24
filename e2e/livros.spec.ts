import { expect, test } from '@playwright/test'
import { entrarComSessaoFalsa } from './sessaoFalsa'

// Fase 1: cadastro manual, progresso e previsão (sem APIs externas).
test.beforeEach(async ({ page }) => {
  await entrarComSessaoFalsa(page)
  // APIs de livros e capas: sem rede nos testes
  await page.route(/googleapis|openlibrary|brasilapi|amazon|wsrv\.nl/, (r) => r.fulfill({ status: 404, body: '' }))
})

test('cadastra livro manual, registra progresso e vê a previsão', async ({ page }) => {
  await page.goto('/adicionar/livro')
  await page.getByRole('tab', { name: 'Manual' }).click()
  await page.getByLabel('Título *').fill('Livro de Teste')
  await page.getByLabel(/^Autores/).fill('Fulana, Beltrano')
  await page.getByLabel('Páginas').fill('300')
  await page.getByLabel('ISBN').fill('9788535914848')
  await expect(page.getByText('Esse ISBN não confere')).toBeVisible()
  await page.getByLabel('ISBN').fill('9788535914849')
  await page.getByRole('button', { name: 'Salvar livro' }).click()

  await expect(page).toHaveURL(/\/livro\//)
  await expect(page.getByRole('heading', { name: 'Livro de Teste' })).toBeVisible()

  await page.getByLabel('Parei na página').fill('60')
  await page.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(page.getByText('Página 60 registrada.')).toBeVisible()
  await expect(page.getByText('60 de 300')).toBeVisible()
  await expect(page.getByText('20%')).toBeVisible()
  // começou hoje: média = 60 págs/dia → 240 restantes → 4 dias
  await expect(page.getByText('240', { exact: true })).toBeVisible()

  // página menor que a atual é recusada
  await page.getByLabel('Parei na página').fill('10')
  await page.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('já registrou a página 60')

  // aparece na biblioteca e avisa duplicado
  await page.goto('/')
  await expect(page.getByRole('link', { name: /Livro de Teste/ })).toBeVisible()
  await page.goto('/adicionar/livro')
  await page.getByRole('tab', { name: 'Manual' }).click()
  await page.getByLabel('Título *').fill('Livro de Teste')
  await expect(page.getByText('Este livro já está na sua biblioteca.')).toBeVisible()
})

test('menu adicionar oferece livro, progresso e nota', async ({ page }) => {
  await page.goto('/')
  const botao = page.getByRole('button', { name: /Adicionar/ }).first()
  await botao.click()
  const menu = page.getByRole('dialog', { name: 'Adicionar' })
  await expect(menu.getByRole('button', { name: /Livro/ })).toBeVisible()
  await expect(menu.getByRole('button', { name: /Progresso/ })).toBeVisible()
  await expect(menu.getByRole('button', { name: /Nota/ })).toBeVisible()
  await menu.getByRole('button', { name: /Livro/ }).click()
  await expect(page).toHaveURL(/adicionar\/livro/)
})
