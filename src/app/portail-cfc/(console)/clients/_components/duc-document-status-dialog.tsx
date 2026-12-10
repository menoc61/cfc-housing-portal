"use client";

import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ClientDocument } from "@/domain/entities/client";
import { getDossierDocumentDecisionOptionsAction } from "@/server/actions/dossiers";
import { DucDocumentDecisionActions } from "./duc-document-decision-actions";

type DecisionOptions = { canValidate: boolean; canReject: boolean };

interface DucDocumentStatusDialogProps {
  file: ClientDocument | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDecisionComplete: () => void;
}

/** A dedicated status editor, separate from the document preview dialog. */
export function DucDocumentStatusDialog({
  file,
  open,
  onOpenChange,
  onDecisionComplete,
}: DucDocumentStatusDialogProps) {
  const [options, setOptions] = React.useState<DecisionOptions | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [retryKey, setRetryKey] = React.useState(0);

  React.useEffect(() => {
    if (!open || !file) return;
    let cancelled = false;
    setOptions(null);
    setError(null);
    setLoading(true);
    void getDossierDocumentDecisionOptionsAction(file.id)
      .then((result) => {
        if (cancelled) return;
        if (result.ok) setOptions(result.options);
        else setError(result.error);
      })
      .catch(() => {
        if (!cancelled) setError("Les actions de statut n’ont pas pu être chargées. Réessayez.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [file, open, retryKey]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-0">
        <DialogHeader>
          <DialogTitle>Modifier le statut de la pièce</DialogTitle>
          <DialogDescription>
            {file ? `${file.name}${file.fileName ? ` · ${file.fileName}` : ""}` : "Document du DUC"}
          </DialogDescription>
          {file ? <Badge variant="outline" className="mt-2 w-fit">Statut actuel : {file.status}</Badge> : null}
        </DialogHeader>

        {loading ? (
          <p role="status" className="px-6 py-5 text-sm text-muted-foreground">Chargement des actions autorisées…</p>
        ) : error ? (
          <div className="space-y-3 px-6 py-5">
            <p role="alert" className="text-sm text-destructive">{error}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setRetryKey((key) => key + 1)}>
              Réessayer
            </Button>
          </div>
        ) : options && (options.canValidate || options.canReject) && file ? (
          <DucDocumentDecisionActions
            documentId={file.id}
            canValidate={options.canValidate}
            canReject={options.canReject}
            onComplete={onDecisionComplete}
          />
        ) : options ? (
          <p role="status" className="px-6 py-5 text-sm text-muted-foreground">
            Cette pièce ne peut plus être modifiée ou votre compte n’a pas l’habilitation nécessaire.
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
