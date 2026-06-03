# RAG Gen — Self-Hosted

Plataforma web self-hosted para criacao de multiplos projetos de RAG, com ingestao de documentos, configuracao de chunking, playground de chat com streaming e endpoint publico por projeto.

## Arquitetura

### Stack

- Frontend: Next.js App Router, TypeScript, Tailwind CSS e componentes no estilo shadcn/ui.
- Backend: FastAPI, SQLAlchemy, PostgreSQL e BackgroundTasks para ingestao assíncrona inicial.
- Parsing: Unstructured API em container dedicado para PDFs, TXT e Markdown.
- RAG: LlamaIndex para split estruturado, embeddings, retrieval e orquestracao.
- Vetores: Qdrant para armazenamento e consulta semantica/hibrida.
- LLMs e embeddings: OpenAI-first com configuracao global e override por projeto; Anthropic permanece opcional para chat e Ollama continua como perfil local secundario.
- Infra de suporte: Redis pronto para evolucao futura com Celery.

### Fluxo de ingestao

1. O frontend envia arquivos para `POST /api/projects/{id}/upload`.
2. O backend persiste o metadado no PostgreSQL e salva o binario em volume Docker.
3. Cada arquivo entra em um job assíncrono via `BackgroundTasks`.
4. O serviço de ingestao chama o Unstructured em `http://unstructured:8000/general/v0/general`.
5. O texto extraido vira uma lista de `Document`s do LlamaIndex, preservando metadados como nome do arquivo e pagina.
6. O `SentenceSplitter` aplica `chunk_size` e `chunk_overlap` definidos por projeto.
7. O backend resolve a credencial efetiva do projeto, gera embeddings com OpenAI ou Ollama, cria a collection no Qdrant se necessario e indexa os chunks.

### Fluxo de consulta

1. O playground chama `POST /api/projects/{id}/chat`.
2. O backend monta um `VectorStoreIndex` a partir da collection do Qdrant.
3. O retriever executa busca semantica ou, quando habilitada, busca hibrida, usando um pool maior de candidatos.
4. O backend deduplica chunks repetidos, reranqueia por relevancia lexical + semantica e descarta contexto fraco.
5. O backend envia apenas o contexto selecionado para o LLM configurado para aquele projeto, usando override por projeto quando existir e a configuracao global como padrao.
6. A resposta volta em streaming SSE com eventos de `meta`, `debug`, `token`, `sources` e `done`.
7. O frontend renderiza os tokens em tempo real, mostra as citacoes ao final e disponibiliza um painel de diagnostico do retrieval por resposta.

## Estrutura

```text
.
├── backend/
│   ├── app/
│   │   ├── api/
│   │   ├── core/
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── services/
│   │   └── main.py
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── app/
│   │   ├── components/
│   │   ├── lib/
│   │   └── types/
│   ├── Dockerfile
│   └── package.json
├── docker-compose.yml
└── .env.example
```

## Subida local

1. Copie `.env.example` para `.env` se quiser sobrescrever variaveis.
2. Defina `SETTINGS_ENCRYPTION_KEY` se quiser salvar chaves pela interface. Sem isso, a plataforma ainda funciona com `OPENAI_API_KEY` via variavel de ambiente como fallback.
3. Suba a stack principal com:

```bash
docker compose up --build
```

4. Abra o dashboard e configure a OpenAI em `Configuracoes da plataforma`. Essa passa a ser a rota principal para o pipeline automatizado de RAG.

5. Se preferir bootstrap via ambiente, preencha `OPENAI_API_KEY`. A interface mostrara essa origem como `Variavel de ambiente` ate voce salvar uma chave propria.

6. Se quiser usar Ollama dentro do Compose sem baixar modelos automaticamente, ative apenas o runtime local:

```bash
docker compose --profile local-llm up --build
```

7. Baixe modelos locais apenas quando realmente precisar:

```bash
docker compose --profile local-llm --profile local-llm-pull up --build
```

8. O endpoint `GET /api/runtime` informa ao frontend quais provedores estao disponiveis, quais modelos estao habilitados e quais defaults o backend esta recomendando naquele ambiente.

## Validacao local

### Backend

```bash
python3 -m venv backend/.venv
. backend/.venv/bin/activate
pip install -r backend/requirements-dev.txt
pytest backend/tests -q
python3 -m compileall backend/app
```

### Frontend

```bash
cd frontend
npm ci
npm run typecheck
npm run test:run
npm run lint
npm run build
```

### Compose

```bash
docker compose config
```

O CI principal replica exatamente esse recorte: backend, frontend e validacao de Compose. Ele nao sobe Postgres, Qdrant, Redis, Unstructured ou Ollama no GitHub Actions; a cobertura inicial foca em logica pura, testes leves de API e build do frontend. Para validar a stack completa, rode `docker compose up --build` localmente.

### Enderecos

- Frontend: `http://localhost:3000`
- Backend FastAPI: `http://localhost:8001`
- Unstructured API: `http://localhost:8000`
- Qdrant: `http://localhost:6333`
- Ollama API: `http://localhost:11434` quando o perfil `local-llm` estiver ativo
- PostgreSQL: `localhost:5432`

