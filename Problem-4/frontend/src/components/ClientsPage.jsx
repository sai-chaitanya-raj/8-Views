import { useState, useEffect, useCallback } from 'react';
import {
  fetchClients,
  createClient,
  updateClient,
  archiveClient,
} from '../api/clientsApi';
import ClientFormModal from './ClientFormModal';

const PAGE_SIZE = 10;

export default function ClientsPage({ onSelectClient, user }) {
  const canWrite = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const canArchive = user?.role === 'ADMIN';
  const [clients, setClients] = useState([]);
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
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

  const loadClients = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetchClients({
        search: appliedSearch,
        status: statusFilter,
        page,
        limit: PAGE_SIZE,
      });
      setClients(response.data || []);
      if (response.pagination) {
        setPagination(response.pagination);
      }
    } catch (err) {
      setError(err.message || 'Failed to load clients.');
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, statusFilter, page]);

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

  return (
    <section className="page-section">
      <div className="section-header">
        <div>
          <h1>Clients</h1>
          <p className="subtitle">
            Click a client to view and manage their tasks.
          </p>
        </div>
        {canWrite && (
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
          {appliedSearch || statusFilter ? (
            <>
              <p>No clients match your search or filter.</p>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setSearchInput('');
                  setAppliedSearch('');
                  setStatusFilter('');
                }}
              >
                Clear filters
              </button>
            </>
          ) : (
            <>
              <p>No clients yet.{canWrite ? ' Add your first client to get started.' : ''}</p>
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
          {clients.map((client) => (
            <div
              key={client.id}
              className="client-card"
              onClick={() => onSelectClient(client)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectClient(client);
                }
              }}
            >
              <div className="client-info">
                <div className="client-title-row">
                  <h3>{client.name}</h3>
                  <span className={`badge badge-${client.status}`}>
                    {client.status}
                  </span>
                </div>
                <div className="client-meta">
                  {client.email && <span>{client.email}</span>}
                  {client.phone && <span>{client.phone}</span>}
                  {!client.email && !client.phone && (
                    <span className="muted">No contact details</span>
                  )}
                </div>
              </div>

              {(canWrite || canArchive) && (
                <div className="card-actions">
                  {canWrite && (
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
            </div>
          ))}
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
