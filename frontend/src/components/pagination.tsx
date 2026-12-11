import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationProps {
  page: number;
  totalPages: number;
  buildHref: (page: number) => string;
}

export function Pagination({ page, totalPages, buildHref }: PaginationProps) {
  if (totalPages <= 1) return null;

  return (
    <nav className="pagination" aria-label="Pagination">
      {page > 1 ? (
        <Link className="btn btn--ghost btn--sm" href={buildHref(page - 1)} rel="prev">
          <ChevronLeft size={14} aria-hidden="true" /> Previous
        </Link>
      ) : (
        <span className="btn btn--ghost btn--sm btn--disabled" aria-disabled="true">
          <ChevronLeft size={14} aria-hidden="true" /> Previous
        </span>
      )}
      <span className="pagination-info">
        Page {page} of {totalPages}
      </span>
      {page < totalPages ? (
        <Link className="btn btn--ghost btn--sm" href={buildHref(page + 1)} rel="next">
          Next <ChevronRight size={14} aria-hidden="true" />
        </Link>
      ) : (
        <span className="btn btn--ghost btn--sm btn--disabled" aria-disabled="true">
          Next <ChevronRight size={14} aria-hidden="true" />
        </span>
      )}
    </nav>
  );
}