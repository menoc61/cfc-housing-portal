"use server";

import { revalidatePath } from "next/cache";
import { hasCapability } from "@/domain/policies/permissions";
import { getServerProfile } from "@/server/auth/profile";
import { createServerSupabaseClient } from "@/server/supabase/server";

export async function moveDossierPhaseAction(input: { dossierId: string; phaseCode: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(input.dossierId) || !input.phaseCode.trim()) return { ok: false, error: "Le dossier ou la phase est invalide." };
  const profile = await getServerProfile();
  if (!profile || !hasCapability(profile.role, "dossier:phase:move", profile.capabilities)) return { ok: false, error: "Votre habilitation ne permet pas de déplacer ce dossier." };
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("move_dossier_phase", { p_dossier_id: input.dossierId, p_phase_code: input.phaseCode.trim() });
  if (error) {
    const message = error.message;
    if (message.includes("dossier_phase_move_forbidden")) return { ok: false, error: "Votre rôle ne permet pas ce déplacement. Vérifiez que les permissions Kanban sont appliquées en base." };
    if (message.includes("dossier_forbidden")) return { ok: false, error: "Ce dossier est hors de votre périmètre." };
    if (message.includes("dossier_closed")) return { ok: false, error: "Un dossier clôturé ne peut pas changer de phase." };
    if (message.includes("dossier_phase_not_found") || message.includes("phase.deleted_at")) return { ok: false, error: "La phase cible n’existe pas dans le catalogue de la base." };
    if (error.code === "PGRST202" || /move_dossier_phase.*schema cache/i.test(message)) return { ok: false, error: "La fonction de déplacement manque dans la base. Appliquez les migrations Supabase puis réessayez." };
    return { ok: false, error: "La phase du dossier n’a pas pu être mise à jour." };
  }
  revalidatePath("/portail-cfc/kanban");
  revalidatePath(`/portail-cfc/kanban/${input.dossierId}`);
  revalidatePath(`/portail-client/demandes/${input.dossierId}`);
  return { ok: true };
}

export async function updateDossierRequestAmountsAction(input: { dossierId: string; loanAmount: number | null; initialContributionAmount: number | null }): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(input.dossierId) || [input.loanAmount, input.initialContributionAmount].some((value) => value !== null && (!Number.isFinite(value) || value < 0))) {
    return { ok: false, error: "Les montants saisis sont invalides." };
  }
  const profile = await getServerProfile();
  if (!profile || !hasCapability(profile.role, "dossier:update", profile.capabilities) || !["ADMIN", "GESTIONNAIRE"].includes(profile.role)) {
    return { ok: false, error: "Votre habilitation ne permet pas de modifier les montants de cette demande." };
  }
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("update_dossier_request_amounts", {
    p_dossier_id: input.dossierId,
    p_loan_amount: input.loanAmount,
    p_initial_contribution_amount: input.initialContributionAmount,
  });
  if (error) return { ok: false, error: error.message.includes("dossier_forbidden") ? "Ce dossier est hors de votre périmètre." : "Les montants du dossier n’ont pas pu être modifiés." };
  revalidatePath("/portail-cfc/kanban");
  revalidatePath(`/portail-cfc/kanban/${input.dossierId}`);
  return { ok: true };
}
