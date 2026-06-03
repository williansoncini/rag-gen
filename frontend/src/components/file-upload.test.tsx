import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  reindexProjectFile: vi.fn(),
  uploadProjectFiles: vi.fn(),
}));

import { FileUpload } from "@/components/file-upload";
import { uploadProjectFiles } from "@/lib/api";
import type { Project, ProjectProviderSettings, RuntimeConfig } from "@/types";

function buildRuntimeConfig(overrides: Partial<RuntimeConfig> = {}): RuntimeConfig {
  return {
    default_llm_model: "openai/gpt-4o-mini",
    default_embedding_model: "openai/text-embedding-3-large",
    openai_ready: true,
    onboarding_required: false,
    onboarding_message: null,
    preferred_llm_provider: "openai",
    preferred_embedding_provider: "openai",
    default_chunk_size: 1200,
    default_chunk_overlap: 200,
    qdrant_hybrid_enabled: false,
    provider_availability: {
      openai: true,
      anthropic: false,
      ollama: true,
    },
    model_catalog: {
      llm: [],
      embedding: [],
    },
    ...overrides,
  };
}

function buildProject(overrides: Partial<Project> = {}): Project {
  return {
    id: "project-1",
    name: "Knowledge Base",
    description: null,
    chunk_size: 1200,
    chunk_overlap: 200,
    embedding_model: "openai/text-embedding-3-large",
    llm_model: "openai/gpt-4o-mini",
    qdrant_collection_name: "knowledge-base-1234",
    public_api_key: "public-key",
    created_at: new Date("2026-06-03T12:00:00.000Z").toISOString(),
    ...overrides,
  };
}

function buildProviderSettings(
  overrides: Partial<ProjectProviderSettings> = {},
): ProjectProviderSettings {
  return {
    project_id: "project-1",
    openai_api_key_override_configured: false,
    effective_openai_api_key_configured: false,
    effective_openai_api_key_source: "none",
    ...overrides,
  };
}

describe("FileUpload", () => {
  beforeEach(() => {
    vi.mocked(uploadProjectFiles).mockReset();
  });

  it("shows the provider warning when ingestion is blocked", () => {
    render(
      <FileUpload
        project={buildProject()}
        runtimeConfig={buildRuntimeConfig({
          provider_availability: { openai: false, anthropic: false, ollama: true },
          onboarding_message: "Configure a chave OpenAI.",
        })}
        providerSettings={buildProviderSettings()}
        files={[]}
        onUploaded={() => undefined}
      />,
    );

    expect(screen.getByText("Upload bloqueado ate o projeto ficar pronto")).toBeInTheDocument();
    expect(screen.getByText("Configure a chave OpenAI.")).toBeInTheDocument();
  });

  it("queues only supported files and uploads them", async () => {
    const user = userEvent.setup();
    const onUploaded = vi.fn();
    vi.mocked(uploadProjectFiles).mockResolvedValue([]);

    const { container } = render(
      <FileUpload
        project={buildProject()}
        runtimeConfig={buildRuntimeConfig()}
        providerSettings={buildProviderSettings({
          effective_openai_api_key_configured: true,
          effective_openai_api_key_source: "project",
        })}
        files={[]}
        onUploaded={onUploaded}
      />,
    );

    const input = container.querySelector('input[type="file"]');
    expect(input).not.toBeNull();

    const acceptedPdf = new File(["pdf"], "guide.pdf", { type: "application/pdf" });
    const rejectedPng = new File(["png"], "diagram.png", { type: "image/png" });
    const acceptedMd = new File(["md"], "notes.md", { type: "text/markdown" });

    await user.upload(input as HTMLInputElement, [acceptedPdf, rejectedPng, acceptedMd]);

    expect(screen.getByText("guide.pdf")).toBeInTheDocument();
    expect(screen.getByText("notes.md")).toBeInTheDocument();
    expect(screen.queryByText("diagram.png")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Enviar 2 arquivo(s)" }));

    await waitFor(() => {
      expect(uploadProjectFiles).toHaveBeenCalledWith("project-1", [acceptedPdf, acceptedMd]);
    });
    expect(onUploaded).toHaveBeenCalledTimes(1);
  });
});