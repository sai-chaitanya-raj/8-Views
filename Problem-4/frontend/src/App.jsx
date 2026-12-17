import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import './App.css';
import {
  clearLegacyStorage,
  setAccessToken,
  setUnauthorizedHandler,
} from './api/apiClient';
import {
  refreshSession,
  fetchCurrentUser,
  logoutUser,
  logoutAllSessions,
  resendVerificationEmail,
} from './api/authApi';
import { PERMISSION_KEYS, hasPermission } from './utils/permissions';
import AuthPage from './components/AuthPage';
import ForgotPasswordPage from './components/ForgotPasswordPage';
import ResetPasswordPage from './components/ResetPasswordPage';
import VerifyEmailPage from './components/VerifyEmailPage';
import ClientsPage from './components/ClientsPage';
import ClientTasksView from './components/ClientTasksView';
import OverdueDashboard from './components/OverdueDashboard';
import KanbanBoardPage from './components/KanbanBoardPage';
import TeamPage from './components/TeamPage';

const CalendarPage = lazy(() => import('./components/CalendarPage'));
import UnauthorizedPage from './components/UnauthorizedPage';

const getInitialRoute = () => {
  if (typeof window === 'undefined') {
    return { path: '/', token: '' };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    path: window.location.pathname || '/',
    token: params.get('token') || '',
  };
};

