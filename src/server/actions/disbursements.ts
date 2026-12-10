"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasCapability } from "@/domain/policies/permissions";
import { getServerProfile } from "@/server/auth/profile";
import { createServerSupabaseClient } from "@/server/supabase/server";

const createSchema = z.object({
  dossierId: z.string().uuid(),
  trancheNumber: z.number().int().min(1).max(32767),
  amount: z.number().finite().positive(),
});

const transitionSchema = z.object({
  disbursementId: z.string().uuid(),
  status: z.enum(["validated", "sended", "cancelled"]),
  amount: z.number().finite().positive().optional(),
  reason: z.string().trim().max(1000).optional(),
});

export type DisbursementPlanningOption = {
  dossierId: string;
  dossierCode: string;
  clientName: string;
  offerAmount: number;
  remainingAmount: number;
  maxPlannableAmount: number;
  nextTrancheNumber: number;
};

type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function getProfileFor(capability: "disbursement:create" | "disbursement:validate" | "disbursement:send") {
  const profile = await getServerProfile();
  if (!profile) return { ok: false as const, error: "Votre session a expiré. Reconnectez-vous." };
  if (!hasCapability(profile.role, capability, profile.capabilities)) {
    return { ok: false as const, error: "Votre rôle ne permet pas cette opération de décaissement." };
  }
  return { ok: true as const, profile };
}

export async function getDisbursementPlanningOptionsAction(): Promise<ActionResult<DisbursementPlanningOption[]>> {
  const access = await getProfileFor("disbursement:create");
  if (!access.ok) return { ok: false, error: access.error };
  const supabase = await createServerSupabaseClient();
  const { data: dossiers, error: dossierError } = await supabase.from("dossiers")
    .select("id, duc_code, name, current_phase, status")
    .eq("current_phase", "disbursements")
    .neq("status", "closed")
    .is("deleted_at", null);
  if (dossierError) return { ok: false, error: "Les dossiers en phase de décaissement ne peuvent pas être chargés." };
  if (!dossiers?.length) return { ok: true, data: [] };

  const dossierIds = dossiers.map((dossier) => dossier.id);
  const [{ data: offers, error: offerError }, { data: rows, error: disbursementError }] = await Promise.all([
    supabase.from("loan_offers").select("dossier_id, offer_amount, status, created_at")
      .in("dossier_id", dossierIds).eq("status", "accepted").is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase.from("disbursements").select("dossier_id, tranche_number, amount, status")
      .in("dossier_id", dossierIds).is("deleted_at", null),
  ]);
  if (offerError || disbursementError) {
    return { ok: false, error: "Les offres acceptées ou les tranches existantes ne peuvent pas être chargées." };
  }

  const offerByDossier = new Map<string, number>();
  for (const offer of offers ?? []) {
    if (!offerByDossier.has(offer.dossier_id)) offerByDossier.set(offer.dossier_id, Number(offer.offer_amount));
  }
  const totals = new Map<string, { sent: number; reserved: number; maxTranche: number }>();
  for (const row of rows ?? []) {
    const current = totals.get(row.dossier_id) ?? { sent: 0, reserved: 0, maxTranche: 0 };
    const amount = Number(row.amount);
    current.maxTranche = Math.max(current.maxTranche, Number(row.tranche_number));
    if (row.status === "sended") current.sent += amount;
    if (["planned", "validated", "sended"].includes(row.status)) current.reserved += amount;
    totals.set(row.dossier_id, current);
  }

  const data = (dossiers ?? []).flatMap((dossier) => {
    const offerAmount = offerByDossier.get(dossier.id);
    if (offerAmount === undefined) return [];
    const totalsForDossier = totals.get(dossier.id) ?? { sent: 0, reserved: 0, maxTranche: 0 };
    const remainingAmount = Math.max(0, offerAmount - totalsForDossier.sent);
    const maxPlannableAmount = Math.max(0, offerAmount - totalsForDossier.reserved);
    if (maxPlannableAmount <= 0) return [];
    return [{
      dossierId: dossier.id,
      dossierCode: dossier.duc_code,
      clientName: dossier.name,
      offerAmount,
      remainingAmount,
      maxPlannableAmount,
      nextTrancheNumber: totalsForDossier.maxTranche + 1,
    }];
  });
  return { ok: true, data };
}

