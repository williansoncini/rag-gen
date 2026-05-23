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
    <Link href={`/projects/${project.id}`} className="group block h-full">
      <Card className="glass-mesh h-full border-white/70 transition duration-200 group-hover:-translate-y-1 group-hover:border-primary/40">
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle>{project.name}</CardTitle>
              <CardDescription className="mt-2 line-clamp-2 min-h-10">
                {project.description || "Projeto pronto para ingestao e testes no playground integrado."}
              </CardDescription>
            </div>
            <div className="rounded-full border border-border bg-background/60 p-2 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
              <ArrowUpRight className="h-4 w-4" />
            </div>
          </div>
        </CardHeader>

        <CardContent className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">{project.llm_model}</Badge>
            <Badge variant="secondary">{project.embedding_model}</Badge>
          </div>

          <div className="grid gap-3 rounded-[1.4rem] bg-background/70 p-4 text-sm text-muted-foreground">
            <div className="flex items-center gap-2">
              <Layers3 className="h-4 w-4 text-primary" />
              <span>
                Chunk {project.chunk_size} / overlap {project.chunk_overlap}
              </span>
            </div>
            <div className="flex items-start gap-2">
              <KeyRound className="mt-0.5 h-4 w-4 text-accent" />
              <code className="font-mono text-[11px] leading-relaxed text-foreground/80">
                {getPublicQueryEndpoint(project)}
              </code>
            </div>
          </div>

          <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">
            Criado em {new Date(project.created_at).toLocaleDateString("pt-BR")}
          </p>
        </CardContent>
      </Card>
    </Link>
  );
}
