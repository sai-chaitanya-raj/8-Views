import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { fetchKanbanBoard, updateTaskStatus } from '../api/tasksApi';
import { ROLES, canUpdateTaskStatus } from '../utils/permissions';

const COLUMNS = [
  { key: 'todo', label: 'To Do' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'done', label: 'Done' },
];

const PRIORITY_LABELS = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const getLocalTodayIso = () => {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const isTaskOverdue = (task, todayIso) =>
  task.status !== 'done' && Boolean(task.due_date) && task.due_date < todayIso;

function KanbanCardContent({
  task,
  todayIso,
  canMove,
  isUpdating,
  onStatusChange,
  dragAttributes,
  dragListeners,
  isDraggingOverlay = false,
}) {
  const overdue = isTaskOverdue(task, todayIso);
  const incompleteDeps = (task.dependencies || []).filter(
    (dep) => dep.status !== 'done'
  );
  const priority = task.priority || 'medium';

  return (
    <article
      className={`kanban-card${overdue ? ' kanban-card-overdue' : ''}${
        canMove && !isDraggingOverlay ? ' kanban-card-movable' : ''
      }${isDraggingOverlay ? ' kanban-card-overlay' : ''}`}
      aria-label={task.title}
      {...(canMove && !isDraggingOverlay ? dragAttributes : {})}
      {...(canMove && !isDraggingOverlay ? dragListeners : {})}
    >
      <div className="kanban-card-header">
        <div className="kanban-card-badges">
          <span className="kanban-task-id">#{task.id}</span>
          <span className={`badge badge-priority-${priority}`}>
            {PRIORITY_LABELS[priority] || priority}
          </span>
          {overdue && <span className="badge badge-overdue">Overdue</span>}
        </div>
        {canMove && !isDraggingOverlay && (
          <span
            className="kanban-drag-handle"
            title="Drag task to another column"
            aria-label={`Drag ${task.title}`}
          >
            ⋮⋮
          </span>
        )}
      </div>

      <h3 className="kanban-card-title">{task.title}</h3>

      <div className="kanban-card-meta">
        {task.client?.name && (
          <div className="kanban-meta-row">
            <span className="kanban-meta-label">Client:</span>
            <span>{task.client.name}</span>
          </div>
        )}
        <div className="kanban-meta-row">
          <span className="kanban-meta-label">Assignee:</span>
          <span>{task.assignee?.name || 'Unassigned'}</span>
        </div>
        {task.teams?.length > 0 && (
          <div className="kanban-meta-row">
            <span className="kanban-meta-label">Teams:</span>
            <span>{task.teams.map((t) => t.name).join(', ')}</span>
          </div>
        )}
        <div className="kanban-meta-row">
          <span className="kanban-meta-label">Due:</span>
          <span className={overdue ? 'overdue-days' : ''}>
            {task.due_date || 'No due date'}
          </span>
        </div>
        {incompleteDeps.length > 0 && task.status !== 'done' && (
          <div className="kanban-dep-note">
            Blocked by {incompleteDeps.length} prerequisite
            {incompleteDeps.length > 1 ? 's' : ''}
          </div>
        )}
      </div>

      {canMove && !isDraggingOverlay && (
        <div
          className="kanban-card-footer"
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <select
            className="status-select kanban-status-select"
            value={task.status}
            disabled={isUpdating}
            onChange={(e) => onStatusChange(task.id, e.target.value)}
            aria-label={`Status for ${task.title}`}
          >
            <option value="todo">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="done">Done</option>
          </select>
        </div>
      )}
    </article>
  );
}

function DraggableKanbanCard({
  task,
  todayIso,
  canMove,
  isUpdating,
  onStatusChange,
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: task.id,
      disabled: !canMove || isUpdating,
      data: { task },
    });

  const style = transform
    ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
      }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={isDragging ? 'kanban-card-dragging-slot' : ''}
    >
      <KanbanCardContent
        task={task}
        todayIso={todayIso}
        canMove={canMove}
        isUpdating={isUpdating}
        onStatusChange={onStatusChange}
        dragAttributes={canMove && !isUpdating ? attributes : undefined}
        dragListeners={canMove && !isUpdating ? listeners : undefined}
      />
    </div>
  );
}

