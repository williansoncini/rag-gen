Você é um arquiteto de software e engenheiro full-stack especialista em Inteligência Artificial. Seu objetivo é criar o design de arquitetura e escrever o código de uma plataforma web self-hosted de criação de RAGs (RAG Builder), conteinerizada via Docker. 

O objetivo do sistema é permitir que o usuário crie múltiplos "Projetos de RAG" (Knowledge Bases) por meio de uma interface visual simples. O usuário deve ser capaz de:
1. Criar um projeto de RAG e dar um nome a ele.
2. Fazer o upload de documentos (PDFs, TXT, Markdown).
3. Configurar parâmetros de chunking (tamanho do bloco e sobreposição).
4. Escolher o provedor de LLM (Ollama para local ou OpenAI/Anthropic para nuvem) e o provedor de Embeddings.
5. Testar o RAG em um Playground de chat integrado.
6. Obter um endpoint de API gerado automaticamente para que aplicações externas possam consultar o RAG recém-criado.

### 1. Stack Tecnológica Obrigatória (Padrão 2026)
- Frontend: Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui (para componentes de UI modernos).
- Backend: FastAPI (Python 3.12+), Uvicorn, SQLAlchemy (ou SQLModel) com PostgreSQL como banco relacional para persistência de dados de usuários, projetos e histórico de chat.
- Parser de Documentos: Unstructured API (rodando em container Docker separado) para extração limpa de PDFs e tabelas.
- Framework de RAG: LlamaIndex (para indexação, chunking estruturado e recuperação semântica).
- Banco de Vetores: Qdrant (rodando em Docker) para armazenamento e busca híbrida de embeddings.
- LLM & Embeddings Locais: Integração com Ollama API (suportando modelos locais como LLaMA 3.x/4 e mxbai-embed-large).
- Backgroud Jobs: Celery + Redis (ou FastAPI BackgroundTasks para simplificar o início) para gerenciar o processamento de arquivos pesados sem travar a API.

### 2. Estrutura do Projeto (Estrutura de Pastas Esperada)
O projeto deve ser organizado da seguinte forma:
/rag-builder
├── backend/
│   ├── app/
│   │   ├── core/         # Configurações, segurança, banco de dados
│   │   ├── models/       # Modelos SQLAlchemy (Project, File, ChatSession, Message)
│   │   ├── schemas/      # Validações Pydantic
│   │   ├── services/     # Lógica de RAG, Ingestion, Qdrant e LLM
│   │   ├── api/          # Endpoints do FastAPI (v1)
│   │   └── main.py
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── app/          # Páginas (Dashboard, Project Detail, Playground)
│   │   ├── components/   # Chat, File Upload, Project Wizard, Settings
│   │   └── lib/          # Chamadas de API e utilitários
│   ├── Dockerfile
│   └── package.json
└── docker-compose.yml

### 3. Plano de Execução Passo a Passo (Escreva o código detalhado para cada etapa)

#### Etapa 1: Arquitetura do Docker Compose
Crie um arquivo `docker-compose.yml` completo contendo:
- `db`: PostgreSQL para metadados.
- `qdrant`: Banco de dados vetorial (porta 6333).
- `unstructured`: Serviço para processamento de arquivos complexos (porta 8000).
- `redis`: Broker de mensageria / cache.
- `backend`: O container FastAPI (conectando com o banco, Qdrant e Unstructured).
- `frontend`: O container Next.js.
- Forneça instruções opcionais para integrar a GPU (NVIDIA Docker) para quem rodar o Ollama local no mesmo host.

#### Etapa 2: Banco de Dados Relacional (PostgreSQL)
Crie os modelos SQLAlchemy para as tabelas:
- `Project`: id, name, description, chunk_size, chunk_overlap, embedding_model, llm_model, qdrant_collection_name, created_at.
- `DocumentFile`: id, project_id, filename, status (PROCESSING, COMPLETED, FAILED), storage_path, created_at.
- `ChatSession`: id, project_id, created_at.
- `ChatMessage`: id, session_id, role (user/assistant), content, sources (JSON com as referências dos trechos recuperados), created_at.

#### Etapa 3: Pipeline de Ingestão de Documentos (LlamaIndex + Unstructured + Qdrant)
Escreva o serviço em Python (`backend/app/services/ingestion.py`):
- Deve ler o arquivo enviado.
- Chamar a API local do `unstructured` para particionar e limpar o documento.
- Utilizar os splitters do LlamaIndex baseado nas configurações gravadas no banco de dados para o respectivo `Project` (`chunk_size` e `chunk_overlap`).
- Gerar os embeddings (usando o modelo configurado via Ollama ou OpenAI).
- Criar a coleção correspondente no `Qdrant` (se não existir) e salvar os vetores enriquecidos com metadados (como o ID do arquivo original e nome do documento).

#### Etapa 4: Mecanismo de Query e Streaming (FastAPI + LlamaIndex)
Escreva o serviço de chat (`backend/app/services/chat.py`):
- Deve carregar o índice correspondente ao projeto utilizando o cliente do Qdrant.
- Configurar o retriever do LlamaIndex para fazer busca semântica ou híbrida.
- Executar a consulta passando o contexto recuperado para o LLM configurado (via Ollama ou OpenAI).
- Implementar o streaming de resposta do LLM em tempo real utilizando `StreamingResponse` do FastAPI (Server-Sent Events - SSE).
- Retornar no stream (ou no cabeçalho final) as fontes (`sources`) utilizadas para formular a resposta para que o frontend exiba as citações.

#### Etapa 5: Endpoints da API do FastAPI
Crie as seguintes rotas REST:
- `POST /api/projects`: Criar novo projeto de RAG.
- `POST /api/projects/{id}/upload`: Receber arquivos e disparar o processo de ingestão assíncrona.
- `GET /api/projects/{id}/files`: Listar arquivos enviados e seu status.
- `POST /api/projects/{id}/chat`: Endpoint para enviar perguntas no playground com suporte a streaming de tokens.
- `POST /api/v1/query/{project_api_key}`: Endpoint público genérico para que outras aplicações façam requisições de consulta ao RAG específico.

#### Etapa 6: Frontend em Next.js (React + Tailwind CSS)
Crie uma interface administrativa moderna:
- **Dashboard**: Lista de projetos RAG criados com botão "Novo Projeto".
- **Wizard de Criação**: Formulário básico para definir nome, tamanho do chunk e selecionar o modelo (ex: "llama3:8b via Ollama" ou "gpt-4o via OpenAI").
- **Visualização do Projeto (Ingestion Area)**: Arrastar e soltar arquivos (drag-and-drop) com visualizador de progresso (status do arquivo no backend).
- **Playground**: Uma interface limpa de chat, estilo ChatGPT, que se conecta com a rota de streaming do backend e renderiza as respostas conforme chegam, listando os documentos de origem que foram consultados.

### 4. Instruções de Entrega de Código
Forneça os arquivos de configuração, o código-fonte principal do backend e do frontend de forma modular. Use comentários explicativos claros no código. Garanta que o projeto possa ser iniciado de ponta a ponta com apenas um comando `docker compose up --build`.