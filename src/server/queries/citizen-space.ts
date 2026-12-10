import { getPublicEnv } from "@/server/env";
import { createServerSupabaseClient } from "@/server/supabase/server";
import { referenceView } from "@/server/queries/reference";
import type { CitizenFinance, CitizenSpace, CitizenTracking } from "@/domain/entities/citizen-space";
import type { CreditPhase, DossierEvent, ProcessStep } from "@/domain/entities/processes";
import {
  checklistStatusFor,
  type ChecklistItem,
} from "@/domain/entities/services";
import {
  currentStepOf,
  indexProcessSteps,
  processProgress,
} from "@/domain/workflows/tracking";

/** Espace emprunteur lu intégralement depuis le dossier et les catalogues Supabase. */
export type { CitizenFinance, CitizenSpace, CitizenTracking } from "@/domain/entities/citizen-space";

export async function getCitizenSpace(userId: string, requestedDossierId?: string): Promise<{
  ok: true;
  space: CitizenSpace | null;
} | { ok: false; error: string }> {
  if (!getPublicEnv()) return { ok: true, space: null };

  const supabase = await createServerSupabaseClient();

  let dossierQuery = supabase
    .from("dossiers")
    .select(
      "id, duc_code, service_code, current_phase, completion_percent, status, onboarding_state, advisor, loan_amount, rate, duration_years, monthly_payment, savings_target, savings_current, savings_percent, debt_ratio, committee_decision, committee_decision_reason",
    )
    .eq("citizen_id", userId)
    .is("deleted_at", null);

  if (requestedDossierId) {
    dossierQuery = dossierQuery.eq("id", requestedDossierId);
  } else {
    dossierQuery = dossierQuery
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1);
  }

  const { data: dossier, error: dossierError } = await dossierQuery.maybeSingle();

  if (dossierError) return { ok: false, error: dossierError.message };
  if (!dossier) return { ok: true, space: null };

  const dossierId = dossier.id as string;

  const [
    eventsResult,
    documentsResult,
    notificationsResult,
    checklistResult,
    processStepsResult,
    processPhasesResult,
    savingsAccountResult,
    offerLetterResult,
  ] = await Promise.all([
    supabase
      .from("dossier_events")
      .select("id, event_type, actor_role, payload, legal_basis, occurred_at")
      .eq("dossier_id", dossierId)
      .order("occurred_at", { ascending: false })
      .limit(100),
    supabase
      .from("dossier_documents")
      .select("id", { count: "exact", head: true })
      .eq("dossier_id", dossierId)
      .is("deleted_at", null),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_user_id", userId)
      .is("read_at", null)
      .is("deleted_at", null),
    supabase
      .from("dossier_documents")
      .select("id, doc_type_code, status, uploaded_at, rejection_reason, review_note, original_filename, mime_type")
      .eq("dossier_id", dossierId)
      .is("deleted_at", null)
      .order("uploaded_at", { ascending: false }),
    supabase
      .from(referenceView("process_step"))
      .select("code, process_code, label, phase, lane, is_external, sort_order")
      .not("phase", "is", null)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true }),
    supabase
      .from(referenceView("process_phase"))
      .select("code, label, sort_order")
      .order("sort_order", { ascending: true }),
    supabase
      .from("savings_accounts")
      .select("balance, target_amount")
      .eq("dossier_id", dossierId)
      .eq("citizen_id", userId)
      .is("deleted_at", null)
      .order("opening_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("loan_offer_letters")
      .select("id, document_id, generated_at, viewed_at, accepted_at, loan_offers(monthly_payment, offer_amount, rate, duration_years), dossier_documents!inner(deleted_at)")
      .eq("dossier_id", dossierId).is("dossier_documents.deleted_at", null).limit(1).maybeSingle(),
  ]);

  if (processStepsResult.error || processPhasesResult.error) {
    return {
      ok: false,
      error: "Le catalogue du parcours est indisponible. Réessayez dans quelques instants.",
    };
  }

  const processPhases = (processPhasesResult.data ?? []) as {
    code: string;
    label: string;
    sort_order: number;
  }[];
  const phaseOrder = processPhases.map((phase) => phase.code as CreditPhase);
  const phaseLabels = Object.fromEntries(processPhases.map((phase) => [phase.code, phase.label]));
  const processSteps = (processStepsResult.data ?? []).map((step) => ({
    code: step.code as string,
    process: step.process_code as ProcessStep["process"],
    label: step.label as string,
    phase: step.phase as CreditPhase | null,
    lane: step.lane as ProcessStep["lane"],
    external: step.is_external as boolean,
  } satisfies ProcessStep));

  const serviceLabel = await resolveServiceLabel(supabase, dossier.service_code as string | null);

  const checklist = await buildChecklist(
    supabase,
    dossier.service_code as string | null,
    (checklistResult.data ?? []) as {
      id: string;
      doc_type_code: string;
      status: string;
      uploaded_at: string | null;
      rejection_reason: string | null;
      review_note: string | null;
      original_filename: string | null;
      mime_type: string | null;
    }[],
  );
  const visibleChecklist = checklist.filter((item) => item.docTypeCode !== "LETTRE_ACCORD_PRET");

  const accountBalance = numberOrNull(savingsAccountResult.data?.balance);
  const accountTarget = numberOrNull(savingsAccountResult.data?.target_amount);
  const savingsTarget = accountTarget ?? numberOrNull(dossier.savings_target);
  const savingsCurrent = accountBalance ?? numberOrNull(dossier.savings_current);
  const finance: CitizenFinance = {
    loanAmount: numberOrNull(dossier.loan_amount),
    rate: numberOrNull(dossier.rate),
    durationYears: numberOrNull(dossier.duration_years),
    monthlyPayment: numberOrNull(dossier.monthly_payment),
    savingsTarget,
    savingsCurrent,
    savingsPercent: savingsCurrent !== null && savingsTarget !== null && savingsTarget > 0
      ? Math.min(100, Math.round((savingsCurrent / savingsTarget) * 100))
      : numberOrNull(dossier.savings_percent),
    debtRatio: numberOrNull(dossier.debt_ratio),
  };

  // Le parcours est indexé **une seule fois** : l'espace et le suivi le
  // partagent, ils ne le recalculent pas chacun de leur côté.
  const steps = indexProcessSteps({
    currentPhase: (dossier.current_phase as string | null) ?? null,
    eventTypes: ((eventsResult.data ?? []) as { event_type: string }[]).map(
      (event) => event.event_type,
    ),
    phaseOrder,
    phaseLabels,
    processSteps,
  });

  return {
    ok: true,
    space: {
      dossierId,
      ducCode: dossier.duc_code as string,
      serviceLabel,
      currentPhase: dossier.current_phase as string | null,
      currentPhaseLabel:
        dossier.current_phase === null
          ? null
          : phaseLabels[dossier.current_phase as string] ?? (dossier.current_phase as string),
      completionPercent:
        dossier.completion_percent === null ? null : Number(dossier.completion_percent),
      status: dossier.status as string | null,
      onboardingState: (dossier.onboarding_state as string | null) ?? null,
      advisor: (dossier.advisor as string | null) ?? null,
      committeeDecision: (dossier.committee_decision as "approve" | "reject" | "adjourn" | null) ?? null,
      committeeDecisionReason: (dossier.committee_decision_reason as string | null) ?? null,
      offerLetter: offerLetterResult.data ? mapCitizenOfferLetter(offerLetterResult.data) : null,
      events: (eventsResult.data ?? []) as DossierEvent[],
      checklist: visibleChecklist,
      documentCount: documentsResult.count ?? 0,
      unreadNotifications: notificationsResult.count ?? 0,
      finance,
      steps,
      currentStep: currentStepOf(steps),
    },
  };
}

