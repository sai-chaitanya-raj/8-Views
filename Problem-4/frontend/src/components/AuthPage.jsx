import { useState } from 'react';
import { loginUser, registerAgency } from '../api/authApi';
import { isStrongPassword } from '../utils/validation';

export default function AuthPage({
  onAuthSuccess,
  onNavigateForgotPassword,
  onNavigateVerifyEmail,
}) {
  const [mode, setMode] = useState('login');
  const [agencyName, setAgencyName] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (mode === 'register' && !isStrongPassword(password)) {
      setError(
        'Password must be 8–100 characters and include at least one letter and one number.'
      );
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const response =
        mode === 'login'
          ? await loginUser({ email: email.trim(), password })
          : await registerAgency({
              agencyName: agencyName.trim(),
              name: name.trim(),
              email: email.trim(),
              password,
            });
      onAuthSuccess(response.data);
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <h1>{mode === 'login' ? 'Sign In' : 'Create Agency Account'}</h1>
        <p className="subtitle">
          {mode === 'login'
            ? 'Access your agency clients and tasks.'
            : 'Register a new agency workspace with strict data isolation.'}
        </p>

        <div className="auth-tabs">
          <button
            type="button"
            className={mode === 'login' ? 'tab-btn active' : 'tab-btn'}
            onClick={() => {
              setMode('login');
              setError('');
            }}
          >
            Login
          </button>
          <button
            type="button"
            className={mode === 'register' ? 'tab-btn active' : 'tab-btn'}
            onClick={() => {
              setMode('register');
              setError('');
            }}
          >
            Register Agency
          </button>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="form-stack">
          {mode === 'register' && (
            <>
              <label className="form-field">
                <span>Agency Name *</span>
                <input
                  type="text"
                  value={agencyName}
                  onChange={(e) => setAgencyName(e.target.value)}
                  placeholder="e.g. Creative Solutions"
                  required
                  maxLength={150}
                />
              </label>

              <label className="form-field">
                <span>Your Name *</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Alex Rivera"
                  required
                  maxLength={150}
                />
              </label>
            </>
          )}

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
            <span>Password *</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                mode === 'register'
                  ? 'Min 8 chars (letter + number)'
                  : 'Enter password'
              }
              required
              minLength={mode === 'register' ? 8 : 1}
            />
          </label>

          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : 'Create Workspace'}
          </button>
        </form>

        <div className="auth-footer-links">
          <button
            type="button"
            className="btn-link"
            onClick={onNavigateForgotPassword}
          >
            Forgot password?
          </button>
          <button
            type="button"
            className="btn-link"
            onClick={onNavigateVerifyEmail}
          >
            Verify email
          </button>
        </div>
      </div>
    </div>
  );
}
