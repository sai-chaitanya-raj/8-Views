import { useState, useEffect } from 'react';
import { isValidPhoneNumber } from '../utils/validation';

export default function ClientFormModal({
  initialClient,
  onSubmit,
  onClose,
  submitting,
  errorMessage,
}) {
  const isEditing = Boolean(initialClient);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [status, setStatus] = useState('active');

  const [localError, setLocalError] = useState('');

  useEffect(() => {
    setLocalError('');
    if (initialClient) {
      setName(initialClient.name || '');
      setEmail(initialClient.email || '');
      setPhone(initialClient.phone || '');
      setStatus(initialClient.status || 'active');
    } else {
      setName('');
      setEmail('');
      setPhone('');
      setStatus('active');
    }
  }, [initialClient]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPhone = phone.trim();

    if (!trimmedName) {
      setLocalError('Client name is required.');
      return;
    }

    if (!isValidPhoneNumber(trimmedPhone)) {
      setLocalError(
        'Phone number must be 10 digits, or a valid international number starting with + (10–15 digits).'
      );
      return;
    }

    setLocalError('');
    onSubmit({
      name: trimmedName,
      email: trimmedEmail,
      phone: trimmedPhone,
      status,
    });
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card">
        <div className="modal-header">
          <h2>{isEditing ? 'Edit Client' : 'New Client'}</h2>
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            disabled={submitting}
          >
            ✕
          </button>
        </div>

        {(localError || errorMessage) && (
          <div className="alert alert-error" role="alert">
            {localError || errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="form-stack">
          <label className="form-field">
            <span>Client Name *</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Acme Studio"
              required
              maxLength={150}
            />
          </label>

          <label className="form-field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="contact@acme.com"
              maxLength={255}
            />
          </label>

          <label className="form-field">
            <span>Phone</span>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10 digits or +1 555-010-1234"
              maxLength={20}
            />
          </label>

          <label className="form-field">
            <span>Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
            </select>
          </label>

          <div className="modal-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting
                ? 'Saving...'
                : isEditing
                  ? 'Save Changes'
                  : 'Create Client'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
