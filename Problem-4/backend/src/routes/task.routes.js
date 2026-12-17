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
} from '../controllers/task.controller.js';

import authenticate from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { requireVerifiedEmail } from '../middleware/verified.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';

import {
  createTaskSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
  addDependencySchema,
} from '../validations/task.validation.js';

router.use(authenticate, requireVerifiedEmail);

router.get(
  '/tasks/overdue',
  authorizeRoles(...PERMISSIONS.TASKS_READ),
  getOverdueTasks
);

router.get(
  '/clients/:clientId/tasks',
  authorizeRoles(...PERMISSIONS.TASKS_READ),
  getTasksByClient
);

router.post(
  '/clients/:clientId/tasks',
  authorizeRoles(...PERMISSIONS.TASKS_CREATE),
  validate(createTaskSchema),
  createTask
);

router.patch(
  '/tasks/:taskId',
  authorizeRoles(...PERMISSIONS.TASKS_UPDATE),
  validate(updateTaskSchema),
  updateTask
);

router.patch(
  '/tasks/:taskId/status',
  authorizeRoles(...PERMISSIONS.TASKS_UPDATE),
  validate(updateTaskStatusSchema),
  updateTaskStatus
);

router.get(
  '/tasks/:taskId/dependencies',
  authorizeRoles(...PERMISSIONS.TASKS_READ),
  getTaskDependencies
);

router.post(
  '/tasks/:taskId/dependencies',
  authorizeRoles(...PERMISSIONS.TASKS_DEPENDENCIES_MANAGE),
  validate(addDependencySchema),
  addTaskDependency
);

router.delete(
  '/tasks/:taskId/dependencies/:dependsOnTaskId',
  authorizeRoles(...PERMISSIONS.TASKS_DEPENDENCIES_MANAGE),
  removeTaskDependency
);

export default router;
