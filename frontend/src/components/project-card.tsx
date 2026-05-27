import Link from "next/link";
import { ArrowUpRight, KeyRound, Layers3 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getPublicQueryEndpoint } from "@/lib/api";
import type { Project } from "@/types";

type ProjectCardProps = {
  project: Project;
};

export function ProjectCard({ project }: ProjectCardProps) {
  return (
    <Link href={`/projects/${project.id}`} className="group block h-full min-w-0">
      <Card className="h-full w-full min-w-0 overflow-hidden transition-colors group-hover:border-primary/50">
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <CardTitle className="truncate">{project.name}</CardTitle>
              <CardDescription className="mt-1 line-clamp-2 min-h-9">
                {project.description || "Projeto pronto para ingestão e testes no playground."}
              </CardDescription>
            </div>
            <div className="rounded-md border border-border bg-background p-1.5 text-muted-foreground transition group-hover:border-primary group-hover:text-primary">
              <ArrowUpRight className="h-4 w-4" />
            </div>
          </div>
        </CardHeader>

        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="outline">{project.llm_model}</Badge>
            <Badge variant="secondary">{project.embedding_model}</Badge>
          </div>

          <div className="grid min-w-0 gap-2 rounded-md border border-border bg-background/40 p-3 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <Layers3 className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                Chunk {project.chunk_size} · overlap {project.chunk_overlap}
              </span>
            </div>
            <div className="flex items-start gap-2">
              <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <code className="block min-w-0 flex-1 break-all font-mono text-[11px] leading-relaxed text-foreground/80 line-clamp-2">
                {getPublicQueryEndpoint(project)}
              </code>
            </div>
          </div>

          <p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Criado em {new Date(project.created_at).toLocaleDateString("pt-BR")}
          </p>
        </CardContent>
      </Card>
    </Link>
  );
}
