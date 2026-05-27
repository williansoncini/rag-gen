"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Activity, ChevronLeft, Download, KeyRound, RefreshCcw } from "lucide-react";

import { ChatPlayground } from "@/components/chat-playground";
import { FileUpload } from "@/components/file-upload";
import { ProjectSettingsPanel } from "@/components/project-settings-panel";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getProject, getProjectExportUrl, getProjectProviderSettings, getPublicQueryEndpoint, getRuntimeConfig, listProjectFiles } from "@/lib/api";
import type { DocumentFile, Project, ProjectProviderSettings, RuntimeConfig } from "@/types";

type ProjectWorkspaceProps = {
  projectId: string;
};

export function ProjectWorkspace({ projectId }: ProjectWorkspaceProps) {
  const [project, setProject] = useState<Project | null>(null);
  const [files, setFiles] = useState<DocumentFile[]>([]);
  const [runtimeConfig, setRuntimeConfig] = useState<RuntimeConfig | null>(null);
  const [providerSettings, setProviderSettings] = useState<ProjectProviderSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshFiles = useCallback(async () => {
    setFiles(await listProjectFiles(projectId));
  }, [projectId]);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [projectData, fileData, runtimeData, providerData] = await Promise.all([
        getProject(projectId),
        listProjectFiles(projectId),
        getRuntimeConfig().catch(() => null),
        getProjectProviderSettings(projectId).catch(() => null),
      ]);
      setProject(projectData);
      setFiles(fileData);
      setRuntimeConfig(runtimeData);
      setProviderSettings(providerData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Falha ao carregar o projeto.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!files.some((file) => file.status === "PROCESSING")) {
      return;
    }

    const interval = window.setInterval(() => {
      void refreshFiles();
    }, 2500);

    return () => window.clearInterval(interval);
  }, [files, refreshFiles]);

  if (loading) {
    return (
      <main className="px-4 py-10 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl rounded-[2rem] border border-border/70 bg-card/80 p-10 text-center text-muted-foreground shadow-soft backdrop-blur">
          Carregando workspace do projeto...
        </div>
      </main>
    );
  }

  if (error || !project) {
    return (
      <main className="px-4 py-10 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl rounded-[2rem] border border-border/70 bg-card/80 p-10 text-center text-destructive shadow-soft backdrop-blur">
          {error || "Projeto nao encontrado."}
        </div>
      </main>
    );
  }

  return (
    <main className="px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-4">
            <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground">
              <ChevronLeft className="h-4 w-4" />
              Voltar ao dashboard
            </Link>
            <div className="space-y-3">
              <Badge variant="outline">Projeto RAG</Badge>
              <h1 className="text-4xl font-semibold tracking-tight">{project.name}</h1>
              <p className="max-w-3xl text-base leading-8 text-muted-foreground">
                {project.description || "Workspace de ingestao, retrieval e playground em tempo real."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link href={`/runs?projectId=${project.id}`} className={buttonVariants({ variant: "outline" })}>
              <Activity className="h-4 w-4" />
              Runs
            </Link>
            <a
              href={getProjectExportUrl(project.id, { includeFiles: false })}
              className={buttonVariants({ variant: "outline" })}
              title="Baixar zip com config, documentos, chunks e runs"
            >
              <Download className="h-4 w-4" />
              Export
            </a>
            <Button variant="outline" onClick={() => void refresh()}>
              <RefreshCcw className="h-4 w-4" />
              Atualizar dados
            </Button>
          </div>
        </div>

        <section className="grid gap-4 xl:grid-cols-3">
          <ProjectSettingsPanel
            project={project}
            runtimeConfig={runtimeConfig}
            providerSettings={providerSettings}
            onUpdated={setProject}
            onProviderSettingsUpdated={setProviderSettings}
          />

          <Card className="glass-mesh border-white/70">
            <CardHeader>
              <CardTitle>Endpoint publico</CardTitle>
              <CardDescription>Use este endpoint para integrar apps externas.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <div className="flex items-start gap-2 rounded-[1.3rem] bg-background/70 p-4 text-sm text-muted-foreground">
                <KeyRound className="mt-0.5 h-4 w-4 text-accent" />
                <code className="font-mono text-[11px] leading-6 text-foreground/80">{getPublicQueryEndpoint(project)}</code>
              </div>
              <div className="rounded-[1.3rem] border border-border/70 bg-card px-4 py-3 text-xs text-muted-foreground">
                POST com JSON: {`{"message":"...","stream":false}`}
              </div>
            </CardContent>
          </Card>
        </section>

        <section className="grid gap-6 xl:grid-cols-[0.92fr_1.08fr]">
          <FileUpload
            project={project}
            runtimeConfig={runtimeConfig}
            providerSettings={providerSettings}
            files={files}
            onUploaded={refreshFiles}
          />
          <ChatPlayground
            project={project}
            runtimeConfig={runtimeConfig}
            providerSettings={providerSettings}
          />
        </section>
      </div>
    </main>
  );
}
