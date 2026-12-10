"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { OperationalRegisterRecord } from "@/domain/entities/operational-register";
import { transitionDisbursementAction } from "@/server/actions/disbursements";

export function DisbursementRecordActions({
  record,
  canValidate,
  canSend,
}: {
  record: OperationalRegisterRecord;
  canValidate: boolean;
  canSend: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = React.useState<"cancel" | "correct" | null>(null);
  const [amount, setAmount] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const operate = async (status: "validated" | "sended" | "cancelled", extra?: { amount?: number; reason?: string }) => {
    setBusy(true);
    const result = await transitionDisbursementAction({ disbursementId: record.id, status, ...extra });
    setBusy(false);
    if (!result.ok) { toast.error(result.error); return; }
    toast.success(status === "validated" ? "Versement validé." : status === "sended" ? "Versement envoyé et solde recalculé." : "Versement annulé et solde recalculé.");
    setMode(null); setAmount(""); setReason(""); router.refresh();
  };

  return (
    <>
      <div className="flex flex-wrap justify-end gap-1.5">
        {record.status === "planned" && canValidate ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void operate("validated")}>Valider</Button> : null}
        {record.status === "validated" && canSend ? <Button size="sm" disabled={busy} onClick={() => void operate("sended")}>Envoyer</Button> : null}
        {record.status === "sended" && canSend ? <Button size="sm" variant="outline" disabled={busy} onClick={() => { setAmount(record.fields.find((field) => field.label === "Montant")?.value.replace(/[^\d,.-]/g, "").replace(",", ".") ?? ""); setMode("correct"); }}>Corriger</Button> : null}
        {(record.status === "planned" && canValidate) || (record.status === "validated" && canValidate) || (record.status === "sended" && canSend) ? <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => setMode("cancel")}>Annuler</Button> : null}
        {busy ? <LoaderCircle className="mt-1 size-4 animate-spin" aria-label="Mise à jour en cours" /> : null}
      </div>
      <Dialog open={mode !== null} onOpenChange={(open) => { if (!open && !busy) setMode(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{mode === "correct" ? "Corriger le montant envoyé" : "Annuler le décaissement"}</DialogTitle>
            <DialogDescription>{record.dossierCode} · {record.fields.find((field) => field.label === "Référence de paiement")?.value ?? "Référence indisponible"}. Le recalcul du solde et la trace d’audit sont enregistrés ensemble.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            {mode === "correct" ? <div className="grid gap-1.5"><Label htmlFor={`disbursement-correction-${record.id}`}>Nouveau montant (FCFA)</Label><Input id={`disbursement-correction-${record.id}`} type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></div> : null}
            <div className="grid gap-1.5"><Label htmlFor={`disbursement-reason-${record.id}`}>Motif obligatoire</Label><Input id={`disbursement-reason-${record.id}`} value={reason} maxLength={1000} onChange={(event) => setReason(event.target.value)} placeholder={mode === "correct" ? "Expliquez la correction comptable…" : "Expliquez l’annulation…"} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setMode(null)}>Retour</Button>
            <Button variant={mode === "cancel" ? "destructive" : "default"} disabled={busy || !reason.trim() || (mode === "correct" && !(Number(amount) > 0))} onClick={() => mode === "correct" ? void operate("sended", { amount: Number(amount), reason }) : void operate("cancelled", { reason })}>
              {busy ? "Enregistrement…" : mode === "correct" ? "Enregistrer la correction" : "Confirmer l’annulation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
