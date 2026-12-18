import { useState, useEffect, useCallback } from 'react';
import {
  fetchClientNotes,
  createClientNote,
  updateClientNote,
  deleteClientNote,
} from '../api/workspaceApi';
import {
  PERMISSION_KEYS,
  hasPermission,
  canEditNote,
  canDeleteNote,
} from '../utils/permissions';

const PAGE_SIZE = 10;
const MAX_NOTE_LENGTH = 5000;

const formatDateTime = (iso) => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
};

export default function ClientNotesTab({ clientId, user, onDirtyChange }) {
  const canCreate = hasPermission(user, PERMISSION_KEYS.NOTE_CREATE);

  const [notes, setNotes] = useState([]);
  const [sort, setSort] = useState('newest');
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
  const [feedback, setFeedback] = useState('');

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [draftContent, setDraftContent] = useState('');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  const [editingNoteId, setEditingNoteId] = useState(null);
  const [editingUpdatedAt, setEditingUpdatedAt] = useState(null);
  const [editContent, setEditContent] = useState('');
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    const dirty = Boolean(
      (showCreateForm && draftContent.trim().length > 0) ||
        (editingNoteId !== null && editContent.trim().length > 0)
    );
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [showCreateForm, draftContent, editingNoteId, editContent, onDirtyChange]);

  const loadNotes = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const res = await fetchClientNotes(
          clientId,
          { sort, page, limit: PAGE_SIZE },
          { signal }
        );
        setNotes(res.data || []);
        if (res.pagination) {
          setPagination(res.pagination);
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setNotes([]);
        setError(err.message || 'Failed to load client notes.');
      } finally {
        setLoading(false);
      }
    },
    [clientId, sort, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadNotes(controller.signal);
    return () => controller.abort();
  }, [loadNotes]);

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const trimmed = draftContent.trim();
    if (!trimmed) {
      setCreateError('Note content cannot be empty.');
      return;
    }
    if (trimmed.length > MAX_NOTE_LENGTH) {
      setCreateError(`Note content cannot exceed ${MAX_NOTE_LENGTH} characters.`);
      return;
    }

    setCreating(true);
    setCreateError('');
    setFeedback('');
    try {
      await createClientNote(clientId, { content: trimmed });
      setDraftContent('');
      setShowCreateForm(false);
      setPage(1);
      setFeedback('Note added.');
      await loadNotes();
    } catch (err) {
      setCreateError(err.message || 'Failed to create note.');
    } finally {
      setCreating(false);
    }
  };

  const startEditing = (note) => {
    setEditingNoteId(note.id);
    setEditingUpdatedAt(note.updated_at || null);
    setEditContent(note.content);
    setEditError('');
    setConfirmDeleteId(null);
    setFeedback('');
  };

  const cancelEditing = () => {
    setEditingNoteId(null);
    setEditingUpdatedAt(null);
    setEditContent('');
    setEditError('');
  };

  const handleEditSubmit = async (e, noteId) => {
    e.preventDefault();
    const trimmed = editContent.trim();
    if (!trimmed) {
      setEditError('Note content cannot be empty.');
      return;
    }
    if (trimmed.length > MAX_NOTE_LENGTH) {
      setEditError(`Note content cannot exceed ${MAX_NOTE_LENGTH} characters.`);
      return;
    }

    setSavingEdit(true);
    setEditError('');
    setFeedback('');
    try {
      await updateClientNote(
        clientId,
        noteId,
        { content: trimmed },
        editingUpdatedAt
      );
      cancelEditing();
      setFeedback('Note updated.');
      await loadNotes();
    } catch (err) {
      setEditError(err.message || 'Failed to update note.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteConfirm = async (noteId) => {
    setDeletingId(noteId);
    setError('');
    setFeedback('');
    try {
      await deleteClientNote(clientId, noteId);
      setConfirmDeleteId(null);
      setFeedback('Note deleted.');
      await loadNotes();
    } catch (err) {
      setError(err.message || 'Failed to delete note.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="workspace-tab-panel">
      <div className="toolbar notes-toolbar">
        <div className="notes-toolbar-left">
          <label className="notes-sort-label">
            <span>Sort</span>
            <select
              className="status-select"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
              aria-label="Sort notes"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
          <span className="muted">
            {pagination.total} {pagination.total === 1 ? 'note' : 'notes'}
          </span>
        </div>

        {canCreate && (
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setShowCreateForm((prev) => !prev);
              setCreateError('');
            }}
          >
            {showCreateForm ? 'Close Note Form' : '+ Add Note'}
          </button>
        )}
      </div>

      {feedback && (
        <div className="alert alert-success" role="status">
          <span>{feedback}</span>
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() => setFeedback('')}
          >
            Dismiss
          </button>
        </div>
      )}

      {showCreateForm && canCreate && (
        <form onSubmit={handleCreateSubmit} className="inline-form-card">
          {createError && (
            <div className="alert alert-error" role="alert">
              {createError}
            </div>
          )}
          <label className="form-field">
            <span>Internal Agency Note *</span>
            <textarea
              rows={3}
              value={draftContent}
              onChange={(e) => setDraftContent(e.target.value)}
              placeholder="Record key client requirements, decisions, or communication preferences..."
              maxLength={MAX_NOTE_LENGTH}
            />
          </label>
          <div className="note-form-footer">
            <span className="muted">
              {draftContent.length}/{MAX_NOTE_LENGTH}
            </span>
            <div className="card-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setShowCreateForm(false);
                  setDraftContent('');
                  setCreateError('');
                }}
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={creating}>
                {creating ? 'Saving...' : 'Save Note'}
              </button>
            </div>
          </div>
        </form>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => loadNotes()}
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="state-box" aria-live="polite">
          Loading notes...
        </div>
      ) : notes.length === 0 ? (
        <div className="state-box">
          <p>
            No internal notes recorded for this client yet.
            {canCreate ? ' Click "+ Add Note" to record one.' : ''}
          </p>
        </div>
      ) : (
        <>
          <div className="card-list">
            {notes.map((note) => {
              const allowEdit = canEditNote(user, note);
              const allowDelete = canDeleteNote(user, note);
              const isEditing = editingNoteId === note.id;
              const isEdited =
                note.updated_at &&
                note.created_at &&
                note.updated_at !== note.created_at;

              return (
                <article key={note.id} className="note-card">
                  <div className="note-header">
                    <div className="note-author-row">
                      <strong>{note.author?.name || 'Agency Member'}</strong>
                      {note.author?.role && (
                        <span className="badge badge-role">
                          {note.author.role}
                        </span>
                      )}
                      {isEdited && <span className="badge badge-todo">Edited</span>}
                    </div>
                    <div className="note-timestamps">
                      <span>Created: {formatDateTime(note.created_at)}</span>
                      {isEdited && (
                        <span>Updated: {formatDateTime(note.updated_at)}</span>
                      )}
                    </div>
                  </div>

                  {isEditing ? (
                    <form
                      onSubmit={(e) => handleEditSubmit(e, note.id)}
                      className="form-stack"
                    >
                      {editError && (
                        <div className="alert alert-error" role="alert">
                          {editError}
                        </div>
                      )}
                      <textarea
                        className="note-edit-textarea"
                        rows={3}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        aria-label="Edit note content"
                        maxLength={MAX_NOTE_LENGTH}
                      />
                      <div className="card-actions">
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={cancelEditing}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="btn-primary btn-sm"
                          disabled={savingEdit}
                        >
                          {savingEdit ? 'Saving...' : 'Update Note'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <p className="note-content">{note.content}</p>
                      {(allowEdit || allowDelete) && (
                        <div className="note-actions-row">
                          {allowEdit && (
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={() => startEditing(note)}
                            >
                              Edit
                            </button>
                          )}
                          {allowDelete &&
                            (confirmDeleteId === note.id ? (
                              <div className="confirm-inline-bar">
                                <span className="overdue-days">
                                  Delete this note?
                                </span>
                                <button
                                  type="button"
                                  className="btn-danger-outline btn-sm"
                                  disabled={deletingId === note.id}
                                  onClick={() => handleDeleteConfirm(note.id)}
                                >
                                  {deletingId === note.id
                                    ? 'Deleting...'
                                    : 'Confirm Delete'}
                                </button>
                                <button
                                  type="button"
                                  className="btn-secondary btn-sm"
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="btn-danger-outline btn-sm"
                                onClick={() => setConfirmDeleteId(note.id)}
                              >
                                Delete
                              </button>
                            ))}
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })}
          </div>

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
        </>
      )}
    </div>
  );
}
