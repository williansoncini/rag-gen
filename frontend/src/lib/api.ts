import type {
  ChatStreamPayload,
  DocumentFile,
  Project,
  ProjectCreatePayload,
  ProjectUpdatePayload,
  ReindexResponse,
  RetrievalMode,
  RuntimeConfig,
  SourceCitation,
} from "@/types";
import { streamSse } from "@/lib/sse";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8001";

type JsonOptions = RequestInit & {
  body?: BodyInit | null;
};

export const LLM_MODEL_OPTIONS = [
  {
    label: "gpt-4o-mini via OpenAI",
    value: "openai/gpt-4o-mini",
  },
  {
    label: "claude-3-7-sonnet via Anthropic",
    value: "anthropic/claude-3-7-sonnet-latest",
  },
  {
    label: "qwen2.5:0.5b via Ollama",
    value: "ollama/qwen2.5:0.5b",
  },
  {
    label: "llama3.2:1b via Ollama",
    value: "ollama/llama3.2:1b",
  },
  {
    label: "llama3.2:latest via Ollama",
    value: "ollama/llama3.2:latest",
  },
  {
    label: "llama3.1:8b via Ollama",
    value: "ollama/llama3.1:8b",
  },
] as const;

export const EMBEDDING_MODEL_OPTIONS = [
  {
    label: "text-embedding-3-large via OpenAI",
    value: "openai/text-embedding-3-large",
  },
  {
    label: "mxbai-embed-large via Ollama",
    value: "ollama/mxbai-embed-large",
  },
  {
    label: "nomic-embed-text via Ollama",
    value: "ollama/nomic-embed-text",
  },
] as const;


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

export async function getProject(projectId: string) {
  return apiFetch<Project>(`/api/projects/${projectId}`);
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
