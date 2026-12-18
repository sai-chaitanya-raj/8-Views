import { useState, useEffect, useCallback } from 'react';
import {
  fetchClients,
  fetchArchivedClients,
  createClient,
  updateClient,
  archiveClient,
  restoreClient,
} from '../api/clientsApi';
import ClientFormModal from './ClientFormModal';
import { ROLES, PERMISSION_KEYS, hasPermission } from '../utils/permissions';

const PAGE_SIZE = 10;

export default function ClientsPage({ onSelectClient, user }) {
  const isEmployee = user?.role === ROLES.EMPLOYEE;
  const canWrite = hasPermission(user, PERMISSION_KEYS.CLIENT_CREATE);
  const canEdit = hasPermission(user, PERMISSION_KEYS.CLIENT_UPDATE);
  const canArchive = hasPermission(user, PERMISSION_KEYS.CLIENT_ARCHIVE);
  const canViewArchived = hasPermission(
    user,
    PERMISSION_KEYS.CLIENT_ARCHIVED_READ
  );
  const canRestore = hasPermission(user, PERMISSION_KEYS.CLIENT_RESTORE);
  const [clients, setClients] = useState([]);
  const [viewMode, setViewMode] = useState('active');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: PAGE_SIZE,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [archivingId, setArchivingId] = useState(null);
  const [restoringId, setRestoringId] = useState(null);
  const effectiveViewMode = canViewArchived ? viewMode : 'active';

  const loadClients = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const fetcher =
        effectiveViewMode === 'archived'
          ? fetchArchivedClients
          : fetchClients;
      const response = await fetcher({
        search: appliedSearch,
        status: statusFilter,
        owner_user_id: ownershipFilter === 'mine' && user?.id ? user.id : '',
        unassigned: ownershipFilter === 'unassigned',
        page,
        limit: PAGE_SIZE,
      });
      setClients(response.data || []);
      if (response.pagination) {
        setPagination(response.pagination);
      }
    } catch (err) {
      setClients([]);
      setError(err.message || 'Failed to load clients.');
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, statusFilter, ownershipFilter, user?.id, page, effectiveViewMode]);

  useEffect(() => {
    loadClients();
  }, [loadClients]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const openCreateModal = () => {
    setEditingClient(null);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (e, client) => {
    e.stopPropagation();
    setEditingClient(client);
    setFormError('');
    setModalOpen(true);
  };

  const handleSaveClient = async (payload) => {
    setFormSubmitting(true);
    setFormError('');
    try {
      if (editingClient) {
        await updateClient(editingClient.id, payload);
      } else {
        await createClient(payload);
      }
      setModalOpen(false);
      await loadClients();
    } catch (err) {
      setFormError(err.message || 'Failed to save client.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleArchiveClient = async (e, client) => {
    e.stopPropagation();
    setArchivingId(client.id);
    setError('');
    try {
      await archiveClient(client.id);
      await loadClients();
    } catch (err) {
      setError(err.message || 'Failed to archive client.');
    } finally {
      setArchivingId(null);
    }
  };

  const handleRestoreClient = async (e, client) => {
    e.stopPropagation();
    setRestoringId(client.id);
    setError('');
    try {
      await restoreClient(client.id);
      await loadClients();
    } catch (err) {
      setError(err.message || 'Failed to restore client.');
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <section className="page-section">
      <div className="section-header">
        <div>
          <h1>{effectiveViewMode === 'archived' ? 'Archived Clients' : 'Clients'}</h1>
          <p className="subtitle">
            {effectiveViewMode === 'archived'
              ? 'Restore archived clients when work resumes.'
              : isEmployee
                ? 'Showing clients you own, belong to, or have tasks for.'
                : 'Click a client to view and manage their tasks.'}
          </p>
        </div>
        {canWrite && effectiveViewMode === 'active' && (
          <button type="button" className="btn-primary" onClick={openCreateModal}>
            + Add Client
          </button>
        )}
      </div>

      <div className="toolbar">
        <input
          type="search"
          className="search-input"
          placeholder="Search clients by name..."
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          aria-label="Search clients by name"
        />
        <select
          className="status-select"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by client status"
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
        </select>
        {effectiveViewMode === 'active' && (
          <select
            className="status-select"
            value={ownershipFilter}
            onChange={(e) => {
              setOwnershipFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by ownership"
          >
            <option value="">All Accessible</option>
            <option value="mine">Owned by Me</option>
            {canWrite && <option value="unassigned">Unassigned Owner</option>}
          </select>
        )}
        {canViewArchived && (
          <select
            className="status-select"
            value={effectiveViewMode}
            onChange={(e) => {
              setViewMode(e.target.value);
              setPage(1);
            }}
            aria-label="Client archive view"
          >
            <option value="active">Active Clients</option>
            <option value="archived">Archived Clients</option>
          </select>
        )}
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-secondary" onClick={loadClients}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="state-box" aria-live="polite">
          Loading clients...
        </div>
      ) : clients.length === 0 ? (
        <div className="state-box">
          {appliedSearch || statusFilter || ownershipFilter ? (
            <>
              <p>No clients match your search or filter.</p>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setSearchInput('');
                  setAppliedSearch('');
                  setStatusFilter('');
                  setOwnershipFilter('');
                }}
              >
                Clear filters
              </button>
            </>
          ) : (
            <>
              <p>
                {isEmployee
                  ? 'No accessible clients assigned to you yet.'
                  : 'No clients yet.'}
                {canWrite ? ' Add your first client to get started.' : ''}
              </p>
              {canWrite && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={openCreateModal}
                >
                  + Add Client
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="card-list">
          {clients.map((client) => {
            const isArchivedView = effectiveViewMode === 'archived';
            const canEditThisClient =
              user?.role !== ROLES.VIEWER &&
              (canEdit ||
                client.my_access?.effective_access_level === 'EDIT' ||
                client.my_access?.effective_access_level === 'MANAGE');
            return (
              <div
                key={client.id}
                className="client-card"
                onClick={isArchivedView ? undefined : () => onSelectClient(client)}
                role={isArchivedView ? undefined : 'button'}
                tabIndex={isArchivedView ? undefined : 0}
                onKeyDown={
                  isArchivedView
                    ? undefined
                    : (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectClient(client);
                        }
                      }
                }
              >
                <div className="client-info">
                  <div className="client-title-row">
                    <h3>{client.name}</h3>
                    <span className={`badge badge-${client.status}`}>
                      {client.status}
                    </span>
                    {!isArchivedView && client.my_access?.is_owner && (
                      <span className="badge badge-access-manage">Primary Owner</span>
                    )}
                    {!isArchivedView &&
                      isEmployee &&
                      client.my_access?.effective_access_level && (
                        <span
                          className={`badge badge-access-${client.my_access.effective_access_level.toLowerCase()}`}
                        >
                          {client.my_access.effective_access_level}
                        </span>
                      )}
                    {!isArchivedView &&
                      client.assigned_task_count !== undefined && (
                        <span className="badge badge-todo">
                          {client.assigned_task_count}{' '}
                          {client.assigned_task_count === 1 ? 'task' : 'tasks'}
                        </span>
                      )}
                    {isArchivedView && (
                      <span className="badge badge-overdue">Archived</span>
                    )}
                  </div>
                  <div className="client-meta">
                    {client.email && <span>{client.email}</span>}
                    {client.phone && <span>{client.phone}</span>}
                    {!isArchivedView && client.owner && (
                      <span>Owner: {client.owner.name}</span>
                    )}
                    {!isArchivedView && client.assigned_teams?.length > 0 && (
                      <span>
                        Teams: {client.assigned_teams.map((t) => t.name).join(', ')}
                      </span>
                    )}
                    {!client.email && !client.phone && !client.owner && (
                      <span className="muted">No contact details</span>
                    )}
                  </div>
                </div>

                {!isArchivedView && (canEditThisClient || canArchive) && (
                  <div className="card-actions">
                    {canEditThisClient && (
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={(e) => openEditModal(e, client)}
                      >
                        Edit
                      </button>
                    )}
                    {canArchive && (
                      <button
                        type="button"
                        className="btn-danger-outline"
                        onClick={(e) => handleArchiveClient(e, client)}
                        disabled={archivingId === client.id}
                      >
                        {archivingId === client.id ? 'Archiving...' : 'Archive'}
                      </button>
                    )}
                  </div>
                )}

                {isArchivedView && canRestore && (
                  <div className="card-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={(e) => handleRestoreClient(e, client)}
                      disabled={restoringId === client.id}
                    >
                      {restoringId === client.id ? 'Restoring...' : 'Restore'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!loading && clients.length > 0 && (
        <div className="pagination-bar">
          <span className="pagination-info">
            Page {pagination.page} of {pagination.totalPages} ({pagination.total}{' '}
            total)
          </span>
          <div className="pagination-actions">
            <button
              type="button"
              className="btn-secondary"
              disabled={!pagination.hasPrev}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={!pagination.hasNext}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {modalOpen && (
        <ClientFormModal
          initialClient={editingClient}
          onSubmit={handleSaveClient}
          onClose={() => setModalOpen(false)}
          submitting={formSubmitting}
          errorMessage={formError}
        />
      )}
    </section>
  );
}
