"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasCapability } from "@/domain/policies/permissions";
import { getServerProfile } from "@/server/auth/profile";
import { createServerSupabaseClient } from "@/server/supabase/server";
import { getAdminClient } from "@/server/supabase/admin";
import { buildStoragePath, STORAGE_BUCKET } from "@/server/storage/paths";
import { renderOfferLetter, type OfferLetterFields } from "@/server/loan-offer-letter";

const fieldsSchema = z.object({
  lenderName: z.string().trim().min(2).max(160), lenderAddress: z.string().trim().min(3).max(300),
  lenderContact: z.string().trim().min(3).max(180), borrowerAddress: z.string().trim().min(2).max(300),
  city: z.string().trim().min(2).max(100), amount: z.coerce.number().positive(),
  durationYears: z.coerce.number().int().positive().max(40), rate: z.coerce.number().min(0).max(100),
  monthlyPayment: z.coerce.number().positive(), firstDueDate: z.string().trim().max(30),
  guarantees: z.string().trim().min(2).max(1000), additionalDocuments: z.string().trim().max(1000),
  validUntil: z.string().trim().min(10).max(10), signatureDeadline: z.string().trim().min(10).max(10),
  adviserName: z.string().trim().min(2).max(160), adviserPhone: z.string().trim().max(80),
  adviserEmail: z.string().trim().email().max(180), signatoryName: z.string().trim().min(2).max(160),
  signatoryTitle: z.string().trim().min(2).max(120),
});

export type OfferLetterFormFields = z.infer<typeof fieldsSchema>;
type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function committeeActor() {
  const profile = await getServerProfile();
  if (!profile || !hasCapability(profile.role, "committee:deliberate", profile.capabilities)) return null;
  return profile;
}

