import Link from "next/link";
import { CircleAlert, FolderKanban } from "lucide-react";

import { Button } from "@/components/ui/button";
import { KanbanBoard } from "@/components/portail-cfc/kanban-board";
import { getServerProfile } from "@/server/auth/profile";
import { hasCapability } from "@/domain/policies/permissions";
import { getOperationalDossiers } from "@/server/queries/operational-dossiers";
import { getProcessPhases } from "@/server/queries/process-phases";

function PipelineError({ error }: { error: string }) {
  return (
    <section className="mx-auto max-w-3xl rounded-lg border bg-card p-6" role="alert">
      <div className="flex items-start gap-3">
        <CircleAlert className="mt-0.5 size-5 text-destructive" aria-hidden />
        <div>
          <h1 className="font-semibold">Pipeline indisponible</h1>
          <p className="mt-1 text-sm text-muted-foreground">{error}</p>
        </div>
      </div>
    </section>
  );
}

export default async function KanbanPage() {
  const profile = await getServerProfile();
  const canMove = Boolean(profile && hasCapability(profile.role, "dossier:phase:move", profile.capabilities));
  const canSeeClientName = profile?.role === "ADMIN" || profile?.role === "GESTIONNAIRE";
  const [result, phasesResult] = await Promise.all([
    getOperationalDossiers({ includeClientName: canSeeClientName }),
    getProcessPhases(),
  ]);
  if (!result.ok) return <PipelineError error={result.error} />;
  if (!phasesResult.ok) return <PipelineError error={phasesResult.error} />;

  const dossiers = result.dossiers;
  const phases = phasesResult.phases;

  return (
    <section className="space-y-5" aria-labelledby="pipeline-title">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 id="pipeline-title" className="text-2xl font-bold tracking-tight">Pipeline des dossiers</h1>
          <p className="text-sm text-muted-foreground">
            {dossiers.length} dossier{dossiers.length === 1 ? "" : "s"} dans votre périmètre. {canSeeClientName ? "Le nom du client est affiché pour faciliter l’identification." : "La vue montre des références opérationnelles."}
          </p>
        </div>
        <Button asChild variant="outline" size="sm"><Link href="/portail-cfc/clients">Répertoire des dossiers</Link></Button>
      </header>

      {dossiers.length === 0 ? (
        <div className="rounded-lg border bg-card px-6 py-12 text-center">
          <FolderKanban className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <h2 className="mt-3 font-semibold">Aucun dossier dans votre périmètre</h2>
          <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">Les dossiers apparaîtront ici lorsqu’ils seront enregistrés et accessibles selon vos habilitations.</p>
        </div>
      ) : (
        <KanbanBoard dossiers={dossiers} phases={phases} canMove={canMove} />
      )}
    </section>
  );
}
