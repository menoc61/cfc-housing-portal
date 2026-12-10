"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { reportAction } from "@/lib/action-feedback";
import { updateDossierRequestAmountsAction } from "@/server/actions/kanban";

export function RequestAmountsForm({ dossierId, loanAmount, initialContributionAmount }: { dossierId: string; loanAmount: number | null; initialContributionAmount: number | null }) {
  const [loan, setLoan] = React.useState(loanAmount?.toString() ?? "");
  const [contribution, setContribution] = React.useState(initialContributionAmount?.toString() ?? "");
  const [saving, setSaving] = React.useState(false);
  const router = useRouter();

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parse = (value: string) => value.trim() === "" ? null : Number(value);
    const loanValue = parse(loan);
    const contributionValue = parse(contribution);
    if ((loanValue !== null && (!Number.isFinite(loanValue) || loanValue < 0)) || (contributionValue !== null && (!Number.isFinite(contributionValue) || contributionValue < 0))) {
      reportAction({ ok: false, error: "Les montants doivent être positifs ou nuls." });
      return;
    }
    setSaving(true);
    const result = await updateDossierRequestAmountsAction({ dossierId, loanAmount: loanValue, initialContributionAmount: contributionValue });
    setSaving(false);
    reportAction(result, "Les montants du dossier sont mis à jour.");
    if (result.ok) router.refresh();
  };

  return <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
    <label className="grid gap-1.5 text-xs font-medium">Crédit sollicité (FCFA)<Input type="number" min="0" step="1" value={loan} onChange={(event) => setLoan(event.target.value)} disabled={saving} /></label>
    <label className="grid gap-1.5 text-xs font-medium">Apport initial (FCFA)<Input type="number" min="0" step="1" value={contribution} onChange={(event) => setContribution(event.target.value)} disabled={saving} /></label>
    <div className="sm:col-span-2"><Button type="submit" size="sm" disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer les montants"}</Button></div>
  </form>;
}
