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

import {
  createTaskSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
  addDependencySchema,
} from '../validations/task.validation.js';

router.use(authenticate);

router.get('/tasks/overdue', getOverdueTasks);

router.get('/clients/:clientId/tasks', getTasksByClient);

router.post(
  '/clients/:clientId/tasks',
  validate(createTaskSchema),
  createTask
);

router.patch('/tasks/:taskId', validate(updateTaskSchema), updateTask);

router.patch(
  '/tasks/:taskId/status',
  validate(updateTaskStatusSchema),
  updateTaskStatus
);

router.get('/tasks/:taskId/dependencies', getTaskDependencies);
router.post(
  '/tasks/:taskId/dependencies',
  validate(addDependencySchema),
  addTaskDependency
);
router.delete(
  '/tasks/:taskId/dependencies/:dependsOnTaskId',
  removeTaskDependency
);

export default router;
