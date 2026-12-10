import "server-only";

import type {
  OperationalRegisterField,
  OperationalRegisterKey,
  OperationalRegisterRecord,
  OperationalRegisterResult,
} from "@/domain/entities/operational-register";
import { getOperationalDossiers } from "@/server/queries/operational-dossiers";
import { createServerSupabaseClient } from "@/server/supabase/server";

type Row = Record<string, unknown>;

function displayValue(input: unknown): string {
  if (input === null || input === undefined || input === "") return "—";
  if (typeof input === "boolean") return input ? "Oui" : "Non";
  return String(input);
}

function formatDate(input: unknown): string {
  if (typeof input !== "string" || !input) return "—";
  const date = new Date(input);
  return Number.isNaN(date.getTime())
    ? input
    : new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date);
}

function formatAmount(input: unknown): string {
  if (input === null || input === undefined || input === "") return "—";
  const amount = Number(input);
  return Number.isFinite(amount)
    ? `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(amount)} FCFA`
    : String(input);
}

function field(label: string, value: unknown, formatter: (input: unknown) => string = displayValue): OperationalRegisterField {
  return { label, value: formatter(value) };
}

async function readRows(key: OperationalRegisterKey, supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>) {
  switch (key) {
    case "mobile-money":
      return supabase.from("savings_transactions")
        .select("id, dossier_id, transaction_type, amount, channel, reference, receipt_ref, decision_state, transaction_date")
        .in("channel", ["mobile_money_mtn", "mobile_money_orange"])
        .is("deleted_at", null)
        .order("transaction_date", { ascending: false });
    case "committee-cgr":
      return supabase.from("committee_deliberations")
        .select("id, dossier_id, committee_code, session_date, status, quorum_met")
        .eq("committee_code", "CGR").is("deleted_at", null).order("session_date", { ascending: false });
    case "committee-crc":
      return supabase.from("committee_deliberations")
        .select("id, dossier_id, committee_code, session_date, status, quorum_met")
        .eq("committee_code", "CRC").is("deleted_at", null).order("session_date", { ascending: false });
    case "committee-board":
      return supabase.from("committee_deliberations")
        .select("id, dossier_id, committee_code, session_date, status, quorum_met")
        .eq("committee_code", "BOARD").is("deleted_at", null).order("session_date", { ascending: false });
    case "committee-all":
      return supabase.from("committee_deliberations")
        .select("id, dossier_id, committee_code, session_date, status, quorum_met")
        .is("deleted_at", null).order("session_date", { ascending: false });
    case "loan-offers":
      return supabase.from("loan_offers")
        .select("id, dossier_id, offer_amount, rate, duration_years, monthly_payment, valid_until, status")
        .is("deleted_at", null).order("created_at", { ascending: false });
    case "notary-instruments":
      return supabase.from("notary_instruments")
        .select("id, dossier_id, instrument_type, notary_number, registration_number, amount_guaranteed, status, deed_date, registration_date")
        .is("deleted_at", null).order("updated_at", { ascending: false });
    case "release-deeds":
      return supabase.from("notary_instruments")
        .select("id, dossier_id, instrument_type, notary_number, registration_number, amount_guaranteed, status, deed_date, registration_date")
        .eq("instrument_type", "release_deed").is("deleted_at", null).order("updated_at", { ascending: false });
    case "archived-instruments":
      return supabase.from("notary_instruments")
        .select("id, dossier_id, instrument_type, notary_number, registration_number, amount_guaranteed, status, deed_date, registration_date, archived_at")
        .not("archived_at", "is", null).is("deleted_at", null).order("archived_at", { ascending: false });
    case "notary-oppositions":
      return supabase.from("oppositions")
        .select("id, dossier_id, nature, amount, raised_at, status, released_at, legal_basis")
        .is("deleted_at", null).order("raised_at", { ascending: false });
    case "notary-insurances":
      return supabase.from("insurances")
        .select("id, dossier_id, policy_number, coverage_type, insured_amount, premium_amount, start_date, end_date, status")
        .is("deleted_at", null).order("end_date", { ascending: true });
    case "land-titles":
      return supabase.from("land_titles")
        .select("id, dossier_id, title_number, land_title_registry, land_title_type, issuing_authority, issue_date, registration_date, area_sqm, mortgage_rank, is_principal_title")
        .is("deleted_at", null).order("updated_at", { ascending: false });
    case "disbursements":
      return supabase.from("disbursements")
        .select("id, dossier_id, tranche_number, amount, release_date, value_available_date, method, payment_reference, status")
        .is("deleted_at", null).order("created_at", { ascending: false });
    case "disbursement-schedules":
      return supabase.from("disbursement_schedules")
        .select("id, dossier_id, due_date, amount, status, paid_at")
        .is("deleted_at", null).order("due_date", { ascending: true });
    case "reconciliation-runs":
      return supabase.from("reconciliation_runs")
        .select("id, run_date, channel, records_total, records_matched, records_mismatch, amount_total, discrepancy_amount, status")
        .is("deleted_at", null).order("run_date", { ascending: false });
    case "systac-runs":
      return supabase.from("reconciliation_runs")
        .select("id, run_date, channel, records_total, records_matched, records_mismatch, amount_total, discrepancy_amount, status")
        .eq("channel", "systac").is("deleted_at", null).order("run_date", { ascending: false });
  }
}

