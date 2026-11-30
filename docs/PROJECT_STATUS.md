# Estado do StudyFlow

A aplicação local usa React, FastAPI e SQLite. O primeiro acesso é vazio. O projeto está versionado no Git local e preparado para um remoto privado mediante autorização.

| Área | Entregue | Pendências |
| --- | --- | --- |
| Organização | Cursos, semestres opcionais, disciplinas, tópicos e subtópicos, etiquetas, posição, filtros, arquivamento e lixeira. | A personalização de ícones e o rearranjo visual por arraste ainda precisam de interface. |
| Biblioteca | Importação múltipla, arraste, texto manual, preservação de originais, SHA-256, classificação manual, prévia e texto pesquisável no FTS5. O leitor de PDF usa o navegador. | Identificação automática de idioma e títulos completos. A precisão de OCR depende do Tesseract e de suas línguas instaladas. |
| Processamento | Fila persistente, extração assíncrona, recuperação após reinício, repetição de extrações, geração sob demanda e rascunhos aprováveis. | Classificação sugerida por IA, regras automáticas após importação, adiamento programado e interrupção da chamada externa já em execução. |
| IA | Gemini e autorização do plano via Sign in with ChatGPT. Consentimento por envio, chave e tokens no cofre, validação de saídas e de IDs de fonte, requisições serializadas e métricas oficiais quando devolvidas. | Autorização e teste autenticado reais com cada provedor. Limites de créditos e faturamento dependem da configuração da conta do usuário. |
| Flashcards e FSRS | CRUD, arquivo/lixeira, filtros, CSV, conferência de fonte, avaliações, prática sem alterar agendamento e histórico FSRS. | APKG, mídia vinculada com gestão de arquivos e fluxo especializado por tipo de cartão. |
| Simulados | Criador manual, questões discursivas geradas por IA, respostas persistentes, correção determinística objetiva, gabarito, tentativas e ajuste manual. | Seleção adaptativa e avaliação discursiva por IA com rubrica. |
| Banco de erros | Erros calculados dos cartões e simulados, filtros, estado revisado e criação de cartão a partir de questão. | Recomendações de estudo com ranking específico de tópicos. |
| Tutor e resumos | Professor, Revisor, Examinador, Prático e Feynman, histórico no SQLite, escopo acadêmico, recuperação de trechos, citações, rascunhos e notas versionadas. | Curadoria e avaliação qualitativa em conta real. Mapas mentais são futuros. |
| Caderno | Editor com prévia Markdown, etiquetas, consulta, versões e vínculos com materiais/cartões. | Salvamento automático, editor de fórmulas e upload direto de mídia na nota. |
| Planejamento e produtividade | Agenda editável, disponibilidade semanal, planejamento determinístico e sessões com pausa, retomada e cancelamento. | Adicionar visualização semanal e refinar alocação por horário, aproveitamento de sessões recentes e regras adaptativas de planejamento. |
| Painel e métricas | Indicadores de revisões, observações, acertos, retenção FSRS, tempo, metas, sequência, eventos e conteúdo pendente. | Cobertura curricular validada por objetivos e comparação avançada de períodos. |
| Backups e exportações | ZIP validado, backup automático diário enquanto o StudyFlow está aberto, retenção configurável, restauração confirmada, backup prévio e exportação JSON, CSV, CSV Anki e PDF. | A pasta externa substitui o destino local mediante configuração. A cópia adicional para dois destinos ainda precisa ser implementada. |
| Design, privacidade e operação | Interface responsiva em português, temas persistentes, navegação por teclado, estados vazios, loopback, controle de origem, limite de upload e scripts PowerShell. | Revisão de acessibilidade abrangente e auditoria específica antes de qualquer exposição pública. |

## Verificação nesta sessão

- Backend: 21 testes da suíte passaram, incluindo oito testes de IA com mocks. O teste adicional de migração de uma conversa do esquema 0001 para 0002 passou separadamente. O Ruff passou. O TestClient emite um aviso de depreciação da integração com httpx.
- Frontend: TypeScript e Vite compilaram, ESLint passou e dois testes de formatação passaram. O Vite emite aviso sobre o tamanho do pacote principal. Três fluxos rodaram no Chromium com armazenamento temporário: criação de curso e persistência de tema, importação e consulta em tela móvel, revisão e persistência do banco de erros.
- PowerShell: setup.ps1 instalou as dependências e compilou a interface. start.ps1 serviu a aplicação em loopback, com lista de cursos vazia. stop.ps1 encerrou o processo do StudyFlow. O OCR de PDF foi exercitado com reconhecimento simulado. Tesseract não estava disponível no PATH.
- Nenhuma chamada com credenciais reais foi executada. O fluxo exige autorização de conta ChatGPT elegível ou chave de projeto Gemini sem faturamento.

## Como retomar

1. Reexecute os comandos de verificação do README antes de alterar subsistemas.
2. Valide a conexão real de um provedor com uma conta autorizada e uma solicitação sintética. Registre apenas o resultado e os limites observados.
3. Priorize a classificação assistida e um fluxo de cancelamento de geração ativa que coordene commits com a manutenção e a restauração.
4. Em seguida, complemente APKG e mídia, rubricas, autosalvamento e planejamento mais detalhado.