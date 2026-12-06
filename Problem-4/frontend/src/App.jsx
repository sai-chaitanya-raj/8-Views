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
import OverdueDashboard from './components/OverdueDashboard';

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(() =>
    Boolean(getStoredToken())
  );
  const [activeTab, setActiveTab] = useState('clients');
  const [selectedClient, setSelectedClient] = useState(null);

  const handleLogout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
    setSelectedClient(null);
    setActiveTab('clients');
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
    setActiveTab('clients');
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
          <div className="header-left">
            <span className="brand">Client Task Tracker</span>
            {user && (
              <nav className="nav-tabs" aria-label="Primary navigation">
                <button
                  type="button"
                  className={
                    activeTab === 'clients' && !selectedClient
                      ? 'nav-tab active'
                      : 'nav-tab'
                  }
                  onClick={() => {
                    setActiveTab('clients');
                    setSelectedClient(null);
                  }}
                >
                  Clients
                </button>
                <button
                  type="button"
                  className={
                    activeTab === 'overdue' && !selectedClient
                      ? 'nav-tab active'
                      : 'nav-tab'
                  }
                  onClick={() => {
                    setActiveTab('overdue');
                    setSelectedClient(null);
                  }}
                >
                  Overdue Tasks
                </button>
              </nav>
            )}
          </div>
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
        ) : activeTab === 'overdue' ? (
          <OverdueDashboard onSelectClient={setSelectedClient} />
        ) : (
          <ClientsPage onSelectClient={setSelectedClient} />
        )}
      </main>
    </div>
  );
}
