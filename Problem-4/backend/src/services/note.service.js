import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import { findActiveClientOrThrow } from './client.service.js';
import { recordActivity } from './activity.service.js';
import {
  ROLES,
  PERMISSION_KEYS,
  hasPermission,
} from '../config/permissions.js';

const buildNotePreview = (text) => {
  const trimmed = String(text || '').trim();
  return trimmed.length > 120 ? `${trimmed.slice(0, 117)}...` : trimmed;
};

const AUTHOR_SELECT = {
  id: true,
  name: true,
  role: true,
};

const assertActiveClientAccessLocked = async (
  tx,
  agencyId,
  clientId,
  actor = null
) => {
  const locked = await tx.$queryRaw`SELECT id, archived_at FROM clients WHERE id = ${clientId} AND agency_id = ${agencyId} FOR UPDATE`;
  const row = locked?.[0];
  if (!row) {
    throw createHttpError(404, 'Client not found');
  }
  if (row.archived_at) {
    throw createHttpError(400, 'Cannot modify notes of an archived client');
  }

  if (actor?.role === ROLES.EMPLOYEE) {
    const assignedTask = await tx.tasks.findFirst({
      where: {
        agency_id: agencyId,
        client_id: clientId,
        assigned_to: actor.userId,
      },
      select: { id: true },
    });
    if (!assignedTask) {
      throw createHttpError(
        403,
        'You can only access clients with tasks assigned to you'
      );
    }
  }
};

