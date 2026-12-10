"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, GripVertical } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { OperationalDossier } from "@/domain/entities/operational-dossier";
import type { ProcessPhase } from "@/domain/entities/process-phase";
import { moveDossierPhaseAction } from "@/server/actions/kanban";
import { reportAction } from "@/lib/action-feedback";

export function KanbanBoard({ dossiers, phases, canMove }: { dossiers: OperationalDossier[]; phases: ProcessPhase[]; canMove: boolean }) {
  const router = useRouter();
  const [movingId, setMovingId] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  const move = (dossierId: string, phaseCode: string) => {
    const current = dossiers.find((item) => item.id === dossierId);
    if (!current || current.phaseCode === phaseCode) return;
    startTransition(async () => {
      setMovingId(dossierId);
      const result = await moveDossierPhaseAction({ dossierId, phaseCode });
      if (!result.ok) reportAction(result);
      else router.refresh();
      setMovingId(null);
    });
  };

  const unclassified = dossiers.filter((dossier) => !phases.some((phase) => phase.code === dossier.phaseCode));
  const renderCard = (dossier: OperationalDossier) => (
    <article key={dossier.id} draggable={canMove} onDragStart={(event) => { setMovingId(dossier.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", dossier.id); }} onDragEnd={() => setMovingId(null)} className={`rounded-md border bg-background p-3 ${movingId === dossier.id ? "opacity-50" : ""}`}>
      <div className="flex items-start gap-2">
        {canMove ? <GripVertical className="mt-0.5 size-4 shrink-0 cursor-grab text-muted-foreground" aria-label="Faire glisser le dossier" /> : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <Link href={`/portail-cfc/kanban/${dossier.id}`} className="font-mono text-sm font-medium underline-offset-4 hover:underline">{dossier.ducCode}</Link>
              {dossier.clientName ? <p className="mt-1 truncate text-xs font-semibold" title={dossier.clientName}>{dossier.clientName}</p> : null}
              <p className="mt-1 text-[11px] text-muted-foreground">{dossier.region} · {dossier.agency}</p>
            </div>
            <Badge variant="outline" className="shrink-0 text-[10px]">{dossier.status}</Badge>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Mis à jour : {dossier.updatedAt ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(dossier.updatedAt)) : "—"}</p>
          <Button asChild variant="ghost" size="sm" className="mt-2 h-7 w-full justify-between px-2 text-xs"><Link href={`/portail-cfc/kanban/${dossier.id}`}>État opérationnel <ArrowRight className="size-3.5" aria-hidden /></Link></Button>
          {canMove ? (
  <label className="mt-2 grid min-w-0 gap-1 text-[11px] text-muted-foreground">
    Déplacer vers
    <select
      aria-label={`Nouvelle phase pour ${dossier.ducCode}`}
      disabled={pending}
      value={dossier.phaseCode}
      onChange={(event) => move(dossier.id, event.target.value)}
      className="h-8 w-full min-w-0 max-w-full rounded-md border bg-background px-2 text-xs text-foreground"
    >
      {phases.map((phase) => (
        <option key={phase.code} value={phase.code}>
          {phase.label}
        </option>
      ))}
    </select>
  </label>
) : null}
        </div>
      </div>
    </article>
  );

  return <div className="grid gap-3 xl:grid-cols-3 2xl:grid-cols-6">{phases.map((phase) => {
    const stageDossiers = dossiers.filter((dossier) => dossier.phaseCode === phase.code);
    return <section key={phase.code} onDragOver={(event) => { if (canMove) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } }} onDrop={(event) => { if (!canMove) return; event.preventDefault(); const id = event.dataTransfer.getData("text/plain"); if (id) move(id, phase.code); }} className="min-w-0 rounded-lg border bg-muted/20 p-2.5" aria-label={phase.label}>
      <header className="mb-2.5 flex items-center justify-between gap-2 px-1"><h2 className="text-xs font-semibold">{phase.label}</h2><Badge variant="secondary" className="tabular-nums">{stageDossiers.length}</Badge></header>
      <div className="flex min-h-24 flex-col gap-2">{stageDossiers.map(renderCard)}{stageDossiers.length === 0 ? <p className="rounded-md border border-dashed px-2 py-5 text-center text-xs text-muted-foreground">{canMove ? "Déposez un dossier ici." : "Aucun dossier à cette étape."}</p> : null}</div>
    </section>;
  })}{unclassified.length ? <section className="min-w-0 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5" aria-label="Étape non répertoriée"><header className="mb-2.5 flex items-center justify-between gap-2 px-1"><h2 className="text-xs font-semibold">Étape à vérifier</h2><Badge variant="outline">{unclassified.length}</Badge></header><div className="flex flex-col gap-2">{unclassified.map(renderCard)}</div></section> : null}</div>;
}
