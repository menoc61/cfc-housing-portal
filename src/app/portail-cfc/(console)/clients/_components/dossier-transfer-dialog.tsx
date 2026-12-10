"use client";

import * as React from "react";
import { ArrowRightLeft } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ClientItem } from "@/domain/entities/client";
import { getDossierTransferOptionsAction, transferDossierAction } from "@/server/actions/dossier-transfer";
import type { DossierTransferOptions } from "@/server/actions/dossier-transfer";

export function DossierTransferDialog({ client, open, onOpenChange, onTransferred }: {
  client: ClientItem | null; open: boolean; onOpenChange: (open: boolean) => void; onTransferred: () => void;
}) {
  const [options, setOptions] = React.useState<Extract<DossierTransferOptions, { ok: true }> | null>(null);
  const [role, setRole] = React.useState("");
  const [userId, setUserId] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  React.useEffect(() => {
    if (!open || !client) return;
    setRole(""); setUserId(""); setReason(""); setOptions(null); setLoading(true);
    void getDossierTransferOptionsAction(client.id).then((result) => {
      if (!result.ok) toast.error(result.error);
      else setOptions(result);
    }).finally(() => setLoading(false));
  }, [open, client]);
  const recipients = options?.recipients.filter((recipient) => recipient.role === role) ?? [];
  async function submit() {
    if (!client) return;
    setSubmitting(true);
    const result = await transferDossierAction({ dossierId: client.id, recipientUserId: userId, recipientRole: role, reason });
    setSubmitting(false);
    if (!result.ok) { toast.error(result.error); return; }
    toast.success(`Dossier transféré à ${result.recipientName}.`);
    onOpenChange(false); onTransferred();
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <DialogHeader className="text-left">
        <DialogTitle className="flex items-center gap-2"><ArrowRightLeft className="size-4" /> Transférer le dossier</DialogTitle>
        <DialogDescription>Vous souhaitez transférer le {client?.ducId} de {client?.name}.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-2"><Label htmlFor="transfer-reason">Motif du transfert</Label>
          <Textarea id="transfer-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} placeholder="Expliquez pourquoi vous transférez ce dossier…" />
          <p className="text-xs text-muted-foreground">10 caractères minimum.</p>
        </div>
        <div className="space-y-2"><Label>Service / rôle</Label>
          <Select value={role} onValueChange={(value) => { setRole(value); setUserId(""); }} disabled={loading || !options?.roles.length}>
            <SelectTrigger><SelectValue placeholder={loading ? "Chargement…" : "Choisir un rôle"} /></SelectTrigger>
            <SelectContent>{options?.roles.map((item) => <SelectItem key={item.code} value={item.code}>{item.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2"><Label>Collaborateur</Label>
          <Select value={userId} onValueChange={setUserId} disabled={!role || !recipients.length}>
            <SelectTrigger><SelectValue placeholder={!role ? "Choisissez d’abord un rôle" : "Choisir un collaborateur"} /></SelectTrigger>
            <SelectContent>{recipients.map((item) => <SelectItem key={item.userId} value={item.userId}>{item.fullName}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
        <Button type="button" variant="cfc" onClick={() => void submit()} disabled={submitting || !userId || reason.trim().length < 10}>
          {submitting ? "Transfert…" : "Confirmer le transfert"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
