"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Activity, Download, FileText, KeyRound, MessageSquare, Network, RefreshCcw, Settings } from "lucide-react";

import { ChatPlayground } from "@/components/chat-playground";
import { FileUpload } from "@/components/file-upload";
import { ProjectSettingsPanel } from "@/components/project-settings-panel";
import { VectorMap } from "@/components/vector-map";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  getProject,
  getProjectExportUrl,
  getProjectProviderSettings,
  getPublicQueryEndpoint,
  getRuntimeConfig,
  listProjectFiles,
} from "@/lib/api";
import type { DocumentFile, Project, ProjectProviderSettings, RuntimeConfig } from "@/types";

type Tab = "documents" | "playground" | "settings" | "vectors";

const TABS: { id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "documents", label: "Documentos", icon: FileText },
  { id: "playground", label: "Playground", icon: MessageSquare },
  { id: "vectors", label: "Mapa de Vetores", icon: Network },
  { id: "settings", label: "Configurações", icon: Settings },
];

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
  const [tab, setTab] = useState<Tab>("documents");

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
      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <Card>
          <CardContent className="p-10 text-center text-sm text-muted-foreground">
            Carregando workspace do projeto…
          </CardContent>
        </Card>
      </main>
    );
  }

  if (error || !project) {
    return (
      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <Card className="border-destructive/40">
          <CardContent className="p-10 text-center text-sm text-destructive">
            {error || "Projeto não encontrado."}
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">Projeto</Badge>
            <Badge variant="secondary">{project.llm_model}</Badge>
          </div>
          <h1 className="truncate text-2xl font-semibold tracking-tight">{project.name}</h1>
          <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
            {project.description || "Workspace de ingestão, retrieval e playground em tempo real."}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href={`/runs?projectId=${project.id}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Activity className="h-4 w-4" />
            Runs
          </Link>
          <a
            href={getProjectExportUrl(project.id, { includeFiles: false })}
            className={buttonVariants({ variant: "outline", size: "sm" })}
            title="Baixar zip com config, documentos, chunks e runs"
          >
            <Download className="h-4 w-4" />
            Export
          </a>
          <Button variant="outline" size="sm" onClick={() => void refresh()}>
            <RefreshCcw className="h-4 w-4" />
            Atualizar
          </Button>
        </div>
      </header>

      <div className="mb-6 inline-flex rounded-md border border-border bg-card p-1">
        {TABS.map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => setTab(entry.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-sm px-3 py-1.5 text-sm font-medium transition",
                active
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
              {entry.label}
            </button>
          );
        })}
      </div>

      {tab === "documents" && (
        <FileUpload
          project={project}
          runtimeConfig={runtimeConfig}
          providerSettings={providerSettings}
          files={files}
          onUploaded={refreshFiles}
        />
      )}

      {tab === "playground" && (
        <ChatPlayground
          project={project}
          runtimeConfig={runtimeConfig}
          providerSettings={providerSettings}
        />
      )}

      {tab === "vectors" && <VectorMap projectId={project.id} />}

      {tab === "settings" && (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="xl:col-span-2">
            <ProjectSettingsPanel
              project={project}
              runtimeConfig={runtimeConfig}
              providerSettings={providerSettings}
              onUpdated={setProject}
              onProviderSettingsUpdated={setProviderSettings}
            />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Endpoint público</CardTitle>
              <CardDescription>Use este endpoint para integrar apps externas.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <div className="flex items-start gap-2 rounded-md border border-border bg-background/40 p-3 text-xs text-muted-foreground">
                <KeyRound className="mt-0.5 h-3.5 w-3.5 text-primary" />
                <code className="font-mono text-[11px] leading-5 text-foreground/80 break-all">
                  {getPublicQueryEndpoint(project)}
                </code>
              </div>
              <div className="rounded-md border border-border bg-background/40 px-3 py-2 text-xs text-muted-foreground">
                POST com JSON: <code className="font-mono">{`{"message":"...","stream":false}`}</code>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </main>
  );
}
