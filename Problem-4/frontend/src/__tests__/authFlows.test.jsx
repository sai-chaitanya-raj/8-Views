import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import App from '../App';
import ClientFormModal from '../components/ClientFormModal';
import {
  apiRequest,
  setAccessToken,
  getAccessToken,
  setUnauthorizedHandler,
} from '../api/apiClient';

const mockJsonResponse = (status, body) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

describe('Frontend Authentication, Refresh, RBAC & Verification Flows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setAccessToken(null);
    setUnauthorizedHandler(null);
    window.history.pushState({}, '', '/');
    localStorage.clear();
    sessionStorage.clear();
  });

  test('never stores tokens in localStorage and renders Sign In when initial refresh fails', async () => {
    globalThis.fetch = vi.fn(() =>
      mockJsonResponse(401, { success: false, message: 'No refresh cookie' })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sign In' })).toBeInTheDocument();
    });
    expect(localStorage.getItem('ctt_auth_token')).toBeNull();
    expect(sessionStorage.getItem('ctt_auth_token')).toBeNull();
  });

  test('deduplicates concurrent 401 refreshes with single-flight lock and clears auth on refresh failure', async () => {
    setAccessToken('expired-access-token');
    let refreshCount = 0;
    const onUnauth = vi.fn();
    setUnauthorizedHandler(onUnauth);

    globalThis.fetch = vi.fn((url, opts = {}) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCount += 1;
        return new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                ok: true,
                status: 200,
                json: () =>
                  Promise.resolve({
                    success: true,
                    data: { accessToken: 'fresh-access-token' },
                  }),
              }),
            20
          )
        );
      }

      if (opts.headers?.Authorization === 'Bearer expired-access-token') {
        return mockJsonResponse(401, { success: false, message: 'Expired' });
      }
      return mockJsonResponse(200, { success: true, data: { ok: true } });
    });

    const [r1, r2] = await Promise.all([
      apiRequest('/clients'),
      apiRequest('/tasks/overdue'),
    ]);

    expect(refreshCount).toBe(1);
    expect(r1.data.ok).toBe(true);
    expect(r2.data.ok).toBe(true);
    expect(getAccessToken()).toBe('fresh-access-token');

    globalThis.fetch = vi.fn(() =>
      mockJsonResponse(401, { success: false, message: 'Revoked' })
    );

    await expect(apiRequest('/clients')).rejects.toThrow(/session has expired/i);
    expect(onUnauth).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();
  });

  test('gates unverified user, supports resend verification, and verifies via /verify-email?token=...', async () => {
    const unverifiedUser = {
      id: '1',
      agency_id: '10',
      name: 'Unverified Admin',
      email: 'unverified@agency.com',
      role: 'ADMIN',
      email_verified: false,
      agency: { id: '10', name: 'Test Agency' },
    };

    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'tok-1', user: unverifiedUser },
        });
      }
      if (url.endsWith('/auth/resend-verification')) {
        return mockJsonResponse(200, {
          success: true,
          message: 'Verification email sent.',
        });
      }
      if (url.endsWith('/auth/verify-email')) {
        return mockJsonResponse(200, {
          success: true,
          message: 'Email verified successfully.',
          data: {
            alreadyVerified: false,
            user: { ...unverifiedUser, email_verified: true },
          },
        });
      }
      if (url.includes('/clients')) {
        return mockJsonResponse(200, {
          success: true,
          data: [],
          pagination: { total: 0, page: 1, limit: 10, totalPages: 1, hasNext: false, hasPrev: false },
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Email Verification Required')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Clients' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Resend Verification Email' }));
    await waitFor(() => {
      expect(screen.getByText('Verification email sent.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Enter Verification Token' }));
    fireEvent.change(screen.getByPlaceholderText('Paste verification token from email'), {
      target: { value: 'valid-verify-token-12345' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify Email' }));

    await waitFor(() => {
      expect(screen.getByText('Email verified successfully.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Continue to Workspace/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Clients' })).toBeInTheDocument();
    });
  });

  test('submits /verify-email?token=... only once without re-firing after onVerified state update', async () => {
    const unverifiedUser = {
      id: '1',
      agency_id: '10',
      name: 'Token Admin',
      email: 'token@agency.com',
      role: 'ADMIN',
      email_verified: false,
      agency: { id: '10', name: 'Test Agency' },
    };

    let verifyCalls = 0;
    window.history.pushState({}, '', '/verify-email?token=one-time-token-987654');
    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'tok-1', user: unverifiedUser },
        });
      }
      if (url.endsWith('/auth/verify-email')) {
        verifyCalls += 1;
        if (verifyCalls === 1) {
          return mockJsonResponse(200, {
            success: true,
            message: 'Email verified successfully.',
            data: {
              alreadyVerified: false,
              user: { ...unverifiedUser, email_verified: true },
            },
          });
        }
        return mockJsonResponse(400, {
          success: false,
          message: 'Invalid or expired email verification token',
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Email verified successfully.')).toBeInTheDocument();
    });
    expect(verifyCalls).toBe(1);
    expect(
      screen.queryByRole('button', { name: 'Verify Email' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/invalid or expired email verification token/i)
    ).not.toBeInTheDocument();
  });

  test('supports forgot-password and reset-password flows via URL token', async () => {
    window.history.pushState({}, '', '/forgot-password');
    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(401, { success: false });
      }
      if (url.endsWith('/auth/forgot-password')) {
        return mockJsonResponse(200, {
          success: true,
          message: 'If an account with that email exists, a password reset link has been sent.',
        });
      }
      if (url.endsWith('/auth/reset-password')) {
        return mockJsonResponse(200, {
          success: true,
          message: 'Password has been reset successfully.',
        });
      }
      return mockJsonResponse(200, { success: true });
    });

    const { unmount } = render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Forgot Password' })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('you@agency.com'), {
      target: { value: 'user@agency.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

    await waitFor(() => {
      expect(screen.getByText(/password reset link has been sent/i)).toBeInTheDocument();
    });

    unmount();
    window.history.pushState({}, '', '/reset-password?token=reset-token-123456');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Reset Password' })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('Minimum 8 chars (letter + number)'), {
      target: { value: 'NewPassword123!' },
    });
    fireEvent.change(screen.getByPlaceholderText('Re-enter new password'), {
      target: { value: 'NewPassword123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));

    await waitFor(() => {
      expect(screen.getByText('Password has been reset successfully.')).toBeInTheDocument();
    });
  });

  test('enforces role-based navigation, unauthorized page for VIEWER on /team, and logout-all', async () => {
    const viewerUser = {
      id: '2',
      agency_id: '10',
      name: 'ReadOnly Viewer',
      email: 'viewer@agency.com',
      role: 'VIEWER',
      email_verified: true,
      agency: { id: '10', name: 'Test Agency' },
    };

    window.history.pushState({}, '', '/team');
    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'viewer-tok', user: viewerUser },
        });
      }
      if (url.endsWith('/auth/logout-all')) {
        return mockJsonResponse(200, { success: true });
      }
      if (url.includes('/clients')) {
        return mockJsonResponse(200, {
          success: true,
          data: [{ id: '1', name: 'Acme', status: 'active' }],
          pagination: { total: 1, page: 1, limit: 10, totalPages: 1, hasNext: false, hasPrev: false },
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '403 — Unauthorized' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Team' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back to Clients' }));
    await waitFor(() => {
      expect(screen.getByText('Acme')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: '+ Add Client' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Logout All' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sign In' })).toBeInTheDocument();
    });
    expect(getAccessToken()).toBeNull();
  });

  test('rejects 11-digit phone number client-side in ClientFormModal before calling API', () => {
    const onSubmit = vi.fn();
    render(
      <ClientFormModal
        initialClient={null}
        onSubmit={onSubmit}
        onClose={vi.fn()}
        submitting={false}
        errorMessage=""
      />
    );

    fireEvent.change(screen.getByPlaceholderText('e.g. Acme Studio'), {
      target: { value: 'Phone Test Client' },
    });
    fireEvent.change(screen.getByPlaceholderText('10 digits or +1 555-010-1234'), {
      target: { value: '12345678901' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Client' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(
      screen.getByText(/phone number must be 10 digits/i)
    ).toBeInTheDocument();
  });

  test('ADMIN can switch to Archived Clients and restore an archived client', async () => {
    const adminUser = {
      id: '1',
      agency_id: '10',
      name: 'Boss Admin',
      email: 'admin@agency.com',
      role: 'ADMIN',
      email_verified: true,
      agency: { id: '10', name: 'Test Agency' },
    };

    let restored = false;
    globalThis.fetch = vi.fn((url, opts = {}) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'admin-tok', user: adminUser },
        });
      }
      if (url.includes('/clients/archived')) {
        return mockJsonResponse(200, {
          success: true,
          data: restored ? [] : [{ id: '99', name: 'Old Client', status: 'paused' }],
          pagination: { total: restored ? 0 : 1, page: 1, limit: 10, totalPages: 1, hasNext: false, hasPrev: false },
        });
      }
      if (url.endsWith('/clients/99/restore') && opts.method === 'PATCH') {
        restored = true;
        return mockJsonResponse(200, {
          success: true,
          data: { id: '99', name: 'Old Client', status: 'paused', archived_at: null },
        });
      }
      if (url.includes('/clients')) {
        return mockJsonResponse(200, {
          success: true,
          data: [{ id: '1', name: 'Active Client', status: 'active' }],
          pagination: { total: 1, page: 1, limit: 10, totalPages: 1, hasNext: false, hasPrev: false },
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Active Client')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Client archive view'), {
      target: { value: 'archived' },
    });

    await waitFor(() => {
      expect(screen.getByText('Old Client')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));

    await waitFor(() => {
      expect(screen.queryByText('Old Client')).not.toBeInTheDocument();
    });
    expect(restored).toBe(true);
  });

  test('MANAGER sees read-only Team list without admin controls or client Archive', async () => {
    const managerUser = {
      id: '3',
      agency_id: '10',
      name: 'Lead Manager',
      email: 'manager@agency.com',
      role: 'MANAGER',
      email_verified: true,
      agency: { id: '10', name: 'Test Agency' },
    };

    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'mgr-tok', user: managerUser },
        });
      }
      if (url.endsWith('/auth/me')) {
        return mockJsonResponse(200, { success: true, data: { user: managerUser } });
      }
      if (url.endsWith('/auth/users')) {
        return mockJsonResponse(200, {
          success: true,
          data: [
            { id: '1', name: 'Boss', email: 'boss@agency.com', role: 'ADMIN', email_verified: true },
          ],
        });
      }
      if (url.includes('/clients')) {
        return mockJsonResponse(200, {
          success: true,
          data: [{ id: '1', name: 'Client One', status: 'active' }],
          pagination: { total: 1, page: 1, limit: 10, totalPages: 1, hasNext: false, hasPrev: false },
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Client One')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: '+ Add Client' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Client archive view')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Team' }));
    await waitFor(() => {
      expect(screen.getByText('Boss')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: '+ Add Member' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suspend' })).not.toBeInTheDocument();
  });

  test('EMPLOYEE updates only own task status and refreshes role downgrades on navigation', async () => {
    let activeRole = 'MANAGER';
    const buildUser = () => ({
      id: '4',
      agency_id: '10',
      name: 'Worker User',
      email: 'worker@agency.com',
      role: activeRole,
      email_verified: true,
      agency: { id: '10', name: 'Test Agency' },
    });

    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'emp-tok', user: buildUser() },
        });
      }
      if (url.endsWith('/auth/me')) {
        return mockJsonResponse(200, { success: true, data: { user: buildUser() } });
      }
      if (url.endsWith('/clients/1/overview')) {
        return mockJsonResponse(200, {
          success: true,
          data: {
            client: { id: '1', name: 'Acme', status: 'active' },
            statistics: {
              total: 1,
              completed: 0,
              pending: 1,
              inProgress: 0,
              overdue: 0,
              completionPercentage: 0,
            },
            upcomingDeadlines: [],
            recentActivity: [],
            taskScope: 'assigned_to_me',
          },
        });
      }
      if (url.endsWith('/clients/1/tasks')) {
        return mockJsonResponse(200, {
          success: true,
          data: [
            { id: '101', title: 'Assigned Task', status: 'todo', assigned_to: '4', dependencies: [] },
          ],
        });
      }
      if (url.includes('/clients')) {
        return mockJsonResponse(200, {
          success: true,
          data: [{ id: '1', name: 'Acme', status: 'active' }],
          pagination: { total: 1, page: 1, limit: 10, totalPages: 1, hasNext: false, hasPrev: false },
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Team' })).toBeInTheDocument();
    });

    activeRole = 'EMPLOYEE';
    fireEvent.click(screen.getByRole('button', { name: 'Team' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '403 — Unauthorized' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Team' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back to Clients' }));
    await waitFor(() => {
      expect(screen.getByText('Acme')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: '+ Add Client' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Acme'));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Overview' })).toHaveAttribute(
        'aria-current',
        'page'
      );
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tasks' }));
    await waitFor(() => {
      expect(screen.getByText('Assigned Task')).toBeInTheDocument();
    });
    expect(screen.getByLabelText('Status for Assigned Task')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Add Task' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Assignee for Assigned Task')).not.toBeInTheDocument();
  });

  test('TeamPage Add Member form disables browser credential autofill and starts blank', async () => {
    const adminUser = {
      id: '1',
      agency_id: '10',
      name: 'Boss Admin',
      email: 'admin@agency.com',
      role: 'ADMIN',
      email_verified: true,
      agency: { id: '10', name: 'Test Agency' },
    };

    window.history.pushState({}, '', '/team');
    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'admin-tok', user: adminUser },
        });
      }
      if (url.endsWith('/auth/users')) {
        return mockJsonResponse(200, { success: true, data: [] });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '+ Add Member' })).toBeInTheDocument();
    });

    const emailInput = screen.getByPlaceholderText('member@agency.com');
    const passwordInput = screen.getByPlaceholderText('Min 8 characters');
    expect(emailInput.value).toBe('');
    expect(passwordInput.value).toBe('');
    expect(emailInput).toHaveAttribute('autocomplete', 'off');
    expect(passwordInput).toHaveAttribute('autocomplete', 'new-password');
    expect(emailInput).toHaveAttribute('readonly');
    expect(passwordInput).toHaveAttribute('readonly');

    fireEvent.focus(emailInput);
    expect(emailInput).not.toHaveAttribute('readonly');
    expect(passwordInput).not.toHaveAttribute('readonly');
  });

  test('EMPLOYEE sees assigned_task_count badge and clear empty state when no clients have assigned tasks', async () => {
    const empUser = {
      id: '4',
      agency_id: '10',
      name: 'Worker User',
      email: 'worker@agency.com',
      role: 'EMPLOYEE',
      email_verified: true,
      agency: { id: '10', name: 'Test Agency' },
    };

    let returnEmpty = false;
    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'emp-tok', user: empUser },
        });
      }
      if (url.includes('/clients')) {
        return mockJsonResponse(200, {
          success: true,
          data: returnEmpty
            ? []
            : [{ id: '1', name: 'Acme', status: 'active', assigned_task_count: 2 }],
          pagination: {
            total: returnEmpty ? 0 : 1,
            page: 1,
            limit: 10,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    const { unmount } = render(<App />);
    await waitFor(() => {
      expect(screen.getByText('2 tasks')).toBeInTheDocument();
      expect(
        screen.getByText('Showing clients you own, belong to, or have tasks for.')
      ).toBeInTheDocument();
    });

    unmount();
    returnEmpty = true;
    render(<App />);
    await waitFor(() => {
      expect(
        screen.getByText('No accessible clients assigned to you yet.')
      ).toBeInTheDocument();
    });
  });

  test('does not wipe session when refresh returns 429 rate-limit and offers Retry Session on reload', async () => {
    setAccessToken('existing-access-token');
    const onUnauth = vi.fn();
    setUnauthorizedHandler(onUnauth);

    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(429, {
          success: false,
          message: 'Too many requests, please try again later.',
        });
      }
      return mockJsonResponse(401, { success: false, message: 'Expired' });
    });

    await expect(apiRequest('/clients')).rejects.toThrow(
      /Too many requests/i
    );
    expect(onUnauth).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('existing-access-token');

    render(<App />);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Session Temporarily Paused' })
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Retry Session' })).toBeInTheDocument();
  });

  test('syncs user state from /auth/me for both { data: { user } } and { data: user } shapes without clearing on missing id', async () => {
    const initialUser = {
      id: '5',
      agency_id: '10',
      name: 'Synced Member',
      email: 'sync@agency.com',
      role: 'EMPLOYEE',
      email_verified: true,
      agency: { id: '10', name: 'Test Agency' },
    };

    let meCall = 0;
    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'tok-sync', user: initialUser },
        });
      }
      if (url.endsWith('/auth/me')) {
        meCall += 1;
        if (meCall === 1) {
          return mockJsonResponse(200, {
            success: true,
            data: { ...initialUser, role: 'MANAGER' },
          });
        }
        if (meCall === 2) {
          return mockJsonResponse(200, {
            success: true,
            data: { user: { ...initialUser, role: 'ADMIN', name: 'Wrapped Admin' } },
          });
        }
        return mockJsonResponse(200, {
          success: true,
          data: { ok: true },
        });
      }
      if (url.includes('/clients')) {
        return mockJsonResponse(200, {
          success: true,
          data: [],
          pagination: {
            total: 0,
            page: 1,
            limit: 10,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
        });
      }
      return mockJsonResponse(200, { success: true, data: [] });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Clients' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Team' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Overdue Tasks' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Team' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Clients' }));
    await waitFor(() => {
      expect(screen.getByText('Wrapped Admin')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Overdue Tasks' }));
    await waitFor(() => {
      expect(screen.getByText('Wrapped Admin')).toBeInTheDocument();
    });
    expect(meCall).toBe(3);
  });

  test('TeamPage hides self-role and self-suspend controls while allowing management of other agency members', async () => {
    const adminUser = {
      id: '1',
      agency_id: '10',
      name: 'Boss Admin',
      email: 'admin@agency.com',
      role: 'ADMIN',
      membership_status: 'ACTIVE',
      email_verified: true,
      agency: { id: '10', name: 'Test Agency' },
    };

    window.history.pushState({}, '', '/team');
    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'admin-tok', user: adminUser },
        });
      }
      if (url.endsWith('/auth/users')) {
        return mockJsonResponse(200, {
          success: true,
          data: [
            {
              id: '1',
              name: 'Boss Admin',
              email: 'admin@agency.com',
              role: 'ADMIN',
              membership_status: 'ACTIVE',
              email_verified: true,
            },
            {
              id: '2',
              name: 'Elena Worker',
              email: 'elena@agency.com',
              role: 'EMPLOYEE',
              membership_status: 'ACTIVE',
              email_verified: true,
            },
          ],
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Elena Worker')).toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Role for Boss Admin')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Role for Elena Worker')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Suspend' })).toHaveLength(1);
  });
});
