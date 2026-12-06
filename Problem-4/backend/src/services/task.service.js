const prisma = require('../lib/prisma');
const { createHttpError } = require('../utils/parseId');
const { findActiveClientOrThrow } = require('./client.service');

const toUtcDateOrNull = (dateStr) => {
  if (!dateStr) return null;
  return new Date(`${dateStr}T00:00:00.000Z`);
};

const findTaskOrThrow = async (agencyId, taskId) => {
  const task = await prisma.tasks.findFirst({
    where: {
      id: taskId,
      agency_id: agencyId,
    },
  });

  if (!task) {
    throw createHttpError(404, 'Task not found');
  }

  return task;
};

const resolveCreatorId = async (agencyId, explicitUserId) => {
  if (explicitUserId) {
    return explicitUserId;
  }

  const defaultUser = await prisma.users.findFirst({
    where: { agency_id: agencyId },
    orderBy: { id: 'asc' },
    select: { id: true },
  });

  if (!defaultUser) {
    throw createHttpError(
      400,
      'No user found in this agency to attribute task creation'
    );
  }

  return defaultUser.id;
};

const getTasksByClient = async (agencyId, clientId) => {
  await findActiveClientOrThrow(agencyId, clientId);

  return prisma.tasks.findMany({
    where: {
      agency_id: agencyId,
      client_id: clientId,
    },
    orderBy: [{ due_date: 'asc' }, { created_at: 'desc' }, { id: 'desc' }],
  });
};

const createTask = async (agencyId, clientId, taskData, createdBy) => {
  await findActiveClientOrThrow(agencyId, clientId);
  const creatorId = await resolveCreatorId(agencyId, createdBy);

  return prisma.tasks.create({
    data: {
      agency_id: agencyId,
      client_id: clientId,
      created_by: creatorId,
      title: taskData.title,
      description: taskData.description || null,
      due_date: toUtcDateOrNull(taskData.due_date),
      status: taskData.status,
    },
  });
};

const updateTask = async (agencyId, taskId, taskData) => {
  await findTaskOrThrow(agencyId, taskId);

  const data = {
    updated_at: new Date(),
  };

  if (taskData.title !== undefined) data.title = taskData.title;
  if (taskData.description !== undefined) {
    data.description = taskData.description || null;
  }
  if (taskData.due_date !== undefined) {
    data.due_date = toUtcDateOrNull(taskData.due_date);
  }
  if (taskData.status !== undefined) data.status = taskData.status;

  return prisma.tasks.update({
    where: { id_agency_id: { id: taskId, agency_id: agencyId } },
    data,
  });
};

const updateTaskStatus = async (agencyId, taskId, status) => {
  await findTaskOrThrow(agencyId, taskId);

  return prisma.tasks.update({
    where: { id_agency_id: { id: taskId, agency_id: agencyId } },
    data: {
      status,
      updated_at: new Date(),
    },
  });
};

module.exports = {
  getTasksByClient,
  createTask,
  updateTask,
  updateTaskStatus,
  findTaskOrThrow,
};
