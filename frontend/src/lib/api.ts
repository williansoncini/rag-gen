import type {
  ChatStreamPayload,
  DocumentFile,
  PlatformSettings,
  PlatformSettingsUpdatePayload,
  Project,
  ProjectCreatePayload,
  ProjectProviderSettings,
  ProjectProviderSettingsUpdatePayload,
  ProjectUpdatePayload,
  ReindexResponse,
  RetrievalMode,
  RuntimeConfig,
  RuntimeModelCatalog,
  SourceCitation,
} from "@/types";
import { streamSse } from "@/lib/sse";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8001";

type JsonOptions = RequestInit & {
  body?: BodyInit | null;
};

export const FALLBACK_MODEL_CATALOG: RuntimeModelCatalog = {
  llm: [
    {
      label: "gpt-4o-mini via OpenAI",
      value: "openai/gpt-4o-mini",
      provider: "openai",
      enabled: true,
    },
    {
      label: "claude-3-7-sonnet via Anthropic",
      value: "anthropic/claude-3-7-sonnet-latest",
      provider: "anthropic",
      enabled: true,
    },
    {
      label: "qwen2.5:0.5b via Ollama",
      value: "ollama/qwen2.5:0.5b",
      provider: "ollama",
      enabled: true,
    },
    {
      label: "llama3.2:1b via Ollama",
      value: "ollama/llama3.2:1b",
      provider: "ollama",
      enabled: true,
    },
    {
      label: "llama3.2:latest via Ollama",
      value: "ollama/llama3.2:latest",
      provider: "ollama",
      enabled: true,
    },
    {
      label: "llama3.1:8b via Ollama",
      value: "ollama/llama3.1:8b",
      provider: "ollama",
      enabled: true,
    },
  ],
  embedding: [
    {
      label: "text-embedding-3-large via OpenAI",
      value: "openai/text-embedding-3-large",
      provider: "openai",
      enabled: true,
    },
    {
      label: "mxbai-embed-large via Ollama",
      value: "ollama/mxbai-embed-large",
      provider: "ollama",
      enabled: true,
    },
    {
      label: "nomic-embed-text via Ollama",
      value: "ollama/nomic-embed-text",
      provider: "ollama",
      enabled: true,
    },
  ],
};

export function getRuntimeModelCatalog(runtimeConfig: RuntimeConfig | null): RuntimeModelCatalog {
  return runtimeConfig?.model_catalog ?? FALLBACK_MODEL_CATALOG;
}


async function readErrorMessage(response: Response) {
  try {
    const payload = (await response.json()) as { detail?: string };
    if (typeof payload.detail === "string" && payload.detail.trim()) {
      return payload.detail;
    }
    return JSON.stringify(payload);
  } catch {
    return await response.text();
  }
}

async function apiFetch<T>(path: string, init: JsonOptions = {}): Promise<T> {
  const isFormData = init.body instanceof FormData;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return (await response.json()) as T;
}

export function getPublicQueryEndpoint(project: Pick<Project, "public_api_key">) {
  return `${API_BASE_URL}/api/v1/query/${project.public_api_key}`;
}

export async function listProjects() {
  return apiFetch<Project[]>("/api/projects");
}

export async function getRuntimeConfig() {
  return apiFetch<RuntimeConfig>("/api/runtime");
}

export async function getPlatformSettings() {
  return apiFetch<PlatformSettings>("/api/settings");
}

export async function updatePlatformSettings(payload: PlatformSettingsUpdatePayload) {
  return apiFetch<PlatformSettings>("/api/settings", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function getProject(projectId: string) {
  return apiFetch<Project>(`/api/projects/${projectId}`);
}

export async function getProjectProviderSettings(projectId: string) {
  return apiFetch<ProjectProviderSettings>(`/api/projects/${projectId}/provider-settings`);
}

export async function createProject(payload: ProjectCreatePayload) {
  return apiFetch<Project>("/api/projects", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateProject(projectId: string, payload: ProjectUpdatePayload) {
  return apiFetch<Project>(`/api/projects/${projectId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function updateProjectProviderSettings(
  projectId: string,
  payload: ProjectProviderSettingsUpdatePayload,
) {
  return apiFetch<ProjectProviderSettings>(`/api/projects/${projectId}/provider-settings`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function reindexProject(projectId: string) {
  return apiFetch<ReindexResponse>(`/api/projects/${projectId}/reindex`, {
    method: "POST",
  });
}

export async function listProjectFiles(projectId: string) {
  return apiFetch<DocumentFile[]>(`/api/projects/${projectId}/files`);
}

export async function uploadProjectFiles(projectId: string, files: File[]) {
  const formData = new FormData();
  files.forEach((file) => formData.append("files", file));

  return apiFetch<DocumentFile[]>(`/api/projects/${projectId}/upload`, {
    method: "POST",
    body: formData,
  });
}

export async function streamProjectChat(
  projectId: string,
  payload: ChatStreamPayload,
  handlers: {
    onMeta?: (sessionId: string, retrievalMode: RetrievalMode) => void;
    onToken?: (token: string) => void;
    onSources?: (sources: SourceCitation[]) => void;
    onDone?: () => void;
    onError?: (message: string) => void;
  },
) {
  await streamSse(
    `${API_BASE_URL}/api/projects/${projectId}/chat`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
    (event) => {
      if (event.event === "meta") {
        const meta = event.data as { sessionId: string; retrievalMode: RetrievalMode };
        handlers.onMeta?.(meta.sessionId, meta.retrievalMode);
      }
      if (event.event === "token") {
        const token = event.data as { value: string };
        handlers.onToken?.(token.value);
      }
      if (event.event === "sources") {
        handlers.onSources?.(event.data as SourceCitation[]);
      }
      if (event.event === "done") {
        handlers.onDone?.();
      }
      if (event.event === "error") {
        const payload = event.data as { message?: string };
        handlers.onError?.(payload.message ?? "Unknown stream error");
      }
    },
  );
}
