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

## Setup para contribuicao

### Backend

```bash
python3 -m venv backend/.venv
. backend/.venv/bin/activate
pip install -r backend/requirements-dev.txt
```

### Frontend

```bash
cd frontend
npm ci
```

## Diretrizes de codigo

1. Preserve o direcionamento OpenAI-first do produto. Ollama continua opcional e explicito.
2. Prefira correcoes na causa raiz em vez de contornos apenas na UI.
3. Mantenha APIs e payloads compativeis quando a mudanca afetar integracoes externas.
4. Quando alterar retrieval, documente claramente o impacto esperado em relevancia, recall e debug.
5. Nao inclua segredos, chaves de API reais ou dumps de dados privados em commits, issues ou PRs.

## Validacao minima

1. Rode validacoes focadas nos arquivos alterados sempre que possivel.
2. Para backend Python, rode `pytest backend/tests -q` quando a mudanca tocar logica coberta por testes e use pelo menos `python3 -m compileall backend/app` ou um alvo mais estreito quando a mudanca for localizada.
3. Para frontend, rode `npm run typecheck`, `npm run test:run`, `npm run lint` e, quando a mudanca afetar build ou App Router, `npm run build` em `frontend/`.
4. Use `docker compose config` antes de abrir PR quando houver qualquer alteracao em Compose, Dockerfiles ou variaveis de ambiente.
5. Se a mudanca afetar retrieval, teste pelo menos uma pergunta que antes falhava e verifique o painel de debug do playground.
6. O CI do GitHub nao sobe servicos externos na primeira versao. Se sua mudanca depender de Postgres, Qdrant, Unstructured, Redis ou Ollama, descreva claramente o smoke manual executado no PR.

## Documentacao

1. Atualize `README.md` quando a experiencia de uso, setup ou endpoints mudar.
2. Atualize exemplos de payload quando o contrato da API mudar.

## Escopo fora desta politica

- Branch protection, releases e secrets do GitHub precisam ser configurados no repositorio remoto pelo mantenedor.