function mapRecord(key: OperationalRegisterKey, row: Row, dossierCode: string | null, dossierName?: string | null): OperationalRegisterRecord {
  const fields: OperationalRegisterField[] = [];
  const add = (label: string, keyName: string, formatter?: (input: unknown) => string) => {
    fields.push(field(label, row[keyName], formatter));
  };

  switch (key) {
    case "mobile-money":
      add("Opération", "transaction_type"); add("Canal", "channel"); add("Montant", "amount", formatAmount);
      add("Référence", "reference"); add("Quittance", "receipt_ref"); add("Décision", "decision_state");
      break;
    case "committee-cgr": case "committee-crc": case "committee-board": case "committee-all":
      add("Comité", "committee_code"); add("Séance", "session_date", formatDate); add("Quorum atteint", "quorum_met");
      if (row.decision) add("Décision finale", "decision");
      if (row.decision_note) add("Motif", "decision_note");
      break;
    case "loan-offers":
      add("Montant proposé", "offer_amount", formatAmount); add("Taux annuel", "rate"); add("Durée (ans)", "duration_years");
      add("Mensualité", "monthly_payment", formatAmount); add("Valide jusqu’au", "valid_until", formatDate);
      break;
    case "notary-instruments": case "release-deeds": case "archived-instruments":
      add("Type d’acte", "instrument_type"); add("Référence notariale", "notary_number"); add("Référence d’enregistrement", "registration_number");
      add("Montant garanti", "amount_guaranteed", formatAmount); add("Date de l’acte", "deed_date", formatDate); add("Enregistré le", "registration_date", formatDate);
      if (key === "archived-instruments") add("Archivé le", "archived_at", formatDate);
      break;
    case "notary-oppositions":
      add("Nature", "nature"); add("Montant", "amount", formatAmount); add("Déclarée le", "raised_at", formatDate);
      add("Libérée le", "released_at", formatDate); add("Fondement", "legal_basis");
      break;
    case "notary-insurances":
      add("Police", "policy_number"); add("Couverture", "coverage_type"); add("Capital assuré", "insured_amount", formatAmount);
      add("Prime", "premium_amount", formatAmount); add("Début", "start_date", formatDate); add("Fin", "end_date", formatDate);
      break;
    case "land-titles":
      add("Titre foncier", "title_number"); add("Registre", "land_title_registry"); add("Type", "land_title_type");
      add("Autorité", "issuing_authority"); add("Émis le", "issue_date", formatDate); add("Enregistré le", "registration_date", formatDate);
      add("Superficie (m²)", "area_sqm"); add("Rang hypothécaire", "mortgage_rank"); add("Titre principal", "is_principal_title");
      break;
    case "disbursements":
      add("Tranche", "tranche_number"); add("Montant", "amount", formatAmount); add("Méthode", "method");
      add("Référence de paiement", "payment_reference"); add("Date prévue", "release_date", formatDate); add("Valeur disponible le", "value_available_date", formatDate);
      break;
    case "disbursement-schedules":
      add("Échéance", "due_date", formatDate); add("Montant", "amount", formatAmount); add("Payée le", "paid_at", formatDate);
      break;
    case "reconciliation-runs":
      add("Canal", "channel"); add("Enregistrements", "records_total"); add("Rapprochés", "records_matched");
      add("Écarts", "records_mismatch"); add("Montant", "amount_total", formatAmount); add("Écart FCFA", "discrepancy_amount", formatAmount);
      break;
  }

  const dateValue = row.transaction_date ?? row.session_date ?? row.run_date ?? row.raised_at ?? row.due_date ?? row.end_date ?? row.deed_date ?? row.release_date ?? row.created_at;
  return {
    id: String(row.id ?? ""),
    dossierId: typeof row.dossier_id === "string" ? row.dossier_id : null,
    dossierCode,
    ...(dossierName ? { dossierName } : {}),
    status: displayValue(row.status),
    occurredAt: typeof dateValue === "string" ? dateValue : null,
    fields: fields.filter((item) => item.value !== "—"),
  };
}

