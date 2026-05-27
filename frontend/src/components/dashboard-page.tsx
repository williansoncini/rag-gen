"use client";

import { useEffect, useState } from "react";
import { Activity, Database, Plus, RefreshCcw } from "lucide-react";

import { ProjectCard } from "@/components/project-card";
import { ProjectWizard } from "@/components/project-wizard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getRuntimeConfig, listProjects } from "@/lib/api";
import type { Project, RuntimeConfig } from "@/types";

export function DashboardPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [runtimeConfig, setRuntimeConfig] = useState<RuntimeConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  useEffect(() => {
    void refresh();
  }, []);

  async function refresh() {
    try {
      setLoading(true);
      setError(null);
      const [projectData, runtimeData] = await Promise.all([
        listProjects(),
        getRuntimeConfig().catch(() => null),
      ]);
      setProjects(projectData);
      setRuntimeConfig(runtimeData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar os projetos.");
    } finally {
      setLoading(false);
    }
  }

  const providerChips = runtimeConfig
    ? [
        { label: "OpenAI", ok: runtimeConfig.provider_availability.openai },
        { label: "Anthropic", ok: runtimeConfig.provider_availability.anthropic },
        { label: "Ollama", ok: runtimeConfig.provider_availability.ollama },
      ]
    : [];

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Projetos</h1>
          <p className="text-sm text-muted-foreground">
            Bases de conhecimento, ingestão e endpoints públicos de RAG.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void refresh()}>
            <RefreshCcw className="h-4 w-4" />
            Atualizar
          </Button>
          <Button size="sm" onClick={() => setWizardOpen(true)}>
            <Plus className="h-4 w-4" />
            Novo projeto
          </Button>
        </div>
      </header>

      <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={<Database className="h-4 w-4 text-primary" />}
          label="Projetos"
          value={String(projects.length)}
        />
        <StatCard
          icon={<Activity className="h-4 w-4 text-primary" />}
          label="Runtime"
          value={runtimeConfig?.openai_ready ? "OpenAI pronto" : runtimeConfig ? "Local" : "—"}
        />
        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-2 p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">Provedores</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {providerChips.length > 0 ? (
                providerChips.map((chip) => (
                  <Badge key={chip.label} variant={chip.ok ? "success" : "outline"}>
                    {chip.label}
                  </Badge>
                ))
              ) : (
                <span className="text-xs text-muted-foreground">—</span>
              )}
            </div>
          </CardContent>
        </Card>
        <StatCard
          icon={<Activity className="h-4 w-4 text-primary" />}
          label="Modelo padrão"
          value={runtimeConfig?.default_llm_model ?? "—"}
          mono
        />
      </section>

      <section>
        {loading ? (
          <Card>
            <CardContent className="p-8 text-center text-sm text-muted-foreground">Carregando projetos…</CardContent>
          </Card>
        ) : error ? (
          <Card className="border-destructive/40">
            <CardContent className="p-6 text-center text-sm text-destructive">{error}</CardContent>
          </Card>
        ) : projects.length > 0 ? (
          <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {projects.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>
        ) : (
          <Card>
            <CardContent className="grid place-items-center gap-3 p-12 text-center">
              <div className="space-y-2">
                <p className="text-lg font-semibold">Nenhum projeto criado ainda</p>
                <p className="mx-auto max-w-md text-sm leading-6 text-muted-foreground">
                  Crie o primeiro projeto para liberar upload de documentos, ingestão vetorial e um endpoint público
                  dedicado para consultas.
                </p>
              </div>
              <Button onClick={() => setWizardOpen(true)}>
                <Plus className="h-4 w-4" />
                Criar primeiro projeto
              </Button>
            </CardContent>
          </Card>
        )}
      </section>

      <ProjectWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        onCreated={(project) => setProjects((current) => [project, ...current])}
        runtimeConfig={runtimeConfig}
      />
    </main>
  );
}

function StatCard({
  icon,
  label,
  value,
  mono = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <Card>
      <CardContent className="flex h-full flex-col justify-between gap-2 p-4">
        <div className="flex items-center justify-between">
          <span className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{label}</span>
          {icon}
        </div>
        <p className={mono ? "truncate font-mono text-xs text-foreground/90" : "text-lg font-semibold"}>{value}</p>
      </CardContent>
    </Card>
  );
}
