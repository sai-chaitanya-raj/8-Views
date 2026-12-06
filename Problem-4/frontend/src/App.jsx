import { useState } from 'react';
import './App.css';
import ClientsPage from './components/ClientsPage';

export default function App() {
  const [selectedClient, setSelectedClient] = useState(null);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <span className="brand">Client Task Tracker</span>
        </div>
      </header>
      <main className="app-main">
        {selectedClient ? (
          <div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setSelectedClient(null)}
            >
              ← Back to Clients
            </button>
          </div>
        ) : (
          <ClientsPage onSelectClient={setSelectedClient} />
        )}
      </main>
    </div>
  );
}
