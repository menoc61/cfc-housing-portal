"use client";

import * as React from "react";
import { Download, Eye, LoaderCircle, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canDeleteOfferLetterDocumentAction, deleteOfferLetterDocumentAction, getSignedDownloadUrlAction } from "@/components/upload/storage";

export function CommitteeLetterActions({ documentId, dossierCode }: { documentId: string; dossierCode: string }) {
  const router = useRouter();
  const [url, setUrl] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState(false);
  const [canDelete, setCanDelete] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { void canDeleteOfferLetterDocumentAction(documentId).then((result) => { if (result.ok) setCanDelete(result.data.allowed); }); }, [documentId]);
  const preview = async () => {
    setBusy(true);
    const result = await getSignedDownloadUrlAction({ documentId });
    setBusy(false);
    if (!result.ok) { toast.error(result.error.message); return; }
    setUrl(result.data.url); setOpen(true);
  };
  const remove = async () => {
    if (!window.confirm("Retirer cette lettre du dossier ? Cette action suit les droits de suppression du document.")) return;
    setBusy(true);
    const result = await deleteOfferLetterDocumentAction(documentId);
    setBusy(false);
    if (!result.ok) { toast.error(result.error); return; }
    toast.success("La lettre a été retirée du dossier.");
    router.refresh();
  };
  return <>
    <div className="flex items-center justify-end gap-1">
      <Button size="icon-sm" variant="ghost" title="Prévisualiser la lettre" aria-label="Prévisualiser la lettre" disabled={busy} onClick={() => void preview()}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Eye className="size-4" />}</Button>
      {canDelete ? <Button size="icon-sm" variant="ghost" className="text-destructive" title="Supprimer la lettre" aria-label="Supprimer la lettre" disabled={busy} onClick={() => void remove()}><Trash2 className="size-4" /></Button> : null}
    </div>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="flex h-[88vh] max-w-5xl flex-col">
      <DialogHeader><DialogTitle>Lettre d’accord de prêt</DialogTitle><DialogDescription>{dossierCode}</DialogDescription></DialogHeader>
      {url ? <><Button asChild size="sm" className="w-fit"><a href={url} download={`notification-accord-${dossierCode}.pdf`}><Download className="size-4" />Télécharger</a></Button><iframe title="Lettre d’accord de prêt" src={url} className="min-h-0 flex-1 border bg-background" /></> : null}
    </DialogContent></Dialog>
  </>;
}
