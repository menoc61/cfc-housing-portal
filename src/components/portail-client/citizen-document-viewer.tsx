"use client";

import * as React from "react";
import { AlertCircle, Download, ExternalLink, LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getSignedDownloadUrlAction } from "@/components/upload/storage";

interface CitizenDocumentViewerProps {
  documentId: string | null;
  documentName: string;
  fileName?: string | null;
  mimeType?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onViewed?: () => Promise<void>;
}

export function CitizenDocumentViewer({
  documentId,
  documentName,
  fileName,
  mimeType,
  open,
  onOpenChange,
  onViewed,
}: CitizenDocumentViewerProps) {
  const [url, setUrl] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [retryKey, setRetryKey] = React.useState(0);

  React.useEffect(() => {
    if (!open || !documentId) return;
    let cancelled = false;
    setUrl(null);
    setError(null);
    setLoading(true);
    void getSignedDownloadUrlAction({ documentId }).then(async (result) => {
      if (cancelled) return;
      if (result.ok) {
        await onViewed?.();
        if (!cancelled) setUrl(result.data.url);
      }
      else setError(result.error.message);
    }).catch(() => {
      if (!cancelled) setError("Le document n’a pas pu être chargé. Réessayez.");
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [documentId, onViewed, open, retryKey]);

  const name = fileName || documentName;
  const isPdf = mimeType === "application/pdf" || name.toLocaleLowerCase("fr").endsWith(".pdf");
  const isImage = mimeType?.startsWith("image/") ?? false;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[88vh] max-w-5xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 pr-12">
          <DialogTitle>{documentName}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
          {url ? (
            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="button" size="sm" variant="outline" asChild>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="size-3.5" aria-hidden /> Ouvrir dans un nouvel onglet
                </a>
              </Button>
              <Button type="button" size="sm" asChild>
                <a href={url} download={name}>
                  <Download className="size-3.5" aria-hidden /> Télécharger
                </a>
              </Button>
            </div>
          ) : null}
        </DialogHeader>

        <div className="relative flex min-h-0 flex-1 items-center justify-center bg-muted/20">
          {loading ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden /> Chargement sécurisé du document…
            </p>
          ) : error ? (
            <div role="alert" className="max-w-md px-6 text-center">
              <AlertCircle className="mx-auto mb-3 size-7 text-destructive" aria-hidden />
              <p className="text-sm">{error}</p>
              <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setRetryKey((key) => key + 1)}>
                Réessayer
              </Button>
            </div>
          ) : url && isPdf ? (
            <iframe src={url} title={documentName} className="size-full border-0 bg-background" />
          ) : url && isImage ? (
            // The short-lived URL is issued server-side after ownership is checked.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={documentName} className="max-h-full max-w-full object-contain" />
          ) : url ? (
            <p className="px-6 text-center text-sm text-muted-foreground">
              L’aperçu intégré n’est pas disponible pour ce format. Utilisez le bouton Télécharger.
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
