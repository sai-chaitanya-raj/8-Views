import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AppShell from '../components/AppShell';
import App from '../App';
import { setAccessToken } from '../api/apiClient';

const mockJsonResponse = (status, body) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

const ADMIN_USER = {
  id: '1',
  agency_id: '10',
  name: 'Alice Admin',
  email: 'alice@alpha.local',
  role: 'ADMIN',
  email_verified: true,
  agency: { id: '10', name: 'Alpha Agency' },
};

describe('AppShell Full-Width Workspace Layout & Responsive Navigation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setAccessToken(null);
    window.history.pushState({}, '', '/');
  });

  test('renders sidebar, header identity, active route highlight, collapse toggle, and mobile drawer', () => {
    const onNavigate = vi.fn();
    const onLogout = vi.fn();
    const onLogoutAll = vi.fn();

    const { container } = render(
      <AppShell
        user={ADMIN_USER}
        routePath="/kanban"
        selectedClient={null}
        canViewTeam
        onNavigate={onNavigate}
        onLogout={onLogout}
        onLogoutAll={onLogoutAll}
      >
        <div>Workspace Content</div>
      </AppShell>
    );

    expect(container.querySelector('.workspace-shell')).toBeInTheDocument();
    expect(container.querySelector('.workspace-main')).toBeInTheDocument();
    expect(screen.getAllByText('Alpha Agency').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Alice Admin')).toBeInTheDocument();
    expect(screen.getByText('ADMIN')).toBeInTheDocument();
    expect(screen.getByTestId('header-utility-slot')).toBeInTheDocument();

    const kanbanBtn = screen.getByRole('button', { name: 'Kanban' });
    expect(kanbanBtn).toHaveAttribute('aria-current', 'page');

    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    expect(onNavigate).toHaveBeenCalledWith('/calendar');

    const collapseBtn = screen.getByRole('button', { name: 'Collapse sidebar' });
    fireEvent.click(collapseBtn);
    expect(container.querySelector('.workspace-shell-collapsed')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Expand sidebar' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Team' })).toBeInTheDocument();

    const menuToggle = screen.getByRole('button', {
      name: 'Open navigation menu',
    });
    fireEvent.click(menuToggle);
    expect(container.querySelector('.app-sidebar-open')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      container.querySelector('.app-sidebar-open')
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Logout' }));
    expect(onLogout).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Logout All' }));
    expect(onLogoutAll).toHaveBeenCalledTimes(1);
  });

  test('hides Team navigation link for EMPLOYEE and preserves existing route switching inside App', async () => {
    const employeeUser = {
      ...ADMIN_USER,
      id: '4',
      name: 'Elena Dev',
      email: 'elena@alpha.local',
      role: 'EMPLOYEE',
    };

    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'emp-tok', user: employeeUser },
        });
      }
      if (url.endsWith('/auth/me')) {
        return mockJsonResponse(200, {
          success: true,
          data: { user: employeeUser },
        });
      }
      if (url.includes('/clients')) {
        return mockJsonResponse(200, {
          success: true,
          data: [{ id: '1', name: 'Northstar Retail', status: 'active' }],
          pagination: {
            total: 1,
            page: 1,
            limit: 10,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
        });
      }
      if (url.includes('/tasks/overdue')) {
        return mockJsonResponse(200, { success: true, data: [] });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    const { container } = render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Northstar Retail')).toBeInTheDocument();
    });

    expect(container.querySelector('.workspace-shell')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Team' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Overdue Tasks' }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Overdue Tasks' })
      ).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe('/overdue');
  });
});
