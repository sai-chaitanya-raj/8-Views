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
import ClientWorkspacePage from './components/ClientWorkspacePage';
import OverdueDashboard from './components/OverdueDashboard';
import { fetchClientById } from './api/clientsApi';
import KanbanBoardPage from './components/KanbanBoardPage';
import TeamPage from './components/TeamPage';
import DepartmentsPage from './components/DepartmentsPage';
import TeamsPage from './components/TeamsPage';
import HierarchyPage from './components/HierarchyPage';
import WorkloadPage from './components/WorkloadPage';
import AnalyticsPage from './components/AnalyticsPage';
import AppShell from './components/AppShell';

const CalendarPage = lazy(() => import('./components/CalendarPage'));
const GraphExplorerPage = lazy(() => import('./components/GraphExplorerPage'));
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

const parseClientWorkspaceRoute = (pathname) => {
  const match = /^\/clients\/([^/]+)(?:\/(overview|tasks|notes|activity|access))?\/?$/.exec(
    pathname || ''
  );
  if (!match) return null;
  return {
    clientId: match[1],
    section: match[2] || 'overview',
  };
};

export default function App() {
  const initialRoute = getInitialRoute();
  const [routePath, setRoutePath] = useState(initialRoute.path);
  const [routeToken, setRouteToken] = useState(initialRoute.token);
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [sessionRestoreError, setSessionRestoreError] = useState('');
  const [selectedClient, setSelectedClient] = useState(null);
  const [selectedDepartmentId, setSelectedDepartmentId] = useState('');
  const [clientLookupError, setClientLookupError] = useState('');
  const [resendMessage, setResendMessage] = useState('');
  const [resendError, setResendError] = useState('');
  const [resending, setResending] = useState(false);

  const navigate = useCallback(
    (nextPath, token = '', { keepSelectedClient = false } = {}) => {
      setRoutePath(nextPath);
      setRouteToken(token);
      if (!keepSelectedClient) {
        setSelectedClient(null);
        setClientLookupError('');
      }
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
            const nextUser = res?.data?.user || res?.data;
            if (nextUser?.id) {
              setUser(nextUser);
            }
          })
          .catch(() => {});
      }
    },
    [user?.email_verified]
  );

  const handleOpenClient = useCallback(
    (client, section = 'overview') => {
      setSelectedClient(client);
      setClientLookupError('');
      navigate(`/clients/${client.id}/${section}`, '', {
        keepSelectedClient: true,
      });
    },
    [navigate]
  );

  const handleSelectWorkspaceSection = useCallback(
    (nextSection) => {
      const targetId =
        selectedClient?.id || parseClientWorkspaceRoute(routePath)?.clientId;
      if (!targetId) return;
      navigate(`/clients/${targetId}/${nextSection}`, '', {
        keepSelectedClient: true,
      });
    },
    [selectedClient?.id, routePath, navigate]
  );

  const clearAuthState = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setSessionRestoreError('');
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
      setClientLookupError('');
      const parsedNext = parseClientWorkspaceRoute(next.path);
      if (!parsedNext) {
        setSelectedClient(null);
      } else {
        setSelectedClient((prev) =>
          prev && prev.id === parsedNext.clientId ? prev : null
        );
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const canViewTeam = hasPermission(user, PERMISSION_KEYS.TEAM_READ);
  const canViewDepartments = hasPermission(user, PERMISSION_KEYS.DEPARTMENT_READ);
  const canViewOrgTeams = hasPermission(user, PERMISSION_KEYS.ORG_TEAM_READ);
  const canViewHierarchy = hasPermission(user, PERMISSION_KEYS.HIERARCHY_READ);
  const canViewGraph = hasPermission(user, PERMISSION_KEYS.GRAPH_READ);
  const isVerified = Boolean(user?.email_verified);
  const parsedClientRoute = parseClientWorkspaceRoute(routePath);
  const missingDeepLinkClientId =
    user &&
    isVerified &&
    parsedClientRoute &&
    (!selectedClient || selectedClient.id !== parsedClientRoute.clientId)
      ? parsedClientRoute.clientId
      : null;

  useEffect(() => {
    if (!missingDeepLinkClientId) return undefined;
    let active = true;
    fetchClientById(missingDeepLinkClientId)
      .then((res) => {
        if (active && res?.data) {
          setSelectedClient(res.data);
          setClientLookupError('');
        }
      })
      .catch((err) => {
        if (active) {
          setClientLookupError(err.message || 'Client not found.');
        }
      });
    return () => {
      active = false;
    };
  }, [missingDeepLinkClientId]);

  const handleRestoreError = useCallback((err) => {
    if (err?.status === 401 || err?.status === 403) {
      setAccessToken(null);
      setUser(null);
    } else {
      setSessionRestoreError(
        err?.message ||
          'Unable to restore your session right now. Please try again.'
      );
    }
  }, []);

  const restoreSession = useCallback(async () => {
    setCheckingAuth(true);
    setSessionRestoreError('');
    try {
      const data = await refreshSession();
      if (data?.user) {
        setUser(data.user);
      }
    } catch (err) {
      handleRestoreError(err);
    } finally {
      setCheckingAuth(false);
    }
  }, [handleRestoreError]);

  useEffect(() => {
    clearLegacyStorage();
    let active = true;

    refreshSession()
      .then((data) => {
        if (active && data?.user) {
          setUser(data.user);
          setSessionRestoreError('');
        }
      })
      .catch((err) => {
        if (active) {
          handleRestoreError(err);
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
  }, [handleRestoreError]);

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
      if (sessionRestoreError) {
        return (
          <div className="auth-container">
            <div className="auth-card">
              <h1>Session Temporarily Paused</h1>
              <div className="alert alert-error" role="alert">
                {sessionRestoreError}
              </div>
              <div className="card-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={restoreSession}
                >
                  Retry Session
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setSessionRestoreError('')}
                >
                  Go to Sign In
                </button>
              </div>
            </div>
          </div>
        );
      }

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

    if (parsedClientRoute) {
      if (clientLookupError) {
        return (
          <section className="page-section">
            <div className="state-box">
              <h2>Unable to Open Client Workspace</h2>
              <p>{clientLookupError}</p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => navigate('/')}
              >
                Back to Clients
              </button>
            </div>
          </section>
        );
      }

      if (!selectedClient || selectedClient.id !== parsedClientRoute.clientId) {
        return (
          <section className="page-section">
            <div className="state-box" aria-live="polite">
              Loading client workspace...
            </div>
          </section>
        );
      }

      return (
        <ClientWorkspacePage
          client={selectedClient}
          user={user}
          activeSection={parsedClientRoute.section}
          onSelectSection={handleSelectWorkspaceSection}
          onClientUpdated={(updatedClient) =>
            setSelectedClient((prev) =>
              prev ? { ...prev, ...updatedClient } : updatedClient
            )
          }
          onBack={() => navigate('/')}
        />
      );
    }

    if (selectedClient) {
      return (
        <ClientWorkspacePage
          client={selectedClient}
          user={user}
          activeSection="tasks"
          onSelectSection={handleSelectWorkspaceSection}
          onClientUpdated={(updatedClient) =>
            setSelectedClient((prev) =>
              prev ? { ...prev, ...updatedClient } : updatedClient
            )
          }
          onBack={() => navigate('/')}
        />
      );
    }

    if (routePath === '/team') {
      if (!canViewTeam) {
        return <UnauthorizedPage onBack={() => navigate('/')} />;
      }
      return <TeamPage currentUser={user} />;
    }

    if (routePath === '/departments') {
      if (!canViewDepartments) {
        return <UnauthorizedPage onBack={() => navigate('/')} />;
      }
      return (
        <DepartmentsPage
          user={user}
          onOpenDepartmentTeams={(deptId) => {
            setSelectedDepartmentId(deptId);
            navigate('/teams');
          }}
        />
      );
    }

    if (routePath === '/teams') {
      if (!canViewOrgTeams) {
        return <UnauthorizedPage onBack={() => navigate('/')} />;
      }
      return <TeamsPage user={user} initialDepartmentId={selectedDepartmentId} />;
    }

    if (routePath === '/hierarchy') {
      if (!canViewHierarchy) {
        return <UnauthorizedPage onBack={() => navigate('/')} />;
      }
      return <HierarchyPage user={user} />;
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
      return (
        <OverdueDashboard
          onSelectClient={(client) => handleOpenClient(client, 'tasks')}
        />
      );
    }

    if (routePath === '/workload') {
      return <WorkloadPage user={user} />;
    }

    if (routePath === '/analytics') {
      return (
        <AnalyticsPage
          user={user}
          onOpenClient={(client) => handleOpenClient(client, 'overview')}
        />
      );
    }

    if (routePath === '/explorer') {
      if (!canViewGraph) {
        return <UnauthorizedPage onBack={() => navigate('/')} />;
      }
      return (
        <Suspense
          fallback={<div className="state-box">Loading relationship explorer...</div>}
        >
          <GraphExplorerPage user={user} onBack={() => navigate('/')} />
        </Suspense>
      );
    }

    return <ClientsPage user={user} onSelectClient={handleOpenClient} />;
  };

  const isAuthUtilityRoute =
    routePath === '/forgot-password' ||
    routePath === '/reset-password' ||
    routePath === '/verify-email';

  if (user && isVerified && !isAuthUtilityRoute) {
    return (
      <AppShell
        user={user}
        routePath={routePath}
        selectedClient={selectedClient}
        canViewTeam={canViewTeam}
        canViewDepartments={canViewDepartments}
        canViewOrgTeams={canViewOrgTeams}
        canViewHierarchy={canViewHierarchy}
        canViewGraph={canViewGraph}
        onNavigate={(nextPath) => {
          if (nextPath !== '/teams') {
            setSelectedDepartmentId('');
          }
          navigate(nextPath);
        }}
        onLogout={handleLogout}
        onLogoutAll={handleLogoutAll}
      >
        {renderMainContent()}
      </AppShell>
    );
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="header-left">
            <span className="brand">Client Task Tracker</span>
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
      <main className="app-main auth-main">{renderMainContent()}</main>
    </div>
  );
}