/** Read operational registers from their authoritative tables under Supabase RLS. */
export async function getOperationalRegister(key: OperationalRegisterKey): Promise<OperationalRegisterResult> {
  const supabase = await createServerSupabaseClient();
  if (key === "committee-all") {
    const { data, error } = await supabase.from("dossiers")
      .select("id, duc_code, name, current_phase, status, committee_decision, committee_decision_reason, committee_decided_at")
      .or("current_phase.eq.committees,committee_decision.not.is.null")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false, nullsFirst: false });
    if (error) return { ok: false, error: "Les DUC en phase de décision d’octroi ne peuvent pas être chargés." };
    const dossierIds = (data ?? []).map((row) => row.id);
    const [{ data: historyRows }, { data: letters }] = await Promise.all([
      supabase.from("dossier_events").select("dossier_id, payload, occurred_at, actor_role")
        .in("dossier_id", dossierIds).eq("event_type", "COMMITTEE_DECISION").order("occurred_at", { ascending: true }),
      supabase.from("loan_offer_letters").select("id, dossier_id, document_id, viewed_at, accepted_at, dossier_documents!inner(deleted_at)")
        .in("dossier_id", dossierIds).is("dossier_documents.deleted_at", null),
    ]);
    const historyByDossier = new Map<string, Row[]>();
    for (const history of (historyRows ?? []) as unknown as Row[]) {
      const key = String(history.dossier_id);
      historyByDossier.set(key, [...(historyByDossier.get(key) ?? []), history]);
    }
    const letterByDossier = new Map(((letters ?? []) as unknown as Row[]).map((letter) => [String(letter.dossier_id), letter]));
    const records: OperationalRegisterRecord[] = (data ?? []).map((row) => {
      const history = historyByDossier.get(row.id) ?? [];
      const letter = letterByDossier.get(row.id);
      const historyFields = history.map((entry, index) => {
        const payload = entry.payload && typeof entry.payload === "object" ? entry.payload as Row : {};
        const decisionName = payload.decision === "approve" ? "Accord favorable" : payload.decision === "reject" ? "Rejet défavorable" : "Ajourné avec motif";
        const reason = typeof payload.reason === "string" ? ` · ${payload.reason}` : "";
        const when = formatDate(entry.occurred_at);
        return { label: `Décision ${index + 1} · ${when}`, value: `${decisionName}${reason} · ${String(entry.actor_role ?? "")}` };
      });
      const decision = row.committee_decision === "approve" ? "Accord favorable"
        : row.committee_decision === "reject" ? "Rejet défavorable"
          : row.committee_decision === "adjourn" ? "Demande ajournée" : null;
      return {
        id: row.id,
        dossierId: row.id,
        dossierCode: row.duc_code,
        dossierName: row.name,
        currentPhase: row.current_phase,
        status: row.committee_decision === "adjourn" ? "adjourned"
          : row.committee_decision === "reject" ? "rejected"
            : row.committee_decision === "approve" ? "approved" : "scheduled",
        occurredAt: row.committee_decided_at,
        fields: [
          ...(decision ? [{ label: "Décision finale", value: decision }] : []),
          ...(row.committee_decision_reason ? [{ label: "Motif", value: row.committee_decision_reason }] : []),
          ...historyFields,
          ...(letter ? [{ label: "Lettre", value: letter.accepted_at ? `Acceptée le ${formatDate(letter.accepted_at)}` : letter.viewed_at ? `Consultée le ${formatDate(letter.viewed_at)}` : "Générée · non consultée" }] : []),
        ],
        letterId: typeof letter?.id === "string" ? letter.id : null,
        letterDocumentId: typeof letter?.document_id === "string" ? letter.document_id : null,
        letterViewedAt: typeof letter?.viewed_at === "string" ? letter.viewed_at : null,
        letterAcceptedAt: typeof letter?.accepted_at === "string" ? letter.accepted_at : null,
      };
    });
    return { ok: true, records };
  }
  const { data, error } = await readRows(key, supabase);
  if (error) return { ok: false, error: "Ce registre ne peut pas être chargé dans votre périmètre." };

  const rows = ((data ?? []) as unknown) as Row[];
  const dossierResult = await getOperationalDossiers();
  if (!dossierResult.ok) return { ok: false, error: dossierResult.error };
  const dossierById = new Map(dossierResult.dossiers.map((dossier) => [dossier.id, dossier]));

  if (key === "disbursements") {
    const disbursementIds = rows.map((row) => String(row.id));
    const dossierIds = [...new Set(rows.map((row) => String(row.dossier_id)))];
    const [{ data: events, error: eventError }, { data: offers, error: offerError }] = await Promise.all([
      supabase.from("disbursement_events").select("disbursement_id, event_type, previous_status, new_status, previous_amount, new_amount, reason, actor_role, occurred_at")
        .in("disbursement_id", disbursementIds).order("occurred_at", { ascending: true }),
      supabase.from("loan_offers").select("dossier_id, offer_amount, status, created_at")
        .in("dossier_id", dossierIds).eq("status", "accepted").is("deleted_at", null)
        .order("created_at", { ascending: false }),
    ]);
    if (eventError || offerError) return { ok: false, error: "L’historique ou le montant des offres acceptées ne peut pas être chargé." };

    const offerAmountByDossier = new Map<string, number>();
    for (const offer of offers ?? []) {
      if (!offerAmountByDossier.has(offer.dossier_id)) offerAmountByDossier.set(offer.dossier_id, Number(offer.offer_amount));
    }
    const sentByDossier = new Map<string, number>();
    for (const row of rows) {
      if (row.status === "sended") sentByDossier.set(String(row.dossier_id), (sentByDossier.get(String(row.dossier_id)) ?? 0) + Number(row.amount));
    }
    const eventsByDisbursement = new Map<string, Row[]>();
    for (const event of (events ?? []) as unknown as Row[]) {
      const id = String(event.disbursement_id);
      eventsByDisbursement.set(id, [...(eventsByDisbursement.get(id) ?? []), event]);
    }
    const statusLabel = (status: unknown) => status === "planned" ? "Planifié" : status === "validated" ? "Validé" : status === "sended" ? "Envoyé" : status === "cancelled" ? "Annulé" : displayValue(status);
    return {
      ok: true,
      records: rows.map((row) => {
        const dossierId = String(row.dossier_id);
        const base = mapRecord(key, row, dossierById.get(dossierId)?.ducCode ?? null, dossierById.get(dossierId)?.clientName ?? null);
        const loanAmount = offerAmountByDossier.get(dossierId);
        const remaining = loanAmount === undefined ? null : Math.max(0, loanAmount - (sentByDossier.get(dossierId) ?? 0));
        const history = (eventsByDisbursement.get(String(row.id)) ?? []).map((event, index) => {
          const oldStatus = event.previous_status ? `${statusLabel(event.previous_status)} → ` : "";
          const amountChange = event.previous_amount !== null && event.previous_amount !== undefined
            && Number(event.previous_amount) !== Number(event.new_amount)
            ? ` · ${formatAmount(event.previous_amount)} → ${formatAmount(event.new_amount)}`
            : ` · ${formatAmount(event.new_amount)}`;
          const reason = typeof event.reason === "string" ? ` · Motif : ${event.reason}` : "";
          return { label: `Historique ${index + 1} · ${formatDate(event.occurred_at)}`, value: `${oldStatus}${statusLabel(event.new_status)}${amountChange}${reason} · ${String(event.actor_role ?? "")}` };
        });
        return {
          ...base,
          fields: [
            ...base.fields,
            ...(remaining === null ? [] : [{ label: "Reste à décaisser", value: formatAmount(remaining) }]),
            ...history,
          ],
        };
      }),
    };
  }

  return {
    ok: true,
    records: rows.map((row) => mapRecord(
      key,
      row,
      typeof row.dossier_id === "string" ? dossierById.get(row.dossier_id)?.ducCode ?? null : null,
      typeof row.dossier_id === "string" ? dossierById.get(row.dossier_id)?.clientName ?? null : null,
    )),
  };
}

