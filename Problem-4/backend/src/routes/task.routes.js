import express from 'express';
const router = express.Router();

import {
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
} from '../controllers/task.controller.js';

import authenticate from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.middleware.js';
import {
  authorizePermissions,
  enforceAllowedBodyFields,
} from '../middleware/rbac.middleware.js';
import { requireVerifiedEmail } from '../middleware/verified.middleware.js';
import { PERMISSION_KEYS, ROLES } from '../config/permissions.js';

import {
  createTaskSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
  kanbanBoardQuerySchema,
  calendarEventsQuerySchema,
  calendarUnscheduledQuerySchema,
  addDependencySchema,
} from '../validations/task.validation.js';

router.use(authenticate, requireVerifiedEmail);

router.get(
  '/calendar/events',
  authorizePermissions(PERMISSION_KEYS.TASK_READ_ALL, PERMISSION_KEYS.TASK_READ_OWN),
  validate(calendarEventsQuerySchema, 'query'),
  getCalendarEvents
);

router.get(
  '/calendar/unscheduled',
  authorizePermissions(PERMISSION_KEYS.TASK_READ_ALL, PERMISSION_KEYS.TASK_READ_OWN),
  validate(calendarUnscheduledQuerySchema, 'query'),
  getUnscheduledTasks
);

router.get(
  '/kanban/board',
  authorizePermissions(PERMISSION_KEYS.TASK_READ_ALL, PERMISSION_KEYS.TASK_READ_OWN),
  validate(kanbanBoardQuerySchema, 'query'),
  getKanbanBoard
);

router.get(
  '/tasks/overdue',
  authorizePermissions(PERMISSION_KEYS.TASK_READ_ALL, PERMISSION_KEYS.TASK_READ_OWN),
  getOverdueTasks
);

router.get(
  '/clients/:clientId/tasks',
  authorizePermissions(PERMISSION_KEYS.TASK_READ_ALL, PERMISSION_KEYS.TASK_READ_OWN),
  getTasksByClient
);

router.post(
  '/clients/:clientId/tasks',
  authorizePermissions(PERMISSION_KEYS.TASK_CREATE),
  validate(createTaskSchema),
  createTask
);

router.patch(
  '/tasks/:taskId',
  authorizePermissions(
    PERMISSION_KEYS.TASK_UPDATE_ALL,
    PERMISSION_KEYS.TASK_UPDATE_OWN_STATUS
  ),
  enforceAllowedBodyFields((role) =>
    role === ROLES.EMPLOYEE ? ['status'] : null
  ),
  validate(updateTaskSchema),
  updateTask
);

router.patch(
  '/tasks/:taskId/status',
  authorizePermissions(
    PERMISSION_KEYS.TASK_UPDATE_ALL,
    PERMISSION_KEYS.TASK_UPDATE_OWN_STATUS
  ),
  enforceAllowedBodyFields(() => ['status']),
  validate(updateTaskStatusSchema),
  updateTaskStatus
);

router.get(
  '/tasks/:taskId/dependencies',
  authorizePermissions(PERMISSION_KEYS.TASK_READ_ALL, PERMISSION_KEYS.TASK_READ_OWN),
  getTaskDependencies
);

router.post(
  '/tasks/:taskId/dependencies',
  authorizePermissions(PERMISSION_KEYS.TASK_DEPENDENCY_MANAGE),
  validate(addDependencySchema),
  addTaskDependency
);

router.delete(
  '/tasks/:taskId/dependencies/:dependsOnTaskId',
  authorizePermissions(PERMISSION_KEYS.TASK_DEPENDENCY_MANAGE),
  removeTaskDependency
);

export default router;
