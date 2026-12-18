import * as noteService from '../services/note.service.js';
import * as activityService from '../services/activity.service.js';
import * as overviewService from '../services/overview.service.js';
import { parseId } from '../utils/parseId.js';

const resolveUserRole = (user) =>
  user?.agency_memberships?.role || user?.role || null;

const serializeNote = (note) => ({
  id: note.id.toString(),
  agency_id: note.agency_id.toString(),
  client_id: note.client_id.toString(),
  author_id: note.author_id.toString(),
  content: note.content,
  created_at: note.created_at ? note.created_at.toISOString() : null,
  updated_at: note.updated_at ? note.updated_at.toISOString() : null,
  author: note.users
    ? {
        id: note.users.id.toString(),
        name: note.users.name,
        role: resolveUserRole(note.users),
      }
    : null,
});

const getClientNotes = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');
    const result = await noteService.listClientNotes(
      agencyId,
      clientId,
      req.validatedQuery || {},
      req.user
    );

    res.status(200).json({
      success: true,
      count: result.notes.length,
      pagination: result.pagination,
      data: result.notes.map(serializeNote),
    });
  } catch (error) {
    next(error);
  }
};

const getClientNoteById = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');
    const noteId = parseId(req.params.noteId, 'noteId');
    const note = await noteService.getClientNoteById(
      agencyId,
      clientId,
      noteId,
      req.user
    );

    res.status(200).json({
      success: true,
      data: serializeNote(note),
    });
  } catch (error) {
    next(error);
  }
};

const createClientNote = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');
    const note = await noteService.createClientNote(
      agencyId,
      clientId,
      req.body.content,
      req.user
    );

    res.status(201).json({
      success: true,
      message: 'Note created successfully',
      data: serializeNote(note),
    });
  } catch (error) {
    next(error);
  }
};

const updateClientNote = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');
    const noteId = parseId(req.params.noteId, 'noteId');
    const note = await noteService.updateClientNote(
      agencyId,
      clientId,
      noteId,
      req.body.content,
      req.user,
      req.headers['x-expected-updated-at'] || null
    );

    res.status(200).json({
      success: true,
      message: 'Note updated successfully',
      data: serializeNote(note),
    });
  } catch (error) {
    next(error);
  }
};

const deleteClientNote = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');
    const noteId = parseId(req.params.noteId, 'noteId');
    const result = await noteService.deleteClientNote(
      agencyId,
      clientId,
      noteId,
      req.user
    );

    res.status(200).json({
      success: true,
      message: 'Note deleted successfully',
      data: {
        id: result.id.toString(),
        deleted: result.deleted,
      },
    });
  } catch (error) {
    next(error);
  }
};

const serializeActivity = (item) => ({
  id: item.id.toString(),
  agency_id: item.agency_id.toString(),
  client_id: item.client_id ? item.client_id.toString() : null,
  actor_id: item.actor_id ? item.actor_id.toString() : null,
  actor_name: item.users?.name || item.actor_name || 'System',
  actor_role: resolveUserRole(item.users),
  action: item.action,
  category: item.category,
  entity_type: item.entity_type,
  entity_id: item.entity_id ? item.entity_id.toString() : null,
  description: item.description,
  metadata: item.metadata || null,
  created_at: item.created_at ? item.created_at.toISOString() : null,
});

const getClientActivity = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');
    const result = await activityService.listClientActivity(
      agencyId,
      clientId,
      req.validatedQuery || {},
      req.user
    );

    res.status(200).json({
      success: true,
      count: result.activities.length,
      pagination: result.pagination,
      data: result.activities.map(serializeActivity),
    });
  } catch (error) {
    next(error);
  }
};

const getClientOverview = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');
    const overview = await overviewService.getClientOverview(
      agencyId,
      clientId,
      req.user
    );

    res.status(200).json({
      success: true,
      data: {
        client: {
          id: overview.client.id.toString(),
          agency_id: overview.client.agency_id.toString(),
          owner_user_id: overview.client.owner_user_id || null,
          owner: overview.client.owner || null,
          assigned_teams: overview.client.assigned_teams || [],
          my_access: overview.client.my_access || null,
          name: overview.client.name,
          email: overview.client.email,
          phone: overview.client.phone,
          status: overview.client.status,
          created_at: overview.client.created_at
            ? overview.client.created_at.toISOString()
            : null,
          updated_at: overview.client.updated_at
            ? overview.client.updated_at.toISOString()
            : null,
        },
        statistics: overview.statistics,
        upcomingDeadlines: overview.upcomingDeadlines.map((task) => ({
          id: task.id.toString(),
          title: task.title,
          due_date: task.due_date ? task.due_date.toISOString().slice(0, 10) : null,
          priority: task.priority,
          status: task.status,
          assigned_to: task.assigned_to ? task.assigned_to.toString() : null,
          assignee: task.users_tasks_assigned_to_agency_idTousers
            ? {
                id: task.users_tasks_assigned_to_agency_idTousers.id.toString(),
                name: task.users_tasks_assigned_to_agency_idTousers.name,
              }
            : null,
        })),
        recentActivity: overview.recentActivity.map(serializeActivity),
        taskScope: overview.taskScope,
      },
    });
  } catch (error) {
    next(error);
  }
};

export {
  getClientNotes,
  getClientNoteById,
  createClientNote,
  updateClientNote,
  deleteClientNote,
  serializeActivity,
  getClientActivity,
  getClientOverview,
};