export type SavingsTransactionDetail = {
  id: string;
  dossierId: string | null;
  dossierCode: string | null;
  transactionType: string;
  amount: number;
  debit: number | null;
  credit: number | null;
  balanceAfter: number;
  channel: string;
  reference: string | null;
  receiptReference: string | null;
  decisionState: string;
  decisionNote: string | null;
  transactionDate: string;
};

export type SavingsTransactionResult =
  | { ok: true; transaction: SavingsTransactionDetail }
  | { ok: false; error: string };

/** Read a persisted savings entry without loading the account holder's profile. */
export async function getSavingsTransactionDetail(id: string): Promise<SavingsTransactionResult> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("savings_transactions")
    .select("id, dossier_id, transaction_type, amount, debit, credit, balance_after, channel, reference, receipt_ref, decision_state, decision_note, transaction_date")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data) return { ok: false, error: "Cette opération n’est pas accessible dans votre périmètre." };

  const row = data as unknown as Row;
  const dossierId = typeof row.dossier_id === "string" ? row.dossier_id : null;
  let dossierCode: string | null = null;
  if (dossierId) {
    const dossierResult = await getOperationalDossiers({ dossierId });
    if (!dossierResult.ok) return { ok: false, error: dossierResult.error };
    dossierCode = dossierResult.dossiers[0]?.ducCode ?? null;
  }

  return {
    ok: true,
    transaction: {
      id: String(row.id),
      dossierId,
      dossierCode,
      transactionType: displayValue(row.transaction_type),
      amount: Number(row.amount ?? 0),
      debit: row.debit === null ? null : Number(row.debit),
      credit: row.credit === null ? null : Number(row.credit),
      balanceAfter: Number(row.balance_after ?? 0),
      channel: displayValue(row.channel),
      reference: typeof row.reference === "string" ? row.reference : null,
      receiptReference: typeof row.receipt_ref === "string" ? row.receipt_ref : null,
      decisionState: displayValue(row.decision_state),
      decisionNote: typeof row.decision_note === "string" ? row.decision_note : null,
      transactionDate: String(row.transaction_date ?? ""),
    },
  };
}
