export type RetrievalMode = "semantic" | "hybrid";

export type ModelProvider = "openai" | "anthropic" | "ollama";

export type CredentialSource = "project" | "global" | "environment" | "none";

export type RuntimeModelOption = {
  label: string;
  value: string;
  provider: ModelProvider;
  enabled: boolean;
};

export type RuntimeModelCatalog = {
  llm: RuntimeModelOption[];
  embedding: RuntimeModelOption[];
};

export type RuntimeConfig = {
  default_llm_model: string;
  default_embedding_model: string;
  openai_ready: boolean;
  onboarding_required: boolean;
  onboarding_message: string | null;
  preferred_llm_provider: ModelProvider;
  preferred_embedding_provider: "openai" | "ollama";
  default_chunk_size: number;
  default_chunk_overlap: number;
  qdrant_hybrid_enabled: boolean;
  provider_availability: {
    ollama: boolean;
    openai: boolean;
    anthropic: boolean;
  };
  model_catalog: RuntimeModelCatalog;
};

export type PlatformSettings = {
  openai_api_key_configured: boolean;
  openai_api_key_source: "global" | "environment" | "none";
  secrets_storage_enabled: boolean;
  default_openai_llm_model: string;
  default_openai_embedding_model: string;
};

export type PlatformSettingsUpdatePayload = {
  openai_api_key?: string | null;
  clear_openai_api_key?: boolean;
  default_openai_llm_model?: string;
  default_openai_embedding_model?: string;
};

export type ProjectProviderSettings = {
  project_id: string;
  openai_api_key_override_configured: boolean;
  effective_openai_api_key_configured: boolean;
  effective_openai_api_key_source: CredentialSource;
};

export type ProjectProviderSettingsUpdatePayload = {
  openai_api_key?: string | null;
  clear_openai_api_key?: boolean;
};

export type Project = {
  id: string;
  name: string;
  description: string | null;
  chunk_size: number;
  chunk_overlap: number;
  embedding_model: string;
  llm_model: string;
  qdrant_collection_name: string;
  public_api_key: string;
  created_at: string;
};

export type ProjectCreatePayload = {
  name: string;
  description?: string;
  chunk_size: number;
  chunk_overlap: number;
  embedding_model: string;
  llm_model: string;
};

export type ProjectUpdatePayload = Partial<Pick<Project, "description" | "chunk_size" | "chunk_overlap" | "embedding_model" | "llm_model">>;

export type DocumentStatus = "PROCESSING" | "COMPLETED" | "FAILED";

export type DocumentFile = {
  id: string;
  project_id: string;
  filename: string;
  status: DocumentStatus;
  storage_path: string;
  created_at: string;
};

export type SourceCitation = {
  score: number;
  semantic_score?: number;
  lexical_score?: number;
  information_score?: number;
  low_information?: boolean;
  filename: string | null;
  page_number: number | null;
  document_file_id: string | null;
  excerpt: string;
};

export type RetrievalCandidate = SourceCitation & {
  selected: boolean;
  rejection_reason?: string | null;
  content_length: number;
};

export type ChatDebug = {
  question: string;
  query_terms: string[];
  profile_query: boolean;
  retrieval_mode: RetrievalMode;
  query_mode: "default" | "hybrid";
  candidate_pool_size: number;
  raw_candidate_count: number;
  ranked_candidate_count: number;
  selected_count: number;
  context_char_count: number;
  no_evidence_reason?: string | null;
  answer_guard_triggered: boolean;
  context_preview: string;
  final_answer_excerpt?: string | null;
  top_candidates: RetrievalCandidate[];
};

export type ReindexResponse = {
  status: string;
  queued_files: number;
};

export type ChatStreamPayload = {
  message: string;
  session_id?: string | null;
  retrieval_mode: RetrievalMode;
  top_k: number;
  include_debug?: boolean;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: SourceCitation[];
  debug?: ChatDebug;
};

export type RunKind = "INGESTION" | "QUERY" | "REINDEX" | "EVAL";
export type RunStatus = "RUNNING" | "SUCCEEDED" | "FAILED";

export type RunSummary = {
  id: string;
  project_id: string | null;
  parent_run_id: string | null;
  document_file_id: string | null;
  chat_session_id: string | null;
  kind: RunKind;
  status: RunStatus;
  summary: string | null;
  error_message: string | null;
  metrics: Record<string, unknown> | null;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
};

export type RunEvent = {
  id: string;
  seq: number;
  ts: string;
  level: string;
  phase: string;
  message: string;
  data: Record<string, unknown> | null;
};

export type RunArtifact = {
  id: string;
  kind: string;
  mime: string;
  size_bytes: number;
  has_inline: boolean;
  storage_path: string | null;
  created_at: string;
};

export type RunDetail = RunSummary & {
  config_snapshot: Record<string, unknown> | null;
  events: RunEvent[];
  artifacts: RunArtifact[];
};

export type RunListFilters = {
  project_id?: string;
  kind?: RunKind;
  status?: RunStatus;
  parent_run_id?: string;
  limit?: number;
};

export type VectorMapPoint = {
  id: string;
  x: number;
  y: number;
  doc_name: string;
  text_preview: string;
  page_number: number | null;
};
