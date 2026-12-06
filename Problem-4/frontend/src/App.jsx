import { useState } from 'react';
import './App.css';
import ClientsPage from './components/ClientsPage';
import ClientTasksView from './components/ClientTasksView';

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