export async function getOfferLetterPrefillAction(dossierId: string): Promise<ActionResult<Partial<OfferLetterFormFields> & { borrowerName: string; reference: string; requestDate: string }>> {
  if (!z.string().uuid().safeParse(dossierId).success) return { ok: false, error: "Dossier invalide." };
  if (!await committeeActor()) return { ok: false, error: "Action réservée au comité habilité." };
  const supabase = await createServerSupabaseClient();
  const { data: dossier, error } = await supabase.from("dossiers")
    .select("id, duc_code, name, address, city, email, phone, advisor, loan_amount, rate, duration_years, monthly_payment, created_at, committee_decision, current_phase")
    .eq("id", dossierId).is("deleted_at", null).maybeSingle();
  if (error || !dossier || dossier.committee_decision !== "approve" || dossier.current_phase !== "committees") return { ok: false, error: "Cette demande ne peut pas encore recevoir de lettre d’accord." };
  const { data: offer } = await supabase.from("loan_offers").select("offer_amount, rate, duration_years, monthly_payment, valid_until")
    .eq("dossier_id", dossierId).is("deleted_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { data: letter } = await supabase.from("loan_offer_letters").select("supplemental_fields")
    .eq("dossier_id", dossierId).limit(1).maybeSingle();
  const saved = (letter?.supplemental_fields ?? {}) as Partial<OfferLetterFormFields>;
  return { ok: true, data: {
    ...saved,
    lenderName: saved.lenderName ?? "Crédit Foncier du Cameroun",
    lenderAddress: saved.lenderAddress ?? "",
    lenderContact: saved.lenderContact ?? "",
    borrowerAddress: saved.borrowerAddress ?? dossier.address ?? "",
    city: saved.city ?? dossier.city ?? "Yaoundé",
    amount: Number(offer?.offer_amount ?? dossier.loan_amount ?? 0),
    durationYears: Number(offer?.duration_years ?? dossier.duration_years ?? 0),
    rate: Number(offer?.rate ?? dossier.rate ?? 0),
    monthlyPayment: Number(offer?.monthly_payment ?? dossier.monthly_payment ?? 0),
    firstDueDate: saved.firstDueDate ?? "",
    guarantees: saved.guarantees ?? "",
    additionalDocuments: saved.additionalDocuments ?? "",
    validUntil: saved.validUntil ?? offer?.valid_until ?? "",
    signatureDeadline: saved.signatureDeadline ?? "",
    adviserName: saved.adviserName ?? dossier.advisor ?? "",
    adviserPhone: saved.adviserPhone ?? "",
    adviserEmail: saved.adviserEmail ?? "",
    signatoryName: saved.signatoryName ?? "",
    signatoryTitle: saved.signatoryTitle ?? "",
    borrowerName: dossier.name ?? "",
    reference: dossier.duc_code,
    requestDate: dossier.created_at,
  } };
}

export async function generateOfferLetterAction(input: { dossierId: string; fields: unknown }): Promise<ActionResult<{ letterId: string; documentId: string }>> {
  const dossierId = z.string().uuid().safeParse(input.dossierId);
  const parsed = fieldsSchema.safeParse(input.fields);
  if (!dossierId.success || !parsed.success) return { ok: false, error: "Complétez correctement les champs obligatoires de la lettre." };
  const profile = await committeeActor();
  if (!profile) return { ok: false, error: "Action réservée au comité habilité." };
  const supabase = await createServerSupabaseClient();
  const { data: dossier, error: dossierError } = await supabase.from("dossiers")
    .select("id, duc_code, name, created_at, committee_decision, current_phase, status")
    .eq("id", dossierId.data).is("deleted_at", null).maybeSingle();
  if (dossierError || !dossier || dossier.committee_decision !== "approve" || dossier.current_phase !== "committees" || dossier.status === "closed") {
    return { ok: false, error: "Le dossier doit avoir reçu un accord favorable avant la génération." };
  }
  const form = parsed.data;
  let pdf: Uint8Array;
  try {
    pdf = await renderOfferLetter({ ...form, borrowerName: dossier.name ?? "Emprunteur", reference: dossier.duc_code, requestDate: dossier.created_at } satisfies OfferLetterFields);
  } catch {
    return { ok: false, error: "Le modèle de lettre n’a pas pu être chargé." };
  }
  const filename = `notification-accord-${dossier.duc_code}.pdf`;
  const path = buildStoragePath({ dossierId: dossier.id, docTypeCode: "LETTRE_ACCORD_PRET", filename });
  const checksum = createHash("sha256").update(pdf).digest("hex");
  const admin = getAdminClient();
  const bytes = Buffer.from(pdf);
  const body = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: "application/pdf" });
  const { error: uploadError } = await admin.storage.from(STORAGE_BUCKET).upload(path, body, { contentType: "application/pdf", upsert: false });
  if (uploadError) return { ok: false, error: "La lettre n’a pas pu être déposée dans le coffre documentaire." };

  const { data: letterId, error } = await supabase.rpc("record_loan_offer_letter", {
    p_dossier_id: dossier.id, p_monthly_payment: form.monthlyPayment, p_offer_amount: form.amount,
    p_rate: form.rate, p_duration_years: form.durationYears, p_valid_until: form.validUntil,
    p_supplemental_fields: form, p_storage_path: path, p_filename: filename,
    p_size_bytes: pdf.byteLength, p_checksum: checksum,
  });
  if (error || !letterId) {
    await admin.storage.from(STORAGE_BUCKET).remove([path]);
    return { ok: false, error: error?.message.includes("loan_offer_not_approved") ? "Le dossier n’est plus admissible à une lettre d’accord." : error?.message.includes("loan_offer_letter_already_generated") ? "La lettre existe déjà. Supprimez-la selon vos permissions avant d’en générer une nouvelle." : "L’enregistrement de la lettre a échoué." };
  }
  revalidatePath("/portail-cfc/actors/credit-committees");
  revalidatePath("/portail-cfc/clients");
  revalidatePath(`/portail-client/demandes/${dossier.id}`);
  const { data: letter } = await supabase.from("loan_offer_letters").select("document_id").eq("id", letterId).maybeSingle();
  return { ok: true, data: { letterId: String(letterId), documentId: String(letter?.document_id ?? "") } };
}

