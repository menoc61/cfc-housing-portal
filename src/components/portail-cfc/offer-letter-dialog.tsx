"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { generateOfferLetterAction, getOfferLetterPrefillAction, type OfferLetterFormFields } from "@/server/actions/loan-offer-letter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const FIELD_CONFIG: { key: keyof OfferLetterFormFields; label: string; type?: "number" | "date" | "email"; multiline?: boolean; source?: "dossier" | "parametre" | "saisie" }[] = [
  { key: "lenderName", label: "Organisme prêteur", source: "parametre" }, { key: "lenderAddress", label: "Adresse du prêteur", source: "parametre" },
  { key: "lenderContact", label: "Téléphone et courriel du prêteur", source: "saisie" }, { key: "borrowerAddress", label: "Adresse du client", source: "dossier" },
  { key: "city", label: "Ville de rédaction", source: "dossier" }, { key: "amount", label: "Montant accordé (FCFA)", type: "number", source: "dossier" },
  { key: "durationYears", label: "Durée (années)", type: "number", source: "dossier" }, { key: "rate", label: "Taux annuel (%)", type: "number", source: "dossier" },
  { key: "monthlyPayment", label: "Montant des échéances (FCFA / mois)", type: "number", source: "dossier" },
  { key: "firstDueDate", label: "Date de première échéance (vide si à compter du déblocage)" },
  { key: "guarantees", label: "Garanties et assurances", multiline: true },
  { key: "additionalDocuments", label: "Pièces complémentaires avant déblocage", multiline: true },
  { key: "validUntil", label: "Validité de l’accord", type: "date", source: "dossier" }, { key: "signatureDeadline", label: "Date limite de signature", type: "date", source: "saisie" },
  { key: "adviserName", label: "Conseiller chargé du suivi", source: "dossier" }, { key: "adviserPhone", label: "Téléphone du conseiller", source: "saisie" },
  { key: "adviserEmail", label: "Courriel du conseiller", type: "email" }, { key: "signatoryName", label: "Nom du signataire" },
  { key: "signatoryTitle", label: "Fonction du signataire" },
];

export function OfferLetterDialog({ dossierId, dossierCode, open, onOpenChange }: { dossierId: string; dossierCode: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [values, setValues] = React.useState<Partial<OfferLetterFormFields>>({});
  const [borrowerName, setBorrowerName] = React.useState("");
  const [requestDate, setRequestDate] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    setLoading(true);
    void getOfferLetterPrefillAction(dossierId).then((result) => {
      if (!result.ok) { toast.error(result.error); onOpenChange(false); return; }
      setValues(result.data);
      setBorrowerName(result.data.borrowerName);
      setRequestDate(result.data.requestDate);
    }).finally(() => setLoading(false));
  }, [dossierId, onOpenChange, open]);

  const update = (key: keyof OfferLetterFormFields, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const submit = async () => {
    setSaving(true);
    const result = await generateOfferLetterAction({ dossierId, fields: values });
    setSaving(false);
    if (!result.ok) { toast.error(result.error); return; }
    toast.success(`La lettre d’accord de ${borrowerName} a été générée.`);
    onOpenChange(false);
    router.refresh();
  };

  return <Dialog open={open} onOpenChange={(value) => { if (!saving) onOpenChange(value); }}>
    <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
      <DialogHeader><DialogTitle>Générer la lettre de notification d’accord</DialogTitle><DialogDescription>Les données du dossier sont préremplies. Vérifiez les montants et complétez les informations signalées avant de générer la lettre pour {borrowerName || "le client"} · {dossierCode}.</DialogDescription></DialogHeader>
      {loading ? <p role="status" className="py-8 text-center text-sm text-muted-foreground">Chargement des données du dossier…</p> : <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2 rounded-md border bg-blue-50/70 p-3 text-sm dark:bg-blue-950/20"><p className="font-semibold">Données déjà enregistrées dans le dossier</p><dl className="mt-2 grid gap-2 text-xs sm:grid-cols-3"><div><dt className="text-muted-foreground">Emprunteur</dt><dd className="font-medium">{borrowerName}</dd></div><div><dt className="text-muted-foreground">Référence</dt><dd className="font-medium">{dossierCode}</dd></div><div><dt className="text-muted-foreground">Date de demande</dt><dd className="font-medium">{requestDate.slice(0, 10)}</dd></div></dl></div>
        {FIELD_CONFIG.map(({ key, label, type, multiline, source }) => <label key={key} className="grid gap-1.5 text-sm">
          <span className="flex flex-wrap items-center gap-2">{label} <span className="text-destructive" aria-hidden>*</span><span className={`rounded px-1.5 py-0.5 text-[10px] ${source === "dossier" ? "bg-blue-100 text-blue-800" : source === "parametre" ? "bg-slate-100 text-slate-700" : "bg-amber-100 text-amber-900"}`}>{source === "dossier" ? "Dossier · à vérifier" : source === "parametre" ? "Paramètre CFC" : "Saisie complémentaire"}</span></span>
          {multiline ? <Textarea value={String(values[key] ?? "")} onChange={(event) => update(key, event.target.value)} rows={3} required /> : <Input type={type ?? "text"} value={values[key] === undefined ? "" : String(values[key])} onChange={(event) => update(key, event.target.value)} required={key !== "firstDueDate"} min={type === "number" ? 0 : undefined} step={key === "rate" ? "0.001" : type === "number" ? "1" : undefined} />}
        </label>)}
      </div>}
      <p className="text-xs text-muted-foreground">Le montant des échéances sera enregistré sur l’offre et le dossier pour être réutilisé lors des déblocages par tranches (phase 5).</p>
      <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Annuler</Button><Button onClick={() => void submit()} disabled={loading || saving}>{saving ? "Génération…" : "Générer"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
