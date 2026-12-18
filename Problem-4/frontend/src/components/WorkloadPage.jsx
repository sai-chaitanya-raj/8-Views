import { useState, useEffect, useCallback } from 'react';
import { fetchTeamWorkload, fetchIndividualWorkload } from '../api/tasksApi';
import { ROLES } from '../utils/permissions';

export default function WorkloadPage({ user }) {
  const [teamWorkload, setTeamWorkload] = useState([]);
  const [individualWorkload, setIndividualWorkload] = useState([]);
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    Promise.all([
      fetchTeamWorkload({}, { signal: controller.signal }),
      fetchIndividualWorkload(
        selectedTeamId ? { team_id: selectedTeamId } : {},
        { signal: controller.signal }
      ),
    ])
      .then(([teamRes, indRes]) => {
        if (!active) return;
        setTeamWorkload(teamRes?.data || []);
        setIndividualWorkload(indRes?.data || []);
        setError('');
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return;
        setError(err.message || 'Failed to load workload data.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedTeamId, reloadTick]);

  const handleRefresh = useCallback(() => {
    setLoading(true);
    setError('');
    setReloadTick((t) => t + 1);
  }, []);

  const isEmployee = user?.role === ROLES.EMPLOYEE;

  return (
    <section className="page-section">
      <div className="section-header">
        <div>
          <h1>Team &amp; Individual Workload</h1>
          <p className="subtitle">
            {isEmployee
              ? 'View workload across teams you belong to or manage.'
              : 'Monitor task distribution across teams and individual team members.'}
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={handleRefresh}
          disabled={loading}
        >
          Refresh
        </button>
      </div>

      <div className="toolbar">
        <select
          className="status-select"
          aria-label="Filter workload by team"
          value={selectedTeamId}
          onChange={(e) => {
            setSelectedTeamId(e.target.value);
            setLoading(true);
          }}
        >
          <option value="">All Accessible Teams</option>
          {teamWorkload.map((team) => (
            <option key={team.team_id} value={team.team_id}>
              {team.team_name}
              {team.department?.name ? ` (${team.department.name})` : ''}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={handleRefresh}
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="state-box" aria-live="polite">
          Loading workload...
        </div>
      ) : (
        <div className="workload-sections-stack">
          <section className="inline-form-card overview-panel">
            <div className="overview-panel-header">
              <h3>Team Workload ({teamWorkload.length})</h3>
            </div>
            {teamWorkload.length === 0 ? (
              <p className="muted">No active teams found for your current scope.</p>
            ) : (
              <div className="workload-list">
                {teamWorkload.map((team) => (
                  <div key={team.team_id} className="workload-row">
                    <div>
                      <div className="client-title-row">
                        <strong>{team.team_name}</strong>
                        {team.department?.name && (
                          <span className="badge badge-neutral">
                            {team.department.name}
                          </span>
                        )}
                        <span className="badge badge-todo">
                          {team.active_member_count} members
                        </span>
                      </div>
                      <div className="task-meta">
                        <span>Total: {team.total}</span>
                        <span>To Do: {team.todo}</span>
                        <span>In Progress: {team.in_progress}</span>
                        <span>Done: {team.done}</span>
                        <span>Unassigned Tasks: {team.unassigned_tasks}</span>
                      </div>
                    </div>
                    <div className="card-actions">
                      {team.overdue > 0 && (
                        <span className="badge badge-overdue">
                          {team.overdue} overdue
                        </span>
                      )}
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => {
                          setSelectedTeamId((prev) =>
                            prev === team.team_id ? '' : team.team_id
                          );
                          setLoading(true);
                        }}
                      >
                        {selectedTeamId === team.team_id
                          ? 'Show All'
                          : 'Filter Members'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="inline-form-card overview-panel">
            <div className="overview-panel-header">
              <h3>Individual Workload ({individualWorkload.length})</h3>
            </div>
            {individualWorkload.length === 0 ? (
              <p className="muted">No team member workload records available.</p>
            ) : (
              <div className="workload-list">
                {individualWorkload.map((member) => (
                  <div key={member.user_id} className="workload-row">
                    <div>
                      <div className="client-title-row">
                        <strong>{member.name}</strong>
                        <span className="badge badge-role">{member.role}</span>
                        {member.job_title && (
                          <span className="badge badge-neutral">
                            {member.job_title}
                          </span>
                        )}
                      </div>
                      <div className="task-meta">
                        <span>Total: {member.total}</span>
                        <span>To Do: {member.todo}</span>
                        <span>In Progress: {member.in_progress}</span>
                        <span>Done: {member.done}</span>
                      </div>
                    </div>
                    <div className="card-actions">
                      {member.overdue > 0 && (
                        <span className="badge badge-overdue">
                          {member.overdue} overdue
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
