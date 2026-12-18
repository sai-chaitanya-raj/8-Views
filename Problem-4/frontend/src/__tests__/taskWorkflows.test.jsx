import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import WorkloadPage from '../components/WorkloadPage';
import TaskFormModal from '../components/TaskFormModal';
import * as tasksApi from '../api/tasksApi';

vi.mock('../api/tasksApi', () => ({
  fetchTeamWorkload: vi.fn(),
  fetchIndividualWorkload: vi.fn(),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  updateTaskStatus: vi.fn(),
}));

describe('Phase 6 Team Task Assignment & Workload UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('renders team and individual workloads, supports team filter, and handles errors', async () => {
    tasksApi.fetchTeamWorkload.mockResolvedValue({
      data: [
        {
          team_id: '5',
          team_name: 'Engineering Team',
          department: { id: '2', name: 'Delivery' },
          active_member_count: 3,
          total: 6,
          todo: 2,
          in_progress: 2,
          done: 2,
          overdue: 1,
          unassigned_tasks: 1,
        },
      ],
    });
    tasksApi.fetchIndividualWorkload.mockResolvedValue({
      data: [
        {
          user_id: '9',
          name: 'Dev Alice',
          role: 'EMPLOYEE',
          job_title: 'Senior Developer',
          total: 4,
          todo: 1,
          in_progress: 2,
          done: 1,
          overdue: 1,
        },
      ],
    });

    render(<WorkloadPage user={{ id: '1', role: 'ADMIN' }} />);

    expect(await screen.findByText('Team Workload (1)')).toBeInTheDocument();
    expect(screen.getAllByText('Engineering Team').length).toBeGreaterThan(0);
    expect(screen.getByText('3 members')).toBeInTheDocument();
    expect(screen.getByText('Dev Alice')).toBeInTheDocument();
    expect(screen.getByText('Senior Developer')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter workload by team'), {
      target: { value: '5' },
    });

    await waitFor(() => {
      expect(tasksApi.fetchIndividualWorkload).toHaveBeenCalledWith(
        { team_id: '5' },
        expect.any(Object)
      );
    });

    tasksApi.fetchTeamWorkload.mockRejectedValueOnce(new Error('Workload unavailable'));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Workload unavailable');
  });

  test('TaskFormModal creates task with both individual assignee and team assignments', async () => {
    tasksApi.createTask.mockResolvedValue({ data: { id: '55' } });
    const onSaved = vi.fn();
    const onClose = vi.fn();

    render(
      <TaskFormModal
        user={{ id: '1', role: 'ADMIN' }}
        clients={[{ id: '10', name: 'Client Alpha' }]}
        assignees={[{ id: '9', name: 'Dev Alice', role: 'EMPLOYEE' }]}
        teams={[
          { id: '5', name: 'Engineering Team' },
          { id: '6', name: 'QA Team' },
        ]}
        onSaved={onSaved}
        onClose={onClose}
      />
    );

    fireEvent.change(screen.getByPlaceholderText('e.g. Complete quarterly client audit'), {
      target: { value: 'Implement SSO' },
    });
    fireEvent.change(screen.getByLabelText('Modal task assignee'), {
      target: { value: '9' },
    });
    fireEvent.click(screen.getByLabelText('Engineering Team'));
    fireEvent.click(screen.getByRole('button', { name: 'Create Task' }));

    await waitFor(() => {
      expect(tasksApi.createTask).toHaveBeenCalledWith('10', {
        title: 'Implement SSO',
        due_date: null,
        priority: 'medium',
        status: 'todo',
        assigned_to: '9',
        team_ids: ['5'],
      });
    });
    expect(onSaved).toHaveBeenCalled();
  });
});
