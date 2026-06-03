import { describe, expect, it } from "vitest";

import type { ProjectProviderSettings, RuntimeConfig } from "@/types";
import {
  getModelSelectionReadiness,
  getProjectProviderAvailability,
  parseModelProvider,
} from "@/lib/utils";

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

describe("parseModelProvider", () => {
  it("returns the provider prefix when present", () => {
    expect(parseModelProvider("openai/gpt-4o-mini")).toBe("openai");
    expect(parseModelProvider("anthropic/claude-3-7-sonnet-latest")).toBe("anthropic");
  });

  it("falls back to the default provider for raw model names or unknown prefixes", () => {
    expect(parseModelProvider("qwen2.5:0.5b")).toBe("ollama");
    expect(parseModelProvider("custom/model", "openai")).toBe("openai");
  });
});

describe("getProjectProviderAvailability", () => {
  it("prefers project override availability for OpenAI", () => {
    const runtimeConfig = buildRuntimeConfig({
      provider_availability: { openai: false, anthropic: true, ollama: true },
    });
    const providerSettings = buildProviderSettings({
      effective_openai_api_key_configured: true,
      effective_openai_api_key_source: "project",
    });

    expect(getProjectProviderAvailability(runtimeConfig, providerSettings)).toEqual({
      openai: true,
      anthropic: true,
      ollama: true,
    });
  });
});

describe("getModelSelectionReadiness", () => {
  it("keeps OpenAI selections ready when runtime already exposes OpenAI", () => {
    const readiness = getModelSelectionReadiness(
      "openai/gpt-4o-mini",
      "openai/text-embedding-3-large",
      buildRuntimeConfig(),
    );

    expect(readiness.ready).toBe(true);
    expect(readiness.message).toBeNull();
    expect(readiness.llmProvider).toBe("openai");
    expect(readiness.embeddingProvider).toBe("openai");
  });

  it("surfaces the OpenAI onboarding message when OpenAI is missing", () => {
    const runtimeConfig = buildRuntimeConfig({
      provider_availability: { openai: false, anthropic: false, ollama: true },
      onboarding_required: true,
      onboarding_message: "Configure a chave OpenAI.",
    });

    const readiness = getModelSelectionReadiness(
      "openai/gpt-4o-mini",
      "openai/text-embedding-3-large",
      runtimeConfig,
    );

    expect(readiness.ready).toBe(false);
    expect(readiness.message).toBe("Configure a chave OpenAI.");
    expect(readiness.llmReady).toBe(false);
    expect(readiness.embeddingReady).toBe(false);
  });

  it("treats project-specific OpenAI credentials as sufficient even if runtime says otherwise", () => {
    const readiness = getModelSelectionReadiness(
      "openai/gpt-4o-mini",
      "openai/text-embedding-3-large",
      buildRuntimeConfig({
        provider_availability: { openai: false, anthropic: false, ollama: true },
      }),
      buildProviderSettings({
        effective_openai_api_key_configured: true,
        effective_openai_api_key_source: "project",
      }),
    );

    expect(readiness.ready).toBe(true);
    expect(readiness.providerAvailability.openai).toBe(true);
    expect(readiness.message).toBeNull();
  });

  it("keeps unknown availability optimistic until runtime config is loaded", () => {
    const readiness = getModelSelectionReadiness(
      "anthropic/claude-3-7-sonnet-latest",
      "openai/text-embedding-3-large",
      null,
      null,
    );

    expect(readiness.ready).toBe(true);
    expect(readiness.llmReady).toBe(true);
    expect(readiness.embeddingReady).toBe(true);
  });
});