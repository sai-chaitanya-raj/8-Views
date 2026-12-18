import { useState, useEffect } from 'react';

function NavIcon({ name }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    className: 'sidebar-nav-icon',
  };

  switch (name) {
    case 'clients':
      return (
        <svg {...common}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'kanban':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="5" height="16" rx="1" />
          <rect x="10" y="4" width="5" height="11" rx="1" />
          <rect x="17" y="4" width="4" height="14" rx="1" />
        </svg>
      );
    case 'calendar':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      );
    case 'overdue':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15 14" />
        </svg>
      );
    case 'workload':
      return (
        <svg {...common}>
          <path d="M18 20V10" />
          <path d="M12 20V4" />
          <path d="M6 20v-6" />
        </svg>
      );
    case 'analytics':
      return (
        <svg {...common}>
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      );
    case 'explorer':
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="3" />
          <circle cx="18" cy="6" r="3" />
          <circle cx="12" cy="18" r="3" />
          <line x1="8.5" y1="7.5" x2="10.5" y2="15.5" />
          <line x1="15.5" y1="7.5" x2="13.5" y2="15.5" />
          <line x1="9" y1="6" x2="15" y2="6" />
        </svg>
      );
    case 'team':
      return (
        <svg {...common}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    case 'departments':
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
      );
    case 'teams':
      return (
        <svg {...common}>
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <line x1="19" y1="8" x2="19" y2="14" />
          <line x1="22" y1="11" x2="16" y2="11" />
        </svg>
      );
    case 'hierarchy':
      return (
        <svg {...common}>
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <rect x="3" y="16" width="6" height="4" rx="1" />
          <rect x="15" y="16" width="6" height="4" rx="1" />
          <path d="M12 7v4M6 16v-3h12v3" />
        </svg>
      );
    default:
      return null;
  }
}

export default function AppShell({
  user,
  routePath,
  selectedClient,
  canViewTeam,
  canViewDepartments,
  canViewOrgTeams,
  canViewHierarchy,
  canViewGraph,
  onNavigate,
  onLogout,
  onLogoutAll,
  children,
}) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const navItems = [
    {
      key: 'clients',
      label: 'Clients',
      path: '/',
      active:
        (routePath === '/' || routePath === '/clients') && !selectedClient,
    },
    {
      key: 'kanban',
      label: 'Kanban',
      path: '/kanban',
      active: routePath === '/kanban' && !selectedClient,
    },
    {
      key: 'calendar',
      label: 'Calendar',
      path: '/calendar',
      active: routePath === '/calendar' && !selectedClient,
    },
    {
      key: 'overdue',
      label: 'Overdue Tasks',
      path: '/overdue',
      active: routePath === '/overdue' && !selectedClient,
    },
    {
      key: 'workload',
      label: 'Workload',
      path: '/workload',
      active: routePath === '/workload' && !selectedClient,
    },
    {
      key: 'analytics',
      label: 'Analytics',
      path: '/analytics',
      active: routePath === '/analytics' && !selectedClient,
    },
  ];

  if (canViewGraph) {
    navItems.push({
      key: 'explorer',
      label: 'Explorer',
      path: '/explorer',
      active: routePath === '/explorer' && !selectedClient,
    });
  }

  if (canViewDepartments) {
    navItems.push({
      key: 'departments',
      label: 'Departments',
      path: '/departments',
      active: routePath === '/departments' && !selectedClient,
    });
  }

  if (canViewOrgTeams) {
    navItems.push({
      key: 'teams',
      label: 'Teams',
      path: '/teams',
      active: routePath === '/teams' && !selectedClient,
    });
  }

  if (canViewHierarchy) {
    navItems.push({
      key: 'hierarchy',
      label: 'Hierarchy',
      path: '/hierarchy',
      active: routePath === '/hierarchy' && !selectedClient,
    });
  }

  if (canViewTeam) {
    navItems.push({
      key: 'team',
      label: 'Team',
      path: '/team',
      active: routePath === '/team' && !selectedClient,
    });
  }

  const activeSectionLabel = selectedClient
    ? `${selectedClient.name} — Tasks`
    : navItems.find((item) => item.active)?.label || 'Workspace';

  const handleSelectNav = (path) => {
    setMobileNavOpen(false);
    onNavigate(path);
  };

  return (
    <div
      className={`workspace-shell${
        sidebarCollapsed ? ' workspace-shell-collapsed' : ''
      }`}
    >
      {mobileNavOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`app-sidebar${mobileNavOpen ? ' app-sidebar-open' : ''}${
          sidebarCollapsed ? ' app-sidebar-collapsed' : ''
        }`}
        aria-label="Workspace sidebar"
      >
        <div className="sidebar-brand-row">
          <div className="sidebar-brand" title="Client Task Tracker">
            <span className="brand-mark" aria-hidden="true">
              CT
            </span>
            {!sidebarCollapsed && (
              <span className="brand-text">Client Task Tracker</span>
            )}
          </div>
          <button
            type="button"
            className="sidebar-collapse-btn"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {sidebarCollapsed ? (
                <polyline points="9 18 15 12 9 6" />
              ) : (
                <polyline points="15 18 9 12 15 6" />
              )}
            </svg>
          </button>
          <button
            type="button"
            className="sidebar-mobile-close"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
          >
            ×
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Primary navigation">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`sidebar-nav-item${item.active ? ' active' : ''}`}
              onClick={() => handleSelectNav(item.path)}
              aria-current={item.active ? 'page' : undefined}
              aria-label={item.label}
              title={sidebarCollapsed ? item.label : undefined}
            >
              <NavIcon name={item.key} />
              {(!sidebarCollapsed || mobileNavOpen) && (
                <span className="sidebar-nav-label">{item.label}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          {(!sidebarCollapsed || mobileNavOpen) && (
            <div className="sidebar-agency-meta">
              <span className="sidebar-agency-label">Active Agency</span>
              <strong className="sidebar-agency-name">
                {user.agency?.name || `Agency #${user.agency_id}`}
              </strong>
            </div>
          )}
        </div>
      </aside>

      <div className="workspace-body">
        <header className="workspace-header">
          <div className="workspace-header-left">
            <button
              type="button"
              className="mobile-nav-toggle"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
            <div className="workspace-title-group">
              <span className="workspace-mobile-brand">Client Task Tracker</span>
              <span className="workspace-active-section">
                {activeSectionLabel}
              </span>
            </div>
          </div>

          <div className="header-user">
            <div
              className="header-utility-slot"
              data-testid="header-utility-slot"
            />
            <span className="agency-pill">
              {user.agency?.name || `Agency #${user.agency_id}`}
            </span>
            <span className="badge badge-role">{user.role}</span>
            <span className="user-name">{user.name}</span>
            <div className="header-auth-actions">
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={onLogout}
              >
                Logout
              </button>
              <button
                type="button"
                className="btn-danger-outline btn-sm"
                onClick={onLogoutAll}
              >
                Logout All
              </button>
            </div>
          </div>
        </header>

        <main className="app-main workspace-main">{children}</main>
      </div>
    </div>
  );
}