const listClientNotes = async (
  agencyId,
  clientId,
  { sort = 'newest', page = 1, limit = 10 } = {},
  actor = null
) => {
  await findActiveClientOrThrow(agencyId, clientId, actor);

  const where = {
    agency_id: agencyId,
    client_id: clientId,
  };

  const skip = (page - 1) * limit;
  const dir = sort === 'oldest' ? 'asc' : 'desc';

  const [notes, total] = await Promise.all([
    prisma.client_notes.findMany({
      where,
      select: {
        id: true,
        agency_id: true,
        client_id: true,
        author_id: true,
        content: true,
        created_at: true,
        updated_at: true,
        users: {
          select: AUTHOR_SELECT,
        },
      },
      orderBy: [{ created_at: dir }, { id: dir }],
      skip,
      take: limit,
    }),
    prisma.client_notes.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    notes,
    pagination: {
      total,
      page,
      limit,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
  };
};

const getClientNoteById = async (agencyId, clientId, noteId, actor = null) => {
  await findActiveClientOrThrow(agencyId, clientId, actor);

  const note = await prisma.client_notes.findFirst({
    where: {
      id: noteId,
      client_id: clientId,
      agency_id: agencyId,
    },
    select: {
      id: true,
      agency_id: true,
      client_id: true,
      author_id: true,
      content: true,
      created_at: true,
      updated_at: true,
      users: {
        select: AUTHOR_SELECT,
      },
    },
  });

  if (!note) {
    throw createHttpError(404, 'Note not found');
  }

  return note;
};

const createClientNote = async (agencyId, clientId, content, actor) => {
  return prisma.$transaction(async (tx) => {
    await assertActiveClientAccessLocked(tx, agencyId, clientId, actor);

    const created = await tx.client_notes.create({
      data: {
        agency_id: agencyId,
        client_id: clientId,
        author_id: actor.userId,
        content,
      },
      select: {
        id: true,
        agency_id: true,
        client_id: true,
        author_id: true,
        content: true,
        created_at: true,
        updated_at: true,
        users: {
          select: AUTHOR_SELECT,
        },
      },
    });

    await recordActivity(tx, {
      agencyId,
      clientId,
      actor,
      action: 'NOTE_CREATED',
      category: 'note',
      entityType: 'note',
      entityId: created.id,
      description: 'Added an internal client note',
      metadata: {
        notePreview: buildNotePreview(created.content),
      },
    });

    return created;
  });
};

const updateClientNote = async (
  agencyId,
  clientId,
  noteId,
  content,
  actor,
  expectedUpdatedAt = null
) => {
  let parsedExpectedAt = null;
  if (expectedUpdatedAt) {
    parsedExpectedAt = new Date(expectedUpdatedAt);
    if (Number.isNaN(parsedExpectedAt.getTime())) {
      throw createHttpError(400, 'Invalid X-Expected-Updated-At timestamp');
    }
  }

  return prisma.$transaction(async (tx) => {
    await assertActiveClientAccessLocked(tx, agencyId, clientId, actor);

    await tx.$queryRaw`SELECT id FROM client_notes WHERE id = ${noteId} AND client_id = ${clientId} AND agency_id = ${agencyId} FOR UPDATE`;

    const existing = await tx.client_notes.findFirst({
      where: {
        id: noteId,
        client_id: clientId,
        agency_id: agencyId,
      },
    });

    if (!existing) {
      throw createHttpError(404, 'Note not found');
    }

    const canEditAny = hasPermission(actor.role, PERMISSION_KEYS.NOTE_UPDATE_ANY);
    const canEditOwn =
      hasPermission(actor.role, PERMISSION_KEYS.NOTE_UPDATE_OWN) &&
      existing.author_id === actor.userId;

    if (!canEditAny && !canEditOwn) {
      throw createHttpError(403, 'You can only edit your own notes');
    }

    if (
      parsedExpectedAt &&
      existing.updated_at.toISOString() !== parsedExpectedAt.toISOString()
    ) {
      throw createHttpError(
        409,
        'Note was modified by another user. Refreshing notes.'
      );
    }

    const updated = await tx.client_notes.update({
      where: { id_agency_id: { id: noteId, agency_id: agencyId } },
      data: {
        content,
        updated_at: new Date(),
      },
      select: {
        id: true,
        agency_id: true,
        client_id: true,
        author_id: true,
        content: true,
        created_at: true,
        updated_at: true,
        users: {
          select: AUTHOR_SELECT,
        },
      },
    });

    if (existing.content !== content) {
      await recordActivity(tx, {
        agencyId,
        clientId,
        actor,
        action: 'NOTE_UPDATED',
        category: 'note',
        entityType: 'note',
        entityId: updated.id,
        description: 'Edited an internal client note',
        metadata: {
          notePreview: buildNotePreview(updated.content),
        },
      });
    }

    return updated;
  });
};

const deleteClientNote = async (agencyId, clientId, noteId, actor) => {
  return prisma.$transaction(async (tx) => {
    await assertActiveClientAccessLocked(tx, agencyId, clientId, actor);

    const existing = await tx.client_notes.findFirst({
      where: {
        id: noteId,
        client_id: clientId,
        agency_id: agencyId,
      },
      select: {
        id: true,
        author_id: true,
        content: true,
      },
    });

    if (!existing) {
      throw createHttpError(404, 'Note not found');
    }

    const canDeleteAny = hasPermission(
      actor.role,
      PERMISSION_KEYS.NOTE_DELETE_ANY
    );
    const canDeleteOwn =
      hasPermission(actor.role, PERMISSION_KEYS.NOTE_DELETE_OWN) &&
      existing.author_id === actor.userId;

    if (!canDeleteAny && !canDeleteOwn) {
      throw createHttpError(403, 'You can only delete your own notes');
    }

    await tx.client_notes.delete({
      where: { id_agency_id: { id: noteId, agency_id: agencyId } },
    });

    await recordActivity(tx, {
      agencyId,
      clientId,
      actor,
      action: 'NOTE_DELETED',
      category: 'note',
      entityType: 'note',
      entityId: existing.id,
      description: 'Deleted an internal client note',
      metadata: {
        notePreview: buildNotePreview(existing.content),
      },
    });

    return {
      id: existing.id,
      deleted: true,
    };
  });
};

export {
  listClientNotes,
  getClientNoteById,
  createClientNote,
  updateClientNote,
  deleteClientNote,
};
