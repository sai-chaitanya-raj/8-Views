import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import ClientAccessTab from '../components/ClientAccessTab';
import * as clientsApi from '../api/clientsApi';
import * as authApi from '../api/authApi';
import * as orgApi from '../api/orgApi';

vi.mock('../api/clientsApi', () => ({
  fetchClientOwner: vi.fn(),
  setClientOwner: vi.fn(),
  removeClientOwner: vi.fn(),
  fetchMyClientAccess: vi.fn(),
  fetchClientAccessUsers: vi.fn(),
  grantClientAccess: vi.fn(),
  updateClientAccessLevel: vi.fn(),
  revokeClientAccess: vi.fn(),
  fetchClientTeams: vi.fn(),
  assignTeamToClient: vi.fn(),
  removeTeamFromClient: vi.fn(),
}));

vi.mock('../api/authApi', () => ({
  fetchAgencyUsers: vi.fn(),
}));

vi.mock('../api/orgApi', () => ({
  fetchTeams: vi.fn(),
}));

describe('Phase 5 Client Ownership & Access Workspace UI', () => {
  const client = {
    id: '10',
    name: 'Client Alpha',
    status: 'active',
  };

  const adminUser = {
    id: '1',
    name: 'Admin Alice',
    role: 'ADMIN',
  };

  const viewerUser = {
    id: '7',
    name: 'Viewer Vera',
    role: 'VIEWER',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    clientsApi.fetchClientOwner.mockResolvedValue({
      data: {
        client_id: '10',
        owner_user_id: '2',
        owner: {
          id: '2',
          name: 'Account Lead Bob',
          email: 'bob@agency.test',
          role: 'EMPLOYEE',
          membership_status: 'ACTIVE',
          job_title: 'Account Manager',
          department: { id: '3', name: 'Marketing' },
          teams: [{ id: '4', name: 'Marketing Team' }],
        },
      },
    });
    clientsApi.fetchMyClientAccess.mockResolvedValue({
      data: {
        effective_access_level: 'MANAGE',
        is_owner: false,
        sources: ['AGENCY_ADMIN'],
        can_edit_client: true,
        can_manage_client: true,
      },
    });
    clientsApi.fetchClientAccessUsers.mockResolvedValue({
      data: [
        {
          id: '20',
          client_id: '10',
          user_id: '3',
          access_level: 'EDIT',
          status: 'ACTIVE',
          user: {
            id: '3',
            name: 'Employee Eve',
            email: 'eve@agency.test',
            role: 'EMPLOYEE',
            job_title: 'Specialist',
          },
        },
      ],
    });
    clientsApi.fetchClientTeams.mockResolvedValue({
      data: [
        {
          id: '30',
          client_id: '10',
          team_id: '4',
          team: {
            id: '4',
            name: 'Marketing Team',
            status: 'ACTIVE',
            department: { id: '3', name: 'Marketing' },
            managers: [{ id: '5', name: 'Mkt Manager' }],
            active_member_count: 2,
            members: [{ id: '2', name: 'Account Lead Bob' }],
          },
        },
      ],
    });
    authApi.fetchAgencyUsers.mockResolvedValue({
      data: [
        {
          id: '2',
          name: 'Account Lead Bob',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          job_title: 'Account Manager',
        },
        {
          id: '6',
          name: 'Dev Dan',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
        },
      ],
    });
    orgApi.fetchTeams.mockResolvedValue({
      data: [
        { id: '4', name: 'Marketing Team', status: 'ACTIVE', department: { name: 'Marketing' } },
        { id: '5', name: 'Development Team', status: 'ACTIVE', department: { name: 'Engineering' } },
      ],
    });
  });

  test('renders primary owner, authorized users, assigned teams, and supports granting access & assigning teams for Admin', async () => {
    clientsApi.grantClientAccess.mockResolvedValue({ data: { id: '21' } });
    clientsApi.assignTeamToClient.mockResolvedValue({ data: { id: '31' } });

    render(<ClientAccessTab client={client} user={adminUser} />);

    expect(
      await screen.findByText('Primary Client Owner')
    ).toBeInTheDocument();
    expect(screen.getByText('Account Lead Bob')).toBeInTheDocument();
    expect(screen.getByText('Account Manager')).toBeInTheDocument();
    expect(screen.getByText(/Department: Marketing/)).toBeInTheDocument();
    expect(screen.getByText('Employee Eve')).toBeInTheDocument();
    expect(screen.getByText('Marketing Team')).toBeInTheDocument();

    fireEvent.change(
      screen.getByLabelText('Select user to grant client access'),
      { target: { value: '6' } }
    );
    fireEvent.change(screen.getByLabelText('Select access level'), {
      target: { value: 'EDIT' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Grant Access' }));

    await waitFor(() => {
      expect(clientsApi.grantClientAccess).toHaveBeenCalledWith('10', {
        user_id: '6',
        access_level: 'EDIT',
      });
    });

    fireEvent.change(
      screen.getByLabelText('Select team to assign to client'),
      { target: { value: '5' } }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Assign Team' }));

    await waitFor(() => {
      expect(clientsApi.assignTeamToClient).toHaveBeenCalledWith('10', '5');
    });
  });

  test('hides management controls for VIEWER and renders error state on load failure', async () => {
    clientsApi.fetchMyClientAccess.mockResolvedValue({
      data: {
        effective_access_level: 'VIEW',
        is_owner: false,
        sources: ['AGENCY_VIEWER'],
        can_edit_client: false,
        can_manage_client: false,
      },
    });

    const { rerender } = render(
      <ClientAccessTab client={client} user={viewerUser} />
    );

    expect(await screen.findByText('Your Access Summary')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Grant Access' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Assign Team' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Remove Owner' })
    ).not.toBeInTheDocument();

    clientsApi.fetchClientOwner.mockRejectedValueOnce(new Error('Network down'));
    rerender(<ClientAccessTab client={{ ...client, id: '99' }} user={adminUser} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down');
  });
});
