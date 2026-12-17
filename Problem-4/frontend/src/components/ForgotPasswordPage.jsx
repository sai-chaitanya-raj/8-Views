import { useState } from 'react';
import { requestPasswordReset } from '../api/authApi';

export default function ForgotPasswordPage({ onBackToLogin }) {
  const [email, setEmail] = useState('');
  const [agencyId, setAgencyId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setSuccessMessage('');
    try {
      const payload = {
        email: email.trim(),
        ...(agencyId.trim() ? { agencyId: agencyId.trim() } : {}),
      };
      const response = await requestPasswordReset(payload);
      setSuccessMessage(
        response.message ||
          'If an account with that email exists, a password reset link has been sent.'
      );
    } catch (err) {
      setError(err.message || 'Unable to process password reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <h1>Forgot Password</h1>
        <p className="subtitle">
          Enter your email address to receive a one-time password reset link.
        </p>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {successMessage && (
          <div className="alert alert-success" role="status">
            {successMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="form-stack">
          <label className="form-field">
            <span>Email *</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@agency.com"
              required
              maxLength={255}
            />
          </label>

          <label className="form-field">
            <span>Agency ID (optional)</span>
            <input
              type="text"
              value={agencyId}
              onChange={(e) => setAgencyId(e.target.value)}
              placeholder="Only needed if email is in multiple agencies"
            />
          </label>

          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Sending...' : 'Send Reset Link'}
          </button>
        </form>

        <div className="auth-footer-links">
          <button type="button" className="btn-link" onClick={onBackToLogin}>
            ← Back to Sign In
          </button>
        </div>
      </div>
    </div>
  );
}
