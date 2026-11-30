# Integrações de IA

## Antes de enviar dados

O StudyFlow funciona localmente sem IA configurada. Um teste de conexão envia apenas um pedido sintético. Cada geração ou pergunta ao tutor exige confirmação de envio. A geração seleciona até 12 trechos do recorte indicado. O tutor em modo Materiais usa até 8 trechos e as 8 mensagens mais recentes. No modo Geral, o StudyFlow envia a pergunta e as mensagens recentes da conversa.

Os arquivos originais ficam no computador. As chamadas contêm apenas o texto necessário à operação, com limites por trecho e mensagem. Os resultados de geração chegam em rascunhos editáveis. Ao aprovar, o aplicativo cria o cartão, o resumo ou a questão com referência ao trecho correspondente. Se nenhuma avaliação foi selecionada, a primeira questão aprovada cria uma avaliação para as demais daquele lote.

Em **Simulados → Gerar simulado com IA**, o título e o tempo escolhidos são aplicados ao simulado montado após a aprovação. Para múltipla escolha, o StudyFlow valida que as alternativas sejam distintas e incluam a resposta esperada antes de disponibilizar as questões para uso.

No Windows, as credenciais ficam no Gerenciador de Credenciais. Backups não carregam chaves nem tokens. O histórico de uso registra provedor, modelo, operação, resultado e contadores de tokens retornados.

## Gemini API

1. Abra o [Google AI Studio](https://aistudio.google.com/projects) e confira se o projeto está no nível gratuito, sem uma conta de faturamento vinculada.
2. Crie uma [chave da API](https://aistudio.google.com/api-keys) nesse projeto.
3. Cadastre a chave em **Configurações → IA** e confirme o nível gratuito. Depois, autorize **Testar conexão**.

As opções são Gemini 3.5 Flash-Lite e Gemini 3.8 Flash. São modelos de texto com cota gratuita publicada. A cota depende do projeto, do modelo e da região. A chave herda o faturamento do projeto, e a Gemini API não oferece um parâmetro para forçar a faixa gratuita nem para confirmar o faturamento usando somente essa chave. Se o projeto mudar de faixa, retire a confirmação em Configurações. O Google pode usar dados enviados na modalidade gratuita para melhorar seus produtos. [Preços e modelos](https://ai.google.dev/gemini-api/docs/pricing), [Faturamento](https://ai.google.dev/gemini-api/docs/billing), [Termos da Gemini API](https://ai.google.dev/gemini-api/terms)

## Entrar com ChatGPT

O fluxo oficial de uso do plano do ChatGPT admite aplicativos pessoais executados localmente. A OpenAI decide a elegibilidade do plano e do espaço de trabalho, inclusive em contas Plus. A categoria de projeto pessoal local permite manter o código em repositório privado para uso próprio. A distribuição remota ou comercial exige verificar o acesso aplicável. O uso deste aplicativo consome os limites compartilhados do plano. Se créditos estiverem habilitados para o aplicativo na conta ChatGPT, a OpenAI pode consumi-los. Para ficar apenas na franquia já incluída, desabilite a opção de usar créditos para o StudyFlow em [ChatGPT → Uso](https://chatgpt.com/settings/usage).

1. Em **Configurações → IA**, escolha **Continuar com ChatGPT** e confirme a conexão.
2. No navegador, entre na conta e conceda ao StudyFlow permissão para usar o plano.
3. Volte ao aplicativo, atualize a lista de modelos da conta, selecione o modelo e use **Testar conexão**.

O backend usa registro dinâmico e callback temporário em `127.0.0.1`, com PKCE, estado, nonce e validação do ID token. O acesso depende da concessão do escopo de uso do plano. A descoberta dos modelos usa o catálogo da conta. A inferência usa a Responses API oficial em streaming com `store: false`. O aplicativo mantém a conversa em SQLite e envia o histórico necessário a cada pedido. A integração não lê conversas da conta ChatGPT nem sessões de outros aplicativos. [Visão geral](https://developers.openai.com/siwc/token-sharing-open-source), [Quickstart](https://developers.openai.com/siwc/quickstart), [Registro e autenticação](https://developers.openai.com/siwc/token-sharing-open-source/sign-in), [Modelos e inferência](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference), [Limitações da prévia](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations), [Exemplo oficial](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt)

Se a aba de retorno indicar falha de identidade, feche-a e inicie uma nova conexão no StudyFlow. O código de autorização vale para uma única tentativa. Se a mensagem mencionar um horário futuro, sincronize a data e hora do Windows antes de tentar novamente.

Os testes automatizados usam respostas e credenciais simuladas e incluem tokens de identidade assinados com uma chave de teste. O teste autenticado de ponta a ponta depende de uma chave Gemini de projeto gratuito ou de uma conta ChatGPT elegível.
