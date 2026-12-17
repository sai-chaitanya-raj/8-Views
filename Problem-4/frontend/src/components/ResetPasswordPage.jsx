import { useState } from 'react';
import { resetPassword } from '../api/authApi';

export default function ResetPasswordPage({ initialToken = '', onBackToLogin }) {
  const [token, setToken] = useState(initialToken);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await resetPassword({
        token: token.trim(),
        password,
      });
      setSuccessMessage(
        response.message || 'Password has been reset successfully.'
      );
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err.message || 'Failed to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <h1>Reset Password</h1>
        <p className="subtitle">
          Choose a strong new password (at least 8 characters with a letter and
          number).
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
          {!initialToken && (
            <label className="form-field">
              <span>Reset Token *</span>
              <input
                type="text"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste reset token"
                required
              />
            </label>
          )}

          <label className="form-field">
            <span>New Password *</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 chars (letter + number)"
              required
              minLength={8}
            />
          </label>

          <label className="form-field">
            <span>Confirm New Password *</span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              required
              minLength={8}
            />
          </label>

          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Updating...' : 'Reset Password'}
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
