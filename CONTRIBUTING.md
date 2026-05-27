# Contributing

Obrigado por considerar contribuir com este projeto.

## Antes de abrir PR

1. Abra uma issue quando a mudanca for grande, arquitetural ou alterar contratos publicos.
2. Mantenha cada pull request focado em um problema ou fluxo especifico.
3. Evite misturar refactor, feature e mudancas de estilo sem necessidade.

## Ambiente local

1. Copie `.env.example` para `.env` e preencha apenas o necessario.
2. Suba a stack com `docker compose up --build`.
3. Use o playground e o painel de diagnostico para validar retrieval, scores e comportamento do chat.

## Diretrizes de codigo

1. Preserve o direcionamento OpenAI-first do produto. Ollama continua opcional e explicito.
2. Prefira correcoes na causa raiz em vez de contornos apenas na UI.
3. Mantenha APIs e payloads compativeis quando a mudanca afetar integracoes externas.
4. Quando alterar retrieval, documente claramente o impacto esperado em relevancia, recall e debug.
5. Nao inclua segredos, chaves de API reais ou dumps de dados privados em commits, issues ou PRs.

## Validacao minima

1. Rode validacoes focadas nos arquivos alterados sempre que possivel.
2. Para backend Python, use pelo menos `python3 -m compileall backend/app` ou um alvo mais estreito quando a mudanca for localizada.
3. Para frontend, rode lint e revise erros de tipagem quando o ambiente estiver preparado.
4. Se a mudanca afetar retrieval, teste pelo menos uma pergunta que antes falhava e verifique o painel de debug do playground.

## Documentacao

1. Atualize `README.md` quando a experiencia de uso, setup ou endpoints mudar.
2. Atualize exemplos de payload quando o contrato da API mudar.

## Escopo fora desta politica

- Este arquivo nao define o licenciamento do projeto.
- A escolha da `LICENSE` fica a cargo do mantenedor.