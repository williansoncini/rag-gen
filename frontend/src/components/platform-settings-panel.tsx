"use client";

import { Cloud, KeyRound, Save, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getRuntimeModelCatalog, updatePlatformSettings } from "@/lib/api";
import type { PlatformSettings, RuntimeConfig } from "@/types";

type PlatformSettingsPanelProps = {
  runtimeConfig: RuntimeConfig | null;
  platformSettings: PlatformSettings | null;
  onUpdated: () => Promise<void> | void;
};

const SOURCE_LABELS = {
  global: "Global salva",
  environment: "Variavel de ambiente",
  none: "Nao configurada",
} as const;

export function PlatformSettingsPanel({ runtimeConfig, platformSettings, onUpdated }: PlatformSettingsPanelProps) {
  const [openAiApiKey, setOpenAiApiKey] = useState("");
  const [defaultLlmModel, setDefaultLlmModel] = useState(platformSettings?.default_openai_llm_model ?? "openai/gpt-4o-mini");
  const [defaultEmbeddingModel, setDefaultEmbeddingModel] = useState(
    platformSettings?.default_openai_embedding_model ?? "openai/text-embedding-3-large",
  );
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  const modelCatalog = getRuntimeModelCatalog(runtimeConfig);

  const openAiLlmOptions = useMemo(
    () => modelCatalog.llm.filter((option) => option.provider === "openai"),
    [modelCatalog.llm],
  );
  const openAiEmbeddingOptions = useMemo(
    () => modelCatalog.embedding.filter((option) => option.provider === "openai"),
    [modelCatalog.embedding],
  );

  useEffect(() => {
    setOpenAiApiKey("");
    setDefaultLlmModel(platformSettings?.default_openai_llm_model ?? "openai/gpt-4o-mini");
    setDefaultEmbeddingModel(platformSettings?.default_openai_embedding_model ?? "openai/text-embedding-3-large");
  }, [platformSettings]);

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);

    try {
      setIsSaving(true);
      await updatePlatformSettings({
        openai_api_key: openAiApiKey.trim() || undefined,
        default_openai_llm_model: defaultLlmModel,
        default_openai_embedding_model: defaultEmbeddingModel,
      });
      setOpenAiApiKey("");
      setMessage("Configuracao global atualizada.");
      await onUpdated();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Nao foi possivel salvar as configuracoes globais.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleClearStoredKey() {
    setError(null);
    setMessage(null);

    try {
      setIsClearing(true);
      await updatePlatformSettings({ clear_openai_api_key: true });
      setMessage("Chave OpenAI global removida.");
      await onUpdated();
    } catch (clearError) {
      setError(clearError instanceof Error ? clearError.message : "Nao foi possivel remover a chave global.");
    } finally {
      setIsClearing(false);
    }
  }

  return (
    <Card className="glass-mesh border-white/70">
      <CardHeader>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <CardTitle>Configuracoes da plataforma</CardTitle>
            <CardDescription>Defina a OpenAI como provedor padrao do pipeline automatizado de RAG.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">Fonte {SOURCE_LABELS[platformSettings?.openai_api_key_source ?? "none"]}</Badge>
            <Badge variant="outline">Preferencia {runtimeConfig?.preferred_llm_provider ?? "openai"}</Badge>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <form className="grid gap-5" onSubmit={handleSave}>
          {runtimeConfig?.onboarding_required ? (
            <div className="rounded-[1.3rem] border border-amber-300/70 bg-amber-50/80 p-4 text-sm text-amber-950">
              <p className="font-medium text-foreground">Onboarding inicial pendente</p>
              <p className="mt-1">{runtimeConfig.onboarding_message}</p>
            </div>
          ) : null}

          <div className="rounded-[1.3rem] border border-border/70 bg-background/70 p-4 text-sm text-muted-foreground">
            <div className="mb-3 flex flex-wrap gap-2">
              <Badge variant="outline">OpenAI {runtimeConfig?.provider_availability.openai ? "pronto" : "configurar"}</Badge>
              <Badge variant="outline">Anthropic {runtimeConfig?.provider_availability.anthropic ? "pronto" : "secundario"}</Badge>
              <Badge variant="outline">Ollama {runtimeConfig?.provider_availability.ollama ? "ativo" : "opcional"}</Badge>
            </div>
            O caminho recomendado agora e OpenAI-first. Os modelos locais continuam disponiveis, mas so entram quando o runtime local estiver ativo.
          </div>

          {!platformSettings?.secrets_storage_enabled ? (
            <div className="rounded-[1.3rem] border border-amber-300/60 bg-amber-50/80 p-4 text-sm text-amber-900">
              Defina <strong>SETTINGS_ENCRYPTION_KEY</strong> no backend para salvar chaves pela interface. Sem isso, a plataforma ainda pode usar OPENAI_API_KEY via variavel de ambiente.
            </div>
          ) : null}

          <div className="grid gap-2">
            <Label htmlFor="platform-openai-key">OpenAI API Key</Label>
            <Input
              id="platform-openai-key"
              type="password"
              value={openAiApiKey}
              onChange={(event) => setOpenAiApiKey(event.target.value)}
              placeholder="Cole uma chave para salvar como padrao global"
            />
            <p className="text-xs text-muted-foreground">
              A chave atual nao e exibida. Informe uma nova apenas quando quiser sobrescrever o valor salvo.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-2">
              <Label>LLM padrao OpenAI</Label>
              <Select value={defaultLlmModel} onValueChange={setDefaultLlmModel}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o modelo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectLabel>OpenAI</SelectLabel>
                    {openAiLlmOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label>Embedding padrao OpenAI</Label>
              <Select value={defaultEmbeddingModel} onValueChange={setDefaultEmbeddingModel}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o modelo de embedding" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectLabel>OpenAI</SelectLabel>
                    {openAiEmbeddingOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-2 rounded-full border border-border/70 px-3 py-1">
                <Cloud className="h-4 w-4" />
                Pipeline recomendado: OpenAI + Qdrant + Unstructured
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-border/70 px-3 py-1">
                <KeyRound className="h-4 w-4" />
                Fonte atual: {SOURCE_LABELS[platformSettings?.openai_api_key_source ?? "none"]}
              </span>
            </div>

            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleClearStoredKey()}
                disabled={isSaving || isClearing || platformSettings?.openai_api_key_source !== "global"}
              >
                <Trash2 className="h-4 w-4" />
                {isClearing ? "Removendo..." : "Remover chave salva"}
              </Button>
              <Button type="submit" disabled={isSaving || isClearing}>
                <Save className="h-4 w-4" />
                {isSaving ? "Salvando..." : "Salvar configuracoes"}
              </Button>
            </div>
          </div>

          {message ? <p className="text-sm text-emerald-700">{message}</p> : null}
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </form>
      </CardContent>
    </Card>
  );
}