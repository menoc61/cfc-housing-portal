"use client";

import * as React from "react";
import { Download, Printer, Target, WalletCards } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { formatFCFA } from "@/lib/utils";
import { updateSavingsGoalAction } from "@/server/actions/savings";
import { buildSavingsCsv, buildSavingsStatementHtml, SAVINGS_CSV_BOM, savingsStatementFilename } from "@/app/portail-cfc/(console)/clients/_components/savings-statement";
import type { SavingsPassbook } from "@/domain/entities/client";
import { TablePagination } from "@/components/data-table/table-pagination";
import { useTablePagination } from "@/components/data-table/use-table-pagination";

export function ClientSavingsPassbook({ passbook, clientName }: { passbook: SavingsPassbook | null; clientName: string }) {
  const [target, setTarget] = React.useState(passbook?.savingsTarget?.toString() ?? "");
  const [months, setMonths] = React.useState(passbook?.targetDurationMonths?.toString() ?? "");
  const [saving, setSaving] = React.useState(false);
  const pagination = useTablePagination(passbook?.transactions.length ?? 0);
  if (!passbook) return <div className="mx-auto max-w-4xl px-4 py-16 text-center"><WalletCards className="mx-auto size-10 text-muted-foreground"/><h1 className="mt-4 text-xl font-semibold">Aucun carnet d’épargne ouvert</h1><p className="mt-2 text-sm text-muted-foreground">Votre gestionnaire pourra ouvrir votre carnet. Il apparaîtra ici dès qu’il sera disponible.</p></div>;
  const pct = passbook.savingsTarget ? Math.min(100, Math.round(passbook.currentBalance / passbook.savingsTarget * 100)) : 0;
  const pageTransactions = passbook.transactions.slice(pagination.startIndex, pagination.endIndex);
  const saveGoal = async () => {
    setSaving(true);
    const result = await updateSavingsGoalAction({ accountId: passbook.accountId, targetAmount: target ? Number(target) : null, durationMonths: months ? Number(months) : null });
    setSaving(false);
    if (!result.ok) { toast.error(result.error); return; }
    toast.success("Votre objectif a été enregistré.");
    window.location.reload();
  };
  const exportCsv = () => {
    const blob = new Blob([SAVINGS_CSV_BOM, buildSavingsCsv(passbook.transactions)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = savingsStatementFilename(passbook.accountNumber); a.click(); URL.revokeObjectURL(url);
  };
  const print = () => {
    const win = window.open("", "_blank", "width=960,height=720");
    if (!win) { toast.error("La fenêtre d’impression a été bloquée."); return; }
    win.document.write(buildSavingsStatementHtml({ accountNumber: passbook.accountNumber, clientName, balance: passbook.currentBalance, transactions: passbook.transactions })); win.document.close(); win.focus(); win.print();
  };
  return <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
    <header><Badge variant="cfc">Espace citoyen</Badge><h1 className="mt-2 text-2xl font-semibold">Mon carnet d’épargne</h1><p className="text-sm text-muted-foreground">Consultez votre solde, vos opérations et la progression de votre objectif.</p></header>
    <section className="space-y-5 rounded-xl border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="font-semibold">Carnet d’épargne logement <Badge variant="outline" className="font-mono">{passbook.accountNumber}</Badge></h2><p className="mt-1 text-sm text-muted-foreground">Ouvert le {passbook.openDate} · {passbook.transactions.length} opération(s)</p></div><div className="flex gap-2"><Button variant="outline" size="sm" onClick={print}><Printer className="size-4"/>Imprimer le relevé</Button><Button variant="outline" size="sm" onClick={exportCsv}><Download className="size-4"/>Exporter CSV</Button></div></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[["Solde actuel",formatFCFA(passbook.currentBalance)],["Objectif",passbook.savingsTarget ? formatFCFA(passbook.savingsTarget) : "À définir"],["Taux annuel",passbook.interestRate],["Durée",passbook.targetDurationMonths ? `${passbook.targetDurationMonths} mois` : "À définir"]].map(([label,value])=><div key={label} className="rounded-lg border bg-muted/30 p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-semibold">{value}</p></div>)}</div>
      {passbook.savingsTarget ? <div><div className="mb-2 flex justify-between text-sm"><span>Progression de l’objectif</span><span>{pct}% · {formatFCFA(passbook.currentBalance)} / {formatFCFA(passbook.savingsTarget)}</span></div><Progress value={pct}/></div> : null}
      <div className="rounded-lg border p-4"><div className="mb-3 flex items-center gap-2"><Target className="size-4 text-primary"/><h3 className="font-medium">Mon objectif d’épargne</h3></div><p className="mb-4 text-xs text-muted-foreground">Ces informations sont facultatives et pourront être ajustées par votre gestionnaire.</p><div className="flex flex-wrap items-end gap-3"><label className="grid gap-1 text-xs">Montant souhaité (FCFA)<Input type="number" min="1" value={target} onChange={e=>setTarget(e.target.value)} placeholder="Ex. 2 000 000"/></label><label className="grid gap-1 text-xs">Durée (mois)<Input type="number" min="1" max="600" value={months} onChange={e=>setMonths(e.target.value)} placeholder="Ex. 24"/></label><Button onClick={()=>void saveGoal()} disabled={saving}>{saving?"Enregistrement…":"Enregistrer mon objectif"}</Button></div></div>
    </section>
    <section className="overflow-hidden rounded-xl border bg-card"><div className="border-b p-4"><h2 className="font-semibold">Historique des opérations</h2></div><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-muted/40 text-xs text-muted-foreground"><tr>{["Date","Opération","Libellé","Référence","Débit","Crédit","État","Solde après opération"].map(x=><th key={x} className="whitespace-nowrap px-3 py-3">{x}</th>)}</tr></thead><tbody className="divide-y">{passbook.transactions.length ? pageTransactions.map(t=><tr key={t.id}><td className="whitespace-nowrap px-3 py-3">{t.date}</td><td className="px-3 py-3">{t.type}</td><td className="px-3 py-3">{t.description}</td><td className="px-3 py-3">{t.reference}</td><td className="px-3 py-3">{t.debit===null?"—":formatFCFA(t.debit)}</td><td className="px-3 py-3">{t.credit===null?"—":formatFCFA(t.credit)}</td><td className="px-3 py-3">{t.status === "validated" ? "Validée" : t.status === "rejected" ? "Rejetée" : "En attente"}</td><td className="whitespace-nowrap px-3 py-3">{formatFCFA(t.balance)}</td></tr>):<tr><td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">Aucune opération enregistrée.</td></tr>}</tbody></table></div><TablePagination totalRows={passbook.transactions.length} page={pagination.page} pageCount={pagination.pageCount} onPageChange={pagination.setPage} /></section>
  </main>;
}
