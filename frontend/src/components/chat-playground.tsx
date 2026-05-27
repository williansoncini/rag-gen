"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, Bug, Copy, SendHorizontal, Sparkles, UserRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { streamProjectChat } from "@/lib/api";
import { cn, getModelSelectionReadiness } from "@/lib/utils";
import type { ChatDebug, ChatMessage, Project, ProjectProviderSettings, RetrievalMode, RuntimeConfig, SourceCitation } from "@/types";

type ChatPlaygroundProps = {
  project: Project;
  runtimeConfig: RuntimeConfig | null;
  providerSettings: ProjectProviderSettings | null;
};

export function ChatPlayground({ project, runtimeConfig, providerSettings }: ChatPlaygroundProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [retrievalMode, setRetrievalMode] = useState<RetrievalMode>("semantic");
  const [topK, setTopK] = useState(8);
  const [copiedDebugMessageId, setCopiedDebugMessageId] = useState<string | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const latestDebugMessage = [...messages].reverse().find((message) => message.role === "assistant" && message.debug);
  const readiness = getModelSelectionReadiness(
    project.llm_model,
    project.embedding_model,
    runtimeConfig,
    providerSettings,
  );

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    viewport.scrollTo({ top: viewport.scrollHeight, behavior: "smooth" });
  }, [messages]);

  function updateAssistantMessage(messageId: string, updater: (message: ChatMessage) => ChatMessage) {
    setMessages((current) => current.map((message) => (message.id === messageId ? updater(message) : message)));
  }

  async function handleCopyDebug(messageId: string, debug: ChatDebug) {
    await navigator.clipboard.writeText(JSON.stringify(debug, null, 2));
    setCopiedDebugMessageId(messageId);
    window.setTimeout(() => {
      setCopiedDebugMessageId((current) => (current === messageId ? null : current));
    }, 1600);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!readiness.ready) {
      setError(readiness.message ?? "O projeto ainda nao esta pronto para consultas.");
      return;
    }
    if (!input.trim() || isStreaming) {
      return;
    }

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: input.trim(),
    };
    const assistantId = crypto.randomUUID();
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      sources: [],
      debug: undefined,
    };

    const outgoingMessage = input.trim();
    setInput("");
    setError(null);
    setIsStreaming(true);
    setMessages((current) => [...current, userMessage, assistantPlaceholder]);

    try {
      await streamProjectChat(
        project.id,
        {
          message: outgoingMessage,
          session_id: sessionId,
          retrieval_mode: retrievalMode,
          top_k: topK,
          include_debug: true,
        },
        {
          onMeta: (nextSessionId) => {
            setSessionId(nextSessionId);
          },
          onToken: (token) => {
            updateAssistantMessage(assistantId, (message) => ({
              ...message,
              content: `${message.content}${token}`,
            }));
          },
          onSources: (sources) => {
            updateAssistantMessage(assistantId, (message) => ({
              ...message,
              sources,
            }));
          },
          onDebug: (debug) => {
            updateAssistantMessage(assistantId, (message) => ({
              ...message,
              debug,
            }));
          },
          onDone: () => {
            setIsStreaming(false);
          },
          onError: (streamError) => {
            setError(streamError);
            setIsStreaming(false);
          },
        },
      );
    } catch (streamError) {
      const message = streamError instanceof Error ? streamError.message : "Falha ao consultar o playground.";
      setError(message);
      updateAssistantMessage(assistantId, (assistantMessage) => ({
        ...assistantMessage,
        content: assistantMessage.content || "Nao foi possivel gerar uma resposta.",
      }));
    } finally {
      setIsStreaming(false);
    }
  }

  return (
    <Card className="glass-mesh flex min-h-[42rem] flex-col border-white/70">
      <CardHeader>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <CardTitle>Playground</CardTitle>
            <CardDescription>Converse com o indice vetorial e visualize as citacoes recuperadas.</CardDescription>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="min-w-44">
              <Select value={retrievalMode} onValueChange={(value: RetrievalMode) => setRetrievalMode(value)}>
                <SelectTrigger>
                  <SelectValue placeholder="Retrieval mode" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="semantic">Semantico</SelectItem>
                  <SelectItem value="hybrid">Hibrido</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-32">
              <Select value={String(topK)} onValueChange={(value) => setTopK(Number(value))}>
                <SelectTrigger>
                  <SelectValue placeholder="Top K" />
                </SelectTrigger>
                <SelectContent>
                  {[4, 6, 8, 10, 12].map((value) => (
                    <SelectItem key={value} value={String(value)}>
                      Top {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">Sessao {sessionId ? sessionId.slice(0, 8) : "nova"}</Badge>
          <Badge variant="outline">Top K {topK}</Badge>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!latestDebugMessage?.debug}
            onClick={() => latestDebugMessage?.debug ? void handleCopyDebug(latestDebugMessage.id, latestDebugMessage.debug) : undefined}
          >
            <Copy className="h-4 w-4" />
            {copiedDebugMessageId === latestDebugMessage?.id ? "Debug copiado" : "Exportar ultimo debug"}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-4">
        {!readiness.ready ? (
          <div className="rounded-[1.4rem] border border-amber-300/70 bg-amber-50/80 p-4 text-sm text-amber-950">
            <p className="font-medium text-foreground">Playground aguardando configuracao do provider</p>
            <p className="mt-1">{readiness.message}</p>
          </div>
        ) : null}

        <div
          ref={viewportRef}
          className="flex-1 space-y-4 overflow-y-auto rounded-[1.5rem] border border-border/70 bg-background/70 p-4"
        >
          {messages.length === 0 ? (
            <div className="flex h-full min-h-64 flex-col items-center justify-center gap-4 text-center">
              <div className="rounded-full bg-primary/12 p-4 text-primary">
                <Sparkles className="h-8 w-8" />
              </div>
              <div className="space-y-2">
                <p className="text-lg font-semibold">Teste seu RAG assim que houver documentos ingeridos</p>
                <p className="max-w-xl text-sm text-muted-foreground">
                  Pergunte sobre conceitos, procedimentos ou fatos presentes nos arquivos. As fontes usadas serao listadas ao final de cada resposta.
                </p>
              </div>
            </div>
          ) : (
            messages.map((message) => (
              <div
                key={message.id}
                className={cn(
                  "flex gap-3",
                  message.role === "assistant" ? "justify-start" : "justify-end",
                )}
              >
                {message.role === "assistant" ? (
                  <div className="mt-1 rounded-full bg-primary/12 p-2 text-primary">
                    <Bot className="h-4 w-4" />
                  </div>
                ) : null}

                <div
                  className={cn(
                    "max-w-[88%] rounded-[1.5rem] px-4 py-3 text-sm leading-7 shadow-sm",
                    message.role === "assistant"
                      ? "bg-card text-card-foreground"
                      : "bg-primary text-primary-foreground",
                  )}
                >
                  <p className="whitespace-pre-wrap">{message.content || (isStreaming ? "Pensando..." : "")}</p>

                  {message.sources && message.sources.length > 0 ? (
                    <div className="mt-4 grid gap-2 rounded-[1.25rem] bg-background/70 p-3 text-foreground">
                      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-muted-foreground">Sources</p>
                      {message.sources.map((source: SourceCitation, index) => (
                        <div key={`${source.document_file_id ?? source.filename}-${index}`} className="rounded-xl border border-border/70 bg-card px-3 py-3">
                          <div className="mb-1 flex items-center justify-between gap-3 text-xs uppercase tracking-[0.18em] text-muted-foreground">
                            <span>{source.filename || "Documento"}</span>
                            <span>score {source.score.toFixed(2)}</span>
                          </div>
                          <div className="mb-2 flex flex-wrap gap-2 text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                            <span>{source.page_number ? `pagina ${source.page_number}` : "pagina nao informada"}</span>
                            <span>sem {source.semantic_score?.toFixed(2) ?? "n/a"}</span>
                            <span>lex {source.lexical_score?.toFixed(2) ?? "n/a"}</span>
                            <span>info {source.information_score?.toFixed(2) ?? "n/a"}</span>
                            {source.low_information ? <span>baixo contexto</span> : null}
                          </div>
                          <p className="line-clamp-4 text-sm leading-6">{source.excerpt}</p>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {message.debug ? (
                    <details className="mt-4 rounded-[1.25rem] border border-border/70 bg-background/70 p-3 text-foreground">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-semibold uppercase tracking-[0.22em] text-muted-foreground">
                        <span className="inline-flex items-center gap-2">
                          <Bug className="h-4 w-4" />
                          Diagnostico do retrieval
                        </span>
                        <span>{message.debug.selected_count}/{message.debug.raw_candidate_count} selecionados</span>
                      </summary>

                      <div className="mt-3 grid gap-3 text-sm">
                        <div className="flex flex-wrap gap-2 text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                          <Badge variant="outline">mode {message.debug.retrieval_mode}</Badge>
                          <Badge variant="outline">query {message.debug.query_mode}</Badge>
                          <Badge variant="outline">pool {message.debug.candidate_pool_size}</Badge>
                          <Badge variant={message.debug.answer_guard_triggered ? "warning" : "outline"}>
                            {message.debug.answer_guard_triggered ? "fallback do llm" : "resposta com contexto"}
                          </Badge>
                          {message.debug.no_evidence_reason ? <Badge variant="destructive">{message.debug.no_evidence_reason}</Badge> : null}
                        </div>

                        <div className="rounded-xl border border-border/70 bg-card px-3 py-3">
                          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Query terms</p>
                          <p className="mt-2 break-words text-sm">{message.debug.query_terms.join(", ") || "nenhum termo relevante"}</p>
                        </div>

                        <div className="grid gap-2 rounded-xl border border-border/70 bg-card px-3 py-3">
                          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Top candidates</p>
                          {message.debug.top_candidates.map((candidate, index) => (
                            <div key={`${candidate.document_file_id ?? candidate.filename}-${index}`} className="rounded-lg border border-border/70 bg-background/70 px-3 py-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs uppercase tracking-[0.16em] text-muted-foreground">
                                <span>{candidate.filename || "Documento"}</span>
                                <span>{candidate.selected ? "selected" : candidate.rejection_reason || "ignored"}</span>
                              </div>
                              <div className="mt-2 flex flex-wrap gap-2 text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                                <span>score {candidate.score.toFixed(2)}</span>
                                <span>sem {candidate.semantic_score?.toFixed(2) ?? "n/a"}</span>
                                <span>lex {candidate.lexical_score?.toFixed(2) ?? "n/a"}</span>
                                <span>info {candidate.information_score?.toFixed(2) ?? "n/a"}</span>
                                <span>chars {candidate.content_length}</span>
                              </div>
                              <p className="mt-2 line-clamp-4 text-sm leading-6">{candidate.excerpt}</p>
                            </div>
                          ))}
                        </div>

                        <div className="grid gap-2 rounded-xl border border-border/70 bg-card px-3 py-3">
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Debug JSON</p>
                            <Button type="button" size="sm" variant="outline" onClick={() => void handleCopyDebug(message.id, message.debug!)}>
                              <Copy className="h-4 w-4" />
                              {copiedDebugMessageId === message.id ? "Copiado" : "Copiar"}
                            </Button>
                          </div>
                          <pre className="overflow-x-auto whitespace-pre-wrap break-words text-xs leading-6 text-muted-foreground">
                            {JSON.stringify(message.debug, null, 2)}
                          </pre>
                        </div>
                      </div>
                    </details>
                  ) : null}
                </div>

                {message.role === "user" ? (
                  <div className="mt-1 rounded-full bg-background p-2 text-foreground">
                    <UserRound className="h-4 w-4" />
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>

        <form className="grid gap-3" onSubmit={handleSubmit}>
          <Textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Pergunte algo sobre os documentos deste projeto..."
            className="min-h-28"
            disabled={!readiness.ready || isStreaming}
          />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {retrievalMode === "hybrid"
                ? "O modo hibrido depende de suporte habilitado no backend/Qdrant. Ajuste o Top K para aumentar o pool de contexto."
                : "Busca semantica direta sobre a colecao vetorial do projeto, com reranqueamento e filtro de relevancia no backend."}
            </p>
            <Button type="submit" disabled={isStreaming || !input.trim() || !readiness.ready}>
              {isStreaming ? "Transmitindo..." : "Enviar"}
              <SendHorizontal className="h-4 w-4" />
            </Button>
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </form>
      </CardContent>
    </Card>
  );
}
