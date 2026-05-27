"use client";

import { Cloud, KeyRound, RefreshCcw, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getRuntimeModelCatalog, reindexProject, updateProject, updateProjectProviderSettings } from "@/lib/api";
import { getModelSelectionReadiness, getProjectProviderAvailability } from "@/lib/utils";
import type { Project, ProjectProviderSettings, RuntimeConfig } from "@/types";

type ProjectSettingsPanelProps = {
  project: Project;
  runtimeConfig: RuntimeConfig | null;
  providerSettings: ProjectProviderSettings | null;
  onUpdated: (project: Project) => void;
  onProviderSettingsUpdated: (settings: ProjectProviderSettings) => void;
};

type ProjectSettingsFormState = {
  description: string;
  chunk_size: number;
  chunk_overlap: number;
  llm_model: string;
  embedding_model: string;
};

const PROVIDER_LABELS = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  ollama: "Ollama",
} as const;

const SOURCE_LABELS = {
  project: "Projeto",
  global: "Global",
  environment: "Ambiente",
  none: "Nao configurada",
} as const;

function buildFormState(project: Project): ProjectSettingsFormState {
  return {
    description: project.description ?? "",
    chunk_size: project.chunk_size,
    chunk_overlap: project.chunk_overlap,
    llm_model: project.llm_model,
    embedding_model: project.embedding_model,
  };
}

