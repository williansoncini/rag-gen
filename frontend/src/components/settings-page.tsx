"use client";

import { useEffect, useState } from "react";
import { Info, Monitor, Moon, Palette, Settings as SettingsIcon, Sun } from "lucide-react";

import { PlatformSettingsPanel } from "@/components/platform-settings-panel";
import { useTheme, type Theme } from "@/components/theme-provider";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getPlatformSettings, getRuntimeConfig } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { PlatformSettings, RuntimeConfig } from "@/types";

type TabId = "platform" | "appearance" | "about";

const TABS: { id: TabId; label: string; icon: typeof SettingsIcon }[] = [
  { id: "platform", label: "Plataforma", icon: SettingsIcon },
  { id: "appearance", label: "Aparência", icon: Palette },
  { id: "about", label: "Sobre", icon: Info },
];

export function SettingsPage() {
  const [tab, setTab] = useState<TabId>("platform");
  const [runtimeConfig, setRuntimeConfig] = useState<RuntimeConfig | null>(null);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      setLoading(true);
      setError(null);
      const [runtimeData, platformData] = await Promise.all([
        getRuntimeConfig().catch(() => null),
        getPlatformSettings().catch(() => null),
      ]);
      setRuntimeConfig(runtimeData);
      setPlatformSettings(platformData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar configurações.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Configurações da plataforma, aparência da interface e informações do runtime.
        </p>
      </div>

      <div className="mb-6 flex flex-wrap gap-1 rounded-lg border border-border bg-card p-1">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn(
                "inline-flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors sm:flex-none",
                active
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          );
        })}
      </div>

      {error ? (
        <Card className="border-destructive/40">
          <CardContent className="p-6 text-sm text-destructive">{error}</CardContent>
        </Card>
      ) : null}

      {tab === "platform" ? (
        loading ? (
          <Card>
            <CardContent className="p-8 text-center text-sm text-muted-foreground">Carregando configurações…</CardContent>
          </Card>
        ) : (
          <PlatformSettingsPanel
            runtimeConfig={runtimeConfig}
            platformSettings={platformSettings}
            onUpdated={refresh}
          />
        )
      ) : null}

      {tab === "appearance" ? <AppearanceTab /> : null}

      {tab === "about" ? <AboutTab runtimeConfig={runtimeConfig} platformSettings={platformSettings} /> : null}
    </main>
  );
}

const THEME_OPTIONS: { id: Theme; label: string; description: string; icon: typeof Sun }[] = [
  { id: "light", label: "Claro", description: "Fundo claro com contraste alto.", icon: Sun },
  { id: "dark", label: "Escuro", description: "Tema padrão, mais confortável em ambientes escuros.", icon: Moon },
  { id: "system", label: "Sistema", description: "Segue a preferência do sistema operacional.", icon: Monitor },
];

function AppearanceTab() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tema da interface</CardTitle>
        <CardDescription>
          O tema escuro é o padrão. A escolha fica salva no navegador (localStorage).
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-3">
        {THEME_OPTIONS.map(({ id, label, description, icon: Icon }) => {
          const active = theme === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTheme(id)}
              className={cn(
                "flex flex-col items-start gap-2 rounded-lg border p-4 text-left transition-colors",
                active
                  ? "border-primary bg-primary/5"
                  : "border-border bg-card hover:bg-secondary/50",
              )}
            >
              <div className="flex w-full items-center justify-between">
                <Icon className="h-5 w-5 text-foreground" />
                {active ? <Badge>Ativo</Badge> : null}
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium">{label}</p>
                <p className="text-xs text-muted-foreground">{description}</p>
              </div>
            </button>
          );
        })}
        <p className="col-span-full text-xs text-muted-foreground">
          Tema renderizado: <span className="font-mono">{resolvedTheme}</span>
        </p>
      </CardContent>
    </Card>
  );
}

function AboutTab({
  runtimeConfig,
  platformSettings,
}: {
  runtimeConfig: RuntimeConfig | null;
  platformSettings: PlatformSettings | null;
}) {
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Provedores disponíveis</CardTitle>
          <CardDescription>Status reportado pelo backend para LLMs e embeddings.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {runtimeConfig ? (
            <>
              <Badge variant={runtimeConfig.provider_availability.openai ? "success" : "outline"}>
                OpenAI · {runtimeConfig.provider_availability.openai ? "pronto" : "configurar"}
              </Badge>
              <Badge variant={runtimeConfig.provider_availability.anthropic ? "success" : "outline"}>
                Anthropic · {runtimeConfig.provider_availability.anthropic ? "pronto" : "opcional"}
              </Badge>
              <Badge variant={runtimeConfig.provider_availability.ollama ? "success" : "outline"}>
                Ollama · {runtimeConfig.provider_availability.ollama ? "ativo" : "indisponível"}
              </Badge>
              <Badge variant="outline">Preferência LLM · {runtimeConfig.preferred_llm_provider}</Badge>
              <Badge variant="outline">Preferência embedding · {runtimeConfig.preferred_embedding_provider}</Badge>
            </>
          ) : (
            <span className="text-sm text-muted-foreground">Runtime indisponível.</span>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Modelos default</CardTitle>
          <CardDescription>Valores resolvidos pelo backend para novos projetos.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <KeyValue label="LLM padrão" value={runtimeConfig?.default_llm_model} />
          <KeyValue label="Embedding padrão" value={runtimeConfig?.default_embedding_model} />
          <KeyValue label="Chunk size" value={runtimeConfig ? String(runtimeConfig.default_chunk_size) : undefined} />
          <KeyValue label="Chunk overlap" value={runtimeConfig ? String(runtimeConfig.default_chunk_overlap) : undefined} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Armazenamento de chaves</CardTitle>
          <CardDescription>Estado das chaves salvas via interface.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <KeyValue
            label="Persistência habilitada"
            value={platformSettings?.secrets_storage_enabled ? "sim" : "não — defina SETTINGS_ENCRYPTION_KEY"}
          />
          <KeyValue label="Fonte da chave OpenAI" value={platformSettings?.openai_api_key_source ?? "—"} />
        </CardContent>
      </Card>
    </div>
  );
}

function KeyValue({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="font-mono text-xs text-foreground/90">{value ?? "—"}</span>
    </div>
  );
}
