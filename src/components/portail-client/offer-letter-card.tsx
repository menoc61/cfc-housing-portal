"use client";

import * as React from "react";
import { Check, CheckCircle2, Eye, FileCheck2, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import type { CitizenOfferLetter } from "@/domain/entities/citizen-space";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CitizenDocumentViewer } from "@/components/portail-client/citizen-document-viewer";
import { acceptOfferLetterAction, markOfferLetterViewedAction } from "@/server/actions/loan-offer-letter";

export function OfferLetterCard({ letter, dossierCode }: { letter: CitizenOfferLetter; dossierCode: string }) {
  const [viewOpen, setViewOpen] = React.useState(false);
  const [acceptOpen, setAcceptOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [acceptedAt, setAcceptedAt] = React.useState(letter.acceptedAt);
  const [viewedAt, setViewedAt] = React.useState(letter.viewedAt);
  const openLetter = () => setViewOpen(true);
  const markViewed = React.useCallback(async () => {
    const result = await markOfferLetterViewedAction(letter.id);
    if (!result.ok) throw new Error(result.error);
    setViewedAt((value) => value ?? new Date().toISOString());
  }, [letter.id]);
  const accept = async () => {
    setBusy(true);
    const result = await acceptOfferLetterAction(letter.id);
    setBusy(false);
    if (!result.ok) { toast.error(result.error); return; }
    setAcceptedAt(result.data.acceptedAt);
    setAcceptOpen(false);
    toast.success("Votre acceptation a été enregistrée.");
  };
  const formatDate = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" }).format(new Date(value));

  return <>
    <article className="rounded-xl border-2 border-emerald-300 bg-emerald-50/70 p-4 shadow-sm dark:border-emerald-900 dark:bg-emerald-950/20" aria-labelledby="offer-letter-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"><FileCheck2 className="size-5" aria-hidden /></span>
          <div><h4 id="offer-letter-title" className="font-semibold">Lettre de notification d’accord de prêt</h4><p className="text-xs text-muted-foreground">Dossier {dossierCode} · Document officiel</p>
            {acceptedAt ? <p className="mt-1 text-xs font-medium text-emerald-800 dark:text-emerald-300">Acceptée le {formatDate(acceptedAt)}</p> : viewedAt ? <p className="mt-1 text-xs text-muted-foreground">Consultée le {formatDate(viewedAt)} · En attente de votre acceptation</p> : <p className="mt-1 text-xs text-muted-foreground">Votre consultation et votre acceptation sont enregistrées séparément.</p>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" size="icon" variant="outline" aria-label="Consulter la lettre d’accord" title="Consulter la lettre" disabled={busy} onClick={() => void openLetter()}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Eye className="size-4" />}</Button>
          {acceptedAt ? <span aria-label="Acceptation confirmée" title="Acceptation confirmée" className="inline-flex size-9 items-center justify-center rounded-md bg-emerald-600 text-white"><Check className="size-5" /></span> : <Button type="button" size="icon" className="bg-emerald-600 text-white hover:bg-emerald-700" aria-label="Accepter les conditions de la lettre" title={viewedAt ? "Accepter les conditions" : "Consultez la lettre avant de l’accepter"} disabled={busy || !viewedAt} onClick={() => setAcceptOpen(true)}><CheckCircle2 className="size-5" /></Button>}
        </div>
      </div>
      {letter.monthlyPayment !== null ? <p className="mt-3 text-sm font-medium">Échéance mensuelle : {new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(letter.monthlyPayment)} FCFA</p> : null}
    </article>
    <CitizenDocumentViewer documentId={letter.documentId} documentName="Lettre de notification d’accord de prêt" fileName={`notification-accord-${dossierCode}.pdf`} mimeType="application/pdf" open={viewOpen} onOpenChange={setViewOpen} onViewed={markViewed} />
    <Dialog open={acceptOpen} onOpenChange={(open) => { if (!busy) setAcceptOpen(open); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Confirmer l’acceptation</DialogTitle><DialogDescription>En confirmant, vous déclarez avoir pris connaissance de la lettre d’accord et accepter les conditions qui y sont présentées. Cette action sera horodatée et rattachée à votre compte.</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setAcceptOpen(false)}>Annuler</Button><Button disabled={busy} onClick={() => void accept()}>{busy ? "Enregistrement…" : "J’accepte les conditions"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
