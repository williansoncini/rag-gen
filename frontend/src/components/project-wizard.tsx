"use client";

import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { createProject, getRuntimeModelCatalog } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getModelSelectionReadiness } from "@/lib/utils";
import type { Project, ProjectCreatePayload, RuntimeConfig } from "@/types";

const PROVIDER_LABELS = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  ollama: "Ollama",
} as const;

function buildInitialForm(runtimeConfig: RuntimeConfig | null): ProjectCreatePayload {
  return {
    name: "",
    description: "",
    chunk_size: runtimeConfig?.default_chunk_size ?? 1200,
    chunk_overlap: runtimeConfig?.default_chunk_overlap ?? 200,
    llm_model: runtimeConfig?.default_llm_model ?? "openai/gpt-4o-mini",
    embedding_model: runtimeConfig?.default_embedding_model ?? "openai/text-embedding-3-large",
  };
}

type ProjectWizardProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (project: Project) => void;
  runtimeConfig: RuntimeConfig | null;
};

export function ProjectWizard({ open, onOpenChange, onCreated, runtimeConfig }: ProjectWizardProps) {
  const [form, setForm] = useState<ProjectCreatePayload>(() => buildInitialForm(runtimeConfig));
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const modelCatalog = getRuntimeModelCatalog(runtimeConfig);
  const selectionReadiness = getModelSelectionReadiness(form.llm_model, form.embedding_model, runtimeConfig);

  useEffect(() => {
    if (!open) {
      return;
    }

    setForm(buildInitialForm(runtimeConfig));
    setError(null);
  }, [open, runtimeConfig]);

  function update<K extends keyof ProjectCreatePayload>(key: K, value: ProjectCreatePayload[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function reset() {
    setForm(buildInitialForm(runtimeConfig));
    setError(null);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      reset();
    }
    onOpenChange(nextOpen);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (form.chunk_overlap >= form.chunk_size) {
      setError("Chunk overlap precisa ser menor que o chunk size.");
      return;
    }

    void (async () => {
      try {
        setIsPending(true);
        const project = await createProject({
          ...form,
          description: form.description?.trim() || undefined,
        });
        onCreated(project);
        reset();
        onOpenChange(false);
      } catch (submissionError) {
        setError(
          submissionError instanceof Error ? submissionError.message : "Nao foi possivel criar o projeto.",
        );
      } finally {
        setIsPending(false);
      }
    })();
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Novo Projeto de RAG</DialogTitle>
          <DialogDescription>
            Comece com o pipeline OpenAI-first e so troque de provider quando realmente precisar de um runtime alternativo.
          </DialogDescription>
        </DialogHeader>

        <form className="grid gap-5" onSubmit={handleSubmit}>
          <div className="grid gap-2">
            <Label htmlFor="project-name">Nome do projeto</Label>
            <Input
              id="project-name"
              value={form.name}
              onChange={(event) => update("name", event.target.value)}
              placeholder="Ex.: Financeiro 2026"
              required
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="project-description">Descricao</Label>
            <Textarea
              id="project-description"
              value={form.description}
              onChange={(event) => update("description", event.target.value)}
              placeholder="Resumo do escopo, audiencia e expectativa de uso."
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="chunk-size">Chunk size</Label>
              <Input
                id="chunk-size"
                type="number"
                min={100}
                max={4000}
                value={form.chunk_size}
                onChange={(event) => update("chunk_size", Number(event.target.value))}
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="chunk-overlap">Chunk overlap</Label>
              <Input
                id="chunk-overlap"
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
                          <SelectItem key={option.value} value={option.value} disabled={!option.enabled}>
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
              <Select
                value={form.embedding_model}
                onValueChange={(value) => update("embedding_model", value)}
              >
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
                          <SelectItem key={option.value} value={option.value} disabled={!option.enabled}>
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

          <div className="rounded-[1.5rem] border border-border/70 bg-secondary/40 p-4 text-sm text-muted-foreground">
            <div className="mb-3 flex flex-wrap gap-2">
              <Badge variant="outline">
                OpenAI {runtimeConfig?.provider_availability.openai ? "pronto" : "sem chave"}
              </Badge>
              <Badge variant="outline">
                Anthropic {runtimeConfig?.provider_availability.anthropic ? "pronto" : "sem chave"}
              </Badge>
              <Badge variant="outline">Ollama {runtimeConfig?.provider_availability.ollama ? "disponivel" : "nao configurado"}</Badge>
            </div>
            Configure a OpenAI nas configuracoes da plataforma para deixar o pipeline em modo cloud-first. Os modelos locais continuam visiveis, mas ficam bloqueados ate o runtime local estar ativo.
          </div>

          {selectionReadiness.message ? (
            <div className="rounded-[1.5rem] border border-amber-300/70 bg-amber-50/80 p-4 text-sm text-amber-950">
              <p className="font-medium text-foreground">A selecao atual ainda nao esta pronta</p>
              <p className="mt-1">{selectionReadiness.message}</p>
            </div>
          ) : null}

          <div className="rounded-[1.5rem] border border-border/70 bg-secondary/40 p-4 text-sm text-muted-foreground">
            O endpoint publico sera gerado automaticamente apos a criacao do projeto e podera ser usado por sistemas externos.
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isPending || !selectionReadiness.ready}>
              {isPending ? "Criando..." : "Criar projeto"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
