const express = require('express');
const router = express.Router();

const {
  getTasksByClient,
  createTask,
  updateTask,
  updateTaskStatus,
} = require('../controllers/task.controller');

const authenticate = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');

const {
  createTaskSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
} = require('../validations/task.validation');

router.use(authenticate);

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

module.exports = router;
