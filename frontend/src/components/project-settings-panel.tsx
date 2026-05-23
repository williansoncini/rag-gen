"use client";

import { Cloud, RefreshCcw, Save } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EMBEDDING_MODEL_OPTIONS, LLM_MODEL_OPTIONS, reindexProject, updateProject } from "@/lib/api";
import type { Project, RuntimeConfig } from "@/types";

type ProjectSettingsPanelProps = {
  project: Project;
  runtimeConfig: RuntimeConfig | null;
  onUpdated: (project: Project) => void;
};

type ProjectSettingsFormState = {
  description: string;
  chunk_size: number;
  chunk_overlap: number;
  llm_model: string;
  embedding_model: string;
};

function buildFormState(project: Project): ProjectSettingsFormState {
  return {
    description: project.description ?? "",
    chunk_size: project.chunk_size,
    chunk_overlap: project.chunk_overlap,
    llm_model: project.llm_model,
    embedding_model: project.embedding_model,
  };
}

export function ProjectSettingsPanel({ project, runtimeConfig, onUpdated }: ProjectSettingsPanelProps) {
  const [form, setForm] = useState<ProjectSettingsFormState>(() => buildFormState(project));
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isReindexing, setIsReindexing] = useState(false);

  useEffect(() => {
    setForm(buildFormState(project));
    setError(null);
  }, [project]);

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
              <Badge variant="outline">OpenAI {runtimeConfig?.provider_availability.openai ? "pronto" : "sem chave"}</Badge>
              <Badge variant="outline">Anthropic {runtimeConfig?.provider_availability.anthropic ? "pronto" : "sem chave"}</Badge>
              <Badge variant="outline">Ollama {runtimeConfig?.provider_availability.ollama ? "disponivel" : "nao configurado"}</Badge>
            </div>
            Preencha as chaves no backend para usar modelos cloud como default. Se voce trocar embeddings ou chunking, os arquivos existentes precisam ser reindexados.
          </div>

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
                  {LLM_MODEL_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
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
                  {EMBEDDING_MODEL_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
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
              <Button type="button" variant="outline" onClick={() => void handleManualReindex()} disabled={isSaving || isReindexing}>
                <RefreshCcw className="h-4 w-4" />
                {isReindexing ? "Reindexando..." : "Reindexar agora"}
              </Button>
              <Button type="submit" disabled={isSaving || isReindexing}>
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