/** Nombre, ou `null` si la colonne est vide. */
function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function mapCitizenOfferLetter(row: Record<string, unknown>) {
  const offer = (Array.isArray(row.loan_offers) ? row.loan_offers[0] : row.loan_offers) as Record<string, unknown> | null;
  const number = (value: unknown) => value === null || value === undefined ? null : Number(value);
  return {
    id: String(row.id), documentId: String(row.document_id), generatedAt: String(row.generated_at),
    viewedAt: typeof row.viewed_at === "string" ? row.viewed_at : null,
    acceptedAt: typeof row.accepted_at === "string" ? row.accepted_at : null,
    monthlyPayment: number(offer?.monthly_payment), offerAmount: number(offer?.offer_amount),
    rate: number(offer?.rate), durationYears: number(offer?.duration_years),
  };
}

/**
 * Suivi de l'emprunteur : son parcours **indexé**.
 *
 * C'est une **vue** de l'espace citoyen, pas une autre lecture : les étapes
 * viennent du domaine (`CRD-01`…`CRD-13`, `GAR-01`), leur état est déduit de
 * la phase courante et du journal du dossier. L'emprunteur ne voit que **son**
 * dossier : aucun autre n'est interrogeable.
 */
export async function getCitizenTracking(userId: string): Promise<{
  ok: true;
  tracking: CitizenTracking | null;
} | { ok: false; error: string }> {
  const result = await getCitizenSpace(userId);
  if (!result.ok) return result;

  const space = result.space;
  if (!space) return { ok: true, tracking: null };

  return {
    ok: true,
    tracking: {
      dossierId: space.dossierId,
      ducCode: space.ducCode,
      currentPhase: space.currentPhase,
      currentPhaseLabel: space.currentPhaseLabel,
      steps: space.steps,
      progress: processProgress(space.steps),
      checklist: space.checklist,
      events: space.events,
    },
  };
}

