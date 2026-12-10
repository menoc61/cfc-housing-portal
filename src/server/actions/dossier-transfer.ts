"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { hasCapability } from "@/domain/policies/permissions";
import { ROLE_LABELS, STAFF_ROLES, type StaffRole } from "@/lib/auth-data";
import { getServerProfile } from "@/server/auth/profile";
import { getAdminClient } from "@/server/supabase/admin";
import { createServerSupabaseClient } from "@/server/supabase/server";

const transferSchema = z.object({
  dossierId: z.string().uuid(), recipientUserId: z.string().uuid(),
  recipientRole: z.enum(STAFF_ROLES), reason: z.string().trim().min(10).max(1000),
});

export type DossierTransferOptions = {
  ok: true;
  roles: { code: StaffRole; label: string }[];
  recipients: { userId: string; role: StaffRole; fullName: string }[];
} | { ok: false; error: string };

function canTransfer(profile: Awaited<ReturnType<typeof getServerProfile>>) {
  return Boolean(profile && profile.role === "GESTIONNAIRE" &&
    hasCapability(profile.role, "dossier:assign", profile.capabilities));
}

export async function getDossierTransferOptionsAction(dossierId: string): Promise<DossierTransferOptions> {
  const profile = await getServerProfile();
  if (!canTransfer(profile)) return { ok: false, error: "Le transfert est réservé au gestionnaire du dossier." };
  const supabase = await createServerSupabaseClient();
  const { data: dossier } = await supabase.from("dossiers").select("id")
    .eq("id", dossierId).eq("owner_user_id", profile!.actorId).is("deleted_at", null).maybeSingle();
  if (!dossier) return { ok: false, error: "Ce dossier n’appartient pas à votre portefeuille." };

  const admin = getAdminClient();
  // There is no direct FK from staff_assignments to staff_profiles; avoid a
  // PostgREST embedded join and match the active staff records explicitly.
  const [actorsResult, profilesResult] = await Promise.all([
    admin.from("actors").select("id").eq("actor_type", "staff").is("deleted_at", null),
    admin.from("staff_profiles").select("id, full_name").is("deleted_at", null),
  ]);
  if (actorsResult.error || profilesResult.error) {
    return { ok: false, error: "La liste des collaborateurs est indisponible." };
  }
  const activeActorIds = new Set((actorsResult.data ?? []).map((row) => row.id));
  const staffProfiles = new Map((profilesResult.data ?? []).map((row) => [row.id, row.full_name]));
  const candidateIds = [...staffProfiles.keys()].filter((id) => activeActorIds.has(id));
  if (candidateIds.length === 0) return { ok: true, roles: [], recipients: [] };
  const { data, error } = await admin.from("staff_assignments")
    .select("actor_id, role, starts_at, ends_at, created_at")
    .in("actor_id", candidateIds).is("deleted_at", null);
  if (error) return { ok: false, error: "La liste des collaborateurs est indisponible." };
  const now = Date.now();
  const latest = new Map<string, (typeof data)[number]>();
  for (const row of data ?? []) {
    if (Date.parse(row.starts_at) > now || (row.ends_at && Date.parse(row.ends_at) <= now)) continue;
    const previous = latest.get(row.actor_id);
    if (!previous || row.starts_at > previous.starts_at || (row.starts_at === previous.starts_at && row.created_at > previous.created_at)) latest.set(row.actor_id, row);
  }
  const recipients = [...latest.values()].filter((row) => STAFF_ROLES.includes(row.role as StaffRole))
    .map((row) => ({ userId: row.actor_id, role: row.role as StaffRole,
      fullName: staffProfiles.get(row.actor_id)?.trim() || "Collaborateur" }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, "fr"));
  const presentRoles = new Set(recipients.map((recipient) => recipient.role));
  return { ok: true, roles: STAFF_ROLES.filter((role) => presentRoles.has(role)).map((code) => ({ code, label: ROLE_LABELS[code] })), recipients };
}

export async function transferDossierAction(input: unknown): Promise<{ ok: true; recipientName: string } | { ok: false; error: string }> {
  const parsed = transferSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choisissez un collaborateur et indiquez un motif d’au moins 10 caractères." };
  const profile = await getServerProfile();
  if (!canTransfer(profile)) return { ok: false, error: "Le transfert est réservé au gestionnaire du dossier." };
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("transfer_dossier_to_role", {
    p_dossier_id: parsed.data.dossierId, p_recipient_user_id: parsed.data.recipientUserId,
    p_recipient_role: parsed.data.recipientRole, p_reason: parsed.data.reason,
  });
  if (error) {
    const message = error.message;
    if (message.includes("dossier_transfer_recipient_not_active_in_role")) return { ok: false, error: "Ce collaborateur n’est plus actif dans ce rôle." };
    if (message.includes("dossier_transfer_out_of_scope")) return { ok: false, error: "Ce dossier n’appartient plus à votre portefeuille." };
    return { ok: false, error: "Le transfert du dossier a échoué. Vérifiez le dossier et réessayez." };
  }
  revalidatePath("/portail-cfc/clients");
  revalidatePath(`/portail-cfc/clients/${parsed.data.dossierId}`);
  revalidatePath("/portail-cfc/kanban");
  revalidatePath(`/portail-cfc/kanban/${parsed.data.dossierId}`);
  return { ok: true, recipientName: String(data ?? "Collaborateur") };
}
