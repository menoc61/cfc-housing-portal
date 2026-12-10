import { createServerSupabaseClient } from "@/server/supabase/server";
import type { SavingsPassbook, SavingsTransaction } from "@/domain/entities/client";

/** Read the authenticated citizen's own passbook through the existing RLS policies. */
export async function getCitizenSavingsPassbook(userId: string): Promise<SavingsPassbook | null> {
  const supabase = await createServerSupabaseClient();
  const { data: account, error } = await supabase.from("savings_accounts")
    .select("id, account_number, opening_date, balance, target_amount, target_duration_months, interest_rate, status")
    .eq("citizen_id", userId).is("deleted_at", null)
    .order("opening_date", { ascending: false }).limit(1).maybeSingle();
  if (error || !account) return null;
  const { data: rows } = await supabase.from("savings_transactions")
    .select("id, transaction_type, amount, debit, credit, balance_after, channel, reference, description, decision_state, decision_note, transaction_date")
    .eq("account_id", account.id).is("deleted_at", null)
    .order("transaction_date", { ascending: false });
  const transactions: SavingsTransaction[] = (rows ?? []).map((row) => ({
    id: row.id,
    date: new Intl.DateTimeFormat("fr-FR").format(new Date(`${row.transaction_date}T00:00:00`)),
    amount: Number(row.amount),
    type: row.transaction_type === "deposit" ? "Versement" : row.transaction_type === "withdrawal" ? "Retrait" : row.transaction_type === "interest" ? "Intérêts" : row.transaction_type,
    status: row.decision_state as SavingsTransaction["status"],
    statusNote: row.decision_note ?? undefined,
    description: row.description ?? "Opération d’épargne",
    channel: row.channel,
    reference: row.reference ?? "—",
    debit: row.debit === null ? null : Number(row.debit),
    credit: row.credit === null ? null : Number(row.credit),
    balance: Number(row.balance_after),
  }));
  return {
    accountId: account.id,
    accountNumber: account.account_number,
    openDate: new Intl.DateTimeFormat("fr-FR").format(new Date(`${account.opening_date}T00:00:00`)),
    savingsTarget: account.target_amount === null ? null : Number(account.target_amount),
    targetDurationMonths: account.target_duration_months,
    currentBalance: Number(account.balance),
    interestRate: account.interest_rate === null ? "3,25 %" : `${Number(account.interest_rate).toLocaleString("fr-FR")} %`,
    status: account.status,
    transactions,
  } as SavingsPassbook;
}
