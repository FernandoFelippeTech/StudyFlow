# Estado do StudyFlow

A aplicação roda localmente com React, FastAPI e SQLite. A primeira instalação começa sem conteúdo cadastrado.

| Área | Entregue | Pendências |
| --- | --- | --- |
| Organização | Cursos, semestres opcionais, disciplinas, tópicos e subtópicos, etiquetas, posição, filtros, arquivamento e lixeira. | A personalização de ícones e o rearranjo visual por arraste ainda precisam de interface. |
| Biblioteca | Importação múltipla, arraste, texto manual, preservação de originais, SHA-256, classificação manual, prévia e texto pesquisável no FTS5. O leitor de PDF usa o navegador. | Identificação automática de idioma e títulos completos. A precisão de OCR depende do Tesseract e de suas línguas instaladas. |
| Processamento | Fila persistente, extração assíncrona, recuperação após reinício, repetição de extrações, geração sob demanda e geração de flashcards após importação autorizada. | Classificação sugerida por IA, outras regras automáticas, adiamento programado e interrupção de chamadas externas em execução. |
| IA | Gemini e autorização do plano via Sign in with ChatGPT. Consentimento por envio, chave e tokens no cofre, validação de saídas e de IDs de fonte, requisições serializadas e métricas oficiais quando devolvidas. O usuário confirmou um teste real do ChatGPT e a geração de rascunhos a partir de um TXT. | Teste autenticado real do Gemini. Limites de créditos e faturamento dependem da configuração da conta do usuário. |
| Flashcards e FSRS | CRUD, arquivo/lixeira, filtros, CSV, fonte e histórico FSRS. Cartões com giro, avaliação por gesto e saída animada. | APKG, mídia vinculada com gestão de arquivos e fluxo especializado por tipo de cartão. |
| Simulados | Criador manual e geração por IA de simulados com título, quantidade, dificuldade, fonte e duração. Múltipla escolha, verdadeiro/falso e discursiva com revisão de rascunhos e montagem em lote. Respostas persistentes, correção objetiva e ajuste manual. | Seleção adaptativa e avaliação discursiva por IA com rubrica. |
| Banco de erros | Erros calculados dos cartões e simulados, filtros, estado revisado e criação de cartão a partir de questão. | Recomendações de estudo com ranking específico de tópicos. |
| Tutor e resumos | Professor, Revisor, Examinador, Prático e Feynman, histórico no SQLite, escopo acadêmico, recuperação de trechos, citações, rascunhos e notas versionadas. | Curadoria e avaliação qualitativa em conta real. Mapas mentais são futuros. |
| Caderno | Editor com prévia Markdown, etiquetas, consulta, versões e vínculos com materiais/cartões. | Salvamento automático, editor de fórmulas e upload direto de mídia na nota. |
| Planejamento e produtividade | Agenda editável, disponibilidade semanal, planejamento determinístico e sessões com pausa, retomada e cancelamento. Pomodoro flutuante, arrastável e independente dos flashcards, com tempo calculado pelo servidor. Aviso sonoro e notificações opcionais do sistema ao terminar o foco ou o intervalo. | Adicionar visualização semanal e refinar alocação por horário, aproveitamento de sessões recentes e regras adaptativas de planejamento. |
| Painel e métricas | Indicadores de revisões, observações, acertos, retenção FSRS, tempo, metas, sequência, eventos e conteúdo pendente. | Cobertura curricular validada por objetivos e comparação avançada de períodos. |
| Backups e exportações | ZIP validado, backup automático diário enquanto o StudyFlow está aberto, retenção configurável, restauração confirmada, backup prévio e exportação JSON, CSV, CSV Anki e PDF. | A pasta externa substitui o destino local mediante configuração. A cópia adicional para dois destinos ainda precisa ser implementada. |
| Design, privacidade e operação | Interface responsiva em português, temas persistentes, navegação por teclado, estados vazios, loopback, controle de origem, limite de upload e scripts PowerShell. | Revisão de acessibilidade abrangente e auditoria específica antes de qualquer exposição pública. |

## Verificação

- Backend: 28 testes passaram, incluindo migração, identidade OAuth com JWT de teste, rejeição de credencial do cofre em formato inválido, geração vinculada ao material autorizado e correção de um simulado gerado com IA simulada. O Ruff passou. O TestClient emite um aviso de depreciação da integração com httpx.
- Frontend: TypeScript e Vite compilaram, ESLint passou e dois testes de formatação passaram. O Vite emite aviso sobre o tamanho do pacote principal. Nove testes no Chromium verificaram cadastro, tema, importação móvel, revisão, banco de erros, consentimento, movimento reduzido, Pomodoro e montagem de simulado. O teste do alarme usa relógio, visibilidade e notificações do sistema simulados para verificar um toque por fase, sem perda do aviso quando outra aba do StudyFlow não pode emiti-lo.
- Os scripts PowerShell de instalação, início e encerramento foram exercitados no Windows. O OCR de PDF foi testado com reconhecimento simulado.
- A conexão real com ChatGPT e a geração manual de flashcards a partir de TXT foram confirmadas. A suíte automatizada usa respostas simuladas.

Os comandos de verificação ficam no [README](../README.md). As prioridades pendentes estão no [roadmap](ROADMAP.md).