export async function createDisbursementAction(input: unknown): Promise<ActionResult<{ id: string; paymentReference: string }>> {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Vérifiez le numéro de tranche et le montant saisi." };
  const access = await getProfileFor("disbursement:create");
  if (!access.ok) return { ok: false, error: access.error };
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("create_disbursement", {
    p_dossier_id: parsed.data.dossierId,
    p_tranche_number: parsed.data.trancheNumber,
    p_amount: parsed.data.amount,
  });
  if (error) return { ok: false, error: disbursementError(error.message) };
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.disbursement_id || !row.payment_reference) return { ok: false, error: "Le décaissement n’a pas pu être confirmé." };
  revalidatePath("/portail-cfc/actors/disbursements");
  return { ok: true, data: { id: row.disbursement_id, paymentReference: row.payment_reference } };
}

export async function transitionDisbursementAction(input: unknown): Promise<ActionResult<{ remainingAmount: number }>> {
  const parsed = transitionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "La transition demandée est invalide." };
  const access = await getServerProfile();
  if (!access) return { ok: false, error: "Votre session a expiré. Reconnectez-vous." };
  const canAct = parsed.data.status === "validated"
    ? hasCapability(access.role, "disbursement:validate", access.capabilities)
    : parsed.data.status === "sended"
      ? hasCapability(access.role, "disbursement:send", access.capabilities)
      : hasCapability(access.role, "disbursement:validate", access.capabilities)
        || hasCapability(access.role, "disbursement:send", access.capabilities);
  if (!canAct) return { ok: false, error: "Votre rôle ne permet pas cette opération de décaissement." };
  if (parsed.data.status === "cancelled" && !parsed.data.reason?.trim()) {
    return { ok: false, error: "Un motif est obligatoire pour annuler ou corriger un décaissement." };
  }
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("transition_disbursement", {
    p_disbursement_id: parsed.data.disbursementId,
    p_new_status: parsed.data.status,
    p_new_amount: parsed.data.amount ?? null,
    p_reason: parsed.data.reason?.trim() || null,
  });
  if (error) return { ok: false, error: disbursementError(error.message) };
  const row = Array.isArray(data) ? data[0] : data;
  revalidatePath("/portail-cfc/actors/disbursements");
  return { ok: true, data: { remainingAmount: Number(row?.remaining_amount ?? 0) } };
}

function disbursementError(message: string): string {
  if (message.includes("disbursement_amount_exceeds_available")) return "Le montant dépasse le solde encore disponible pour planifier cette tranche.";
  if (message.includes("disbursement_amount_exceeds_loan")) return "Ce versement dépasserait le montant total du prêt accordé.";
  if (message.includes("disbursement_accepted_offer_required")) return "Le dossier ne possède pas d’offre de prêt acceptée.";
  if (message.includes("disbursement_dossier_not_eligible")) return "Le dossier n’est plus éligible aux décaissements de phase 5.";
  if (message.includes("disbursements_active_tranche_key")) return "Ce numéro de tranche est déjà utilisé pour ce dossier.";
  if (message.includes("disbursements_payment_reference_key")) return "Cette référence de paiement existe déjà.";
  if (message.includes("disbursement_transition_not_allowed")) return "Cette transition de statut n’est pas autorisée.";
  if (message.includes("disbursement_correction_reason_required") || message.includes("disbursement_cancellation_reason_required")) return "Un motif est obligatoire pour cette correction ou annulation.";
  if (message.includes("disbursement_transition_forbidden") || message.includes("disbursement_create_forbidden")) return "Votre rôle ne permet pas cette opération.";
  return "L’opération de décaissement a échoué. Actualisez la page puis réessayez.";
}
