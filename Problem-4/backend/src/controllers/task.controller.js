import * as taskService from '../services/task.service.js';
import * as kanbanService from '../services/kanban.service.js';
import * as calendarService from '../services/calendar.service.js';
import { parseId } from '../utils/parseId.js';

const serializeDependency = (dep) => ({
  id: dep.id.toString(),
  title: dep.title,
  status: dep.status,
  due_date: dep.due_date ? dep.due_date.toISOString().slice(0, 10) : null,
  ...(dep.client_id !== undefined && { client_id: dep.client_id.toString() }),
});

const serializeTask = (task) => ({
  ...task,
  id: task.id.toString(),
  agency_id: task.agency_id.toString(),
  client_id: task.client_id.toString(),
  created_by: task.created_by.toString(),
  assigned_to: task.assigned_to ? task.assigned_to.toString() : null,
  due_date: task.due_date ? task.due_date.toISOString().slice(0, 10) : null,
  dependencies: Array.isArray(task.dependencies)
    ? task.dependencies.map(serializeDependency)
    : [],
});

const getTasksByClient = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');

    const tasks = await taskService.getTasksByClient(agencyId, clientId, req.user);

    res.status(200).json({
      success: true,
      count: tasks.length,
      data: tasks.map(serializeTask),
    });
  } catch (error) {
    next(error);
  }
};

const createTask = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');
    const createdBy = req.user.userId;

    const task = await taskService.createTask(
      agencyId,
      clientId,
      req.body,
      createdBy,
      req.user
    );

    res.status(201).json({
      success: true,
      message: 'Task created successfully',
      data: serializeTask(task),
    });
  } catch (error) {
    next(error);
  }
};

const updateTask = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const taskId = parseId(req.params.taskId, 'taskId');

    const task = await taskService.updateTask(
      agencyId,
      taskId,
      req.body,
      req.user,
      req.headers['x-expected-updated-at'] || null
    );

    res.status(200).json({
      success: true,
      message: 'Task updated successfully',
      data: serializeTask(task),
    });
  } catch (error) {
    next(error);
  }
};

const updateTaskStatus = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const taskId = parseId(req.params.taskId, 'taskId');

    const task = await taskService.updateTaskStatus(
      agencyId,
      taskId,
      req.body.status,
      req.user,
      req.headers['x-expected-updated-at'] || null
    );

    res.status(200).json({
      success: true,
      message: 'Task status updated successfully',
      data: serializeTask(task),
    });
  } catch (error) {
    next(error);
  }
};

const getTaskDependencies = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const taskId = parseId(req.params.taskId, 'taskId');

    const dependencies = await taskService.getTaskDependencies(
      agencyId,
      taskId,
      req.user
    );

    res.status(200).json({
      success: true,
      count: dependencies.length,
      data: dependencies.map(serializeDependency),
    });
  } catch (error) {
    next(error);
  }
};

const addTaskDependency = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const taskId = parseId(req.params.taskId, 'taskId');
    const dependsOnTaskId = parseId(
      req.body.depends_on_task_id,
      'depends_on_task_id'
    );

    const dependencies = await taskService.addTaskDependency(
      agencyId,
      taskId,
      dependsOnTaskId,
      req.user
    );

    res.status(201).json({
      success: true,
      message: 'Dependency added successfully',
      data: dependencies.map(serializeDependency),
    });
  } catch (error) {
    next(error);
  }
};

const removeTaskDependency = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const taskId = parseId(req.params.taskId, 'taskId');
    const dependsOnTaskId = parseId(
      req.params.dependsOnTaskId,
      'dependsOnTaskId'
    );

    const dependencies = await taskService.removeTaskDependency(
      agencyId,
      taskId,
      dependsOnTaskId,
      req.user
    );

    res.status(200).json({
      success: true,
      message: 'Dependency removed successfully',
      data: dependencies.map(serializeDependency),
    });
  } catch (error) {
    next(error);
  }
};

const getOverdueTasks = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const tasks = await taskService.getOverdueTasks(agencyId, req.user);

    res.status(200).json({
      success: true,
      count: tasks.length,
      data: tasks.map(({ daysOverdue, client, ...task }) => ({
        ...serializeTask(task),
        days_overdue: daysOverdue,
        client: {
          id: client.id.toString(),
          name: client.name,
          status: client.status,
        },
      })),
    });
  } catch (error) {
    next(error);
  }
};

const serializeKanbanTask = (task) => ({
  ...serializeTask(task),
  client: task.client
    ? {
        id: task.client.id.toString(),
        name: task.client.name,
        status: task.client.status,
      }
    : null,
  assignee: task.assignee
    ? {
        id: task.assignee.id.toString(),
        name: task.assignee.name,
      }
    : null,
});

