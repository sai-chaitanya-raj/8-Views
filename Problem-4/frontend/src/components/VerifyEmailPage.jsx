import { useState, useEffect, useCallback, useRef } from 'react';
import { verifyEmail, resendVerificationEmail } from '../api/authApi';

export default function VerifyEmailPage({
  initialToken = '',
  user = null,
  onVerified,
  onBack,
}) {
  const [token, setToken] = useState(initialToken);
  const [email, setEmail] = useState(user?.email || '');
  const [submitting, setSubmitting] = useState(Boolean(initialToken));
  const [verified, setVerified] = useState(Boolean(user?.email_verified));
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const submitToken = useCallback(
    async (tokenValue) => {
      if (!tokenValue) return;
      setSubmitting(true);
      setError('');
      setSuccessMessage('');
      try {
        const response = await verifyEmail(tokenValue.trim());
        setVerified(true);
        setSuccessMessage(response.message || 'Email verified successfully.');
        if (onVerified && response.data?.user) {
          onVerified(response.data.user);
        }
      } catch (err) {
        setError(err.message || 'Invalid or expired verification token.');
      } finally {
        setSubmitting(false);
      }
    },
    [onVerified]
  );

  const autoSubmittedTokenRef = useRef('');

  useEffect(() => {
    if (initialToken && autoSubmittedTokenRef.current !== initialToken) {
      autoSubmittedTokenRef.current = initialToken;
      submitToken(initialToken);
    }
  }, [initialToken, submitToken]);

  const handleManualSubmit = (e) => {
    e.preventDefault();
    submitToken(token);
  };

  const handleResend = async () => {
    setResending(true);
    setError('');
    setSuccessMessage('');
    try {
      const response = await resendVerificationEmail(
        user ? {} : { email: email.trim() }
      );
      setSuccessMessage(
        response.message || 'Verification email sent if applicable.'
      );
    } catch (err) {
      setError(err.message || 'Unable to resend verification email.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <h1>Verify Email</h1>
        <p className="subtitle">
          {verified
            ? 'Your email address has been verified.'
            : 'Confirm your email address to unlock workspace access.'}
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

        {verified ? (
          <button
            type="button"
            className="btn-primary"
            style={{ width: '100%' }}
            onClick={onBack}
          >
            {user ? 'Continue to Workspace' : 'Continue to Sign In'}
          </button>
        ) : (
          <>
            <form onSubmit={handleManualSubmit} className="form-stack">
              <label className="form-field">
                <span>Verification Token *</span>
                <input
                  type="text"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste verification token from email"
                  required
                />
              </label>

              <button type="submit" className="btn-primary" disabled={submitting}>
                {submitting ? 'Verifying...' : 'Verify Email'}
              </button>
            </form>

            <div className="divider-section">
              {!user && (
                <label className="form-field" style={{ marginBottom: '0.6rem' }}>
                  <span>Need a new link? Enter email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@agency.com"
                  />
                </label>
              )}
              <button
                type="button"
                className="btn-secondary"
                style={{ width: '100%' }}
                disabled={resending || (!user && !email.trim())}
                onClick={handleResend}
              >
                {resending ? 'Sending...' : 'Resend Verification Email'}
              </button>
            </div>

            <div className="auth-footer-links">
              <button type="button" className="btn-link" onClick={onBack}>
                ← {user ? 'Back to Workspace' : 'Back to Sign In'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
