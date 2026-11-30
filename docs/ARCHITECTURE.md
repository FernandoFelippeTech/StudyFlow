# Arquitetura

O FastAPI serve os arquivos compilados e a API na mesma origem em loopback. O Vite fornece um proxy local em desenvolvimento. React Router mantém navegação e links diretos, e TanStack Query invalida e atualiza dados vindos da API.

## Backend

- `db.py` configura SQLite, chaves estrangeiras, WAL e migração Alembic transacional.
- `models.py` define as entidades relacionais e suas referências. `academic.py` mantém hierarquia e notas versionadas.
- `documents.py` grava os originais com nome interno derivado do SHA-256, extrai seções, mantém localizadores e indexa texto no SQLite FTS5.
- `jobs.py` roda uma fila persistente. Extrações interrompidas voltam para a fila. Gerações interrompidas exigem nova solicitação para evitar repetição de chamadas externas.
- `ai.py` valida escopo, consentimento e conteúdo, conserva rascunhos e histórico do tutor. `providers.py` encapsula chamadas HTTP e autenticação.
- `learning.py`, `exams.py` e `errors.py` tratam estudos e histórico. `planning.py` mantém agenda e sessões controladas por relógio. `metrics.py` calcula indicadores a partir dos registros.
- `operations.py` faz backups via API SQLite, aplica retenção, valida a restauração e gera exportações dos dados por formato.

## Frontend

`frontend/src` contém a navegação, componentes reutilizáveis, estilos e módulos por área. O modo de uso habitual tem um processo Uvicorn. A manutenção em memória coordena API, processamento e backups durante o uso local. A API oferece OpenAPI em `/api/docs`.

As credenciais ficam no cofre do sistema operacional. Referências de aprendizado apontam para segmentos de documentos e a exclusão lógica mantém o histórico. Os scripts guardam dados operacionais em `storage/runtime`.