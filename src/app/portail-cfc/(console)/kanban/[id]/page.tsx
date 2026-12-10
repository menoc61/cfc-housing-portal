import { notFound } from "next/navigation";

import { OperationalDossierDetail } from "@/components/portail-cfc/operational-dossier-detail";
import { getServerProfile } from "@/server/auth/profile";
import { getOperationalDossiers, isDossierAssignedToActor } from "@/server/queries/operational-dossiers";
import { hasCapability } from "@/domain/policies/permissions";
import { createServerSupabaseClient } from "@/server/supabase/server";

export default async function KanbanDossierDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await getServerProfile();
  const canEditRequestAmounts = Boolean(profile && ["ADMIN", "GESTIONNAIRE"].includes(profile.role) && hasCapability(profile.role, "dossier:update", profile.capabilities));
  const canSeeClientName = profile?.role === "ADMIN" || profile?.role === "GESTIONNAIRE";
  const [result] = await Promise.all([getOperationalDossiers({ dossierId: id, includeClientName: canSeeClientName, includeRequestAmounts: canEditRequestAmounts })]);
  if (!result.ok) {
    return (
      <section className="mx-auto max-w-2xl rounded-lg border border-destructive/30 bg-card p-6" role="alert">
        <h1 className="font-semibold">Dossier indisponible</h1>
        <p className="mt-1 text-sm text-muted-foreground">{result.error}</p>
      </section>
    );
  }

  const dossier = result.dossiers[0];
  if (!dossier) notFound();
  const isManagerOwner = profile?.role === "GESTIONNAIRE"
    ? await isDossierAssignedToActor(id, profile.actorId)
    : false;
  const supabase = await createServerSupabaseClient();
  const { data: isTransferRecipient } = profile && !isManagerOwner
    ? await supabase.rpc("has_active_dossier_transfer", { p_dossier_id: id })
    : { data: false };

  return (
    <OperationalDossierDetail
      dossier={dossier}
      events={result.events ?? []}
      returnHref="/portail-cfc/kanban"
      canOpenAssignedManagerProfile={isManagerOwner || isTransferRecipient === true}
      canEditRequestAmounts={canEditRequestAmounts}
    />
  );
}
