# Guia do usuário

## Organizar e importar

Em **Disciplinas**, cadastre um curso ou trilha, a disciplina e seus tópicos. Use semestre quando fizer sentido para o curso. Na **Biblioteca**, selecione ou solte arquivos em **Importar material**. Você também pode adicionar texto manualmente. Abra cada arquivo para ver o original e os trechos extraídos. O status **Parcial** indica texto ausente em uma parte do arquivo. Classifique o material em uma disciplina e selecione os tópicos relacionados.

PDF, DOCX, PPTX, Markdown, TXT, CSV, JSON, imagens e extensões de código selecionadas são aceitos. Para OCR, use Tesseract disponível no PATH, com `por` e `eng` instalados. Para OCR em PDF, instale também `.\.venv\Scripts\python.exe -m pip install -r backend/requirements-ocr.txt`. O OCR em PDFs se aplica às páginas sem texto selecionável. Nas configurações, consulte tarefas e repita extrações com falha após corrigir a causa.

## Estudar

Crie cartões manualmente, importe um CSV UTF-8 com colunas Frente e Verso ou autorize geração por IA a partir de trechos. Aprove os rascunhos que deseja usar. Na revisão agendada, revele o verso e avalie o cartão como **Errei**, **Difícil**, **Bom** ou **Fácil**. A prática sem reagendamento registra a tentativa com a programação FSRS preservada.

Em **Simulados**, cadastre questões e inicie uma tentativa. A correção objetiva aceita diferenças de maiúsculas e espaços. Questões interpretativas podem ser conferidas com a resposta modelo e ajustadas manualmente. No **Banco de erros**, marque o que foi revisto ou crie um cartão a partir de uma questão.

## Planejar e acompanhar

Em **Planejamento**, registre provas e compromissos. Configure a disponibilidade semanal e gere sessões de estudo. Ao editar uma sessão automática, ela passa a ser tratada como compromisso manual. Use **Produtividade** para iniciar, pausar, retomar e finalizar o cronômetro. O tempo é calculado pelo servidor e limitado à duração prevista. Sessões canceladas aparecem como abandonadas.

Em **Desempenho**, confira acertos observados, retenção estimada e a quantidade de avaliações que fundamenta as métricas. A retenção estimada representa a previsão do FSRS com base nos cartões já agendados.

## Caderno e tutor

Use o Markdown para listas, tabelas e código. Para inserir uma imagem já importada, use o endereço do original indicado na Biblioteca. O tutor oferece estilos Professor, Revisor, Examinador, Prático e Feynman e pode recuperar trechos do recorte selecionado.

## Dados e IA

Em **Configurações**, gerencie as preferências de estudo, conexão de IA, exportações e backups. O arquivo ZIP contém dados do usuário e deve ficar em um local de confiança. Para restaurar, selecione um backup listado e confirme a substituição. Um backup adicional é gravado antes da restauração.

Por padrão, os backups ficam em `storage/backups`. Use `STUDYFLOW_BACKUP_DIR` no `.env` para escolher outra pasta. A retenção padrão é 10 backups manuais, 7 automáticos e 5 anteriores a restaurações. Altere esses limites com as variáveis do `.env.example`. O CSV para Anki preserva frente e verso como texto. O arquivo APKG e a exportação com mídia ficam pendentes.

O cadastro e o uso da IA estão detalhados em [Integrações de IA](AI_INTEGRATION.md).