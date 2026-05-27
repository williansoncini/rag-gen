"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity, Database, Files, MessageSquareMore, Plus } from "lucide-react";

import { PlatformSettingsPanel } from "@/components/platform-settings-panel";
import { ProjectCard } from "@/components/project-card";
import { ProjectWizard } from "@/components/project-wizard";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getPlatformSettings, getRuntimeConfig, listProjects } from "@/lib/api";
import type { PlatformSettings, Project, RuntimeConfig } from "@/types";

export function DashboardPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [runtimeConfig, setRuntimeConfig] = useState<RuntimeConfig | null>(null);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  useEffect(() => {
    void refreshProjects();
  }, []);

  async function refreshProjects() {
    try {
      setLoading(true);
      setError(null);
      const [projectData, runtimeData, platformData] = await Promise.all([
        listProjects(),
        getRuntimeConfig().catch(() => null),
        getPlatformSettings().catch(() => null),
      ]);
      setProjects(projectData);
      setRuntimeConfig(runtimeData);
      setPlatformSettings(platformData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Nao foi possivel carregar os projetos.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative overflow-hidden px-4 py-10 sm:px-6 lg:px-8">
      <div className="hero-orb right-[-8rem] top-[-4rem] h-64 w-64 bg-primary/30" />
      <div className="hero-orb bottom-[10%] left-[-5rem] h-56 w-56 bg-accent/25" />

      <div className="mx-auto flex w-full max-w-7xl flex-col gap-8">
        <section className="grid gap-6 lg:grid-cols-[1.55fr_0.95fr]">
          <Card className="glass-mesh overflow-hidden border-white/80 p-0">
            <CardContent className="relative grid min-h-[24rem] gap-8 p-8 md:p-10">
              <Badge className="w-fit" variant="outline">
                Self-hosted RAG Builder
              </Badge>
              <div className="max-w-3xl space-y-5">
                <h1 className="text-4xl font-semibold leading-tight tracking-tight md:text-6xl">
                  Monte knowledge bases, ingira documentos e publique endpoints de RAG em minutos.
                </h1>
                <p className="max-w-2xl text-base leading-8 text-muted-foreground md:text-lg">
                  Backend FastAPI com LlamaIndex, Qdrant e Unstructured. Frontend em Next.js com dashboard visual, wizard de configuracao e playground com streaming SSE.
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button size="lg" onClick={() => setWizardOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Novo Projeto
                </Button>
                <Button size="lg" variant="outline" onClick={() => void refreshProjects()}>
                  Recarregar dashboard
                </Button>
                <Link href="/runs" className={buttonVariants({ size: "lg", variant: "outline" })}>
                  <Activity className="h-4 w-4" />
                  Runs &amp; logs
                </Link>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
            <Card className="glass-mesh border-white/70">
              <CardContent className="flex items-center justify-between gap-4 p-6">
                <div>
                  <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">Projetos</p>
                  <p className="mt-2 text-3xl font-semibold">{projects.length}</p>
                </div>
                <Database className="h-8 w-8 text-primary" />
              </CardContent>
            </Card>

            <Card className="glass-mesh border-white/70">
              <CardContent className="flex items-center justify-between gap-4 p-6">
                <div>
                  <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">APIs prontas</p>
                  <p className="mt-2 text-3xl font-semibold">{projects.length}</p>
                </div>
                <MessageSquareMore className="h-8 w-8 text-accent" />
              </CardContent>
            </Card>

            <Card className="glass-mesh border-white/70">
              <CardContent className="flex items-center justify-between gap-4 p-6">
                <div>
                  <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">Upload pronto</p>
                  <p className="mt-2 text-3xl font-semibold">PDF / TXT / MD</p>
                </div>
                <Files className="h-8 w-8 text-primary" />
              </CardContent>
            </Card>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <div className="sm:col-span-2 xl:col-span-3">
            <PlatformSettingsPanel
              runtimeConfig={runtimeConfig}
              platformSettings={platformSettings}
              onUpdated={refreshProjects}
            />
          </div>

          {loading ? (
            <Card className="glass-mesh border-white/70 sm:col-span-2 xl:col-span-3">
              <CardContent className="p-8 text-center text-muted-foreground">Carregando projetos...</CardContent>
            </Card>
          ) : error ? (
            <Card className="glass-mesh border-white/70 sm:col-span-2 xl:col-span-3">
              <CardContent className="p-8 text-center text-destructive">{error}</CardContent>
            </Card>
          ) : projects.length > 0 ? (
            projects.map((project) => <ProjectCard key={project.id} project={project} />)
          ) : (
            <Card className="glass-mesh border-white/70 sm:col-span-2 xl:col-span-3">
              <CardContent className="grid min-h-64 place-items-center gap-3 p-8 text-center">
                <div className="space-y-3">
                  <p className="text-2xl font-semibold">Nenhum projeto criado ainda</p>
                  <p className="max-w-xl text-sm leading-7 text-muted-foreground">
                    Crie o primeiro projeto para liberar upload, ingestao vetorial e um endpoint publico dedicado para consultas externas.
                  </p>
                  <div>
                    <Button onClick={() => setWizardOpen(true)}>
                      <Plus className="h-4 w-4" />
                      Criar primeiro projeto
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </section>
      </div>

      <ProjectWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        onCreated={(project) => setProjects((current) => [project, ...current])}
        runtimeConfig={runtimeConfig}
      />
    </main>
  );
}