export default function App() {
  const initialRoute = getInitialRoute();
  const [routePath, setRoutePath] = useState(initialRoute.path);
  const [routeToken, setRouteToken] = useState(initialRoute.token);
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [selectedClient, setSelectedClient] = useState(null);
  const [resendMessage, setResendMessage] = useState('');
  const [resendError, setResendError] = useState('');
  const [resending, setResending] = useState(false);

  const navigate = useCallback(
    (nextPath, token = '') => {
      setRoutePath(nextPath);
      setRouteToken(token);
      setSelectedClient(null);
      if (typeof window !== 'undefined' && window.history?.pushState) {
        const targetUrl = token
          ? `${nextPath}?token=${encodeURIComponent(token)}`
          : nextPath;
        if (window.location.pathname + window.location.search !== targetUrl) {
          window.history.pushState({}, '', targetUrl);
        }
      }
      if (user?.email_verified) {
        fetchCurrentUser()
          .then((res) => {
            if (res?.data?.user) {
              setUser(res.data.user);
            }
          })
          .catch(() => {});
      }
    },
    [user?.email_verified]
  );

  const clearAuthState = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setSelectedClient(null);
    setResendMessage('');
    setResendError('');
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearAuthState);
    return () => setUnauthorizedHandler(null);
  }, [clearAuthState]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPopState = () => {
      const next = getInitialRoute();
      setRoutePath(next.path);
      setRouteToken(next.token);
      setSelectedClient(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    clearLegacyStorage();
    let active = true;

    refreshSession()
      .then((data) => {
        if (active && data?.user) {
          setUser(data.user);
        }
      })
      .catch(() => {
        if (active) {
          setAccessToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (active) {
          setCheckingAuth(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const handleAuthSuccess = (data) => {
    const token = data?.accessToken || data?.token;
    setAccessToken(token);
    setUser(data?.user || null);
    setSelectedClient(null);
    navigate('/');
  };

  const handleLogout = async () => {
    try {
      await logoutUser();
    } catch {
    } finally {
      clearAuthState();
      navigate('/');
    }
  };

  const handleLogoutAll = async () => {
    try {
      await logoutAllSessions();
    } catch {
    } finally {
      clearAuthState();
      navigate('/');
    }
  };

  const handleResendVerification = async () => {
    setResending(true);
    setResendMessage('');
    setResendError('');
    try {
      const res = await resendVerificationEmail({});
      setResendMessage(res.message || 'Verification email sent.');
    } catch (err) {
      setResendError(err.message || 'Failed to resend verification email.');
    } finally {
      setResending(false);
    }
  };

  const handleEmailVerified = useCallback((verifiedUser) => {
    setUser((prev) =>
      prev ? { ...prev, ...verifiedUser, email_verified: true } : null
    );
  }, []);

  if (checkingAuth) {
    return (
      <div className="app-shell">
        <main className="app-main">
          <div className="state-box">Restoring session...</div>
        </main>
      </div>
    );
  }

  const canViewTeam = hasPermission(user, PERMISSION_KEYS.TEAM_READ);
  const isVerified = Boolean(user?.email_verified);

  const renderMainContent = () => {
    if (routePath === '/forgot-password') {
      return <ForgotPasswordPage onBackToLogin={() => navigate('/')} />;
    }

    if (routePath === '/reset-password') {
      return (
        <ResetPasswordPage
          initialToken={routeToken}
          onBackToLogin={() => navigate('/')}
        />
      );
    }

    if (routePath === '/verify-email') {
      return (
        <VerifyEmailPage
          initialToken={routeToken}
          user={user}
          onVerified={handleEmailVerified}
          onBack={() => navigate('/')}
        />
      );
    }

    if (!user) {
      return (
        <AuthPage
          onAuthSuccess={handleAuthSuccess}
          onNavigateForgotPassword={() => navigate('/forgot-password')}
          onNavigateVerifyEmail={() => navigate('/verify-email')}
        />
      );
    }

    if (!isVerified) {
      return (
        <section className="page-section">
          <div className="state-box">
            <h2>Email Verification Required</h2>
            <p>
              Please verify <strong>{user.email}</strong> before accessing
              clients, tasks, or team management.
            </p>
            {resendMessage && (
              <div className="alert alert-success" role="status">
                {resendMessage}
              </div>
            )}
            {resendError && (
              <div className="alert alert-error" role="alert">
                {resendError}
              </div>
            )}
            <div className="card-actions">
              <button
                type="button"
                className="btn-primary"
                disabled={resending}
                onClick={handleResendVerification}
              >
                {resending ? 'Sending...' : 'Resend Verification Email'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => navigate('/verify-email')}
              >
                Enter Verification Token
              </button>
            </div>
          </div>
        </section>
      );
    }

    if (selectedClient) {
      return (
        <ClientTasksView
          client={selectedClient}
          user={user}
          onBack={() => setSelectedClient(null)}
        />
      );
    }

    if (routePath === '/team') {
      if (!canViewTeam) {
        return <UnauthorizedPage onBack={() => navigate('/')} />;
      }
      return <TeamPage currentUser={user} />;
    }

    if (routePath === '/kanban') {
      return <KanbanBoardPage user={user} />;
    }

    if (routePath === '/calendar') {
      return (
        <Suspense fallback={<div className="state-box">Loading calendar...</div>}>
          <CalendarPage user={user} />
        </Suspense>
      );
    }

    if (routePath === '/overdue') {
      return <OverdueDashboard onSelectClient={setSelectedClient} />;
    }

    return <ClientsPage user={user} onSelectClient={setSelectedClient} />;
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="header-left">
            <span className="brand">Client Task Tracker</span>
            {user && isVerified && (
              <nav className="nav-tabs" aria-label="Primary navigation">
                <button
                  type="button"
                  className={
                    (routePath === '/' || routePath === '/clients') &&
                    !selectedClient
                      ? 'nav-tab active'
                      : 'nav-tab'
                  }
                  onClick={() => navigate('/')}
                >
                  Clients
                </button>
                <button
                  type="button"
                  className={
                    routePath === '/kanban' && !selectedClient
                      ? 'nav-tab active'
                      : 'nav-tab'
                  }
                  onClick={() => navigate('/kanban')}
                >
                  Kanban
                </button>
                <button
                  type="button"
                  className={
                    routePath === '/calendar' && !selectedClient
                      ? 'nav-tab active'
                      : 'nav-tab'
                  }
                  onClick={() => navigate('/calendar')}
                >
                  Calendar
                </button>
                <button
                  type="button"
                  className={
                    routePath === '/overdue' && !selectedClient
                      ? 'nav-tab active'
                      : 'nav-tab'
                  }
                  onClick={() => navigate('/overdue')}
                >
                  Overdue Tasks
                </button>
                {canViewTeam && (
                  <button
                    type="button"
                    className={
                      routePath === '/team' ? 'nav-tab active' : 'nav-tab'
                    }
                    onClick={() => navigate('/team')}
                  >
                    Team
                  </button>
                )}
              </nav>
            )}
          </div>
          {user && (
            <div className="header-user">
              <span className="agency-pill">
                {user.agency?.name || `Agency #${user.agency_id}`}
              </span>
              <span className="badge badge-role">{user.role}</span>
              <span className="user-name">{user.name}</span>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={handleLogout}
              >
                Logout
              </button>
              <button
                type="button"
                className="btn-danger-outline btn-sm"
                onClick={handleLogoutAll}
              >
                Logout All
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="app-main">{renderMainContent()}</main>
    </div>
  );
}