## GPU opcional para Ollama

O `docker-compose.yml` mantem o servico `ollama` como opcional via profile e separa a subida do runtime local do download dos modelos. Ha tambem um bloco comentado de referencia para reserva de GPU NVIDIA.

### Passos resumidos

1. Instale Docker com suporte NVIDIA (`nvidia-container-toolkit`).
2. Adicione a reserva de dispositivo NVIDIA ao servico `ollama`.
3. Reinicie com `docker compose --profile local-llm up --build -d`.
4. Se quiser prebaixar modelos, rode `docker compose --profile local-llm --profile local-llm-pull up --build -d`.

## Ollama no host

Se preferir manter o Ollama fora do Compose, ajuste `OLLAMA_BASE_URL` para o endereco realmente acessivel a partir do container do backend. Em Linux/WSL, `127.0.0.1` do host nao e visivel dentro do container. Para o fluxo cloud-first, basta configurar a OpenAI pela interface ou preencher `OPENAI_API_KEY` e manter o perfil `local-llm` desligado.

## Defaults e qualidade

- O backend agora resolve provedores nesta ordem: chave OpenAI do projeto, chave OpenAI global salva, `OPENAI_API_KEY` do ambiente e, so entao, modelos locais quando o runtime Ollama estiver realmente disponivel.
- O dashboard inclui `Configuracoes da plataforma` para chave OpenAI global e modelos OpenAI padrao.
- Cada projeto inclui um override opcional de chave OpenAI em `Configuracoes do indice`.
- O chunking padrao foi ajustado para `1200 / 200`.
- O retrieval agora usa pool maior de candidatos, dedupe de chunks repetidos, filtro de relevancia e resposta explicita quando faltar evidencia.
- O playground inclui um painel de diagnostico com query terms, scores semanticos/lexicais, candidatos descartados, motivo de fallback e JSON copiavel para depuracao.
- Se voce trocar `embedding_model`, `chunk_size` ou `chunk_overlap`, salve as configuracoes do projeto e rode reindexacao para reaplicar nos arquivos ja ingeridos.

## Open source readiness

- Use `.env.example` como base e nunca publique `.env` real com segredos.
- O projeto usa licenca MIT em `LICENSE`.
- O repositorio inclui CI em `.github/workflows/ci.yml`, templates de issue/PR e `dependabot.yml` para manutencao automatica basica.
- O projeto inclui guias iniciais em `CONTRIBUTING.md` e `SECURITY.md` para facilitar contribuicoes externas e reporte responsavel de vulnerabilidades.
- Se for expor a API publicamente, revise rate limiting, rotacao de chaves de projeto e politicas de observabilidade antes do deploy.

## Releases

- O fluxo inicial de release e manual por tag Git.
- Antes de publicar uma release, garanta um run verde do CI e faca pelo menos um smoke manual com `docker compose up --build`.
- Quando o repositorio estiver no GitHub, habilite branch protection no `main` exigindo os checks do workflow de CI.

## Endpoints principais

- `GET /api/health`
- `GET /api/runtime`
- `GET /api/settings`
- `PATCH /api/settings`
- `GET /api/projects`
- `POST /api/projects`
- `GET /api/projects/{id}`
- `PATCH /api/projects/{id}`
- `GET /api/projects/{id}/provider-settings`
- `PATCH /api/projects/{id}/provider-settings`
- `POST /api/projects/{id}/upload`
- `GET /api/projects/{id}/files`
- `POST /api/projects/{id}/reindex`
- `POST /api/projects/{id}/chat`
- `POST /api/v1/query/{project_api_key}`

## Exemplo de consulta publica

```bash
curl -X POST http://localhost:8001/api/v1/query/SEU_PROJECT_API_KEY \
	-H "Content-Type: application/json" \
	-d '{
		"message": "Quais politicas de reembolso aparecem nos documentos?",
		"stream": false,
		"retrieval_mode": "semantic",
		"top_k": 8
	}'
```

## Observacoes de implementacao

- O projeto usa `BackgroundTasks` para simplificar a primeira versao. O Redis ja esta pronto para migracao futura para Celery.
- A configuracao persistida da OpenAI usa `SETTINGS_ENCRYPTION_KEY` para criptografar credenciais salvas no banco.
- O modo `hybrid` no frontend depende de `QDRANT_ENABLE_HYBRID=true` e de configuracao correspondente no backend/Qdrant.
- Anthropic foi suportado para chat. Para embeddings, o template cobre Ollama e OpenAI, pois Anthropic nao oferece embeddings equivalentes no fluxo deste scaffold.
- O playground e o workspace permitem alterar `top_k`, atualizar modelos, trocar a credencial OpenAI por projeto, inspecionar o debug do retrieval e disparar reindexacao sem sair da interface.

## Colaboracao e seguranca

- Guia de contribuicao: `CONTRIBUTING.md`
- Reporte responsavel de vulnerabilidades: `SECURITY.md`
- Templates de issue e PR: `.github/`
