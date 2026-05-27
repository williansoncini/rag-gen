"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, ChevronLeft, Download, Filter, RefreshCcw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getRunArtifact, getRunDetail, listProjects, listRuns } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  Project,
  RunArtifact,
  RunDetail,
  RunKind,
  RunStatus,
  RunSummary,
} from "@/types";

type RunsExplorerProps = {
  initialProjectId?: string;
};

const ALL_VALUE = "__all__";

const KIND_LABEL: Record<RunKind, string> = {
  INGESTION: "Ingestao",
  QUERY: "Query",
  REINDEX: "Reindex",
  EVAL: "Avaliacao",
};

const STATUS_BADGE: Record<RunStatus, { label: string; className: string }> = {
  RUNNING: { label: "rodando", className: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  SUCCEEDED: { label: "sucesso", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  FAILED: { label: "falhou", className: "bg-destructive/15 text-destructive" },
};

function formatDuration(ms: number | null): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(2)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes}m${rest.toString().padStart(2, "0")}s`;
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString();
  } catch {
    return value;
  }
}

function downloadJson(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function RunsExplorer({ initialProjectId }: RunsExplorerProps) {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projectFilter, setProjectFilter] = useState<string>(initialProjectId ?? ALL_VALUE);
  const [kindFilter, setKindFilter] = useState<string>(ALL_VALUE);
  const [statusFilter, setStatusFilter] = useState<string>(ALL_VALUE);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [artifactCache, setArtifactCache] = useState<Record<string, unknown>>({});
  const [openArtifacts, setOpenArtifacts] = useState<Record<string, boolean>>({});

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((project) => map.set(project.id, project));
    return map;
  }, [projects]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const filters: Parameters<typeof listRuns>[0] = { limit: 100 };
      if (projectFilter !== ALL_VALUE) filters.project_id = projectFilter;
      if (kindFilter !== ALL_VALUE) filters.kind = kindFilter as RunKind;
      if (statusFilter !== ALL_VALUE) filters.status = statusFilter as RunStatus;
      const [runsData, projectData] = await Promise.all([
        listRuns(filters),
        projects.length ? Promise.resolve(projects) : listProjects().catch(() => [] as Project[]),
      ]);
      setRuns(runsData);
      if (!projects.length) setProjects(projectData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Falha ao carregar runs.");
    } finally {
      setLoading(false);
    }
  }, [projectFilter, kindFilter, statusFilter, projects]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!selectedRunId) {
      setDetail(null);
      setArtifactCache({});
      setOpenArtifacts({});
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    setArtifactCache({});
    setOpenArtifacts({});
    getRunDetail(selectedRunId)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((loadError) => {
        if (!cancelled) {
          setDetailError(
            loadError instanceof Error ? loadError.message : "Falha ao carregar detalhe da run.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedRunId]);

  // Auto-refresh while a RUNNING run is being viewed
  useEffect(() => {
    if (!detail || detail.status !== "RUNNING") return;
    const interval = window.setInterval(() => {
      getRunDetail(detail.id).then(setDetail).catch(() => {});
    }, 2500);
    return () => window.clearInterval(interval);
  }, [detail]);

  async function toggleArtifact(runId: string, artifact: RunArtifact) {
    const key = artifact.id;
    setOpenArtifacts((current) => ({ ...current, [key]: !current[key] }));
    if (artifactCache[key] !== undefined || !artifact.has_inline) return;
    try {
      const payload = await getRunArtifact(runId, artifact.kind);
      setArtifactCache((current) => ({ ...current, [key]: payload }));
    } catch (loadError) {
      setArtifactCache((current) => ({
        ...current,
        [key]: { error: loadError instanceof Error ? loadError.message : String(loadError) },
      }));
    }
  }

  async function handleDownloadArtifact(runId: string, artifact: RunArtifact) {
    let payload = artifactCache[artifact.id];
    if (payload === undefined) {
      payload = await getRunArtifact(runId, artifact.kind);
      setArtifactCache((current) => ({ ...current, [artifact.id]: payload }));
    }
    downloadJson(`run-${runId}-${artifact.kind}.json`, payload);
  }

  function handleDownloadRunDetail() {
    if (!detail) return;
    downloadJson(`run-${detail.id}.json`, detail);
  }

  return (
    <main className="px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-3">
            <Link
              href={initialProjectId ? `/projects/${initialProjectId}` : "/"}
              className="inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
              {initialProjectId ? "Voltar ao projeto" : "Voltar ao dashboard"}
            </Link>
            <div className="space-y-2">
              <Badge variant="outline" className="gap-1">
                <Activity className="h-3 w-3" /> Observability
              </Badge>
              <h1 className="text-3xl font-semibold tracking-tight">Runs</h1>
              <p className="max-w-2xl text-sm leading-7 text-muted-foreground">
                Timeline completa de ingestoes, queries e reindex. Cada run guarda config snapshot,
                eventos por fase, metricas e artefatos (chunks, sources, debug, resposta) prontos
                para inspecao e export.
              </p>
            </div>
          </div>
          <Button variant="outline" onClick={() => void refresh()}>
            <RefreshCcw className="h-4 w-4" />
            Atualizar
          </Button>
        </div>

        <Card className="border-border/70">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Filter className="h-4 w-4 text-muted-foreground" /> Filtros
            </CardTitle>
            <CardDescription>Refine a lista por projeto, tipo de operacao ou status.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">Projeto</span>
              <Select value={projectFilter} onValueChange={setProjectFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Todos os projetos</SelectItem>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">Tipo</span>
              <Select value={kindFilter} onValueChange={setKindFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Todos os tipos</SelectItem>
                  {(Object.keys(KIND_LABEL) as RunKind[]).map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {KIND_LABEL[kind]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">Status</span>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Todos</SelectItem>
                  {(Object.keys(STATUS_BADGE) as RunStatus[]).map((status) => (
                    <SelectItem key={status} value={status}>
                      {STATUS_BADGE[status].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        <section className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
          <Card className="border-border/70">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{runs.length} run(s)</CardTitle>
              <CardDescription>Ordenadas por inicio (mais recentes primeiro).</CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              {loading ? (
                <div className="px-6 py-10 text-center text-sm text-muted-foreground">
                  Carregando runs...
                </div>
              ) : error ? (
                <div className="px-6 py-10 text-center text-sm text-destructive">{error}</div>
              ) : runs.length === 0 ? (
                <div className="px-6 py-10 text-center text-sm text-muted-foreground">
                  Nenhuma run encontrada. Rode uma ingestao ou um chat para gerar telemetria.
                </div>
              ) : (
                <ul className="divide-y divide-border/60">
                  {runs.map((run) => {
                    const badge = STATUS_BADGE[run.status];
                    const project = run.project_id ? projectMap.get(run.project_id) : undefined;
                    const isSelected = run.id === selectedRunId;
                    return (
                      <li key={run.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedRunId(run.id)}
                          className={cn(
                            "flex w-full flex-col gap-2 px-6 py-3 text-left transition hover:bg-muted/40",
                            isSelected && "bg-muted/60",
                          )}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline">{KIND_LABEL[run.kind]}</Badge>
                            <Badge className={cn("border-transparent", badge.className)}>
                              {badge.label}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {formatDuration(run.duration_ms)}
                            </span>
                            {project ? (
                              <span className="text-xs text-muted-foreground">· {project.name}</span>
                            ) : null}
                          </div>
                          <p className="line-clamp-2 text-sm text-foreground/90">
                            {run.summary ?? <span className="text-muted-foreground">(sem summary)</span>}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatDate(run.started_at)} · id {run.id.slice(0, 8)}
                          </p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
              <div>
                <CardTitle className="text-base">Detalhe da run</CardTitle>
                <CardDescription>
                  {selectedRunId ? "Timeline, metricas, config e artefatos." : "Selecione uma run na lista."}
                </CardDescription>
              </div>
              {detail ? (
                <Button size="sm" variant="outline" onClick={handleDownloadRunDetail}>
                  <Download className="h-4 w-4" /> JSON
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {!selectedRunId ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  Clique em uma run para ver os detalhes.
                </div>
              ) : detailLoading && !detail ? (
                <div className="py-10 text-center text-sm text-muted-foreground">Carregando...</div>
              ) : detailError ? (
                <div className="py-10 text-center text-sm text-destructive">{detailError}</div>
              ) : detail ? (
                <RunDetailView
                  detail={detail}
                  artifactCache={artifactCache}
                  openArtifacts={openArtifacts}
                  onToggleArtifact={(artifact) => void toggleArtifact(detail.id, artifact)}
                  onDownloadArtifact={(artifact) => void handleDownloadArtifact(detail.id, artifact)}
                  onSelectRun={(runId) => setSelectedRunId(runId)}
                />
              ) : null}
            </CardContent>
          </Card>
        </section>
      </div>
    </main>
  );
}

type RunDetailViewProps = {
  detail: RunDetail;
  artifactCache: Record<string, unknown>;
  openArtifacts: Record<string, boolean>;
  onToggleArtifact: (artifact: RunArtifact) => void;
  onDownloadArtifact: (artifact: RunArtifact) => void;
  onSelectRun: (runId: string) => void;
};

function RunDetailView({
  detail,
  artifactCache,
  openArtifacts,
  onToggleArtifact,
  onDownloadArtifact,
  onSelectRun,
}: RunDetailViewProps) {
  const [children, setChildren] = useState<RunSummary[]>([]);
  const [childrenLoading, setChildrenLoading] = useState(false);

  useEffect(() => {
    // Fetch child runs for parent-style operations (REINDEX, EVAL).
    if (detail.kind !== "REINDEX" && detail.kind !== "EVAL") {
      setChildren([]);
      return;
    }
    let cancelled = false;
    setChildrenLoading(true);
    listRuns({ parent_run_id: detail.id, limit: 200 })
      .then((data) => {
        if (!cancelled) setChildren(data);
      })
      .catch(() => {
        if (!cancelled) setChildren([]);
      })
      .finally(() => {
        if (!cancelled) setChildrenLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detail.id, detail.kind]);
  const badge = STATUS_BADGE[detail.status];
  const metricEntries = detail.metrics ? Object.entries(detail.metrics) : [];
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{KIND_LABEL[detail.kind]}</Badge>
          <Badge className={cn("border-transparent", badge.className)}>{badge.label}</Badge>
          <span className="text-xs text-muted-foreground">
            {formatDuration(detail.duration_ms)}
          </span>
        </div>
        <p className="text-sm text-foreground/90">
          {detail.summary ?? <span className="text-muted-foreground">(sem summary)</span>}
        </p>
        {detail.error_message ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {detail.error_message}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          inicio {formatDate(detail.started_at)} · fim {formatDate(detail.finished_at)} · id {detail.id}
        </p>
        {detail.parent_run_id ? (
          <p className="text-xs">
            <button
              type="button"
              onClick={() => onSelectRun(detail.parent_run_id!)}
              className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              ↑ run pai {detail.parent_run_id.slice(0, 8)}
            </button>
          </p>
        ) : null}
      </div>

      {(detail.kind === "REINDEX" || detail.kind === "EVAL") ? (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Child runs {childrenLoading ? "(carregando...)" : `(${children.length})`}
          </h3>
          {children.length === 0 && !childrenLoading ? (
            <p className="text-xs text-muted-foreground">Nenhuma run filha registrada.</p>
          ) : (
            <ul className="space-y-1">
              {children.map((child) => {
                const childBadge = STATUS_BADGE[child.status];
                return (
                  <li key={child.id}>
                    <button
                      type="button"
                      onClick={() => onSelectRun(child.id)}
                      className="flex w-full items-center gap-2 rounded-md border border-border/60 bg-muted/20 px-3 py-2 text-left text-xs transition hover:bg-muted/50"
                    >
                      <Badge variant="outline" className="text-[10px]">
                        {KIND_LABEL[child.kind]}
                      </Badge>
                      <Badge className={cn("border-transparent text-[10px]", childBadge.className)}>
                        {childBadge.label}
                      </Badge>
                      <span className="truncate text-foreground/90">
                        {child.summary ?? "(sem summary)"}
                      </span>
                      <span className="ml-auto whitespace-nowrap text-muted-foreground">
                        {formatDuration(child.duration_ms)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      {metricEntries.length ? (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Metricas
          </h3>
          <dl className="grid gap-2 sm:grid-cols-2">
            {metricEntries.map(([key, value]) => (
              <div
                key={key}
                className="rounded-md border border-border/60 bg-muted/30 px-3 py-2"
              >
                <dt className="text-xs uppercase tracking-wider text-muted-foreground">{key}</dt>
                <dd className="font-mono text-sm">{String(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {detail.config_snapshot ? (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Config snapshot
          </h3>
          <pre className="max-h-48 overflow-auto rounded-md border border-border/60 bg-muted/30 p-3 text-[11px] leading-5">
            {JSON.stringify(detail.config_snapshot, null, 2)}
          </pre>
        </section>
      ) : null}

      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Timeline ({detail.events.length})
        </h3>
        {detail.events.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sem eventos registrados.</p>
        ) : (
          <ol className="space-y-2">
            {detail.events.map((event) => (
              <li
                key={event.id}
                className="rounded-md border border-border/60 bg-muted/20 px-3 py-2"
              >
                <div className="flex flex-wrap items-baseline gap-2 text-xs">
                  <span className="font-mono text-muted-foreground">#{event.seq}</span>
                  <Badge variant="outline" className="text-[10px]">
                    {event.phase}
                  </Badge>
                  <span
                    className={cn(
                      "text-[10px] uppercase tracking-wider",
                      event.level === "error" && "text-destructive",
                      event.level === "warn" && "text-amber-600 dark:text-amber-400",
                      event.level === "info" && "text-muted-foreground",
                    )}
                  >
                    {event.level}
                  </span>
                  <span className="ml-auto text-[10px] text-muted-foreground">
                    {formatDate(event.ts)}
                  </span>
                </div>
                <p className="mt-1 text-sm text-foreground/90">{event.message}</p>
                {event.data && Object.keys(event.data).length > 0 ? (
                  <pre className="mt-1 max-h-40 overflow-auto rounded bg-background/60 p-2 text-[11px] leading-5">
                    {JSON.stringify(event.data, null, 2)}
                  </pre>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Artefatos ({detail.artifacts.length})
        </h3>
        {detail.artifacts.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sem artefatos.</p>
        ) : (
          <ul className="space-y-2">
            {detail.artifacts.map((artifact) => {
              const isOpen = !!openArtifacts[artifact.id];
              const payload = artifactCache[artifact.id];
              return (
                <li
                  key={artifact.id}
                  className="rounded-md border border-border/60 bg-muted/20"
                >
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <Badge variant="outline" className="text-[10px]">
                      {artifact.kind}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {artifact.mime} · {artifact.size_bytes} bytes
                    </span>
                    <div className="ml-auto flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!artifact.has_inline}
                        onClick={() => onToggleArtifact(artifact)}
                      >
                        {isOpen ? "Fechar" : "Inspecionar"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!artifact.has_inline}
                        onClick={() => onDownloadArtifact(artifact)}
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  {isOpen ? (
                    <pre className="max-h-72 overflow-auto border-t border-border/60 p-3 text-[11px] leading-5">
                      {payload === undefined
                        ? "Carregando..."
                        : JSON.stringify(payload, null, 2)}
                    </pre>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
