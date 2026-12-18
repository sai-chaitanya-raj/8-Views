const ENTITY_TYPE_OPTIONS = [
  { value: 'agency', label: 'Agency' },
  { value: 'department', label: 'Departments' },
  { value: 'team', label: 'Teams' },
  { value: 'client', label: 'Clients' },
];

export default function GraphToolbar({
  search,
  selectedTypes,
  onSearchChange,
  onToggleType,
  onReset,
  onZoomIn,
  onZoomOut,
  onFitView,
  loading,
}) {
  return (
    <div className="inline-form-card graph-toolbar" role="region" aria-label="Graph Explorer Controls">
      <div className="graph-toolbar-row">
        <div className="graph-search-group">
          <input
            type="text"
            className="search-input"
            aria-label="Search graph entities"
            placeholder="Search departments, teams, or clients..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>

        <div className="graph-type-filters" role="group" aria-label="Filter node types">
          {ENTITY_TYPE_OPTIONS.map((opt) => {
            const active = selectedTypes.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                className={`graph-filter-chip${active ? ' graph-filter-chip-active' : ''}`}
                aria-pressed={active}
                onClick={() => onToggleType(opt.value)}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="graph-viewport-controls">
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={onZoomIn}
            aria-label="Zoom in"
            disabled={loading}
          >
            Zoom +
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={onZoomOut}
            aria-label="Zoom out"
            disabled={loading}
          >
            Zoom −
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={onFitView}
            aria-label="Fit graph to view"
            disabled={loading}
          >
            Fit
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={onReset}
            disabled={loading}
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
