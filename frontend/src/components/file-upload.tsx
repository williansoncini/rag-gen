"use client";

import { useState, useTransition } from "react";
import { FileText, UploadCloud } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { uploadProjectFiles } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { DocumentFile } from "@/types";

type FileUploadProps = {
  projectId: string;
  files: DocumentFile[];
  onUploaded: () => void | Promise<void>;
};

function statusVariant(status: DocumentFile["status"]) {
  if (status === "COMPLETED") {
    return "success" as const;
  }
  if (status === "FAILED") {
    return "destructive" as const;
  }
  return "warning" as const;
}

export function FileUpload({ projectId, files, onUploaded }: FileUploadProps) {
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const processedFiles = files.filter((file) => file.status !== "PROCESSING").length;
  const progressValue = files.length > 0 ? Math.round((processedFiles / files.length) * 100) : 0;

  function queueFiles(fileList: FileList | null) {
    if (!fileList) {
      return;
    }
    const accepted = Array.from(fileList).filter((file) => /\.(pdf|txt|md|markdown)$/i.test(file.name));
    setQueuedFiles((current) => [...current, ...accepted]);
  }

  function handleUpload() {
    if (queuedFiles.length === 0) {
      return;
    }

    setError(null);
    startTransition(() => {
      void (async () => {
        try {
          await uploadProjectFiles(projectId, queuedFiles);
          setQueuedFiles([]);
          await onUploaded();
        } catch (uploadError) {
          setError(uploadError instanceof Error ? uploadError.message : "Falha no upload.");
        }
      })();
    });
  }

  return (
    <Card className="glass-mesh border-white/70">
      <CardHeader>
        <CardTitle>Ingestion Area</CardTitle>
        <CardDescription>Arraste PDFs, TXT ou Markdown e acompanhe o processamento no backend.</CardDescription>
      </CardHeader>

      <CardContent className="grid gap-5">
        <label
          className={cn(
            "flex min-h-52 cursor-pointer flex-col items-center justify-center gap-3 rounded-[1.6rem] border border-dashed border-border bg-background/70 px-6 py-8 text-center transition",
            isDragging && "border-primary bg-primary/10",
          )}
          onDragEnter={() => setIsDragging(true)}
          onDragLeave={() => setIsDragging(false)}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            queueFiles(event.dataTransfer.files);
          }}
        >
          <UploadCloud className="h-10 w-10 text-primary" />
          <div className="space-y-2">
            <p className="text-lg font-semibold">Solte arquivos aqui ou clique para escolher</p>
            <p className="text-sm text-muted-foreground">Formatos suportados: PDF, TXT e Markdown.</p>
          </div>
          <input className="hidden" multiple type="file" onChange={(event) => queueFiles(event.target.files)} />
        </label>

        {queuedFiles.length > 0 ? (
          <div className="rounded-[1.4rem] border border-border/70 bg-background/70 p-4">
            <div className="mb-3 flex items-center justify-between gap-4">
              <p className="text-sm font-medium">Fila pronta para upload</p>
              <Button disabled={isPending} onClick={handleUpload} size="sm">
                {isPending ? "Enviando..." : `Enviar ${queuedFiles.length} arquivo(s)`}
              </Button>
            </div>
            <div className="grid gap-2 text-sm text-muted-foreground">
              {queuedFiles.map((file) => (
                <div key={`${file.name}-${file.size}`} className="flex items-center gap-2 rounded-xl bg-card px-3 py-2">
                  <FileText className="h-4 w-4 text-primary" />
                  <span>{file.name}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="grid gap-3 rounded-[1.4rem] border border-border/70 bg-background/70 p-4">
          <div className="flex items-center justify-between gap-4 text-sm">
            <span className="font-medium">Processamento dos documentos</span>
            <span className="text-muted-foreground">
              {processedFiles}/{files.length || 0} concluido(s)
            </span>
          </div>
          <Progress value={progressValue} />
          <div className="grid gap-2">
            {files.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum documento enviado ainda.</p>
            ) : (
              files.map((file) => (
                <div key={file.id} className="flex items-center justify-between gap-3 rounded-xl bg-card px-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{file.filename}</p>
                    <p className="truncate text-muted-foreground">{new Date(file.created_at).toLocaleString("pt-BR")}</p>
                  </div>
                  <Badge variant={statusVariant(file.status)}>{file.status}</Badge>
                </div>
              ))
            )}
          </div>
        </div>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
