"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasCapability } from "@/domain/policies/permissions";
import { getServerProfile } from "@/server/auth/profile";
import { createServerSupabaseClient } from "@/server/supabase/server";

const decisionSchema = z.object({
  dossierId: z.string().uuid(),
  decision: z.enum(["approve", "reject", "adjourn"]),
  reason: z.string().trim().max(1000).optional(),
});

export async function decideCreditCommitteeAction(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "La décision sélectionnée est invalide." };
  if (parsed.data.decision === "adjourn" && !parsed.data.reason?.trim()) {
    return { ok: false, error: "Le motif de l’ajournement est obligatoire." };
  }
  const profile = await getServerProfile();
  if (!profile) return { ok: false, error: "Session requise." };
  if (!hasCapability(profile.role, "committee:deliberate", profile.capabilities)) {
    return { ok: false, error: "Votre habilitation ne permet pas de voter au comité." };
  }
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("decide_credit_dossier", {
    p_dossier_id: parsed.data.dossierId,
    p_decision: parsed.data.decision,
    p_reason: parsed.data.reason?.trim() || null,
  });
  if (error) {
    if (error.message.includes("committee_session_already_decided")) return { ok: false, error: "Cette séance a déjà été délibérée." };
    if (error.message.includes("committee_dossier_already_decided")) return { ok: false, error: "Ce DUC a déjà reçu une décision définitive." };
    if (error.message.includes("committee_dossier_not_found")) return { ok: false, error: "Ce DUC est introuvable ou inaccessible." };
    if (error.message.includes("committee_dossier_not_in_decision_phase")) return { ok: false, error: "Ce DUC n’est plus en phase de décision d’octroi." };
    if (error.message.includes("committee_adjourn_reason_required")) return { ok: false, error: "Le motif de l’ajournement est obligatoire." };
    return { ok: false, error: "La décision n’a pas pu être enregistrée. Réessayez." };
  }
  revalidatePath("/portail-cfc/actors/credit-committees");
  revalidatePath("/portail-cfc/dossiers");
  return { ok: true };
}
