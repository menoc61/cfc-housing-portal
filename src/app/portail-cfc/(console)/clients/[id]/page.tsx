import { notFound } from "next/navigation";

import { hasCapability } from "@/domain/policies/permissions";
import { OperationalDossierDetail } from "@/components/portail-cfc/operational-dossier-detail";
import { ClientDetailView } from "./_components/client-detail-view";
import { getServerProfile } from "@/server/auth/profile";
import { getRegionalManagersForDossier } from "@/server/queries/regional-managers";
import { getOperationalDossiers } from "@/server/queries/operational-dossiers";
import { getAssignedNameCorrectionRequests } from "@/server/queries/profile-corrections";
import { getStaffDossiers } from "@/server/queries/staff-dossiers";
import { createServerSupabaseClient } from "@/server/supabase/server";

function unavailable(message: string) {
  return (
    <section className="mx-auto max-w-2xl rounded-lg border border-destructive/30 bg-card p-6" role="alert">
      <h1 className="font-semibold">Dossier indisponible</h1>
      <p className="mt-1 text-sm text-muted-foreground">{message}</p>
    </section>
  );
}

export default async function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await getServerProfile();

  // The assigned manager and the explicitly transferred recipient can read this fiche.
  if (profile?.role === "GESTIONNAIRE") {
    const result = await getStaffDossiers(id);
    if (!result.ok) return unavailable(result.error);
    const dossier = result.dossiers[0];
    if (!dossier) notFound();
    const isAssignedManager = dossier.ownerUserId === profile.actorId;
    if (!isAssignedManager) {
      const supabase = await createServerSupabaseClient();
      const { data: transferred } = await supabase.rpc("has_active_dossier_transfer", { p_dossier_id: id });
      if (transferred !== true) return unavailable("Ce dossier n’appartient pas à votre portefeuille.");
      return <ClientDetailView initialClient={dossier} />;
    }
    const corrections = await getAssignedNameCorrectionRequests(id);
    return (
      <ClientDetailView
        initialClient={dossier}
        correctionRequests={corrections.ok ? corrections.requests : []}
        correctionRequestError={corrections.ok ? null : corrections.error}
        canDecideNameCorrection={corrections.ok && corrections.canDecide}
      />
    );
  }

  // Every other role sees an allowlisted summary; ADMIN may only reassign it.
  if (profile && hasCapability(profile.role, "dossier:read", profile.capabilities)) {
    const supabase = await createServerSupabaseClient();
    const { data: transferred } = await supabase.rpc("has_active_dossier_transfer", { p_dossier_id: id });
    if (transferred === true) {
      const assigned = await getStaffDossiers(id);
      if (!assigned.ok) return unavailable(assigned.error);
      const dossier = assigned.dossiers[0];
      if (!dossier) notFound();
      return <ClientDetailView initialClient={dossier} />;
    }
  }
  const result = await getOperationalDossiers({ dossierId: id });
  if (!result.ok) return unavailable(result.error);
  const dossier = result.dossiers[0];
  if (!dossier) notFound();

  const isAssignmentAdmin = profile?.role === "ADMIN" && hasCapability(profile.role, "admin:users", profile.capabilities);
  if (!isAssignmentAdmin) {
    return <OperationalDossierDetail dossier={dossier} events={result.events ?? []} />;
  }

  const managerRoster = await getRegionalManagersForDossier(id);
  const assignmentControl = managerRoster.ok
    ? { currentManagerId: managerRoster.currentManagerId, managers: managerRoster.managers }
    : { currentManagerId: null, managers: [], error: managerRoster.error };

  return <OperationalDossierDetail dossier={dossier} events={result.events ?? []} assignmentControl={assignmentControl} />;
}