function KanbanColumn({
  column,
  tasks,
  todayIso,
  user,
  pendingIds,
  onStatusChange,
  loading,
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: column.key,
  });

  return (
    <section
      ref={setNodeRef}
      data-column-status={column.key}
      aria-label={`${column.label} column`}
      className={`kanban-column${isOver ? ' kanban-column-over' : ''}`}
    >
      <header className="kanban-column-header">
        <h2>{column.label}</h2>
        <span
          className="kanban-column-count"
          aria-label={`${column.label} count`}
        >
          {tasks.length}
        </span>
      </header>

      <div className="kanban-column-body">
        {loading && tasks.length === 0 ? (
          <div className="kanban-empty">Loading tasks...</div>
        ) : tasks.length === 0 ? (
          <div className="kanban-empty">No tasks in {column.label}</div>
        ) : (
          tasks.map((task) => {
            const canMove = canUpdateTaskStatus(user, task);
            return (
              <DraggableKanbanCard
                key={task.id}
                task={task}
                todayIso={todayIso}
                canMove={canMove}
                isUpdating={pendingIds.has(task.id)}
                onStatusChange={onStatusChange}
              />
            );
          })
        )}
      </div>
    </section>
  );
}

export default function KanbanBoardPage({ user }) {
  const isEmployee = user?.role === ROLES.EMPLOYEE;
  const todayIso = useMemo(() => getLocalTodayIso(), []);

  const [tasks, setTasks] = useState([]);
  const [filterOptions, setFilterOptions] = useState({
    clients: [],
    assignees: [],
    teams: [],
  });
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [boardError, setBoardError] = useState('');
  const [moveError, setMoveError] = useState('');
  const [pendingIds, setPendingIds] = useState(() => new Set());
  const [activeDragId, setActiveDragId] = useState(null);

  const pendingIdsRef = useRef(new Set());
  const requestSeqRef = useRef(0);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(searchInput.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchBoardData = useCallback(
    (filters) => {
      const seq = ++requestSeqRef.current;
      const controller = new AbortController();

      fetchKanbanBoard(filters, { signal: controller.signal })
        .then((res) => {
          if (seq !== requestSeqRef.current) return;
          const payload = res.data || {};
          setTasks(payload.tasks || []);
          setFilterOptions({
            clients: payload.filterOptions?.clients || [],
            assignees: payload.filterOptions?.assignees || [],
            teams: payload.filterOptions?.teams || [],
          });
          setHasMore(Boolean(payload.pagination?.hasMore));
          setTotalCount(payload.pagination?.total || 0);
          setBoardError('');
        })
        .catch((err) => {
          if (err?.name === 'AbortError' || seq !== requestSeqRef.current) {
            return;
          }
          setTasks([]);
          setBoardError(err.message || 'Failed to load Kanban board.');
        })
        .finally(() => {
          if (seq === requestSeqRef.current) {
            setLoading(false);
          }
        });

      return () => controller.abort();
    },
    []
  );

  const currentFilters = useMemo(
    () => ({
      search: appliedSearch,
      priority: priorityFilter,
      assigned_to: isEmployee ? '' : assigneeFilter,
      client_id: clientFilter,
      team_id: teamFilter,
    }),
    [appliedSearch, priorityFilter, assigneeFilter, clientFilter, teamFilter, isEmployee]
  );

  useEffect(() => {
    return fetchBoardData(currentFilters);
  }, [fetchBoardData, currentFilters]);

  const handleRefresh = () => {
    setLoading(true);
    setMoveError('');
    fetchBoardData(currentFilters);
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setPriorityFilter('');
    setAssigneeFilter('');
    setClientFilter('');
    setTeamFilter('');
    setLoading(true);
  };

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      priorityFilter ||
      assigneeFilter ||
      clientFilter ||
      teamFilter
  );

  const handleMoveTask = useCallback(
    async (taskId, targetStatus) => {
      if (pendingIdsRef.current.has(taskId)) return;

      const currentTask = tasks.find((t) => t.id === taskId);
      if (!currentTask || currentTask.status === targetStatus) return;
      if (!canUpdateTaskStatus(user, currentTask)) {
        setMoveError('You do not have permission to move this task.');
        return;
      }

      const originalStatus = currentTask.status;
      const originalUpdatedAt = currentTask.updated_at;

      pendingIdsRef.current.add(taskId);
      setPendingIds(new Set(pendingIdsRef.current));
      setMoveError('');

      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: targetStatus } : t))
      );

      try {
        const res = await updateTaskStatus(
          taskId,
          targetStatus,
          originalUpdatedAt
        );
        const confirmed = res.data;
        if (confirmed) {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === taskId
                ? {
                    ...t,
                    status: confirmed.status,
                    updated_at: confirmed.updated_at,
                    dependencies: confirmed.dependencies || t.dependencies,
                  }
                : t
            )
          );
        }
      } catch (err) {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? { ...t, status: originalStatus, updated_at: originalUpdatedAt }
              : t
          )
        );
        setMoveError(err.message || 'Failed to update task status.');
        if (err.status === 409 || err.status === 404 || err.status === 403) {
          fetchBoardData(currentFilters);
        }
      } finally {
        pendingIdsRef.current.delete(taskId);
        setPendingIds(new Set(pendingIdsRef.current));
      }
    },
    [tasks, user, fetchBoardData, currentFilters]
  );

  const handleDragStart = (event) => {
    setActiveDragId(event.active?.id || null);
  };

  const handleDragEnd = (event) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!active || !over) return;
    const targetStatus = String(over.id);
    if (!COLUMNS.some((c) => c.key === targetStatus)) return;
    handleMoveTask(String(active.id), targetStatus);
  };

  const tasksByStatus = useMemo(() => {
    const grouped = { todo: [], in_progress: [], done: [] };
    for (const task of tasks) {
      if (grouped[task.status]) {
        grouped[task.status].push(task);
      }
    }
    return grouped;
  }, [tasks]);

  const activeDragTask = useMemo(
    () => (activeDragId ? tasks.find((t) => t.id === activeDragId) : null),
    [activeDragId, tasks]
  );

  return (
    <section className="page-section kanban-page">
      <div className="section-header">
        <div>
          <h1>Kanban Board</h1>
          <p className="subtitle">
            {isEmployee
              ? 'Drag your assigned tasks or use the status selector to update progress.'
              : user?.role === ROLES.VIEWER
                ? 'Read-only view of all active agency tasks across statuses.'
                : 'Drag cards between columns or use the card status control to update progress.'}
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={handleRefresh}
          disabled={loading}
        >
          Refresh
        </button>
      </div>

      <div className="toolbar kanban-toolbar">
        <input
          type="search"
          className="search-input"
          placeholder="Search tasks by title..."
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setLoading(true);
          }}
          aria-label="Search Kanban tasks by title"
        />

        <select
          className="status-select"
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value);
            setLoading(true);
          }}
          aria-label="Filter by priority"
        >
          <option value="">All priorities</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>

        {!isEmployee && (
          <select
            className="status-select"
            value={assigneeFilter}
            onChange={(e) => {
              setAssigneeFilter(e.target.value);
              setLoading(true);
            }}
            aria-label="Filter by assignee"
          >
            <option value="">All assignees</option>
            <option value="unassigned">Unassigned</option>
            {filterOptions.assignees.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        )}

        <select
          className="status-select"
          value={clientFilter}
          onChange={(e) => {
            setClientFilter(e.target.value);
            setLoading(true);
          }}
          aria-label="Filter by client"
        >
          <option value="">All clients</option>
          {filterOptions.clients.map((client) => (
            <option key={client.id} value={client.id}>
              {client.name}
            </option>
          ))}
        </select>

        {filterOptions.teams?.length > 0 && (
          <select
            className="status-select"
            value={teamFilter}
            onChange={(e) => {
              setTeamFilter(e.target.value);
              setLoading(true);
            }}
            aria-label="Filter by team"
          >
            <option value="">All teams</option>
            {filterOptions.teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        )}

        {hasActiveFilters && (
          <button
            type="button"
            className="btn-secondary"
            onClick={handleClearFilters}
          >
            Clear filters
          </button>
        )}
      </div>

      {boardError && (
        <div className="alert alert-error" role="alert">
          <span>{boardError}</span>
          <button type="button" className="btn-secondary" onClick={handleRefresh}>
            Retry
          </button>
        </div>
      )}

      {moveError && (
        <div className="alert alert-error" role="alert">
          <span>{moveError}</span>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setMoveError('')}
          >
            Dismiss
          </button>
        </div>
      )}

      {hasMore && (
        <div className="state-box" role="status">
          Showing {tasks.length} of {totalCount} matching tasks. Use filters to narrow results.
        </div>
      )}

      {!loading && !boardError && tasks.length === 0 ? (
        <div className="state-box">
          {hasActiveFilters ? (
            <>
              <p>No tasks match the selected filters.</p>
              <button
                type="button"
                className="btn-secondary"
                onClick={handleClearFilters}
              >
                Clear filters
              </button>
            </>
          ) : (
            <p>
              {isEmployee
                ? 'No tasks are assigned to you yet.'
                : 'No active tasks yet.'}
            </p>
          )}
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveDragId(null)}
        >
          <div className="kanban-board">
            {COLUMNS.map((column) => (
              <KanbanColumn
                key={column.key}
                column={column}
                tasks={tasksByStatus[column.key]}
                todayIso={todayIso}
                user={user}
                pendingIds={pendingIds}
                onStatusChange={handleMoveTask}
                loading={loading}
              />
            ))}
          </div>

          <DragOverlay>
            {activeDragTask ? (
              <KanbanCardContent
                task={activeDragTask}
                todayIso={todayIso}
                canMove={false}
                isUpdating={false}
                onStatusChange={() => {}}
                isDraggingOverlay
              />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
    </section>
  );
}
