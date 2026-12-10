"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarClock, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createDisbursementAction, getDisbursementPlanningOptionsAction, type DisbursementPlanningOption } from "@/server/actions/disbursements";

function formatAmount(amount: number): string {
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(amount)} FCFA`;
}

export function DisbursementPlanner({ canCreate }: { canCreate: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [options, setOptions] = React.useState<DisbursementPlanningOption[]>([]);
  const [dossierId, setDossierId] = React.useState("");
  const [trancheNumber, setTrancheNumber] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void getDisbursementPlanningOptionsAction().then((result) => {
      if (cancelled) return;
      setLoading(false);
      if (!result.ok) { setError(result.error); return; }
      setOptions(result.data);
      const first = result.data[0];
      setDossierId(first?.dossierId ?? "");
      setTrancheNumber(first ? String(first.nextTrancheNumber) : "");
      setAmount(first ? String(first.maxPlannableAmount) : "");
    });
    return () => { cancelled = true; };
  }, [open]);

  const selected = options.find((option) => option.dossierId === dossierId) ?? null;
  const numericAmount = Number(amount);
  const paymentReference = selected && trancheNumber
    ? `DEV-DISB-${selected.dossierCode}-${trancheNumber}`
    : "Générée selon le dossier et la tranche";

  const selectDossier = (nextId: string) => {
    const next = options.find((option) => option.dossierId === nextId);
    setDossierId(nextId);
    setTrancheNumber(next ? String(next.nextTrancheNumber) : "");
    setAmount(next ? String(next.maxPlannableAmount) : "");
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !Number.isInteger(Number(trancheNumber)) || numericAmount <= 0 || numericAmount > selected.maxPlannableAmount) return;
    setSaving(true);
    setError(null);
    const result = await createDisbursementAction({ dossierId, trancheNumber: Number(trancheNumber), amount: numericAmount });
    setSaving(false);
    if (!result.ok) { setError(result.error); return; }
    toast.success(`Versement ${result.data.paymentReference} planifié.`);
    setOpen(false);
    router.refresh();
  };

  if (!canCreate) return null;

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}><CalendarClock className="size-4" aria-hidden />Planifier un versement</Button>
      <Dialog open={open} onOpenChange={(next) => { if (!saving) setOpen(next); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Planifier un versement</DialogTitle>
            <DialogDescription>Le montant restant est calculé à partir du prêt accepté et des versements déjà envoyés.</DialogDescription>
          </DialogHeader>
          {loading ? <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Chargement des dossiers éligibles…</div> : options.length === 0 ? (
            <p className="rounded-md border border-dashed p-5 text-sm text-muted-foreground">Aucun dossier de phase 5 ne possède actuellement de solde disponible sur une offre acceptée.</p>
          ) : (
            <form id="disbursement-plan-form" className="grid gap-4" onSubmit={(event) => void submit(event)}>
              <div className="grid gap-1.5">
                <Label htmlFor="disbursement-payment-reference">Référence de paiement</Label>
                <Input id="disbursement-payment-reference" value={paymentReference} readOnly className="font-mono" />
                <p className="text-xs text-muted-foreground">Format repris des écritures existantes : DEV-DISB-[dossier]-[tranche].</p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="disbursement-dossier">Dossier du client</Label>
                <select id="disbursement-dossier" required value={dossierId} onChange={(event) => selectDossier(event.target.value)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
                  {options.map((option) => <option key={option.dossierId} value={option.dossierId}>{option.dossierCode} · {option.clientName}</option>)}
                </select>
              </div>
              {selected ? <div className="grid gap-2 rounded-md bg-muted/40 p-3 text-xs sm:grid-cols-2"><p>Montant total accepté <strong className="block text-sm">{formatAmount(selected.offerAmount)}</strong></p><p>Reste après versements envoyés <strong className="block text-sm">{formatAmount(selected.remainingAmount)}</strong></p><p className="sm:col-span-2">Disponible pour cette nouvelle planification <strong>{formatAmount(selected.maxPlannableAmount)}</strong></p></div> : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5"><Label htmlFor="disbursement-tranche">Numéro de tranche</Label><Input id="disbursement-tranche" type="number" min="1" max="32767" step="1" required value={trancheNumber} onChange={(event) => setTrancheNumber(event.target.value)} /></div>
                <div className="grid gap-1.5"><Label htmlFor="disbursement-amount">Montant de la tranche (FCFA)</Label><Input id="disbursement-amount" type="number" min="0.01" max={selected?.maxPlannableAmount ?? 0} step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} /><span className="text-[11px] text-muted-foreground">Aucun montant par tranche n’est défini dans le modèle actuel. Le formulaire propose le solde planifiable, modifiable dans cette limite.</span></div>
              </div>
              <div className="grid gap-1.5"><Label>Statut initial</Label><Input value="planned · Planifié" readOnly /></div>
              {error ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : null}
            </form>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={saving}>Fermer</Button>
            {options.length > 0 && !loading ? <Button type="submit" form="disbursement-plan-form" disabled={saving || !selected || numericAmount <= 0 || numericAmount > (selected?.maxPlannableAmount ?? 0) || Number(trancheNumber) < 1}>{saving ? <LoaderCircle className="size-4 animate-spin" /> : null}{saving ? "Enregistrement…" : "Enregistrer la planification"}</Button> : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
