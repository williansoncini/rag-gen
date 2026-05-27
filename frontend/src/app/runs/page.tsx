import { RunsExplorer } from "@/components/runs-explorer";

type RunsPageProps = {
  searchParams: Promise<{ projectId?: string }>;
};

export default async function RunsPage({ searchParams }: RunsPageProps) {
  const { projectId } = await searchParams;
  return <RunsExplorer initialProjectId={projectId} />;
}