const getKanbanBoard = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const board = await kanbanService.getKanbanBoard(
      agencyId,
      req.user,
      req.validatedQuery || {}
    );

    res.status(200).json({
      success: true,
      data: {
        tasks: board.tasks.map(serializeKanbanTask),
        pagination: board.pagination,
        filterOptions: {
          ...board.filterOptions,
          clients: board.filterOptions.clients.map((c) => ({
            id: c.id.toString(),
            name: c.name,
            status: c.status,
          })),
          assignees: board.filterOptions.assignees.map((a) => ({
            id: a.id.toString(),
            name: a.name,
            role: a.role,
          })),
        },
        permissions: board.permissions,
      },
    });
  } catch (error) {
    next(error);
  }
};

const serializeCalendarEvent = (task) => ({
  id: task.id.toString(),
  title: task.title,
  start: task.due_date ? task.due_date.toISOString().slice(0, 10) : null,
  allDay: true,
  extendedProps: {
    taskId: task.id.toString(),
    priority: task.priority,
    status: task.status,
    due_date: task.due_date ? task.due_date.toISOString().slice(0, 10) : null,
    updated_at: task.updated_at ? task.updated_at.toISOString() : null,
    client_id: task.client_id.toString(),
    assigned_to: task.assigned_to ? task.assigned_to.toString() : null,
    assignee: task.users_tasks_assigned_to_agency_idTousers
      ? {
          id: task.users_tasks_assigned_to_agency_idTousers.id.toString(),
          name: task.users_tasks_assigned_to_agency_idTousers.name,
        }
      : null,
    client: task.clients
      ? {
          id: task.clients.id.toString(),
          name: task.clients.name,
          status: task.clients.status,
        }
      : null,
  },
});

const getCalendarEvents = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const result = await calendarService.getCalendarEvents(
      agencyId,
      req.user,
      req.validatedQuery || {}
    );

    res.status(200).json({
      success: true,
      data: {
        events: result.tasks.map(serializeCalendarEvent),
        meta: result.meta,
        overview: {
          ...result.overview,
          upcomingDeadlines: result.overview.upcomingDeadlines.map((item) => ({
            id: item.id.toString(),
            title: item.title,
            due_date: item.due_date,
            priority: item.priority,
            status: item.status,
            client: item.client
              ? {
                  id: item.client.id.toString(),
                  name: item.client.name,
                  status: item.client.status,
                }
              : null,
            assignee: item.assignee
              ? {
                  id: item.assignee.id.toString(),
                  name: item.assignee.name,
                }
              : null,
          })),
        },
        filterOptions: {
          clients: result.filterOptions.clients.map((c) => ({
            id: c.id.toString(),
            name: c.name,
            status: c.status,
          })),
          clientsTotal: result.filterOptions.clientsTotal,
          clientsTruncated: result.filterOptions.clientsTruncated,
          assignees: result.filterOptions.assignees.map((a) => ({
            id: a.id.toString(),
            name: a.name,
            role: a.role,
          })),
        },
        permissions: result.permissions,
      },
    });
  } catch (error) {
    next(error);
  }
};

const serializeUnscheduledTask = (task) => ({
  id: task.id.toString(),
  title: task.title,
  due_date: null,
  status: task.status,
  priority: task.priority,
  client_id: task.client_id.toString(),
  assigned_to: task.assigned_to ? task.assigned_to.toString() : null,
  updated_at: task.updated_at ? task.updated_at.toISOString() : null,
  client: task.clients
    ? {
        id: task.clients.id.toString(),
        name: task.clients.name,
        status: task.clients.status,
      }
    : null,
  assignee: task.users_tasks_assigned_to_agency_idTousers
    ? {
        id: task.users_tasks_assigned_to_agency_idTousers.id.toString(),
        name: task.users_tasks_assigned_to_agency_idTousers.name,
      }
    : null,
});

const getUnscheduledTasks = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const result = await calendarService.getUnscheduledTasks(
      agencyId,
      req.user,
      req.validatedQuery || {}
    );

    res.status(200).json({
      success: true,
      count: result.tasks.length,
      pagination: result.pagination,
      data: result.tasks.map(serializeUnscheduledTask),
    });
  } catch (error) {
    next(error);
  }
};

export {
  getTasksByClient,
  createTask,
  updateTask,
  updateTaskStatus,
  getTaskDependencies,
  addTaskDependency,
  removeTaskDependency,
  getOverdueTasks,
  getKanbanBoard,
  getCalendarEvents,
  getUnscheduledTasks,
};
