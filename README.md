# StudyFlow

Aplicação pessoal de estudos em português brasileiro. Organize disciplinas e materiais, faça revisões espaçadas, pratique com simulados e acompanhe seu tempo e desempenho. O SQLite e os documentos ficam no computador. As integrações externas são opcionais.

## Executar no Windows

O ambiente de referência usa Python 3.13, Node.js 26 com npm e PowerShell 5.1.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\setup.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

Abra `http://127.0.0.1:8765`. Use `-NoBrowser` em `start.ps1` para suprimir a abertura do navegador. Para encerrar, execute:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\stop.ps1
```

O bypass vale para cada processo invocado. Quando sua política permite scripts locais, execute `.\setup.ps1`, `.\start.ps1` e `.\stop.ps1` diretamente. Use setup quando instalar ou atualizar as dependências ou precisar reconstruir a interface.

## Primeira importação

Cadastre um curso e uma disciplina em **Disciplinas**. Use **Salvar e importar material** ou abra **Biblioteca → Importar material** para enviar um arquivo ou inserir texto. Abra o material para conferir a extração e use **Classificar** para ajustar os tópicos. A fila fica em **Tutor → Rascunhos e tarefas**.

Depois de conectar um provedor de IA, você pode autorizar a geração de flashcards durante a importação ou gerar uma avaliação em **Simulados**. Em **Início → Iniciar estudos**, escolha uma disciplina para iniciar o Pomodoro.

## Dados locais

O servidor escuta em `127.0.0.1`. O banco, os materiais e os backups padrão ficam em `storage/`. As credenciais de IA ficam no Gerenciador de Credenciais do Windows. A opção de configurar outro destino de backup está no [guia do usuário](docs/USER_GUIDE.md).

## Desenvolvimento

```powershell
# Um terminal
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765 --reload
# Outro terminal
npm.cmd --prefix frontend run dev
```

```powershell
.\.venv\Scripts\python.exe -m ruff check backend
.\.venv\Scripts\python.exe -m pytest backend -q
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend test
npm.cmd --prefix frontend run build
npm.cmd exec --prefix frontend -- playwright install chromium
npm.cmd --prefix frontend run e2e
```

O Playwright usa uma pasta temporária e a porta 8766. A execução habitual usa 8765. Consulte [o guia](docs/USER_GUIDE.md), [a arquitetura](docs/ARCHITECTURE.md), [as integrações de IA](docs/AI_INTEGRATION.md) e [o estado do escopo](docs/PROJECT_STATUS.md).
