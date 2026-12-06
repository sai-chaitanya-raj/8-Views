import { useState, useEffect, useCallback } from 'react';
import './App.css';
import {
  getStoredToken,
  setStoredToken,
  setUnauthorizedHandler,
} from './api/apiClient';
import { fetchCurrentUser } from './api/authApi';
import AuthPage from './components/AuthPage';
import ClientsPage from './components/ClientsPage';
import ClientTasksView from './components/ClientTasksView';

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(() =>
    Boolean(getStoredToken())
  );
  const [selectedClient, setSelectedClient] = useState(null);

  const handleLogout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
    setSelectedClient(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(handleLogout);
    return () => setUnauthorizedHandler(null);
  }, [handleLogout]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }

    fetchCurrentUser()
      .then((res) => {
        setUser(res.data);
      })
      .catch(() => {
        setStoredToken(null);
        setUser(null);
      })
      .finally(() => {
        setCheckingAuth(false);
      });
  }, []);

  const handleAuthSuccess = ({ token, user: authenticatedUser }) => {
    setStoredToken(token);
    setUser(authenticatedUser);
    setSelectedClient(null);
  };

  if (checkingAuth) {
    return (
      <div className="app-shell">
        <main className="app-main">
          <div className="state-box">Restoring session...</div>
        </main>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <span className="brand">Client Task Tracker</span>
          {user && (
            <div className="header-user">
              <span className="agency-pill">
                {user.agency?.name || `Agency #${user.agency_id}`}
              </span>
              <span className="user-name">{user.name}</span>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={handleLogout}
              >
                Logout
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="app-main">
        {!user ? (
          <AuthPage onAuthSuccess={handleAuthSuccess} />
        ) : selectedClient ? (
          <ClientTasksView
            client={selectedClient}
            onBack={() => setSelectedClient(null)}
          />
        ) : (
          <ClientsPage onSelectClient={setSelectedClient} />
        )}
      </main>
    </div>
  );
}
