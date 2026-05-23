# RAG Builder Self-Hosted

Plataforma web self-hosted para criacao de multiplos projetos de RAG, com ingestao de documentos, configuracao de chunking, playground de chat com streaming e endpoint publico por projeto.

## Arquitetura

### Stack

- Frontend: Next.js App Router, TypeScript, Tailwind CSS e componentes no estilo shadcn/ui.
- Backend: FastAPI, SQLAlchemy, PostgreSQL e BackgroundTasks para ingestao assíncrona inicial.
- Parsing: Unstructured API em container dedicado para PDFs, TXT e Markdown.
- RAG: LlamaIndex para split estruturado, embeddings, retrieval e orquestracao.
- Vetores: Qdrant para armazenamento e consulta semantica/hibrida.
- LLMs e embeddings: OpenAI-first quando a chave estiver presente, Anthropic para chat e Ollama como perfil local opcional.
- Infra de suporte: Redis pronto para evolucao futura com Celery.

### Fluxo de ingestao

1. O frontend envia arquivos para `POST /api/projects/{id}/upload`.
2. O backend persiste o metadado no PostgreSQL e salva o binario em volume Docker.
3. Cada arquivo entra em um job assíncrono via `BackgroundTasks`.
4. O serviço de ingestao chama o Unstructured em `http://unstructured:8000/general/v0/general`.
5. O texto extraido vira uma lista de `Document`s do LlamaIndex, preservando metadados como nome do arquivo e pagina.
6. O `SentenceSplitter` aplica `chunk_size` e `chunk_overlap` definidos por projeto.
7. O backend gera embeddings com Ollama ou OpenAI, cria a collection no Qdrant se necessario e indexa os chunks.

### Fluxo de consulta

1. O playground chama `POST /api/projects/{id}/chat`.
2. O backend monta um `VectorStoreIndex` a partir da collection do Qdrant.
3. O retriever executa busca semantica ou, quando habilitada, busca hibrida, usando um pool maior de candidatos.
4. O backend deduplica chunks repetidos, reranqueia por relevancia lexical + semantica e descarta contexto fraco.
5. O backend envia apenas o contexto selecionado para o LLM configurado.
5. A resposta volta em streaming SSE com eventos de `token`, `sources` e `done`.
6. O frontend renderiza os tokens em tempo real e mostra as citacoes ao final.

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
2. Preencha `OPENAI_API_KEY` para usar os defaults cloud-first do wizard e do backend. Se voce nao preencher a chave, o sistema cai para os modelos locais configurados em `DEFAULT_LOCAL_*`.
3. Suba a stack principal com:

```bash
docker compose up --build
```

4. Se quiser usar Ollama dentro do Compose, ative o perfil opcional:

```bash
docker compose --profile local-llm up --build
```

5. O endpoint `GET /api/runtime` informa ao frontend quais provedores estao disponiveis e quais defaults o backend esta recomendando naquele ambiente.

### Enderecos

- Frontend: `http://localhost:3000`
- Backend FastAPI: `http://localhost:8001`
- Unstructured API: `http://localhost:8000`
- Qdrant: `http://localhost:6333`
- Ollama API: `http://localhost:11434` quando o perfil `local-llm` estiver ativo
- PostgreSQL: `localhost:5432`

## GPU opcional para Ollama

O `docker-compose.yml` mantem o servico `ollama` como opcional via profile e traz um bloco comentado de referencia para reserva de GPU NVIDIA.

### Passos resumidos

1. Instale Docker com suporte NVIDIA (`nvidia-container-toolkit`).
2. Adicione a reserva de dispositivo NVIDIA ao servico `ollama`.
3. Reinicie com `docker compose --profile local-llm up --build -d`.

## Ollama no host

Se preferir manter o Ollama fora do Compose, ajuste `OLLAMA_BASE_URL` para o endereco realmente acessivel a partir do container do backend. Em Linux/WSL, `127.0.0.1` do host nao e visivel dentro do container. Para modelos cloud, basta preencher as chaves de API e manter o perfil `local-llm` desligado.

## Defaults e qualidade

- O backend escolhe os defaults automaticamente: OpenAI quando `OPENAI_API_KEY` estiver preenchida, Anthropic apenas para chat quando configurada e Ollama como fallback local.
- O chunking padrao foi ajustado para `1200 / 200`.
- O retrieval agora usa pool maior de candidatos, dedupe de chunks repetidos, filtro de relevancia e resposta explicita quando faltar evidencia.
- Se voce trocar `embedding_model`, `chunk_size` ou `chunk_overlap`, salve as configuracoes do projeto e rode reindexacao para reaplicar nos arquivos ja ingeridos.

## Endpoints principais

- `GET /api/health`
- `GET /api/runtime`
- `GET /api/projects`
- `POST /api/projects`
- `GET /api/projects/{id}`
- `PATCH /api/projects/{id}`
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
- O modo `hybrid` no frontend depende de `QDRANT_ENABLE_HYBRID=true` e de configuracao correspondente no backend/Qdrant.
- Anthropic foi suportado para chat. Para embeddings, o template cobre Ollama e OpenAI, pois Anthropic nao oferece embeddings equivalentes no fluxo deste scaffold.
- O playground e o workspace permitem alterar `top_k`, atualizar modelos e disparar reindexacao sem sair da interface.
