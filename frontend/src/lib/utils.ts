import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

import type { ModelProvider, ProjectProviderSettings, RuntimeConfig } from "@/types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type ProviderAvailability = Record<ModelProvider, boolean>;

export function parseModelProvider(rawValue: string, defaultProvider: ModelProvider = "ollama"): ModelProvider {
  const normalizedProvider = (rawValue.includes("/") ? rawValue.split("/", 1)[0] : defaultProvider).trim().toLowerCase();
  if (normalizedProvider === "openai" || normalizedProvider === "anthropic" || normalizedProvider === "ollama") {
    return normalizedProvider;
  }
  return defaultProvider;
}

export function getProjectProviderAvailability(
  runtimeConfig: RuntimeConfig | null,
  providerSettings?: ProjectProviderSettings | null,
): ProviderAvailability {
  return {
    openai: providerSettings?.effective_openai_api_key_configured ?? runtimeConfig?.provider_availability.openai ?? false,
    anthropic: runtimeConfig?.provider_availability.anthropic ?? false,
    ollama: runtimeConfig?.provider_availability.ollama ?? false,
  };
}

function buildProviderSetupMessage(provider: ModelProvider, runtimeConfig: RuntimeConfig | null): string {
  if (provider === "openai") {
    return runtimeConfig?.onboarding_message ?? "Configure a chave OpenAI nas configuracoes da plataforma ou do projeto para usar o pipeline cloud-first.";
  }
  if (provider === "anthropic") {
    return "Defina ANTHROPIC_API_KEY no backend antes de selecionar modelos Anthropic.";
  }
  return "Ative o runtime Ollama antes de selecionar modelos locais.";
}

export function getModelSelectionReadiness(
  llmModel: string,
  embeddingModel: string,
  runtimeConfig: RuntimeConfig | null,
  providerSettings?: ProjectProviderSettings | null,
) {
  const providerAvailability = getProjectProviderAvailability(runtimeConfig, providerSettings);
  const llmProvider = parseModelProvider(llmModel);
  const embeddingProvider = parseModelProvider(embeddingModel);

  function hasKnownAvailability(provider: ModelProvider) {
    if (provider === "openai") {
      return Boolean(runtimeConfig) || Boolean(providerSettings);
    }
    return Boolean(runtimeConfig);
  }

  const llmAvailabilityKnown = hasKnownAvailability(llmProvider);
  const embeddingAvailabilityKnown = hasKnownAvailability(embeddingProvider);
  const llmReady = llmAvailabilityKnown ? providerAvailability[llmProvider] : true;
  const embeddingReady = embeddingAvailabilityKnown ? providerAvailability[embeddingProvider] : true;
  const invalidProviders = Array.from(
    new Set(
      [
        llmReady ? null : llmProvider,
        embeddingReady ? null : embeddingProvider,
      ].filter((provider): provider is ModelProvider => provider !== null),
    ),
  );

  return {
    ready: invalidProviders.length === 0,
    llmReady,
    embeddingReady,
    llmProvider,
    embeddingProvider,
    providerAvailability,
    message: invalidProviders.length > 0 ? buildProviderSetupMessage(invalidProviders[0], runtimeConfig) : null,
  };
}
