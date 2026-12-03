import { expect, test } from '@playwright/test'

test('cadastra um curso e mantém a preferência visual após recarregar', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Navegação principal' })
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(4, 26, 18)')
  await expect(page.locator('.hero')).toHaveCSS('background-color', 'rgb(2, 32, 22)')
  await expect(page.getByRole('button', { name: 'Iniciar estudos' })).toHaveCSS('background-color', 'rgb(179, 244, 191)')
  await expect(nav.getByRole('link', { name: 'Início' })).toHaveCSS('color', 'rgb(179, 244, 191)')
  const mark = page.getByRole('link', { name: 'StudyFlow' }).locator('img')
  await expect(mark).toHaveJSProperty('naturalWidth', 256)
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', await mark.getAttribute('src') ?? '')
  const animation = () => page.locator('.app-ambience').evaluate((element) => getComputedStyle(element, '::after').animationName)
  expect(await animation()).toBe('ambient-drift')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(animation).toBe('none')
  await nav.getByRole('link', { name: 'Disciplinas' }).click()
  await expect(page.getByRole('button', { name: 'Adicionar disciplina' })).toHaveCSS('background-color', 'rgb(179, 244, 191)')
  await page.getByRole('button', { name: 'Cadastrar curso' }).click()
  await page.getByRole('textbox', { name: 'Nome', exact: true }).fill('Curso E2E')
  await page.getByRole('button', { name: 'Salvar' }).click()
  await expect.poll(async () => (await (await request.get('/api/courses')).json())
    .some((course: { name: string }) => course.name === 'Curso E2E')).toBe(true)
  await page.getByRole('button', { name: 'Usar tema claro' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Usar tema escuro' })).toBeVisible()
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(238, 246, 240)')
  await expect(page.getByRole('button', { name: 'Adicionar disciplina' })).toHaveCSS('background-color', 'rgb(179, 244, 191)')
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

test('cria disciplina, abre importação e pratica cartões separadamente', async ({ page, request }) => {
  const course = await request.post('/api/courses', { data: { name: 'Curso de prática' } })
  expect(course.status()).toBe(201)
  await page.goto('/disciplinas')
  await page.getByRole('button', { name: 'Adicionar disciplina' }).click()
  const editor = page.getByRole('dialog')
  await editor.getByRole('textbox', { name: 'Nome', exact: true }).fill('Estruturas e2e')
  await editor.getByRole('combobox', { name: 'Curso', exact: true }).selectOption({ label: 'Curso de prática' })
  await editor.getByRole('button', { name: 'Salvar e importar material' }).click()
  const importing = page.getByRole('dialog', { name: 'Importar material' })
  await expect(importing.getByRole('combobox', { name: 'Disciplina' })).toHaveValue(/^[1-9]\d*$/)
  const subject = Number(await importing.getByRole('combobox', { name: 'Disciplina' }).inputValue())
  await request.post('/api/cards', { data: { front: 'Pergunta de prática', back: 'Resposta de prática', subject_id: subject } })
  await page.goto('/flashcards?disciplina=' + subject)
  await page.getByRole('button', { name: 'Praticar cartões' }).click()
  const study = page.getByRole('dialog', { name: 'Estudar · Estruturas e2e' })
  await expect(study.getByRole('timer')).toHaveCount(0)
  await study.getByRole('button', { name: 'Mostrar resposta' }).click()
  await expect(study.getByText('Resposta de prática')).toBeVisible()
  await study.getByRole('button', { name: /^Bom/ }).click()
  await expect(study.getByText('Cartões concluídos')).toBeVisible()
})

test('autoriza geração durante importação de texto', async ({ page }) => {
  await page.route('**/api/ai/settings', (route) => route.fulfill({ json: {
    provider: 'openai', model: 'modelo-teste', openai_plan_authorized: true,
  } }))
  await page.route('**/api/materials/text', (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      name: 'Exemplo de IA', auto_provider: 'openai', card_count: 3,
    })
    return route.fulfill({ status: 201, json: { id: 1 } })
  })
  await page.goto('/biblioteca?acao=importar')
  const importing = page.getByRole('dialog', { name: 'Importar material' })
  await importing.getByRole('button', { name: 'Texto manual' }).click()
  await importing.getByRole('textbox', { name: 'Nome' }).fill('Exemplo de IA')
  await importing.getByRole('textbox', { name: 'Conteúdo' }).fill('Cada lista tem zero ou mais elementos.')
  await importing.getByRole('checkbox', { name: 'Gerar flashcards assim que o texto for extraído' }).check()
  await importing.getByRole('spinbutton', { name: 'Máximo de cartões por material' }).fill('3')
  await importing.getByRole('button', { name: 'Importar', exact: true }).click()
  await expect(page).toHaveURL(/\/tutor\?aba=rascunhos$/)
})

test('salva disciplinas em sequência mantendo curso e semestre selecionados', async ({ page, request }) => {
  const course = await (await request.post('/api/courses', { data: { name: 'Curso de cadastros' } })).json()
  const semester = await (await request.post('/api/semesters', {
    data: { name: 'Semestre de cadastros', course_id: course.id },
  })).json()
  await page.goto('/disciplinas')
  await page.getByRole('button', { name: 'Adicionar disciplina' }).click()
  const form = page.getByRole('dialog', { name: 'Novo registro de disciplina' })
  const name = form.getByRole('textbox', { name: 'Nome', exact: true })
  const courseField = form.getByRole('combobox', { name: 'Curso', exact: true })
  const semesterField = form.getByRole('combobox', { name: 'Semestre', exact: true })
  const description = form.getByRole('textbox', { name: 'Descrição' })
  await courseField.selectOption(String(course.id))
  await semesterField.selectOption(String(semester.id))
  await name.fill('Disciplina em série A')
  await description.fill('Descrição da primeira disciplina')
  await form.getByRole('button', { name: 'Salvar e limpar', exact: true }).click({ timeout: 3000 })
  await expect(form.getByRole('status')).toContainText('Disciplina em série A')
  await expect(page).toHaveURL(/\/disciplinas$/)
  await expect(name).toHaveValue('')
  await expect(name).toBeFocused()
  await expect(description).toHaveValue('')
  await expect(courseField).toHaveValue(String(course.id))
  await expect(semesterField).toHaveValue(String(semester.id))

  await name.fill('Disciplina em série B')
  await form.getByRole('button', { name: 'Salvar e limpar', exact: true }).click()
  await expect(form.getByRole('status')).toContainText('Disciplina em série B')
  const list = await (await request.get('/api/subjects')).json()
  const saved = list.filter((item: { course_id: number }) => item.course_id === course.id)
  expect(saved.map((item: { name: string }) => item.name)).toEqual(['Disciplina em série A', 'Disciplina em série B'])
  expect(saved.every((item: { semester_id: number }) => item.semester_id === semester.id)).toBe(true)
})

test('move o Pomodoro, contabiliza foco em outra aba e pratica cartões separadamente', async ({ page, request, context }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const course = await (await request.post('/api/courses', { data: { name: 'Curso do painel' } })).json()
  const subject = await (await request.post('/api/subjects', { data: { name: 'Sessão pelo painel', course_id: course.id } })).json()
  const card = await (await request.post('/api/cards', {
    data: { front: 'Frente do gesto', back: 'Verso do gesto', subject_id: subject.id },
  })).json()
  await page.goto('/')
  await page.getByRole('button', { name: 'Iniciar estudos' }).click()
  const setup = page.getByRole('dialog', { name: 'Preparar sessão de estudo' })
  await setup.getByRole('combobox', { name: 'Disciplina' }).selectOption(String(subject.id))
  await setup.getByRole('button', { name: 'Gerar flashcards' }).click()
  const generation = page.getByRole('dialog', { name: 'Gerar com IA · Flashcards' })
  await expect(generation.getByRole('combobox', { name: 'Disciplina' })).toHaveValue(String(subject.id))
  await generation.getByRole('button', { name: 'Fechar' }).click()
  await setup.getByRole('spinbutton', { name: 'Minutos de foco' }).fill('2')
  await setup.getByRole('button', { name: 'Iniciar foco', exact: true }).click()

  const dock = page.getByRole('complementary', { name: 'Cronômetro flutuante' })
  await expect(dock.getByRole('timer', { name: 'Tempo restante de foco' })).toBeVisible()
  const grip = dock.getByRole('button', { name: 'Mover cronômetro' })
  const before = await grip.boundingBox()
  if (!before) throw new Error('Cronômetro flutuante indisponível.')
  await page.mouse.move(before.x + 30, before.y + 10)
  await page.mouse.down()
  await page.mouse.move(before.x - 95, before.y - 80, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await grip.boundingBox())?.x ?? Infinity).toBeLessThan(before.x - 90)
  await dock.getByRole('button', { name: 'Pausar' }).click()
  await expect(dock.getByText('Foco pausado')).toBeVisible()
  await dock.getByRole('button', { name: 'Retomar' }).click()

  const elapsed = async () => (await (await request.get('/api/sessions')).json())
    .find((item: { subject_id: number }) => item.subject_id === subject.id)?.current_elapsed ?? 0
  const elapsedBefore = await elapsed()
  const other = await context.newPage()
  await other.goto('data:text/html,<title>Material externo</title>')
  await other.bringToFront()
  await expect.poll(elapsed).toBeGreaterThan(elapsedBefore)
  await other.close()
  await page.goto('/flashcards?disciplina=' + subject.id)
  await expect(dock).toBeVisible()
  await expect.poll(async () => (await grip.boundingBox())?.x ?? Infinity).toBeLessThan(before.x - 90)
  await dock.getByRole('button', { name: 'Minimizar cronômetro' }).click()
  await page.getByRole('button', { name: 'Praticar cartões' }).click()

  const deck = page.getByRole('dialog', { name: 'Estudar · Sessão pelo painel' })
  await deck.getByRole('button', { name: 'Mostrar resposta' }).click()
  await expect(deck.getByText('Verso do gesto')).toBeVisible()
  const bounds = await deck.locator('.study-card-stage').boundingBox()
  if (!bounds) throw new Error('O cartão não ficou visível.')
  const x = bounds.x + bounds.width / 2
  const y = bounds.y + bounds.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 110, y, { steps: 8 })
  await page.mouse.up()
  await expect(deck.getByText('Cartões concluídos')).toBeVisible()
  const reviews = await (await request.get('/api/cards/' + card.id + '/reviews')).json()
  expect(reviews[0].rating).toBe(1)
  await deck.getByRole('button', { name: 'Fechar', exact: true }).click()
  await page.getByRole('button', { name: 'Mostrar Pomodoro' }).click()
  await dock.getByRole('button', { name: 'Concluir foco' }).click()
  await expect(dock.getByRole('timer', { name: 'Tempo restante de intervalo' })).toBeVisible()
})