export async function markOfferLetterViewedAction(letterId: string): Promise<ActionResult<null>> {
  if (!z.string().uuid().safeParse(letterId).success) return { ok: false, error: "Lettre invalide." };
  const supabase = await createServerSupabaseClient();
  const { data: letter } = await supabase.from("loan_offer_letters").select("dossier_id").eq("id", letterId).maybeSingle();
  const { error } = await supabase.rpc("mark_loan_offer_letter_viewed", { p_letter_id: letterId });
  if (!error && letter?.dossier_id) revalidatePath(`/portail-cfc/clients/${letter.dossier_id}`);
  return error ? { ok: false, error: "La consultation n’a pas pu être enregistrée." } : { ok: true, data: null };
}

export async function canDeleteOfferLetterDocumentAction(documentId: string): Promise<ActionResult<{ allowed: boolean }>> {
  if (!z.string().uuid().safeParse(documentId).success) return { ok: false, error: "Document invalide." };
  const profile = await getServerProfile();
  if (!profile) return { ok: false, error: "Session requise." };
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("loan_offer_letters")
    .select("accepted_at, dossier_documents!inner(uploaded_by)").eq("document_id", documentId).maybeSingle();
  if (error || !data) return { ok: false, error: "Document inaccessible." };
  const document = Array.isArray(data.dossier_documents) ? data.dossier_documents[0] : data.dossier_documents;
  const isAdmin = hasCapability(profile.role, "admin:roles", profile.capabilities);
  const isCreator = document?.uploaded_by === profile.actorId && hasCapability(profile.role, "committee:deliberate", profile.capabilities);
  return { ok: true, data: { allowed: !data.accepted_at && (isCreator || isAdmin) } };
}

export async function deleteOfferLetterDocumentAction(documentId: string): Promise<ActionResult<null>> {
  if (!z.string().uuid().safeParse(documentId).success) return { ok: false, error: "Document invalide." };
  const profile = await getServerProfile();
  if (!profile || (!hasCapability(profile.role, "committee:deliberate", profile.capabilities)
    && !hasCapability(profile.role, "admin:roles", profile.capabilities))) return { ok: false, error: "Suppression non autorisée." };
  const supabase = await createServerSupabaseClient();
  const { data: storagePath, error } = await supabase.rpc("delete_loan_offer_letter_document", { p_document_id: documentId });
  if (error || typeof storagePath !== "string") return { ok: false, error: error?.message.includes("already_accepted") ? "La lettre acceptée ne peut pas être supprimée." : "La suppression de la lettre a été refusée." };
  const admin = getAdminClient();
  const { error: storageError } = await admin.storage.from(STORAGE_BUCKET).remove([storagePath]);
  if (storageError) console.warn(`[offer-letter] objet du coffre non supprimé après retrait logique : ${storageError.message}`);
  revalidatePath("/portail-cfc/actors/credit-committees");
  revalidatePath("/portail-cfc/clients");
  revalidatePath("/portail-client");
  return { ok: true, data: null };
}

export async function acceptOfferLetterAction(letterId: string): Promise<ActionResult<{ acceptedAt: string }>> {
  if (!z.string().uuid().safeParse(letterId).success) return { ok: false, error: "Lettre invalide." };
  const supabase = await createServerSupabaseClient();
  const { data: letter } = await supabase.from("loan_offer_letters").select("dossier_id").eq("id", letterId).maybeSingle();
  const { data, error } = await supabase.rpc("accept_loan_offer_letter", { p_letter_id: letterId });
  if (error || typeof data !== "string") return { ok: false, error: "L’acceptation n’a pas pu être enregistrée." };
  revalidatePath("/portail-client/demandes");
  revalidatePath("/portail-client");
  revalidatePath("/portail-cfc/clients");
  if (letter?.dossier_id) revalidatePath(`/portail-cfc/clients/${letter.dossier_id}`);
  return { ok: true, data: { acceptedAt: data } };
}
