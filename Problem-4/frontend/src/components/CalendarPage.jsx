import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import listPlugin from '@fullcalendar/list';
import interactionPlugin from '@fullcalendar/interaction';
import {
  fetchCalendarEvents,
  fetchUnscheduledTasks,
} from '../api/calendarApi';
import { updateTask } from '../api/tasksApi';
import { fetchClients } from '../api/clientsApi';
import { ROLES, PERMISSION_KEYS, hasPermission } from '../utils/permissions';
import TaskFormModal from './TaskFormModal';

const formatLocalDateIso = (date) => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const getDefaultMonthRange = () => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return {
    start: formatLocalDateIso(start),
    end: formatLocalDateIso(end),
    label: start.toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
    }),
  };
};

const shiftIsoMonth = (startIso, deltaMonths) => {
  const [year, month] = startIso.split('-').map(Number);
  const nextStart = new Date(year, month - 1 + deltaMonths, 1);
  const nextEnd = new Date(year, month + deltaMonths, 1);
  return {
    start: formatLocalDateIso(nextStart),
    end: formatLocalDateIso(nextEnd),
    label: nextStart.toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
    }),
  };
};

export default function CalendarPage({ user }) {
  const isAdmin = user?.role === ROLES.ADMIN;
  const isManager = user?.role === ROLES.MANAGER;
  const isEmployee = user?.role === ROLES.EMPLOYEE;
  const isViewer = user?.role === ROLES.VIEWER;

  const canCreate = hasPermission(user, PERMISSION_KEYS.TASK_CREATE);
  const canReschedule = hasPermission(user, PERMISSION_KEYS.TASK_UPDATE_ALL);

  const initialRange = useMemo(() => getDefaultMonthRange(), []);
  const [visibleRange, setVisibleRange] = useState({
    start: initialRange.start,
    end: initialRange.end,
  });
  const [periodTitle, setPeriodTitle] = useState(initialRange.label);

  const [adminMode, setAdminMode] = useState(isAdmin ? 'overview' : 'calendar');
  const [selectedView, setSelectedView] = useState('dayGridMonth');
  const [compactDensity, setCompactDensity] = useState(true);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [clientSearchInput, setClientSearchInput] = useState('');

  const [events, setEvents] = useState([]);
  const [overview, setOverview] = useState({
    total: 0,
    completed: 0,
    active: 0,
    overdue: 0,
    upcomingDeadlines: [],
    employeeWorkload: [],
  });
  const [filterOptions, setFilterOptions] = useState({
    clients: [],
    clientsTotal: 0,
    clientsTruncated: false,
    assignees: [],
    teams: [],
  });
  const [searchableClients, setSearchableClients] = useState(null);

  const [unscheduledTasks, setUnscheduledTasks] = useState([]);
  const [unscheduledPage, setUnscheduledPage] = useState(1);
  const [unscheduledPagination, setUnscheduledPagination] = useState({
    total: 0,
    page: 1,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });

  const [loadingEvents, setLoadingEvents] = useState(true);
  const [loadingUnscheduled, setLoadingUnscheduled] = useState(true);
  const [eventsError, setEventsError] = useState('');
  const [unscheduledError, setUnscheduledError] = useState('');
  const [actionError, setActionError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const [modalState, setModalState] = useState(null);

  const calendarRef = useRef(null);
  const eventsSeqRef = useRef(0);
  const unscheduledSeqRef = useRef(0);
  const pendingDropIdsRef = useRef(new Set());
  const modalOpenRef = useRef(false);
  const lastFocusReloadRef = useRef(0);

  useEffect(() => {
    modalOpenRef.current = Boolean(modalState);
  }, [modalState]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(searchInput.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!filterOptions.clientsTruncated) return undefined;
    const q = clientSearchInput.trim();
    if (!q) {
      return undefined;
    }
    const timer = setTimeout(() => {
      fetchClients({ search: q, limit: 25 })
        .then((res) => setSearchableClients(res.data || []))
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [clientSearchInput, filterOptions.clientsTruncated]);

  const effectiveFilters = useMemo(
    () => ({
      search: appliedSearch,
      priority: priorityFilter,
      status: statusFilter,
      assigneeId: isEmployee ? '' : assigneeFilter,
      clientId: clientFilter,
      teamId: teamFilter,
    }),
    [
      appliedSearch,
      priorityFilter,
      statusFilter,
      assigneeFilter,
      clientFilter,
      teamFilter,
      isEmployee,
    ]
  );

  useEffect(() => {
    const seq = ++eventsSeqRef.current;
    const controller = new AbortController();

    fetchCalendarEvents(
      {
        start: visibleRange.start,
        end: visibleRange.end,
        ...effectiveFilters,
      },
      { signal: controller.signal }
    )
      .then((res) => {
        if (seq !== eventsSeqRef.current) return;
        const payload = res.data || {};
        setEvents(payload.events || []);
        setOverview(
          payload.overview || {
            total: 0,
            completed: 0,
            active: 0,
            overdue: 0,
            upcomingDeadlines: [],
            employeeWorkload: [],
          }
        );
        setFilterOptions({
          clients: payload.filterOptions?.clients || [],
          clientsTotal: payload.filterOptions?.clientsTotal || 0,
          clientsTruncated: Boolean(payload.filterOptions?.clientsTruncated),
          assignees: payload.filterOptions?.assignees || [],
          teams: payload.filterOptions?.teams || [],
        });
        setEventsError('');
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || seq !== eventsSeqRef.current) return;
        setEvents([]);
        setEventsError(err.message || 'Failed to load calendar tasks.');
      })
      .finally(() => {
        if (seq === eventsSeqRef.current) {
          setLoadingEvents(false);
        }
      });

    return () => controller.abort();
  }, [visibleRange.start, visibleRange.end, effectiveFilters, refreshTick]);

  useEffect(() => {
    const seq = ++unscheduledSeqRef.current;
    const controller = new AbortController();

    fetchUnscheduledTasks(
      {
        ...effectiveFilters,
        page: unscheduledPage,
        limit: 6,
      },
      { signal: controller.signal }
    )
      .then((res) => {
        if (seq !== unscheduledSeqRef.current) return;
        setUnscheduledTasks(res.data || []);
        if (res.pagination) {
          setUnscheduledPagination(res.pagination);
        }
        setUnscheduledError('');
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || seq !== unscheduledSeqRef.current) {
          return;
        }
        setUnscheduledTasks([]);
        setUnscheduledError(
          err.message || 'Failed to load unscheduled tasks.'
        );
      })
      .finally(() => {
        if (seq === unscheduledSeqRef.current) {
          setLoadingUnscheduled(false);
        }
      });

    return () => controller.abort();
  }, [effectiveFilters, unscheduledPage, refreshTick]);

  const triggerReload = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }

    const FOCUS_RELOAD_COOLDOWN_MS = 15000;

    const handleVisibilityOrFocus = () => {
      const now = Date.now();
      if (
        document.visibilityState === 'visible' &&
        !modalOpenRef.current &&
        pendingDropIdsRef.current.size === 0 &&
        now - lastFocusReloadRef.current >= FOCUS_RELOAD_COOLDOWN_MS
      ) {
        lastFocusReloadRef.current = now;
        triggerReload();
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const intervalId = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        !modalOpenRef.current &&
        pendingDropIdsRef.current.size === 0
      ) {
        triggerReload();
      }
    }, 60000);

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.clearInterval(intervalId);
    };
  }, [triggerReload]);

  const handleClearFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setPriorityFilter('');
    setStatusFilter('');
    setAssigneeFilter('');
    setClientFilter('');
    setTeamFilter('');
    setClientSearchInput('');
    setSearchableClients(null);
    setUnscheduledPage(1);
    setLoadingEvents(true);
    setLoadingUnscheduled(true);
  };

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      priorityFilter ||
      statusFilter ||
      assigneeFilter ||
      clientFilter ||
      teamFilter
  );

  const handleViewChange = (nextView) => {
    setSelectedView(nextView);
    const api = calendarRef.current?.getApi?.();
    if (api) {
      api.changeView(nextView);
    }
  };

  const handleNavigatePeriod = (action) => {
    const api = calendarRef.current?.getApi?.();
    if (api) {
      if (action === 'prev') api.prev();
      else if (action === 'next') api.next();
      else api.today();
      return;
    }

    setLoadingEvents(true);
    if (action === 'today') {
      const def = getDefaultMonthRange();
      setVisibleRange({ start: def.start, end: def.end });
      setPeriodTitle(def.label);
    } else {
      const next = shiftIsoMonth(
        visibleRange.start,
        action === 'prev' ? -1 : 1
      );
      setVisibleRange({ start: next.start, end: next.end });
      setPeriodTitle(next.label);
    }
  };

  const handleDatesSet = (dateInfo) => {
    const nextStart = dateInfo.startStr.slice(0, 10);
    const nextEnd = dateInfo.endStr.slice(0, 10);
    if (dateInfo.view?.title) {
      setPeriodTitle(dateInfo.view.title);
    }
    if (nextStart !== visibleRange.start || nextEnd !== visibleRange.end) {
      setLoadingEvents(true);
      setVisibleRange({ start: nextStart, end: nextEnd });
    }
  };

  const handleEventDrop = async (info) => {
    if (!canReschedule) {
      info.revert();
      setActionError('Your role does not allow rescheduling task dates.');
      return;
    }

    const taskId = String(info.event.id);
    if (pendingDropIdsRef.current.has(taskId)) {
      info.revert();
      return;
    }

    const newDueDate = info.event.startStr
      ? info.event.startStr.slice(0, 10)
      : formatLocalDateIso(info.event.start);
    const expectedUpdatedAt = info.event.extendedProps?.updated_at || null;

    pendingDropIdsRef.current.add(taskId);
    setActionError('');

    try {
      await updateTask(taskId, { due_date: newDueDate }, expectedUpdatedAt);
      triggerReload();
    } catch (err) {
      info.revert();
      setActionError(err.message || 'Failed to reschedule task.');
      if (err.status === 409 || err.status === 404 || err.status === 403) {
        triggerReload();
      }
    } finally {
      pendingDropIdsRef.current.delete(taskId);
    }
  };

  const handleEventClick = (info) => {
    const ext = info.event.extendedProps || {};
    setModalState({
      key: `edit-${info.event.id}-${ext.updated_at || ''}`,
      task: {
        id: String(info.event.id),
        title: info.event.title,
        due_date: ext.due_date || info.event.startStr.slice(0, 10),
        priority: ext.priority || 'medium',
        status: ext.status || 'todo',
        updated_at: ext.updated_at || null,
        client_id: ext.client_id || ext.client?.id,
        client: ext.client || null,
        assigned_to: ext.assigned_to || ext.assignee?.id || null,
        assignee: ext.assignee || null,
        teams: ext.teams || [],
      },
      date: '',
    });
  };

  const handleDateClick = (info) => {
    if (!canCreate) return;
    const dateStr = info.dateStr.slice(0, 10);
    setModalState({
      key: `create-${dateStr}-${Date.now()}`,
      task: null,
      date: dateStr,
    });
  };

  const openCreateForToday = () => {
    if (!canCreate) return;
    const todayIso = formatLocalDateIso(new Date());
    setModalState({
      key: `create-${todayIso}-${Date.now()}`,
      task: null,
      date: todayIso,
    });
  };

  const handleDrilldownEmployee = (employeeId) => {
    setAssigneeFilter(employeeId === 'unassigned' ? 'unassigned' : employeeId);
    setAdminMode('calendar');
    setUnscheduledPage(1);
    setLoadingEvents(true);
    setLoadingUnscheduled(true);
  };

  const displayedClientOptions =
    clientSearchInput.trim() && searchableClients
      ? searchableClients
      : filterOptions.clients;

  const calendarEvents = useMemo(
    () =>
      events.map((ev) => ({
        ...ev,
        classNames: [
          `fc-task-priority-${ev.extendedProps?.priority || 'medium'}`,
          `fc-task-status-${ev.extendedProps?.status || 'todo'}`,
        ],
      })),
    [events]
  );

  const pageHeading = isEmployee
    ? 'My Calendar'
    : isManager
      ? 'Team Calendar'
      : isViewer
        ? 'Agency Calendar (Read-Only)'
        : adminMode === 'overview'
          ? 'Agency Calendar Overview'
          : 'Agency Calendar';

  return (
    <section className="page-section calendar-page">
      <div className="section-header">
        <div>
          <h1>{pageHeading}</h1>
          <p className="subtitle">
            {isEmployee
              ? 'Deadlines, overdue items, and upcoming tasks assigned to you.'
              : isViewer
                ? 'Read-only schedule of agency tasks by due date.'
                : isAdmin && adminMode === 'overview'
                  ? 'Review agency workload and drill into an employee or full calendar view.'
                  : 'Click a task to inspect details or drag events to reschedule due dates.'}
          </p>
        </div>
        <div className="calendar-header-actions">
          {isAdmin && (
            <div className="calendar-mode-switch" role="group" aria-label="Admin calendar view mode">
              <button
                type="button"
                className={
                  adminMode === 'overview' ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'
                }
                onClick={() => setAdminMode('overview')}
              >
                Agency Overview
              </button>
              <button
                type="button"
                className={
                  adminMode === 'calendar' ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'
                }
                onClick={() => setAdminMode('calendar')}
              >
                All-Agency Calendar
              </button>
            </div>
          )}
          {canCreate && (
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={openCreateForToday}
            >
              + Schedule Task
            </button>
          )}
        </div>
      </div>

      <div className="toolbar calendar-toolbar">
        <input
          type="search"
          className="search-input"
          placeholder="Search tasks by title..."
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setUnscheduledPage(1);
            setLoadingEvents(true);
            setLoadingUnscheduled(true);
          }}
          aria-label="Search calendar tasks by title"
        />

        <select
          className="status-select"
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value);
            setUnscheduledPage(1);
            setLoadingEvents(true);
            setLoadingUnscheduled(true);
          }}
          aria-label="Calendar priority filter"
        >
          <option value="">All priorities</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>

        <select
          className="status-select"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setUnscheduledPage(1);
            setLoadingEvents(true);
            setLoadingUnscheduled(true);
          }}
          aria-label="Calendar status filter"
        >
          <option value="">All statuses</option>
          <option value="todo">To Do</option>
          <option value="in_progress">In Progress</option>
          <option value="done">Done</option>
        </select>

        {!isEmployee && (
          <select
            className="status-select"
            value={assigneeFilter}
            onChange={(e) => {
              setAssigneeFilter(e.target.value);
              setUnscheduledPage(1);
              setLoadingEvents(true);
              setLoadingUnscheduled(true);
            }}
            aria-label="Calendar employee filter"
          >
            <option value="">All employees</option>
            <option value="unassigned">Unassigned</option>
            {filterOptions.assignees.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        )}

        {filterOptions.clientsTruncated && (
          <input
            type="search"
            className="search-input calendar-client-search"
            placeholder="Find client..."
            value={clientSearchInput}
            onChange={(e) => setClientSearchInput(e.target.value)}
            aria-label="Search client filter options"
          />
        )}

        <select
          className="status-select"
          value={clientFilter}
          onChange={(e) => {
            setClientFilter(e.target.value);
            setUnscheduledPage(1);
            setLoadingEvents(true);
            setLoadingUnscheduled(true);
          }}
          aria-label="Calendar client filter"
        >
          <option value="">All clients</option>
          {displayedClientOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        {filterOptions.teams?.length > 0 && (
          <select
            className="status-select"
            value={teamFilter}
            onChange={(e) => {
              setTeamFilter(e.target.value);
              setUnscheduledPage(1);
              setLoadingEvents(true);
              setLoadingUnscheduled(true);
            }}
            aria-label="Calendar team filter"
          >
            <option value="">All teams</option>
            {filterOptions.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}

        {hasActiveFilters && (
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={handleClearFilters}
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="calendar-controls-bar">
        <div className="calendar-nav-group">
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => handleNavigatePeriod('prev')}
            aria-label="Previous period"
          >
            ← Prev
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => handleNavigatePeriod('today')}
          >
            Today
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => handleNavigatePeriod('next')}
            aria-label="Next period"
          >
            Next →
          </button>
          <h2 className="calendar-period-title">{periodTitle}</h2>
        </div>

        {(adminMode === 'calendar' || !isAdmin) && (
          <div className="calendar-view-group">
            <button
              type="button"
              className={
                selectedView === 'dayGridMonth'
                  ? 'btn-primary btn-sm'
                  : 'btn-secondary btn-sm'
              }
              onClick={() => handleViewChange('dayGridMonth')}
            >
              Month
            </button>
            <button
              type="button"
              className={
                selectedView === 'dayGridWeek'
                  ? 'btn-primary btn-sm'
                  : 'btn-secondary btn-sm'
              }
              onClick={() => handleViewChange('dayGridWeek')}
            >
              Week
            </button>
            <button
              type="button"
              className={
                selectedView === 'listMonth'
                  ? 'btn-primary btn-sm'
                  : 'btn-secondary btn-sm'
              }
              onClick={() => handleViewChange('listMonth')}
            >
              Agenda List
            </button>
            {isAdmin && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => setCompactDensity((d) => !d)}
              >
                {compactDensity ? 'Expand Dense Days' : 'Compact Cells'}
              </button>
            )}
          </div>
        )}
      </div>

      {actionError && (
        <div className="alert alert-error" role="alert">
          <span>{actionError}</span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => setActionError('')}
          >
            Dismiss
          </button>
        </div>
      )}

      {eventsError && (
        <div className="alert alert-error" role="alert">
          <span>{eventsError}</span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => {
              setLoadingEvents(true);
              triggerReload();
            }}
          >
            Retry
          </button>
        </div>
      )}

      {isAdmin && adminMode === 'overview' ? (
        <div className="calendar-overview-section">
          {loadingEvents ? (
            <div className="state-box" aria-live="polite">
              Loading agency calendar overview...
            </div>
          ) : (
            <>
              <div className="calendar-kpi-grid">
                <div className="calendar-kpi-card">
                  <span className="calendar-kpi-label">Total in Period</span>
                  <strong className="calendar-kpi-value">{overview.total}</strong>
                </div>
                <div className="calendar-kpi-card">
                  <span className="calendar-kpi-label">Active Tasks</span>
                  <strong className="calendar-kpi-value">{overview.active}</strong>
                </div>
                <div className="calendar-kpi-card">
                  <span className="calendar-kpi-label">Completed</span>
                  <strong className="calendar-kpi-value">{overview.completed}</strong>
                </div>
                <div className="calendar-kpi-card calendar-kpi-overdue">
                  <span className="calendar-kpi-label">Overdue</span>
                  <strong className="calendar-kpi-value">{overview.overdue}</strong>
                </div>
              </div>

              <div className="calendar-overview-split">
                <div className="inline-form-card">
                  <h3>Employee Workload ({periodTitle})</h3>
                  {overview.employeeWorkload.length === 0 ? (
                    <p className="muted">No team members found.</p>
                  ) : (
                    <div className="workload-list">
                      {overview.employeeWorkload.map((row) => (
                        <div key={row.id} className="workload-row">
                          <div>
                            <strong>{row.name}</strong>{' '}
                            {row.role && (
                              <span className="badge badge-role">{row.role}</span>
                            )}
                            <div className="task-meta">
                              <span>{row.total} total</span>
                              <span>{row.active} active</span>
                              <span>{row.completed} done</span>
                              {row.overdue > 0 && (
                                <span className="overdue-days">
                                  {row.overdue} overdue
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => handleDrilldownEmployee(row.id)}
                          >
                            View Calendar →
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="inline-form-card">
                  <h3>Upcoming Deadlines</h3>
                  {overview.upcomingDeadlines.length === 0 ? (
                    <p className="muted">No upcoming active deadlines in this range.</p>
                  ) : (
                    <div className="workload-list">
                      {overview.upcomingDeadlines.map((item) => (
                        <div key={item.id} className="workload-row">
                          <div>
                            <strong>{item.title}</strong>
                            <div className="task-meta">
                              <span>Due: {item.due_date}</span>
                              {item.client?.name && <span>{item.client.name}</span>}
                              <span>{item.assignee?.name || 'Unassigned'}</span>
                              <span className={`badge badge-priority-${item.priority}`}>
                                {item.priority}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="calendar-grid-shell">
          {loadingEvents && (
            <div className="calendar-loading-banner" aria-live="polite">
              Loading calendar events...
            </div>
          )}
          {!loadingEvents && !eventsError && events.length === 0 && (
            <div className="state-box calendar-empty-banner">
              {hasActiveFilters
                ? 'No scheduled tasks match the selected filters in this date range.'
                : 'No tasks scheduled in this date range.'}
            </div>
          )}
          <FullCalendar
            ref={calendarRef}
            plugins={[dayGridPlugin, listPlugin, interactionPlugin]}
            initialView={selectedView}
            initialDate={visibleRange.start}
            headerToolbar={false}
            timeZone="local"
            allDayMaintainDuration
            dayMaxEvents={compactDensity ? 3 : true}
            editable={canReschedule}
            eventDurationEditable={false}
            events={calendarEvents}
            datesSet={handleDatesSet}
            eventClick={handleEventClick}
            dateClick={canCreate ? handleDateClick : undefined}
            eventDrop={handleEventDrop}
            height="auto"
          />
        </div>
      )}

      <section className="calendar-unscheduled-section">
        <div className="section-header">
          <div>
            <h2>Unscheduled Tasks</h2>
            <p className="subtitle">
              Tasks without a due date ({unscheduledPagination.total} total).
            </p>
          </div>
        </div>

        {unscheduledError && (
          <div className="alert alert-error" role="alert">
            <span>{unscheduledError}</span>
          </div>
        )}

        {loadingUnscheduled ? (
          <div className="state-box">Loading unscheduled tasks...</div>
        ) : unscheduledTasks.length === 0 ? (
          <div className="state-box">No unscheduled tasks found.</div>
        ) : (
          <>
            <div className="card-list">
              {unscheduledTasks.map((task) => (
                <div
                  key={task.id}
                  className="task-card"
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setModalState({
                      key: `unsched-${task.id}-${task.updated_at || ''}`,
                      task,
                      date: '',
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setModalState({
                        key: `unsched-${task.id}-${task.updated_at || ''}`,
                        task,
                        date: '',
                      });
                    }
                  }}
                >
                  <div className="task-info">
                    <div className="client-title-row">
                      <h3>{task.title}</h3>
                      <span className={`badge badge-priority-${task.priority}`}>
                        {task.priority}
                      </span>
                      <span className={`badge badge-${task.status}`}>
                        {task.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="task-meta">
                      {task.client?.name && <span>{task.client.name}</span>}
                      <span>{task.assignee?.name || 'Unassigned'}</span>
                    </div>
                  </div>
                  <div className="card-actions">
                    <span className="btn-secondary btn-sm">
                      {canReschedule ? 'Schedule / Edit' : 'View'}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {unscheduledPagination.totalPages > 1 && (
              <div className="pagination-bar">
                <span className="pagination-info">
                  Page {unscheduledPagination.page} of{' '}
                  {unscheduledPagination.totalPages} (
                  {unscheduledPagination.total} total)
                </span>
                <div className="pagination-actions">
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={!unscheduledPagination.hasPrev}
                    onClick={() => {
                      setLoadingUnscheduled(true);
                      setUnscheduledPage((p) => Math.max(1, p - 1));
                    }}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={!unscheduledPagination.hasNext}
                    onClick={() => {
                      setLoadingUnscheduled(true);
                      setUnscheduledPage((p) => p + 1);
                    }}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {modalState && (
        <TaskFormModal
          key={modalState.key}
          user={user}
          initialTask={modalState.task}
          initialDate={modalState.date}
          clients={filterOptions.clients}
          clientsTruncated={filterOptions.clientsTruncated}
          assignees={filterOptions.assignees}
          teams={filterOptions.teams || []}
          onClose={() => setModalState(null)}
          onSaved={() => {
            setModalState(null);
            setLoadingEvents(true);
            setLoadingUnscheduled(true);
            triggerReload();
          }}
        />
      )}
    </section>
  );
}
