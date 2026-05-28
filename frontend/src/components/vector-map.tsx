"use client";

import { useCallback, useState } from "react";
import {
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Loader2, RefreshCcw } from "lucide-react";

import { getVectorsMap } from "@/lib/api";
import type { VectorMapPoint } from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const DOT_COLORS = [
  "#6366f1",
  "#22d3ee",
  "#f59e0b",
  "#10b981",
  "#ef4444",
  "#ec4899",
  "#8b5cf6",
  "#14b8a6",
  "#f97316",
  "#3b82f6",
  "#84cc16",
  "#a78bfa",
];

function pickColor(index: number) {
  return DOT_COLORS[index % DOT_COLORS.length];
}

interface TooltipPayloadItem {
  payload?: VectorMapPoint;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
}

function CustomTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  if (!point) return null;
  return (
    <div className="max-w-xs rounded-md border border-border bg-card p-3 text-xs shadow-md">
      <p className="mb-1 truncate font-semibold text-foreground">
        {point.doc_name || "Sem documento"}
      </p>
      {point.page_number != null && (
        <p className="mb-1 text-muted-foreground">Página {point.page_number}</p>
      )}
      {point.text_preview && (
        <p className="line-clamp-5 leading-4 text-muted-foreground">{point.text_preview}</p>
      )}
    </div>
  );
}

type Props = { projectId: string };

export function VectorMap({ projectId }: Props) {
  const [points, setPoints] = useState<VectorMapPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getVectorsMap(projectId);
      setPoints(data);
      setLoaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar vetores.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  // Group points by document name for separate Scatter series (distinct colors).
  const groups: [string, VectorMapPoint[]][] = Object.entries(
    points.reduce<Record<string, VectorMapPoint[]>>((acc, p) => {
      const key = p.doc_name || "sem documento";
      if (!acc[key]) acc[key] = [];
      acc[key].push(p);
      return acc;
    }, {}),
  );

  if (!loaded) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Mapa de Vetores</CardTitle>
          <CardDescription>
            Visualização 2D dos chunks indexados usando redução de dimensionalidade PCA. Cada ponto
            representa um chunk; cores indicam documentos distintos.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-center justify-center gap-4 py-12">
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCcw className="h-4 w-4" />
            )}
            {loading ? "Calculando projeção PCA…" : "Carregar mapa de vetores"}
          </Button>
          <p className="text-xs text-muted-foreground">
            Pode demorar alguns segundos dependendo do volume de chunks indexados.
          </p>
        </CardContent>
      </Card>
    );
  }

  if (points.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Mapa de Vetores</CardTitle>
        </CardHeader>
        <CardContent className="p-10 text-center text-sm text-muted-foreground">
          Nenhum vetor indexado neste projeto ainda. Faça upload e processe documentos primeiro.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <div className="min-w-0">
          <CardTitle>Mapa de Vetores</CardTitle>
          <CardDescription>
            {points.length} chunks — projeção PCA 2D, coloridos por documento. Passe o mouse sobre
            um ponto para ver o trecho do texto.
          </CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() => void load()}
          disabled={loading}
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCcw className="h-4 w-4" />
          )}
          Atualizar
        </Button>
      </CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={520}>
          <ScatterChart margin={{ top: 10, right: 20, bottom: 30, left: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis
              type="number"
              dataKey="x"
              name="PC1"
              tick={{ fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              label={{
                value: "Componente Principal 1",
                position: "insideBottom",
                offset: -15,
                fontSize: 12,
                fill: "hsl(var(--muted-foreground))",
              }}
            />
            <YAxis
              type="number"
              dataKey="y"
              name="PC2"
              tick={{ fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              label={{
                value: "Componente Principal 2",
                angle: -90,
                position: "insideLeft",
                offset: 10,
                fontSize: 12,
                fill: "hsl(var(--muted-foreground))",
              }}
            />
            <Tooltip content={<CustomTooltip />} cursor={{ strokeDasharray: "3 3" }} />
            <Legend
              wrapperStyle={{ fontSize: 12, paddingTop: 16 }}
              formatter={(value) => (
                <span className="text-foreground">{value}</span>
              )}
            />
            {groups.map(([docName, pts], idx) => (
              <Scatter
                key={docName}
                name={docName}
                data={pts}
                fill={pickColor(idx)}
                opacity={0.75}
                r={5}
              />
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}