test('avisa uma vez ao fim do foco e do intervalo com o Pomodoro em segundo plano', async ({ page, request, context }) => {
  await page.addInitScript(() => {
    class TestNotification extends EventTarget {
      static permission = 'default'
      static async requestPermission() {
        return (this.permission = 'granted')
      }
      constructor(title: string, options?: NotificationOptions) {
        super()
        const item = document.createElement('li')
        item.textContent = [title, options?.body].join(' ')
        document.querySelector('#notificacoes-de-teste')?.append(item)
      }
    }
    Object.defineProperty(window, 'Notification', { value: TestNotification })
    const start = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (when) {
      start.call(this, when)
      const root = document.documentElement
      root.dataset.pomodoroToques = String(Number(root.dataset.pomodoroToques ?? 0) + 1)
    }
  })
  await page.clock.install()
  const session = await request.post('/api/sessions', { data: { target: 60 } })
  expect(session.status()).toBe(201)
  await page.goto('/produtividade')
  await page.evaluate(() => {
    const notifications = document.createElement('ul')
    notifications.id = 'notificacoes-de-teste'
    document.body.append(notifications)
  })
  await page.getByRole('button', { name: 'Ativar notificações do Pomodoro' }).click()
  await expect(page.getByRole('timer', { name: 'Tempo restante de foco' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Início' }).click()
  await page.getByRole('button', { name: 'Minimizar cronômetro' }).click()
  const idle = await context.newPage()
  await idle.goto('/produtividade')
  await expect(idle.getByRole('timer', { name: 'Tempo restante de foco' })).toBeVisible()
  const other = await context.newPage()
  await other.goto('data:text/html,<title>Material externo</title>')
  await other.bringToFront()
  await page.evaluate(() => {
    // O Chromium headless mantém as duas páginas visíveis para o JavaScript.
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const notifications = page.locator('#notificacoes-de-teste li')
  await expect(notifications).toHaveCount(0)
  // Uma aba sem áudio habilitado e sem permissão para notificar não pode consumir o aviso.
  await idle.evaluate(() => {
    const now = Date.now.bind(Date)
    Date.now = () => now() + 60_001
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(idle.getByRole('timer', { name: 'Tempo restante de foco' })).toHaveText('00:00')
  await idle.evaluate(() => navigator.locks.request('studyflow.pomodoro.focus.last-alarm', () => {}))
  await page.clock.fastForward(60_001)
  await expect(notifications.filter({ hasText: /foco.*pausa/i })).toHaveCount(1)
  await expect(page.locator('html')).toHaveAttribute('data-pomodoro-toques', '1')
  await idle.close()

  await page.bringToFront()
  await page.getByRole('button', { name: 'Mostrar Pomodoro' }).click()
  await page.getByRole('button', { name: 'Concluir foco' }).click()
  await expect(page.getByRole('timer', { name: 'Tempo restante de intervalo' })).toBeVisible()
  await page.getByRole('link', { name: 'Abrir painel de produtividade' }).click()
  await expect(page.getByRole('timer', { name: 'Tempo restante de intervalo' })).toBeVisible()
  await other.bringToFront()
  await page.clock.fastForward(300_001)
  await expect(notifications.filter({ hasText: /intervalo.*foco/i })).toHaveCount(1)
  await expect(notifications).toHaveCount(2)
  await expect(page.locator('html')).toHaveAttribute('data-pomodoro-toques', '2')
  await page.bringToFront()
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByRole('button', { name: 'Iniciar estudos' })).toBeVisible()
  await expect(notifications).toHaveCount(2)
})

test('solicita simulado por IA e monta a avaliação após revisar a geração', async ({ page, request }) => {
  const exam = await (await request.post('/api/exams', { data: {
    name: 'Avaliação de interface', questions: [{ prompt: 'Qual molécula foi citada?', expected: 'ATP', kind: 'múltipla escolha', options: ['ATP', 'DNA'] }],
  } })).json()
  const job = { id: 991, kind: 'ai_generate', status: 'done', created: new Date().toISOString(), exam_title: exam.name }
  await page.route('**/api/ai/settings', (route) => route.fulfill({ json: { provider: 'openai' } }))
  await page.route('**/api/ai/generate', async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ exam_title: exam.name, question_kind: 'múltipla escolha',
      exam_minutes: 15, consent: true, provider: 'openai' })
    await route.fulfill({ status: 201, json: job })
  })
  await page.route('**/api/jobs', (route) => route.fulfill({ json: [job] }))
  await page.route('**/api/ai/drafts?*', (route) => route.fulfill({ json: [{ id: 420, kind: 'questions',
    status: 'pending', created: job.created, content: { prompt: 'Qual molécula foi citada?', options: 'ATP\nDNA' } }] }))
  await page.route('**/api/ai/jobs/991/approve-exam', (route) => route.fulfill({ json: { exam_id: exam.id, approved: 1 } }))
  await page.goto('/simulados')
  await page.getByRole('button', { name: 'Gerar simulado com IA' }).click()
  const modal = page.getByRole('dialog', { name: 'Gerar simulado com IA' })
  await modal.getByRole('textbox', { name: 'Título do simulado' }).fill(exam.name)
  await modal.getByRole('spinbutton', { name: 'Limite de tempo em minutos' }).fill('15')
  await modal.getByRole('checkbox', { name: /Autorizo o envio/ }).check()
  await modal.getByRole('button', { name: 'Autorizar e gerar' }).click()
  await modal.getByRole('link', { name: 'Revisar questões geradas' }).click()
  await page.getByRole('button', { name: 'Aprovar 1 e montar simulado' }).click()
  const saved = page.getByRole('dialog', { name: exam.name })
  await expect(saved).toBeVisible()
  await saved.getByRole('button', { name: 'Iniciar simulado' }).click()
  await expect(page).toHaveURL(/\?tentativa=\d+$/)
  await expect(page.getByText('Qual molécula foi citada?')).toBeVisible()
})
