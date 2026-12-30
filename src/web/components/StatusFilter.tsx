export interface StatusFilterProps {
  value: string;
  onChange: (value: string) => void;
}

const OPTIONS = [
  { id: "all", name: "All" },
  { id: "completed", name: "Success" },
  { id: "failed", name: "Failed" },
];

export function StatusFilter({ value, onChange }: StatusFilterProps) {
  return (
    <section className="filter-panel status-filter" aria-labelledby="status-filter-title">
      <div className="filter-heading-row">
        <h3 id="status-filter-title" className="filter-heading">
          Status
        </h3>
      </div>
      <div className="status-filter-options" role="group" aria-labelledby="status-filter-title">
        {OPTIONS.map((option) => {
          const active = value === option.id;
          return (
            <button
              key={option.id}
              className={`status-option${active ? " active" : ""}`}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(option.id)}
            >
              {option.name}
            </button>
          );
        })}
      </div>
    </section>
  );
}
