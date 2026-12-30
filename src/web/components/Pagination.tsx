import { Icon } from "./Icon";

export interface PaginationProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

type PageToken = number | "ellipsis";

export function pageTokens(page: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const pages = new Set<number>([1, totalPages, page - 1, page, page + 1]);
  if (page <= 4) [2, 3, 4, 5].forEach((value) => pages.add(value));
  if (page >= totalPages - 3) {
    for (let value = totalPages - 4; value < totalPages; value++) pages.add(value);
  }
  const sorted = Array.from(pages)
    .filter((value) => value >= 1 && value <= totalPages)
    .sort((a, b) => a - b);
  const tokens: PageToken[] = [];
  sorted.forEach((value, index) => {
    const previous = sorted[index - 1];
    if (previous !== undefined && value - previous > 1) tokens.push("ellipsis");
    tokens.push(value);
  });
  return tokens;
}

export function Pagination({ page, totalPages, onPageChange }: PaginationProps) {
  return (
    <nav className="pagination" aria-label="History pagination">
      <button
        className="pagination-arrow"
        type="button"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        <Icon name="arrowLeft" />
      </button>
      <div className="pagination-pages">
        {pageTokens(page, totalPages).map((token, index) =>
          token === "ellipsis" ? (
            <span key={`ellipsis-${index}`} className="pagination-ellipsis" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={token}
              className={`pagination-page${token === page ? " active" : ""}`}
              type="button"
              aria-label={`Page ${token}`}
              aria-current={token === page ? "page" : undefined}
              onClick={() => onPageChange(token)}
            >
              {token}
            </button>
          ),
        )}
      </div>
      <span className="pagination-compact" aria-live="polite">
        Page {page} of {totalPages}
      </span>
      <button
        className="pagination-arrow"
        type="button"
        aria-label="Next page"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
      >
        <Icon name="arrowRight" />
      </button>
    </nav>
  );
}
