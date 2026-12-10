"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TABLE_PAGE_SIZE } from "./use-table-pagination";

export function TablePagination({
  totalRows,
  page,
  pageCount,
  onPageChange,
}: {
  totalRows: number;
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
}) {
  if (totalRows <= TABLE_PAGE_SIZE) return null;
  const firstRow = (page - 1) * TABLE_PAGE_SIZE + 1;
  const lastRow = Math.min(page * TABLE_PAGE_SIZE, totalRows);

  return (
    <nav aria-label="Pagination du tableau" className="flex flex-wrap items-center justify-between gap-3 border-t px-3 py-2.5 text-xs text-muted-foreground">
      <span aria-live="polite">Lignes {firstRow}–{lastRow} sur {totalRows}</span>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => onPageChange(page - 1)} disabled={page <= 1} aria-label="Page précédente">
          <ChevronLeft className="size-4" aria-hidden />Précédent
        </Button>
        <span className="tabular-nums">Page {page} sur {pageCount}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => onPageChange(page + 1)} disabled={page >= pageCount} aria-label="Page suivante">
          Suivant<ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>
    </nav>
  );
}
