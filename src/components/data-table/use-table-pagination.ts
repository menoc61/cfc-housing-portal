"use client";

import * as React from "react";

export const TABLE_PAGE_SIZE = 20;

export function useTablePagination(totalRows: number, resetKey = "") {
  const [page, setPage] = React.useState(1);
  const pageCount = Math.max(1, Math.ceil(totalRows / TABLE_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const startIndex = (currentPage - 1) * TABLE_PAGE_SIZE;
  const endIndex = Math.min(startIndex + TABLE_PAGE_SIZE, totalRows);

  React.useEffect(() => setPage(1), [resetKey]);
  React.useEffect(() => {
    if (page !== currentPage) setPage(currentPage);
  }, [currentPage, page]);

  return {
    page: currentPage,
    pageCount,
    startIndex,
    endIndex,
    setPage,
  };
}
