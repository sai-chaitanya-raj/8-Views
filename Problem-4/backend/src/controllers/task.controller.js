const taskService = require('../services/task.service');
const { parseId } = require('../utils/parseId');

const serializeTask = (task) => ({
  ...task,
  id: task.id.toString(),
  agency_id: task.agency_id.toString(),
  client_id: task.client_id.toString(),
  created_by: task.created_by.toString(),
  assigned_to: task.assigned_to ? task.assigned_to.toString() : null,
  due_date: task.due_date ? task.due_date.toISOString().slice(0, 10) : null,
});

const getTasksByClient = async (req, res, next) => {
  try {
    const agencyId = parseId(req.params.agencyId, 'agencyId');
    const clientId = parseId(req.params.clientId, 'clientId');

    const tasks = await taskService.getTasksByClient(agencyId, clientId);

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
    const agencyId = parseId(req.params.agencyId, 'agencyId');
    const clientId = parseId(req.params.clientId, 'clientId');
    const createdBy = req.user ? BigInt(req.user.userId) : undefined;

    const task = await taskService.createTask(
      agencyId,
      clientId,
      req.body,
      createdBy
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
    const agencyId = parseId(req.params.agencyId, 'agencyId');
    const taskId = parseId(req.params.taskId, 'taskId');

    const task = await taskService.updateTask(agencyId, taskId, req.body);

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
    const agencyId = parseId(req.params.agencyId, 'agencyId');
    const taskId = parseId(req.params.taskId, 'taskId');

    const task = await taskService.updateTaskStatus(
      agencyId,
      taskId,
      req.body.status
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

module.exports = {
  getTasksByClient,
  createTask,
  updateTask,
  updateTaskStatus,
};
