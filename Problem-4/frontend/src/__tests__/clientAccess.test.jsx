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
      success: true,
      count: 2,
      data: [
        {
          id: '2',
          agency_id: '1',
          name: 'Account Lead Bob',
          email: 'bob@agency.test',
          role: 'EMPLOYEE',
          membership_status: 'ACTIVE',
          job_title: 'Account Manager',
          email_verified: true,
        },
        {
          id: '6',
          agency_id: '1',
          name: 'Dev Dan',
          email: 'dan@agency.test',
          role: 'EMPLOYEE',
          membership_status: 'ACTIVE',
          job_title: null,
          email_verified: false,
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

  test('populates Primary Client Owner dropdown from { success, count, data } using membership_status regardless of email_verified', async () => {
    authApi.fetchAgencyUsers.mockResolvedValue({
      success: true,
      count: 5,
      data: [
        {
          id: '1',
          agency_id: '1',
          name: 'Raj Boss',
          email: 'raj@agency.test',
          role: 'ADMIN',
          membership_status: 'ACTIVE',
          job_title: 'CEO',
          email_verified: true,
        },
        {
          id: '2',
          agency_id: '1',
          name: 'Atelier Lead',
          email: 'atelier@agency.test',
          role: 'MANAGER',
          membership_status: 'ACTIVE',
          job_title: 'Project Lead',
          email_verified: false,
        },
        {
          id: '3',
          agency_id: '1',
          name: 'Abhishek Dev',
          email: 'abhi@agency.test',
          role: 'EMPLOYEE',
          membership_status: 'ACTIVE',
          job_title: 'Engineer',
          email_verified: false,
        },
        {
          id: '4',
          agency_id: '1',
          name: 'Viewer Vera',
          email: 'vera@agency.test',
          role: 'VIEWER',
          membership_status: 'ACTIVE',
          job_title: 'Observer',
          email_verified: true,
        },
        {
          id: '5',
          agency_id: '1',
          name: 'Suspended Sam',
          email: 'sam@agency.test',
          role: 'MANAGER',
          membership_status: 'SUSPENDED',
          job_title: 'Former Lead',
          email_verified: true,
        },
      ],
    });
    clientsApi.setClientOwner.mockResolvedValue({
      data: { client: { id: '10', owner_user_id: '2' } },
    });

    render(<ClientAccessTab client={client} user={adminUser} />);

    const ownerSelect = await screen.findByLabelText('Select primary client owner');
    const optionTexts = Array.from(ownerSelect.querySelectorAll('option')).map(
      (o) => o.textContent
    );

    expect(optionTexts).toEqual([
      'Select primary owner...',
      'Raj Boss (ADMIN · CEO)',
      'Atelier Lead (MANAGER · Project Lead)',
      'Abhishek Dev (EMPLOYEE · Engineer)',
    ]);
    expect(optionTexts.some((t) => t.includes('Viewer Vera'))).toBe(false);
    expect(optionTexts.some((t) => t.includes('Suspended Sam'))).toBe(false);

    fireEvent.change(ownerSelect, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change Owner' }));

    await waitFor(() => {
      expect(clientsApi.setClientOwner).toHaveBeenCalledWith('10', '2');
    });
  });

  test('handles loading, empty eligible owners, and fetchAgencyUsers API error recovery', async () => {
    let resolveUsers;
    authApi.fetchAgencyUsers.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveUsers = resolve;
      })
    );

    render(<ClientAccessTab client={client} user={adminUser} />);
    expect(
      screen.getByText('Loading client ownership and access...')
    ).toBeInTheDocument();

    resolveUsers({
      success: true,
      count: 2,
      data: [
        {
          id: '4',
          name: 'Viewer Only',
          role: 'VIEWER',
          membership_status: 'ACTIVE',
          email_verified: true,
        },
        {
          id: '5',
          name: 'Suspended Lead',
          role: 'MANAGER',
          membership_status: 'SUSPENDED',
          email_verified: true,
        },
      ],
    });

    const ownerSelect = await screen.findByLabelText('Select primary client owner');
    expect(ownerSelect).toBeDisabled();
    expect(
      screen.getByText(
        'No active non-viewer agency members are available to assign as primary owner.'
      )
    ).toBeInTheDocument();

    authApi.fetchAgencyUsers.mockRejectedValueOnce(
      new Error('Failed to load agency members')
    );
    render(<ClientAccessTab client={{ ...client, id: '11' }} user={adminUser} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to load agency members'
    );
  });
});