async function resolveServiceLabel(
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  serviceCode: string | null,
): Promise<string | null> {
  if (!serviceCode) return null;
  const { data } = await supabase
    .from(referenceView("service"))
    .select("label")
    .eq("code", serviceCode)
    .maybeSingle();
  return (data?.label as string | undefined) ?? null;
}

async function buildChecklist(
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  serviceCode: string | null,
  documents: { id: string; doc_type_code: string; status: string; uploaded_at: string | null; rejection_reason: string | null; review_note: string | null; original_filename: string | null; mime_type: string | null }[],
): Promise<ChecklistItem[]> {
  if (!serviceCode) return [];

  const { data: requirements } = await supabase
    .from(referenceView("service_document_requirement"))
    .select("stage, doc_type_code, required, min_count")
    .eq("service_code", serviceCode)
    .in("stage", ["ONBOARDING", "SAVINGS", "CREDIT_FILE"])
    .is("deleted_at", null)
    .is("effective_to", null);

  const { data: types } = await supabase
    .from(referenceView("document_type"))
    .select("code, label, nature_code, issuing_authority")
    .is("deleted_at", null);

  const { data: natures } = await supabase
    .from(referenceView("document_nature"))
    .select("code, label")
    .is("deleted_at", null);

  const typeByCode = new Map(
    ((types ?? []) as { code: string; label: string; nature_code: string; issuing_authority: string | null }[]).map(
      (type) => [type.code, type],
    ),
  );
  const natureByCode = new Map(
    ((natures ?? []) as { code: string; label: string }[]).map((nature) => [nature.code, nature]),
  );
  const documentByCode = new Map<string, (typeof documents)[number]>();
  for (const document of documents) {
    if (!documentByCode.has(document.doc_type_code)) {
      documentByCode.set(document.doc_type_code, document);
    }
  }

  const requiredCodes = new Set((requirements ?? []).map((requirement) => requirement.doc_type_code as string));
  const checklist = (requirements ?? []).map((requirement) => {
        const type = typeByCode.get(requirement.doc_type_code as string);
        const nature = type ? natureByCode.get(type.nature_code) : undefined;
        const document = documentByCode.get(requirement.doc_type_code as string);

        return {
          docTypeCode: requirement.doc_type_code as string,
          documentId: document?.id ?? null,
          label: type?.label ?? (requirement.doc_type_code as string),
          natureLabel: nature?.label ?? type?.nature_code ?? "Autre",
          issuingAuthority: type?.issuing_authority ?? null,
          required: requirement.required === true,
          stage: requirement.stage as string,
          stageLabel: requirement.stage as string,
          status: checklistStatusFor(document?.status),
          uploadedAt: document?.uploaded_at ?? null,
          statusNote: document?.status === "rejected" ? document.rejection_reason : document?.status === "under_review" ? document.review_note : null,
          fileName: document?.original_filename ?? null,
          mimeType: document?.mime_type ?? null,
        } satisfies ChecklistItem;
      });

  const additionalDocuments = [...documentByCode.values()]
    .filter((document) => !requiredCodes.has(document.doc_type_code))
    .map((document) => {
      const type = typeByCode.get(document.doc_type_code);
      const nature = type ? natureByCode.get(type.nature_code) : undefined;
      return {
        docTypeCode: document.doc_type_code,
        documentId: document.id,
        label: type?.label ?? document.doc_type_code,
        natureLabel: nature?.label ?? type?.nature_code ?? "Autre",
        issuingAuthority: type?.issuing_authority ?? null,
        required: false,
        stage: "ADDITIONAL",
        stageLabel: "Pièce complémentaire",
        status: checklistStatusFor(document.status),
        uploadedAt: document.uploaded_at,
        statusNote: document.status === "rejected" ? document.rejection_reason : document.status === "under_review" ? document.review_note : null,
        fileName: document.original_filename,
        mimeType: document.mime_type,
      } satisfies ChecklistItem;
    });

  return [...checklist, ...additionalDocuments].sort((a, b) => {
    if (a.required !== b.required) return a.required ? -1 : 1;
    return a.label.localeCompare(b.label, "fr");
  });
}
