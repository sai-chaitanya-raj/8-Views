const express = require('express');
const router = express.Router();

const {
  getTasksByClient,
  createTask,
  updateTask,
  updateTaskStatus,
} = require('../controllers/task.controller');

const validate = require('../middleware/validate.middleware');

const {
  createTaskSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
} = require('../validations/task.validation');

// GET all tasks for a client
router.get('/agencies/:agencyId/clients/:clientId/tasks', getTasksByClient);

// CREATE a task for a client
router.post(
  '/agencies/:agencyId/clients/:clientId/tasks',
  validate(createTaskSchema),
  createTask
);

// UPDATE task details
router.patch(
  '/agencies/:agencyId/tasks/:taskId',
  validate(updateTaskSchema),
  updateTask
);

// UPDATE task status
router.patch(
  '/agencies/:agencyId/tasks/:taskId/status',
  validate(updateTaskStatusSchema),
  updateTaskStatus
);

module.exports = router;
