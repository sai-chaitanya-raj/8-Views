const express = require('express');
const router = express.Router();

const {
  getTasksByClient,
  createTask,
  updateTask,
  updateTaskStatus,
  getTaskDependencies,
  addTaskDependency,
  removeTaskDependency,
  getOverdueTasks,
} = require('../controllers/task.controller');

const authenticate = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');

const {
  createTaskSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
  addDependencySchema,
} = require('../validations/task.validation');

router.use(authenticate);

// Overdue tasks dashboard for authenticated agency
router.get('/tasks/overdue', getOverdueTasks);

// GET all tasks for a client belonging to authenticated agency
router.get('/clients/:clientId/tasks', getTasksByClient);

// CREATE a task for a client belonging to authenticated agency
router.post(
  '/clients/:clientId/tasks',
  validate(createTaskSchema),
  createTask
);

// UPDATE task details
router.patch('/tasks/:taskId', validate(updateTaskSchema), updateTask);

// UPDATE task status
router.patch(
  '/tasks/:taskId/status',
  validate(updateTaskStatusSchema),
  updateTaskStatus
);

// Task dependencies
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

module.exports = router;
