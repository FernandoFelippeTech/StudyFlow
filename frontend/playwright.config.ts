import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const root = fileURLToPath(new URL('..', import.meta.url))
const storage = process.env.STUDYFLOW_E2E_STORAGE ?? mkdtempSync(join(tmpdir(), 'studyflow-e2e-'))
const python = process.platform === 'win32' ? '.venv\\Scripts\\python.exe' : '.venv/bin/python'

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:8766' },
  webServer: {
    command: `"${join(root, python)}" -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8766 --no-access-log`,
    cwd: root,
    env: { STUDYFLOW_STORAGE: storage },
    url: 'http://127.0.0.1:8766/api/health',
    reuseExistingServer: false,
    timeout: 60000,
  },
})
