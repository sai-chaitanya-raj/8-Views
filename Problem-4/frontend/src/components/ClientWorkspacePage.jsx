import { useState, useCallback } from 'react';
import ClientOverviewTab from './ClientOverviewTab';
import ClientTasksView from './ClientTasksView';
import ClientNotesTab from './ClientNotesTab';
import ClientActivityTab from './ClientActivityTab';
import ClientAccessTab from './ClientAccessTab';

const WORKSPACE_SECTIONS = [
  { key: 'overview', label: 'Overview' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'notes', label: 'Notes' },
  { key: 'activity', label: 'Activity' },
  { key: 'access', label: 'Access & Teams' },
];

export default function ClientWorkspacePage({
  client,
  user,
  activeSection = 'overview',
  onSelectSection,
  onClientUpdated,
  onBack,
}) {
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const normalizedSection = WORKSPACE_SECTIONS.some(
    (s) => s.key === activeSection
  )
    ? activeSection
    : 'overview';

  const handleTabClick = useCallback(
    (nextSection) => {
      if (nextSection === normalizedSection) return;
      if (
        hasUnsavedChanges &&
        typeof window !== 'undefined' &&
        !window.confirm(
          'You have unsaved changes in this section. Switch sections anyway?'
        )
      ) {
        return;
      }
      setHasUnsavedChanges(false);
      onSelectSection?.(nextSection);
    },
    [normalizedSection, hasUnsavedChanges, onSelectSection]
  );

  const handleBack = useCallback(() => {
    if (
      hasUnsavedChanges &&
      typeof window !== 'undefined' &&
      !window.confirm('You have unsaved changes. Leave this client workspace?')
    ) {
      return;
    }
    onBack();
  }, [hasUnsavedChanges, onBack]);

  return (
    <section className="page-section client-workspace">
      <div className="client-workspace-topbar">
        <button type="button" className="btn-ghost" onClick={handleBack}>
          ← Back to Clients
        </button>
        <div className="client-title-row">
          <h2 className="client-workspace-name">{client.name}</h2>
          <span className={`badge badge-${client.status}`}>{client.status}</span>
        </div>
      </div>

      <nav
        className="workspace-tabs"
        aria-label="Client workspace sections"
      >
        {WORKSPACE_SECTIONS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`workspace-tab-btn${
              normalizedSection === tab.key ? ' active' : ''
            }`}
            aria-current={normalizedSection === tab.key ? 'page' : undefined}
            onClick={() => handleTabClick(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {normalizedSection === 'overview' ? (
        <ClientOverviewTab
          client={client}
          onNavigateSection={handleTabClick}
        />
      ) : normalizedSection === 'notes' ? (
        <ClientNotesTab
          clientId={client.id}
          user={user}
          onDirtyChange={setHasUnsavedChanges}
        />
      ) : normalizedSection === 'activity' ? (
        <ClientActivityTab clientId={client.id} />
      ) : normalizedSection === 'access' ? (
        <ClientAccessTab
          client={client}
          user={user}
          onClientUpdated={onClientUpdated}
        />
      ) : (
        <ClientTasksView
          client={client}
          user={user}
          embedded
          onDirtyChange={setHasUnsavedChanges}
          onBack={handleBack}
        />
      )}
    </section>
  );
}
