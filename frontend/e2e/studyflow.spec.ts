import { expect, test } from '@playwright/test'

test('cadastra um curso e mantém a preferência visual após recarregar', async ({ page, request }) => {
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Navegação principal' })
  await nav.getByRole('link', { name: 'Disciplinas' }).click()
  await page.getByRole('button', { name: 'Cadastrar curso' }).click()
  await page.getByRole('textbox', { name: 'Nome', exact: true }).fill('Curso E2E')
  await page.getByRole('button', { name: 'Salvar' }).click()
  await expect.poll(async () => (await (await request.get('/api/courses')).json())
    .some((course: { name: string }) => course.name === 'Curso E2E')).toBe(true)
  await page.getByRole('button', { name: 'Usar tema claro' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Usar tema escuro' })).toBeVisible()
  await nav.getByRole('link', { name: 'Revisões' }).click()
  await expect(page).toHaveURL(/revisoes$/)
})

test('importa texto, mostra extração e navega em largura móvel', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/biblioteca')
  await expect(page.getByRole('heading', { name: 'Biblioteca', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Importar material' }).click()
  await page.locator('input[type=file]').setInputFiles({
    name: 'texto-e2e.txt', mimeType: 'text/plain', buffer: Buffer.from('Revisão contextual de teste.'),
  })
  const upload = page.waitForResponse((response) => response.url().endsWith('/api/materials') && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Importar', exact: true }).click()
  expect((await upload).status()).toBe(201)
  await expect(page.getByRole('heading', { name: 'texto-e2e.txt' })).toBeVisible()
  await page.getByRole('button', { name: 'Abrir', exact: true }).click()
  await expect(page.getByText('Linhas 1–1', { exact: true })).toBeVisible()
  await page.getByText('Linhas 1–1', { exact: true }).click()
  await expect(page.getByText('Revisão contextual de teste.', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