export function ProjectSettingsPanel({
  project,
  runtimeConfig,
  providerSettings,
  onUpdated,
  onProviderSettingsUpdated,
}: ProjectSettingsPanelProps) {
  const [form, setForm] = useState<ProjectSettingsFormState>(() => buildFormState(project));
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isReindexing, setIsReindexing] = useState(false);
  const [projectOpenAiKey, setProjectOpenAiKey] = useState("");
  const [providerError, setProviderError] = useState<string | null>(null);
  const [providerMessage, setProviderMessage] = useState<string | null>(null);
  const [isSavingProviderKey, setIsSavingProviderKey] = useState(false);
  const modelCatalog = getRuntimeModelCatalog(runtimeConfig);
  const providerAvailability = getProjectProviderAvailability(runtimeConfig, providerSettings);
  const selectionReadiness = getModelSelectionReadiness(
    form.llm_model,
    form.embedding_model,
    runtimeConfig,
    providerSettings,
  );
  const currentProjectReadiness = getModelSelectionReadiness(
    project.llm_model,
    project.embedding_model,
    runtimeConfig,
    providerSettings,
  );
  const readinessMessage = selectionReadiness.message ?? currentProjectReadiness.message;

  useEffect(() => {
    setForm(buildFormState(project));
    setError(null);
  }, [project]);

  useEffect(() => {
    setProjectOpenAiKey("");
    setProviderError(null);
    setProviderMessage(null);
  }, [project.id, providerSettings?.effective_openai_api_key_source]);

  function update<K extends keyof ProjectSettingsFormState>(key: K, value: ProjectSettingsFormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  const requiresReindex =
    form.chunk_size !== project.chunk_size ||
    form.chunk_overlap !== project.chunk_overlap ||
    form.embedding_model !== project.embedding_model;

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);

    if (form.chunk_overlap >= form.chunk_size) {
      setError("Chunk overlap precisa ser menor que o chunk size.");
      return;
    }

    try {
      setIsSaving(true);
      const updatedProject = await updateProject(project.id, {
        description: form.description.trim() || null,
        chunk_size: form.chunk_size,
        chunk_overlap: form.chunk_overlap,
        llm_model: form.llm_model,
        embedding_model: form.embedding_model,
      });
      onUpdated(updatedProject);

      if (requiresReindex) {
        setIsReindexing(true);
        const response = await reindexProject(project.id);
        setMessage(`Configuracao salva. Reindexacao iniciada para ${response.queued_files} arquivo(s).`);
      } else {
        setMessage("Configuracao salva.");
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Nao foi possivel salvar as configuracoes.");
    } finally {
      setIsSaving(false);
      setIsReindexing(false);
    }
  }

  async function handleManualReindex() {
    setError(null);
    setMessage(null);

    try {
      setIsReindexing(true);
      const response = await reindexProject(project.id);
      setMessage(`Reindexacao iniciada para ${response.queued_files} arquivo(s).`);
    } catch (reindexError) {
      setError(reindexError instanceof Error ? reindexError.message : "Nao foi possivel iniciar a reindexacao.");
    } finally {
      setIsReindexing(false);
    }
  }

  async function handleSaveProjectKey() {
    setProviderError(null);
    setProviderMessage(null);

    try {
      setIsSavingProviderKey(true);
      const updatedSettings = await updateProjectProviderSettings(project.id, {
        openai_api_key: projectOpenAiKey.trim() || undefined,
      });
      onProviderSettingsUpdated(updatedSettings);
      setProjectOpenAiKey("");
      setProviderMessage("Configuracao OpenAI do projeto atualizada.");
    } catch (saveError) {
      setProviderError(saveError instanceof Error ? saveError.message : "Nao foi possivel salvar a chave do projeto.");
    } finally {
      setIsSavingProviderKey(false);
    }
  }

  async function handleClearProjectKey() {
    setProviderError(null);
    setProviderMessage(null);

    try {
      setIsSavingProviderKey(true);
      const updatedSettings = await updateProjectProviderSettings(project.id, {
        clear_openai_api_key: true,
      });
      onProviderSettingsUpdated(updatedSettings);
      setProviderMessage("Override OpenAI do projeto removido.");
    } catch (clearError) {
      setProviderError(clearError instanceof Error ? clearError.message : "Nao foi possivel remover o override do projeto.");
    } finally {
      setIsSavingProviderKey(false);
    }
  }

  return (
    <Card className="glass-mesh border-white/70 xl:col-span-2">
      <CardHeader>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <CardTitle>Configuracoes do indice</CardTitle>
            <CardDescription>Atualize modelos, chunking e dispare reindexacao quando alterar embeddings ou split.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">Chunk {project.chunk_size}/{project.chunk_overlap}</Badge>
            <Badge variant="outline">LLM {project.llm_model}</Badge>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <form className="grid gap-5" onSubmit={handleSave}>
          <div className="rounded-[1.3rem] border border-border/70 bg-background/70 p-4 text-sm text-muted-foreground">
            <div className="mb-3 flex flex-wrap gap-2">
              <Badge variant="outline">OpenAI {providerAvailability.openai ? "pronto" : "sem chave"}</Badge>
              <Badge variant="outline">Anthropic {providerAvailability.anthropic ? "pronto" : "sem chave"}</Badge>
              <Badge variant="outline">Ollama {providerAvailability.ollama ? "disponivel" : "nao configurado"}</Badge>
            </div>
            OpenAI segue como rota principal deste projeto. Se voce trocar embeddings ou chunking, os arquivos existentes precisam ser reindexados.
          </div>

          {readinessMessage ? (
            <div className="rounded-[1.3rem] border border-amber-300/70 bg-amber-50/80 p-4 text-sm text-amber-950">
              <p className="font-medium text-foreground">
                {selectionReadiness.ready ? "O projeto atual ainda nao esta pronto" : "A configuracao atual ainda nao esta pronta"}
              </p>
              <p className="mt-1">{readinessMessage}</p>
            </div>
          ) : null}

          <div className="grid gap-2">
            <Label htmlFor="workspace-description">Descricao</Label>
            <Textarea
              id="workspace-description"
              value={form.description}
              onChange={(event) => update("description", event.target.value)}
              placeholder="Contexto do projeto, publico-alvo e estilo das respostas."
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="workspace-chunk-size">Chunk size</Label>
              <Input
                id="workspace-chunk-size"
                type="number"
                min={100}
                max={4000}
                value={form.chunk_size}
                onChange={(event) => update("chunk_size", Number(event.target.value))}
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="workspace-chunk-overlap">Chunk overlap</Label>
              <Input
                id="workspace-chunk-overlap"
                type="number"
                min={0}
                max={1000}
                value={form.chunk_overlap}
                onChange={(event) => update("chunk_overlap", Number(event.target.value))}
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-2">
              <Label>LLM</Label>
              <Select value={form.llm_model} onValueChange={(value) => update("llm_model", value)}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o modelo" />
                </SelectTrigger>
                <SelectContent>
                  {(["openai", "anthropic", "ollama"] as const).map((provider) => {
                    const providerOptions = modelCatalog.llm.filter((option) => option.provider === provider);
                    if (!providerOptions.length) {
                      return null;
                    }

                    return (
                      <SelectGroup key={provider}>
                        <SelectLabel>{PROVIDER_LABELS[provider]}</SelectLabel>
                        {providerOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value} disabled={!providerAvailability[option.provider]}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label>Embeddings</Label>
              <Select value={form.embedding_model} onValueChange={(value) => update("embedding_model", value)}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o modelo de embedding" />
                </SelectTrigger>
                <SelectContent>
                  {(["openai", "ollama"] as const).map((provider) => {
                    const providerOptions = modelCatalog.embedding.filter((option) => option.provider === provider);
                    if (!providerOptions.length) {
                      return null;
                    }

                    return (
                      <SelectGroup key={provider}>
                        <SelectLabel>{PROVIDER_LABELS[provider]}</SelectLabel>
                        {providerOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value} disabled={!providerAvailability[option.provider]}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 rounded-[1.3rem] border border-border/70 bg-background/70 p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Override OpenAI por projeto</h3>
                <p className="text-sm text-muted-foreground">
                  Use apenas quando este workspace precisar de uma credencial diferente da configuracao global.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">Fonte efetiva {SOURCE_LABELS[providerSettings?.effective_openai_api_key_source ?? "none"]}</Badge>
                <Badge variant="outline">Override {providerSettings?.openai_api_key_override_configured ? "ativo" : "desligado"}</Badge>
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="project-openai-key">OpenAI API Key do projeto</Label>
              <Input
                id="project-openai-key"
                type="password"
                value={projectOpenAiKey}
                onChange={(event) => setProjectOpenAiKey(event.target.value)}
                placeholder="Cole uma chave apenas para este projeto"
              />
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-2 rounded-full border border-border/70 px-3 py-1">
                  <KeyRound className="h-4 w-4" />
                  Credencial efetiva {providerSettings?.effective_openai_api_key_configured ? "disponivel" : "ausente"}
                </span>
              </div>

              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleClearProjectKey()}
                  disabled={isSavingProviderKey || !providerSettings?.openai_api_key_override_configured}
                >
                  <Trash2 className="h-4 w-4" />
                  Remover override
                </Button>
                <Button type="button" variant="outline" onClick={() => void handleSaveProjectKey()} disabled={isSavingProviderKey || !projectOpenAiKey.trim()}>
                  <Save className="h-4 w-4" />
                  {isSavingProviderKey ? "Salvando..." : "Salvar chave do projeto"}
                </Button>
              </div>
            </div>

            {providerMessage ? <p className="text-sm text-emerald-700">{providerMessage}</p> : null}
            {providerError ? <p className="text-sm text-destructive">{providerError}</p> : null}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-2 rounded-full border border-border/70 px-3 py-1">
                <Cloud className="h-4 w-4" />
                Default atual: {runtimeConfig?.default_llm_model ?? project.llm_model}
              </span>
              {requiresReindex ? <span>Salvar vai disparar uma nova reindexacao.</span> : <span>LLM pode ser trocado sem reindexar.</span>}
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleManualReindex()}
                disabled={isSaving || isReindexing || !currentProjectReadiness.ready}
              >
                <RefreshCcw className="h-4 w-4" />
                {isReindexing ? "Reindexando..." : "Reindexar agora"}
              </Button>
              <Button type="submit" disabled={isSaving || isReindexing || !selectionReadiness.ready}>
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