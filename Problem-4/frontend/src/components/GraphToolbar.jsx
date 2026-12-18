const ORG_ENTITY_OPTIONS = [
  { value: 'agency', label: 'Agency' },
  { value: 'department', label: 'Departments' },
  { value: 'team', label: 'Teams' },
  { value: 'employee', label: 'Employees' },
];

export default function GraphToolbar({
  search,
  selectedTypes,
  departmentId,
  teamId,
  jobTitle,
  role,
  status,
  departments = [],
  teams = [],
  canFilterByRole = false,
  canFilterByStatus = false,
  onSearchChange,
  onToggleType,
  onDepartmentChange,
  onTeamChange,
  onJobTitleChange,
  onRoleChange,
  onStatusChange,
  onReset,
  onZoomIn,
  onZoomOut,
  onFitView,
  loading,
}) {
  const filteredTeams = departmentId
    ? teams.filter((t) => String(t.department_id) === String(departmentId))
    : teams;

  return (
    <div
      className="inline-form-card graph-toolbar"
      role="region"
      aria-label="Organization Graph Controls"
    >
      <div className="graph-toolbar-row">
        <div className="graph-search-group">
          <input
            type="text"
            className="search-input"
            aria-label="Search organization entities"
            placeholder="Search employees, departments, teams..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>

        <div className="graph-type-filters" role="group" aria-label="Filter node types">
          {ORG_ENTITY_OPTIONS.map((opt) => {
            const active = selectedTypes.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                className={`graph-filter-chip${
                  active ? ' graph-filter-chip-active' : ''
                }`}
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

      <div className="graph-filters-subrow">
        <select
          className="status-select"
          aria-label="Filter by department"
          value={departmentId}
          onChange={(e) => onDepartmentChange(e.target.value)}
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>

        <select
          className="status-select"
          aria-label="Filter by team"
          value={teamId}
          onChange={(e) => onTeamChange(e.target.value)}
        >
          <option value="">All Teams</option>
          {filteredTeams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>

        <input
          type="text"
          className="search-input graph-job-filter"
          aria-label="Filter by job title"
          placeholder="Filter job title..."
          value={jobTitle}
          onChange={(e) => onJobTitleChange(e.target.value)}
        />

        {canFilterByRole && (
          <select
            className="status-select"
            aria-label="Filter by agency role"
            value={role}
            onChange={(e) => onRoleChange(e.target.value)}
          >
            <option value="">All Roles</option>
            <option value="ADMIN">ADMIN</option>
            <option value="MANAGER">MANAGER</option>
            <option value="EMPLOYEE">EMPLOYEE</option>
            <option value="VIEWER">VIEWER</option>
          </select>
        )}

        {canFilterByStatus && (
          <select
            className="status-select"
            aria-label="Filter by membership status"
            value={status}
            onChange={(e) => onStatusChange(e.target.value)}
          >
            <option value="ACTIVE">Active Only</option>
            <option value="ALL">Active &amp; Inactive</option>
            <option value="INACTIVE">Inactive Only</option>
          </select>
        )}
      </div>
    </div>
  );
}
