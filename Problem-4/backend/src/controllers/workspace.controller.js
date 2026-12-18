import * as noteService from '../services/note.service.js';
import { parseId } from '../utils/parseId.js';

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
        role: note.users.role,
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

export {
  getClientNotes,
  getClientNoteById,
  createClientNote,
  updateClientNote,
  deleteClientNote,
};
