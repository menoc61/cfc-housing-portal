"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Database, Search, Vote, FileCheck2 } from "lucide-react";

import type { DisbursementPermissions, OperationalRegisterRecord } from "@/domain/entities/operational-register";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ViewModeToggle, type ViewMode } from "@/components/ui/view-mode-toggle";
import { decideCreditCommitteeAction } from "@/server/actions/committee";
import { OfferLetterDialog } from "@/components/portail-cfc/offer-letter-dialog";
import { CommitteeLetterActions } from "@/components/portail-cfc/committee-letter-actions";
import { TablePagination } from "@/components/data-table/table-pagination";
import { useTablePagination } from "@/components/data-table/use-table-pagination";
import { DisbursementPlanner } from "@/components/portail-cfc/disbursement-planner";
import { DisbursementRecordActions } from "@/components/portail-cfc/disbursement-record-actions";

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date);
}

export function OperationalRegisterView({
  title,
  description,
  records,
  committeeDecisions = false,
  canDecide = false,
  disbursementPermissions,
}: {
  title: string;
  description: string;
  records: OperationalRegisterRecord[];
  committeeDecisions?: boolean;
  canDecide?: boolean;
  disbursementPermissions?: DisbursementPermissions;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [view, setView] = useState<ViewMode>("list");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "deliberated">("all");
  const [selectedRecord, setSelectedRecord] = useState<OperationalRegisterRecord | null>(null);
  const [decision, setDecision] = useState<"approve" | "reject" | "adjourn" | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [letterDossier, setLetterDossier] = useState<OperationalRegisterRecord | null>(null);
  const visibleRecords = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("fr");
    return records.filter((record) => {
      const statusMatches = !committeeDecisions || statusFilter === "all"
        || (statusFilter === "pending" ? ["scheduled", "in_progress"].includes(record.status) : ["deliberated", "adjourned", "approved", "rejected"].includes(record.status));
      const queryMatches = !query || [record.dossierCode ?? "", record.dossierName ?? "", record.status, ...record.fields.map((item) => item.value)]
        .some((value) => value.toLocaleLowerCase("fr").includes(query));
      return statusMatches && queryMatches;
    });
  }, [committeeDecisions, records, search, statusFilter]);
  const pagination = useTablePagination(visibleRecords.length, JSON.stringify([search, statusFilter]));
  const pageRecords = visibleRecords.slice(pagination.startIndex, pagination.endIndex);

  const submitDecision = async () => {
    if (!selectedRecord?.dossierId || !decision) return;
    setSaving(true);
    const result = await decideCreditCommitteeAction({ dossierId: selectedRecord.dossierId, decision, reason });
    setSaving(false);
    if (!result.ok) { toast.error(result.error); return; }
    toast.success("Décision du comité enregistrée.");
    setSelectedRecord(null); setDecision(null); setReason(""); router.refresh();
  };

  const statusLabel = (status: string) => status === "scheduled" || status === "in_progress" ? "En attente" : status === "deliberated" ? "Délibéré" : status === "adjourned" ? "Ajourné" : status === "approved" ? "Accord favorable" : status === "rejected" ? "Rejet définitif" : status === "planned" ? "Planifié" : status === "validated" ? "Validé" : status === "sended" ? "Envoyé" : status === "cancelled" ? "Annulé" : status;
  const openDecision = (record: OperationalRegisterRecord) => {
    setSelectedRecord(record);
    setDecision(record.status === "adjourned" ? "adjourn" : null);
    setReason("");
  };

  return (
    <section className="space-y-5" aria-labelledby="register-title">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 id="register-title" className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {disbursementPermissions ? <DisbursementPlanner canCreate={disbursementPermissions.canCreate} /> : null}
          <Badge variant="outline" className="tabular-nums">{visibleRecords.length} enregistrement{visibleRecords.length === 1 ? "" : "s"}</Badge>
        </div>
      </header>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative max-w-md flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher dans les enregistrements"
            aria-label="Rechercher dans le registre"
            className="pl-9"
          />
        </div>
        <ViewModeToggle value={view} onValueChange={setView} />
      </div>

      {committeeDecisions ? <div className="flex flex-wrap gap-2" aria-label="Filtrer les délibérations par statut">
        {([ ["all", "Tous"], ["pending", "En attente"], ["deliberated", "Délibérés"] ] as const).map(([value, label]) => <Button key={value} size="sm" variant={statusFilter === value ? "default" : "outline"} onClick={() => setStatusFilter(value)}>{label}</Button>)}
      </div> : null}

      {visibleRecords.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card px-6 py-12 text-center">
          <Database className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <h2 className="mt-3 font-semibold">{records.length === 0 ? "Aucun enregistrement dans le registre" : "Aucun résultat"}</h2>
          <p className="mx-auto mt-1 max-w-xl text-sm text-muted-foreground">
            {records.length === 0
              ? "Les lignes affichées proviennent uniquement des données enregistrées dans Supabase et autorisées par votre rôle."
              : "Modifiez la recherche pour retrouver un enregistrement."}
          </p>
        </div>
      ) : (
        view === "grid" ? (
          <ul
            role="list"
            aria-label="Enregistrements en grille"
            className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3"
          >
            {pageRecords.map((record) => (
              <li key={record.id} className="list-none">
                <article className="flex h-full flex-col gap-3 rounded-lg border bg-card p-4">
                  <header className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      {record.dossierId && record.dossierCode ? (
                        <Link href={`/portail-cfc/dossiers/${record.dossierId}`} className="truncate font-mono text-xs font-semibold underline-offset-4 hover:underline">
                          {record.dossierCode}
                        </Link>
                      ) : (
                        <p className="truncate font-mono text-xs font-semibold">{record.dossierCode ?? "—"}</p>
                      )}
                      {record.dossierName ? <p className="mt-1 truncate text-xs text-muted-foreground">{record.dossierName}</p> : null}
                      <p className="mt-1 text-[10px] text-muted-foreground">{formatDate(record.occurredAt)}</p>
                    </div>
                    <Badge variant="secondary" className="text-[10px]">{statusLabel(record.status)}</Badge>
                  </header>
                  <dl className="grid gap-x-4 gap-y-2 border-t pt-3 text-xs sm:grid-cols-2">
                    {record.fields.map((item) => (
                      <div key={`${record.id}-${item.label}`} className="min-w-0">
                        <dt className="text-[10px] text-muted-foreground">{item.label}</dt>
                        <dd className="truncate font-medium">{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                  {committeeDecisions && canDecide ? <div className="mt-auto flex flex-wrap justify-end gap-2 border-t pt-3">{record.currentPhase === "committees" && ["scheduled", "in_progress", "adjourned"].includes(record.status) ? <Button size="sm" variant="outline" onClick={() => openDecision(record)}><Vote className="size-4"/>Décision</Button> : null}{record.currentPhase === "committees" && record.status === "approved" && !record.letterDocumentId ? <Button size="sm" onClick={() => setLetterDossier(record)}><FileCheck2 className="size-4"/>Générer</Button> : null}{record.letterDocumentId ? <CommitteeLetterActions documentId={record.letterDocumentId} dossierCode={record.dossierCode ?? ""} /> : null}</div> : null}
                  {disbursementPermissions ? <DisbursementRecordActions record={record} canValidate={disbursementPermissions.canValidate} canSend={disbursementPermissions.canSend} /> : null}
                </article>
              </li>
            ))}
          </ul>
        ) : (
          <div className="overflow-hidden rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Référence DUC</TableHead>
                  <TableHead>Détails enregistrés</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead>Date</TableHead>
                  {committeeDecisions ? <TableHead className="text-right">Décision</TableHead> : null}
                  {disbursementPermissions ? <TableHead className="text-right">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRecords.map((record) => (
                  <TableRow key={record.id}>
                    <TableCell className="whitespace-nowrap">
                      {record.dossierId && record.dossierCode ? (
                        <Link href={`/portail-cfc/dossiers/${record.dossierId}`} className="font-mono text-xs font-medium underline-offset-4 hover:underline">
                          {record.dossierCode}
                        </Link>
                      ) : <span className="font-mono text-xs text-muted-foreground">{record.dossierCode ?? "—"}</span>}
                      {record.dossierName ? <span className="mt-1 block text-xs text-muted-foreground">{record.dossierName}</span> : null}
                    </TableCell>
                    <TableCell>
                      <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2 xl:grid-cols-3">
                        {record.fields.map((item) => (
                          <div key={`${record.id}-${item.label}`} className="flex min-w-0 gap-1.5">
                            <dt className="shrink-0 text-muted-foreground">{item.label} :</dt>
                            <dd className="truncate font-medium">{item.value}</dd>
                          </div>
                        ))}
                      </dl>
                    </TableCell>
                    <TableCell><Badge variant="secondary" className="text-[10px]">{statusLabel(record.status)}</Badge></TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(record.occurredAt)}</TableCell>
                    {committeeDecisions ? <TableCell className="text-right"><div className="flex justify-end gap-2">{canDecide && record.currentPhase === "committees" && ["scheduled", "in_progress", "adjourned"].includes(record.status) ? <Button size="sm" variant="outline" onClick={() => openDecision(record)}><Vote className="size-4"/>Décision</Button> : null}{canDecide && record.currentPhase === "committees" && record.status === "approved" && !record.letterDocumentId ? <Button size="sm" onClick={() => setLetterDossier(record)}><FileCheck2 className="size-4"/>Générer</Button> : null}{record.letterDocumentId ? <CommitteeLetterActions documentId={record.letterDocumentId} dossierCode={record.dossierCode ?? ""} /> : null}{record.status === "rejected" ? <span className="text-xs font-medium text-destructive">Dossier clôturé</span> : null}{record.status === "deliberated" || record.currentPhase !== "committees" ? <span className="text-xs text-muted-foreground">Décision enregistrée</span> : null}</div></TableCell> : null}
                    {disbursementPermissions ? <TableCell><DisbursementRecordActions record={record} canValidate={disbursementPermissions.canValidate} canSend={disbursementPermissions.canSend} /></TableCell> : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )
      )}
      <TablePagination totalRows={visibleRecords.length} page={pagination.page} pageCount={pagination.pageCount} onPageChange={pagination.setPage} />
      {committeeDecisions ? <Dialog open={Boolean(selectedRecord)} onOpenChange={(open) => { if (!open && !saving) { setSelectedRecord(null); setDecision(null); setReason(""); } }}>
        <DialogContent className="max-h-[88vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{selectedRecord?.status === "adjourned" ? "Réexaminer la décision ajournée" : "Décision finale du comité"}</DialogTitle><DialogDescription>{selectedRecord?.dossierCode}{selectedRecord?.dossierName ? ` · ${selectedRecord.dossierName}` : ""}. {selectedRecord?.status === "adjourned" ? "Consultez les pièces et corrections du dossier avant de confirmer votre décision." : "Choisissez l’issue de la demande."}</DialogDescription></DialogHeader>
          {selectedRecord?.dossierId ? <Link className="text-sm font-medium underline" href={`/portail-cfc/clients/${selectedRecord.dossierId}`}>Consulter le dossier et les pièces corrigées</Link> : null}
          {selectedRecord?.fields.filter((field) => field.label.startsWith("Décision ")).length ? <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border p-3 text-xs"><p className="font-semibold">Historique des décisions</p>{selectedRecord.fields.filter((field) => field.label.startsWith("Décision ")).map((field) => <p key={field.label}><span className="text-muted-foreground">{field.label} : </span>{field.value}</p>)}</div> : null}
          <div className="grid gap-2 sm:grid-cols-3">
            <Button variant={decision === "reject" ? "destructive" : "outline"} onClick={() => setDecision("reject")}>Demande rejetée</Button>
            <Button variant={decision === "adjourn" ? "default" : "outline"} onClick={() => setDecision("adjourn")}>Demande ajournée</Button>
            <Button variant={decision === "approve" ? "default" : "outline"} onClick={() => setDecision("approve")}>Accord favorable</Button>
          </div>
          {decision ? <label className="grid gap-1.5 text-sm">Motif ou commentaire {decision === "adjourn" ? "obligatoire" : "(facultatif)"}<Textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} placeholder={decision === "adjourn" ? "Précisez les rectifications attendues…" : "Ajoutez un motif ou un commentaire…"} /></label> : null}
          <DialogFooter><Button variant="outline" onClick={() => setSelectedRecord(null)} disabled={saving}>Annuler</Button><Button onClick={() => void submitDecision()} disabled={saving || !decision || (decision === "adjourn" && !reason.trim())}>{saving ? "Enregistrement…" : "Enregistrer la décision"}</Button></DialogFooter>
        </DialogContent>
      </Dialog> : null}
      {letterDossier?.dossierId ? <OfferLetterDialog dossierId={letterDossier.dossierId} dossierCode={letterDossier.dossierCode ?? ""} open onOpenChange={(open) => { if (!open) setLetterDossier(null); }} /> : null}
    </section>
  );
}
