import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import {
  ROLES,
  MEMBERSHIP_STATUSES,
  CLIENT_ACCESS_LEVELS,
  CLIENT_MEMBERSHIP_STATUSES,
  CLIENT_TEAM_STATUSES,
  PERMISSION_KEYS,
  hasPermission,
} from '../config/permissions.js';
import { recordActivity } from './activity.service.js';
import { logSecurityEvent } from '../utils/securityLogger.js';
import {
  highestLevel,
  buildAccessibleClientsWhere,
  resolveClientAccess,
} from './clientPolicy.service.js';

const hydrateUserProfiles = async (agencyId, userIds, tx = prisma) => {
  const uniqueIds = [];
  const seen = new Set();
  for (const id of userIds) {
    if (!id) continue;
    const key = id.toString();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueIds.push(BigInt(id));
    }
  }
  if (uniqueIds.length === 0) return new Map();

  const [users, teamMemberships] = await Promise.all([
    tx.users.findMany({
      where: {
        agency_id: agencyId,
        id: { in: uniqueIds },
      },
      select: {
        id: true,
        name: true,
        email: true,
        agency_memberships: {
          select: {
            role: true,
            status: true,
            job_title: true,
          },
        },
      },
    }),
    tx.team_memberships.findMany({
      where: {
        agency_id: agencyId,
        user_id: { in: uniqueIds },
        status: MEMBERSHIP_STATUSES.ACTIVE,
        teams: { status: 'ACTIVE' },
      },
      select: {
        user_id: true,
        teams: {
          select: {
            id: true,
            name: true,
            departments: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const teamsByUser = new Map();
  for (const tm of teamMemberships) {
    const key = tm.user_id.toString();
    if (!teamsByUser.has(key)) {
      teamsByUser.set(key, []);
    }
    teamsByUser.get(key).push({
      id: tm.teams.id.toString(),
      name: tm.teams.name,
      department: tm.teams.departments
        ? {
            id: tm.teams.departments.id.toString(),
            name: tm.teams.departments.name,
          }
        : null,
    });
  }

  const profileMap = new Map();
  for (const u of users) {
    const key = u.id.toString();
    const teams = teamsByUser.get(key) || [];
    const primaryDepartment = teams.find((t) => t.department)?.department || null;
    profileMap.set(key, {
      id: key,
      name: u.name,
      email: u.email,
      role: u.agency_memberships?.role || null,
      membership_status: u.agency_memberships?.status || null,
      job_title: u.agency_memberships?.job_title || null,
      department: primaryDepartment,
      teams,
    });
  }
  return profileMap;
};

const enrichClientsWithAccessMetadata = async (
  agencyId,
  clients,
  actor = null,
  tx = prisma
) => {
  if (!clients || clients.length === 0) return [];

  const clientIds = clients.map((c) => c.id);
  const ownerIds = clients.map((c) => c.owner_user_id).filter(Boolean);

  const [ownerProfiles, directMemberships, teamAssignments] = await Promise.all([
    hydrateUserProfiles(agencyId, ownerIds, tx),
    actor?.userId
      ? tx.client_memberships.findMany({
          where: {
            agency_id: agencyId,
            client_id: { in: clientIds },
            user_id: actor.userId,
            status: CLIENT_MEMBERSHIP_STATUSES.ACTIVE,
          },
          select: {
            client_id: true,
            access_level: true,
          },
        })
      : Promise.resolve([]),
    tx.client_team_memberships.findMany({
      where: {
        agency_id: agencyId,
        client_id: { in: clientIds },
        status: CLIENT_TEAM_STATUSES.ACTIVE,
        teams: { status: 'ACTIVE' },
      },
      select: {
        client_id: true,
        teams: {
          select: {
            id: true,
            name: true,
            departments: {
              select: {
                id: true,
                name: true,
              },
            },
            ...(actor?.userId
              ? {
                  team_memberships: {
                    where: {
                      agency_id: agencyId,
                      user_id: actor.userId,
                      status: MEMBERSHIP_STATUSES.ACTIVE,
                    },
                    select: { id: true },
                  },
                }
              : {}),
          },
        },
      },
      orderBy: [{ created_at: 'asc' }],
    }),
  ]);

  const directMap = new Map(
    directMemberships.map((m) => [m.client_id.toString(), m.access_level])
  );
  const teamsMap = new Map();
  const userTeamAccessSet = new Set();

  for (const row of teamAssignments) {
    const cid = row.client_id.toString();
    if (!teamsMap.has(cid)) {
      teamsMap.set(cid, []);
    }
    teamsMap.get(cid).push({
      id: row.teams.id.toString(),
      name: row.teams.name,
      department: row.teams.departments
        ? {
            id: row.teams.departments.id.toString(),
            name: row.teams.departments.name,
          }
        : null,
    });
    if (row.teams.team_memberships && row.teams.team_memberships.length > 0) {
      userTeamAccessSet.add(cid);
    }
  }

  return clients.map((client) => {
    const cid = client.id.toString();
    const ownerIdStr = client.owner_user_id
      ? client.owner_user_id.toString()
      : null;
    const isOwner = Boolean(actor?.userId && client.owner_user_id === actor.userId);
    const directLevel = directMap.get(cid) || null;
    const hasTeamAccess = userTeamAccessSet.has(cid);
    const assignedTaskCount = client.assigned_task_count || 0;

    let effectiveAccessLevel = null;
    const sources = [];

    if (actor?.role === ROLES.ADMIN) {
      effectiveAccessLevel = CLIENT_ACCESS_LEVELS.MANAGE;
      sources.push('AGENCY_ADMIN');
    } else if (actor?.role === ROLES.VIEWER) {
      effectiveAccessLevel = CLIENT_ACCESS_LEVELS.VIEW;
      sources.push('AGENCY_VIEWER');
    } else {
      const levels = [];
      if (actor?.role === ROLES.MANAGER) {
        sources.push('AGENCY_MANAGER');
        levels.push(CLIENT_ACCESS_LEVELS.MANAGE);
      }
      if (isOwner) {
        sources.push('PRIMARY_OWNER');
        levels.push(CLIENT_ACCESS_LEVELS.MANAGE);
      }
      if (directLevel) {
        sources.push('DIRECT_ACCESS');
        levels.push(directLevel);
      }
      if (hasTeamAccess) {
        sources.push('TEAM_ACCESS');
        levels.push(CLIENT_ACCESS_LEVELS.VIEW);
      }
      if (assignedTaskCount > 0) {
        sources.push('TASK_ASSIGNMENT');
        levels.push(CLIENT_ACCESS_LEVELS.VIEW);
      }
      effectiveAccessLevel = highestLevel(levels);
    }

    return {
      ...client,
      owner_user_id: ownerIdStr,
      owner: ownerIdStr ? ownerProfiles.get(ownerIdStr) || null : null,
      assigned_teams: teamsMap.get(cid) || [],
      my_access: actor
        ? {
            effective_access_level: effectiveAccessLevel,
            is_owner: isOwner,
            sources,
          }
        : undefined,
    };
  });
};

const getClientOwner = async (agencyId, clientId, actor = null) => {
  const { client } = await resolveClientAccess(agencyId, clientId, actor, {
    requiredLevel: CLIENT_ACCESS_LEVELS.VIEW,
  });

  if (!client.owner_user_id) {
    return {
      client_id: client.id.toString(),
      owner_user_id: null,
      owner: null,
    };
  }

  const profiles = await hydrateUserProfiles(agencyId, [client.owner_user_id]);
  return {
    client_id: client.id.toString(),
    owner_user_id: client.owner_user_id.toString(),
    owner: profiles.get(client.owner_user_id.toString()) || null,
  };
};

const setClientOwner = async (
  agencyId,
  clientId,
  ownerUserIdInput,
  actor = null,
  context = {}
) => {
  if (actor && !hasPermission(actor.role, PERMISSION_KEYS.CLIENT_OWNERSHIP_MANAGE)) {
    throw createHttpError(403, 'You are not allowed to manage client ownership');
  }

  const targetOwnerId =
    ownerUserIdInput === null || ownerUserIdInput === undefined
      ? null
      : BigInt(ownerUserIdInput);

  const result = await prisma.$transaction(async (tx) => {
    const { client } = await resolveClientAccess(agencyId, clientId, actor, {
      tx,
      requiredLevel: CLIENT_ACCESS_LEVELS.MANAGE,
      archivedAsBadRequest: true,
      lockClient: true,
    });

    const previousOwnerId = client.owner_user_id;

    let nextOwnerMembership = null;
    if (targetOwnerId !== null) {
      nextOwnerMembership = await tx.agency_memberships.findUnique({
        where: {
          user_id_agency_id: {
            user_id: targetOwnerId,
            agency_id: agencyId,
          },
        },
        include: {
          users: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      });

      if (!nextOwnerMembership) {
        throw createHttpError(404, 'Owner user not found in this agency');
      }

      if (nextOwnerMembership.status !== MEMBERSHIP_STATUSES.ACTIVE) {
        throw createHttpError(
          400,
          'Cannot assign a suspended user as primary client owner'
        );
      }

      if (nextOwnerMembership.role === ROLES.VIEWER) {
        throw createHttpError(
          400,
          'Cannot assign a read-only VIEWER as primary client owner'
        );
      }
    }

    const updated = await tx.clients.update({
      where: {
        id_agency_id: {
          id: clientId,
          agency_id: agencyId,
        },
      },
      data: {
        owner_user_id: targetOwnerId,
        updated_at: new Date(),
      },
    });

    const profileMap = await hydrateUserProfiles(
      agencyId,
      [previousOwnerId, targetOwnerId].filter(Boolean),
      tx
    );

    const prevOwner = previousOwnerId
      ? profileMap.get(previousOwnerId.toString()) || null
      : null;
    const nextOwner = targetOwnerId
      ? profileMap.get(targetOwnerId.toString()) || null
      : null;

    if (previousOwnerId !== targetOwnerId) {
      let action = 'CLIENT_OWNER_ASSIGNED';
      let description = `Assigned ${nextOwner?.name || 'user'} as primary owner of "${client.name}"`;
      if (targetOwnerId === null) {
        action = 'CLIENT_OWNER_REMOVED';
        description = `Removed ${prevOwner?.name || 'primary owner'} as primary owner of "${client.name}"`;
      } else if (previousOwnerId !== null) {
        action = 'CLIENT_OWNER_CHANGED';
        description = `Changed primary owner of "${client.name}" from ${prevOwner?.name || 'previous owner'} to ${nextOwner?.name || 'user'}`;
      }

      await recordActivity(tx, {
        agencyId,
        clientId,
        actor,
        action,
        category: 'client',
        entityType: 'client',
        entityId: clientId,
        description,
        metadata: {
          previousOwnerId: previousOwnerId ? previousOwnerId.toString() : null,
          previousOwnerName: prevOwner?.name || null,
          newOwnerId: targetOwnerId ? targetOwnerId.toString() : null,
          newOwnerName: nextOwner?.name || null,
        },
      });
    }

    return {
      client: updated,
      owner_user_id: targetOwnerId ? targetOwnerId.toString() : null,
      owner: nextOwner,
      previous_owner_id: previousOwnerId ? previousOwnerId.toString() : null,
    };
  });

  await logSecurityEvent({
    eventType:
      result.owner_user_id === null
        ? 'CLIENT_OWNER_REMOVED'
        : 'CLIENT_OWNER_UPDATED',
    agencyId,
    userId: actor?.userId || null,
    ipAddress: context.ipAddress,
    metadata: {
      clientId: clientId.toString(),
      previousOwnerId: result.previous_owner_id,
      ownerUserId: result.owner_user_id,
    },
  });

  return result;
};

const listOwnedClients = async (
  agencyId,
  actor,
  { userId, unassigned = false, search, status, page = 1, limit = 20 } = {}
) => {
  const canInspectOthers =
    actor.role === ROLES.ADMIN || actor.role === ROLES.MANAGER;
  const targetUserId = userId ? BigInt(userId) : actor.userId;

  if (userId && targetUserId !== actor.userId && !canInspectOthers) {
    throw createHttpError(
      403,
      'You can only view clients owned by yourself'
    );
  }

  if (unassigned && actor.role === ROLES.EMPLOYEE) {
    throw createHttpError(
      403,
      'Employees cannot browse unassigned agency clients'
    );
  }

  const baseAccessible = buildAccessibleClientsWhere(agencyId, actor);
  const where = {
    ...baseAccessible,
    ...(unassigned
      ? { owner_user_id: null }
      : { owner_user_id: targetUserId }),
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    ...(status ? { status } : {}),
  };

  const skip = (page - 1) * limit;
  const [clients, total] = await Promise.all([
    prisma.clients.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.clients.count({ where }),
  ]);

  const enriched = await enrichClientsWithAccessMetadata(
    agencyId,
    clients,
    actor
  );

  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    clients: enriched,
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

const listAccessibleClientsForUser = async (
  agencyId,
  actor,
  { userId, search, status, page = 1, limit = 20 } = {}
) => {
  const canInspectOthers =
    actor.role === ROLES.ADMIN || actor.role === ROLES.MANAGER;
  const targetUserId = userId ? BigInt(userId) : actor.userId;

  if (userId && targetUserId !== actor.userId && !canInspectOthers) {
    throw createHttpError(
      403,
      'You can only view your own accessible clients'
    );
  }

  let targetActor = actor;
  if (targetUserId !== actor.userId) {
    const targetMembership = await prisma.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: targetUserId,
          agency_id: agencyId,
        },
      },
      select: {
        user_id: true,
        role: true,
        status: true,
      },
    });
    if (!targetMembership) {
      throw createHttpError(404, 'User not found in this agency');
    }
    if (targetMembership.status !== MEMBERSHIP_STATUSES.ACTIVE) {
      return {
        clients: [],
        pagination: {
          total: 0,
          page,
          limit,
          totalPages: 1,
          hasNext: false,
          hasPrev: false,
        },
      };
    }
    targetActor = {
      userId: targetMembership.user_id,
      role: targetMembership.role,
    };
  }

  const baseWhere = buildAccessibleClientsWhere(agencyId, targetActor);
  const where = {
    ...baseWhere,
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    ...(status ? { status } : {}),
  };

  const skip = (page - 1) * limit;
  const [clients, total] = await Promise.all([
    prisma.clients.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.clients.count({ where }),
  ]);

  const enriched = await enrichClientsWithAccessMetadata(
    agencyId,
    clients,
    targetActor
  );

  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    clients: enriched,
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

const getMyClientAccess = async (agencyId, clientId, actor) => {
  const resolved = await resolveClientAccess(agencyId, clientId, actor, {
    requiredLevel: CLIENT_ACCESS_LEVELS.VIEW,
  });

  return {
    client_id: clientId.toString(),
    user_id: actor.userId.toString(),
    role: actor.role,
    effective_access_level: resolved.effectiveAccessLevel,
    is_owner: resolved.isOwner,
    sources: resolved.sources,
    direct_access_level: resolved.directAccessLevel,
    can_edit_client:
      resolved.effectiveAccessLevel === CLIENT_ACCESS_LEVELS.EDIT ||
      resolved.effectiveAccessLevel === CLIENT_ACCESS_LEVELS.MANAGE,
    can_manage_client:
      resolved.effectiveAccessLevel === CLIENT_ACCESS_LEVELS.MANAGE,
  };
};

const listClientAccessUsers = async (
  agencyId,
  clientId,
  actor,
  { status = 'ACTIVE', page = 1, limit = 20 } = {}
) => {
  const resolved = await resolveClientAccess(agencyId, clientId, actor, {
    requiredLevel: CLIENT_ACCESS_LEVELS.VIEW,
  });

  const where = {
    agency_id: agencyId,
    client_id: clientId,
    ...(status !== 'ALL' ? { status } : {}),
  };

  const skip = (page - 1) * limit;
  const [rows, total] = await Promise.all([
    prisma.client_memberships.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.client_memberships.count({ where }),
  ]);

  const profileMap = await hydrateUserProfiles(
    agencyId,
    rows.map((r) => r.user_id)
  );

  const items = rows.map((row) => ({
    id: row.id.toString(),
    agency_id: row.agency_id.toString(),
    client_id: row.client_id.toString(),
    user_id: row.user_id.toString(),
    access_level: row.access_level,
    status: row.status,
    revoked_at: row.revoked_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    user: profileMap.get(row.user_id.toString()) || null,
  }));

  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    my_access: {
      effective_access_level: resolved.effectiveAccessLevel,
      is_owner: resolved.isOwner,
      sources: resolved.sources,
    },
    memberships: items,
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

const grantClientAccess = async (
  agencyId,
  clientId,
  { user_id: targetUserIdInput, access_level: accessLevel },
  actor,
  context = {}
) => {
  const targetUserId = BigInt(targetUserIdInput);

  const createdOrReactivated = await prisma.$transaction(async (tx) => {
    const { client } = await resolveClientAccess(agencyId, clientId, actor, {
      tx,
      requiredLevel: CLIENT_ACCESS_LEVELS.MANAGE,
      archivedAsBadRequest: true,
      lockClient: true,
    });

    const targetMembership = await tx.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: targetUserId,
          agency_id: agencyId,
        },
      },
      include: {
        users: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    if (!targetMembership) {
      throw createHttpError(404, 'User not found in this agency');
    }

    if (targetMembership.status !== MEMBERSHIP_STATUSES.ACTIVE) {
      throw createHttpError(
        400,
        'Cannot grant client access to a suspended user'
      );
    }

    if (
      targetMembership.role === ROLES.VIEWER &&
      accessLevel !== CLIENT_ACCESS_LEVELS.VIEW
    ) {
      throw createHttpError(
        400,
        'Read-only VIEWER users cannot receive EDIT or MANAGE client access'
      );
    }

    const existing = await tx.client_memberships.findUnique({
      where: {
        client_id_user_id: {
          client_id: clientId,
          user_id: targetUserId,
        },
      },
    });

    if (existing && existing.status === CLIENT_MEMBERSHIP_STATUSES.ACTIVE) {
      throw createHttpError(
        409,
        'User already has active client access; update their access level instead'
      );
    }

    const now = new Date();
    const record = existing
      ? await tx.client_memberships.update({
          where: { id: existing.id },
          data: {
            access_level: accessLevel,
            status: CLIENT_MEMBERSHIP_STATUSES.ACTIVE,
            revoked_at: null,
            updated_at: now,
          },
        })
      : await tx.client_memberships.create({
          data: {
            agency_id: agencyId,
            client_id: clientId,
            user_id: targetUserId,
            access_level: accessLevel,
            status: CLIENT_MEMBERSHIP_STATUSES.ACTIVE,
          },
        });

    await recordActivity(tx, {
      agencyId,
      clientId,
      actor,
      action: 'CLIENT_ACCESS_GRANTED',
      category: 'client',
      entityType: 'client_membership',
      entityId: record.id,
      description: `Granted ${accessLevel} access on "${client.name}" to ${targetMembership.users.name}`,
      metadata: {
        targetUserId: targetUserId.toString(),
        targetUserName: targetMembership.users.name,
        accessLevel,
      },
    });

    const profileMap = await hydrateUserProfiles(agencyId, [targetUserId], tx);
    return {
      id: record.id.toString(),
      agency_id: record.agency_id.toString(),
      client_id: record.client_id.toString(),
      user_id: record.user_id.toString(),
      access_level: record.access_level,
      status: record.status,
      revoked_at: record.revoked_at,
      created_at: record.created_at,
      updated_at: record.updated_at,
      user: profileMap.get(targetUserId.toString()) || null,
    };
  });

  await logSecurityEvent({
    eventType: 'CLIENT_ACCESS_GRANTED',
    agencyId,
    userId: actor?.userId || null,
    ipAddress: context.ipAddress,
    metadata: {
      clientId: clientId.toString(),
      targetUserId: targetUserId.toString(),
      accessLevel,
    },
  });

  return createdOrReactivated;
};

const updateClientAccessLevel = async (
  agencyId,
  clientId,
  targetUserId,
  accessLevel,
  actor,
  context = {}
) => {
  const updated = await prisma.$transaction(async (tx) => {
    const { client } = await resolveClientAccess(agencyId, clientId, actor, {
      tx,
      requiredLevel: CLIENT_ACCESS_LEVELS.MANAGE,
      archivedAsBadRequest: true,
      lockClient: true,
    });

    const existing = await tx.client_memberships.findFirst({
      where: {
        agency_id: agencyId,
        client_id: clientId,
        user_id: targetUserId,
      },
    });

    if (!existing) {
      throw createHttpError(404, 'Client membership not found');
    }

    if (existing.status !== CLIENT_MEMBERSHIP_STATUSES.ACTIVE) {
      throw createHttpError(
        400,
        'Cannot update access level for revoked membership'
      );
    }

    const targetMembership = await tx.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: targetUserId,
          agency_id: agencyId,
        },
      },
      include: {
        users: {
          select: { id: true, name: true },
        },
      },
    });

    if (!targetMembership) {
      throw createHttpError(404, 'User not found in this agency');
    }

    if (targetMembership.status !== MEMBERSHIP_STATUSES.ACTIVE) {
      throw createHttpError(
        400,
        'Cannot grant active client access to a suspended user'
      );
    }

    if (
      targetMembership.role === ROLES.VIEWER &&
      accessLevel !== CLIENT_ACCESS_LEVELS.VIEW
    ) {
      throw createHttpError(
        400,
        'Read-only VIEWER users cannot receive EDIT or MANAGE client access'
      );
    }

    const previousLevel = existing.access_level;
    const saved = await tx.client_memberships.update({
      where: { id: existing.id },
      data: {
        access_level: accessLevel,
        updated_at: new Date(),
      },
    });

    if (previousLevel !== accessLevel) {
      await recordActivity(tx, {
        agencyId,
        clientId,
        actor,
        action: 'CLIENT_ACCESS_UPDATED',
        category: 'client',
        entityType: 'client_membership',
        entityId: saved.id,
        description: `Changed ${targetMembership.users.name}'s access on "${client.name}" from ${previousLevel} to ${accessLevel}`,
        metadata: {
          targetUserId: targetUserId.toString(),
          targetUserName: targetMembership.users.name,
          previousAccessLevel: previousLevel,
          newAccessLevel: accessLevel,
        },
      });
    }

    const profileMap = await hydrateUserProfiles(agencyId, [targetUserId], tx);
    return {
      id: saved.id.toString(),
      agency_id: saved.agency_id.toString(),
      client_id: saved.client_id.toString(),
      user_id: saved.user_id.toString(),
      access_level: saved.access_level,
      status: saved.status,
      revoked_at: saved.revoked_at,
      created_at: saved.created_at,
      updated_at: saved.updated_at,
      user: profileMap.get(targetUserId.toString()) || null,
    };
  });

  await logSecurityEvent({
    eventType: 'CLIENT_ACCESS_UPDATED',
    agencyId,
    userId: actor?.userId || null,
    ipAddress: context.ipAddress,
    metadata: {
      clientId: clientId.toString(),
      targetUserId: targetUserId.toString(),
      accessLevel,
    },
  });

  return updated;
};

const revokeClientAccess = async (
  agencyId,
  clientId,
  targetUserId,
  actor,
  context = {}
) => {
  const revoked = await prisma.$transaction(async (tx) => {
    const { client } = await resolveClientAccess(agencyId, clientId, actor, {
      tx,
      requiredLevel: CLIENT_ACCESS_LEVELS.MANAGE,
      archivedAsBadRequest: true,
      lockClient: true,
    });

    const existing = await tx.client_memberships.findFirst({
      where: {
        agency_id: agencyId,
        client_id: clientId,
        user_id: targetUserId,
      },
      include: {
        users: {
          select: { id: true, name: true },
        },
      },
    });

    if (!existing) {
      throw createHttpError(404, 'Client membership not found');
    }

    if (existing.status === CLIENT_MEMBERSHIP_STATUSES.REVOKED) {
      throw createHttpError(400, 'Client access is already revoked');
    }

    const now = new Date();
    const saved = await tx.client_memberships.update({
      where: { id: existing.id },
      data: {
        status: CLIENT_MEMBERSHIP_STATUSES.REVOKED,
        revoked_at: now,
        updated_at: now,
      },
    });

    await recordActivity(tx, {
      agencyId,
      clientId,
      actor,
      action: 'CLIENT_ACCESS_REVOKED',
      category: 'client',
      entityType: 'client_membership',
      entityId: saved.id,
      description: `Revoked ${existing.users.name}'s direct access to "${client.name}"`,
      metadata: {
        targetUserId: targetUserId.toString(),
        targetUserName: existing.users.name,
        previousAccessLevel: existing.access_level,
      },
    });

    return {
      id: saved.id.toString(),
      client_id: saved.client_id.toString(),
      user_id: saved.user_id.toString(),
      access_level: saved.access_level,
      status: saved.status,
      revoked_at: saved.revoked_at,
    };
  });

  await logSecurityEvent({
    eventType: 'CLIENT_ACCESS_REVOKED',
    agencyId,
    userId: actor?.userId || null,
    ipAddress: context.ipAddress,
    metadata: {
      clientId: clientId.toString(),
      targetUserId: targetUserId.toString(),
    },
  });

  return revoked;
};

const listClientTeams = async (agencyId, clientId, actor) => {
  await resolveClientAccess(agencyId, clientId, actor, {
    requiredLevel: CLIENT_ACCESS_LEVELS.VIEW,
  });

  const canReadMembers = hasPermission(
    actor?.role,
    PERMISSION_KEYS.TEAM_MEMBER_READ
  );

  const assignments = await prisma.client_team_memberships.findMany({
    where: {
      agency_id: agencyId,
      client_id: clientId,
      status: CLIENT_TEAM_STATUSES.ACTIVE,
    },
    include: {
      teams: {
        select: {
          id: true,
          name: true,
          description: true,
          status: true,
          departments: {
            select: {
              id: true,
              name: true,
              status: true,
            },
          },
          team_managers: {
            select: {
              users: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  agency_memberships: {
                    select: {
                      role: true,
                      job_title: true,
                    },
                  },
                },
              },
            },
          },
          team_memberships: {
            where: {
              agency_id: agencyId,
              status: MEMBERSHIP_STATUSES.ACTIVE,
            },
            select: {
              users: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  agency_memberships: {
                    select: {
                      role: true,
                      job_title: true,
                      status: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
  });

  return assignments.map((row) => ({
    id: row.id.toString(),
    agency_id: row.agency_id.toString(),
    client_id: row.client_id.toString(),
    team_id: row.team_id.toString(),
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    team: {
      id: row.teams.id.toString(),
      name: row.teams.name,
      description: row.teams.description,
      status: row.teams.status,
      department: row.teams.departments
        ? {
            id: row.teams.departments.id.toString(),
            name: row.teams.departments.name,
            status: row.teams.departments.status,
          }
        : null,
      managers: row.teams.team_managers.map((m) => ({
        id: m.users.id.toString(),
        name: m.users.name,
        email: m.users.email,
        role: m.users.agency_memberships?.role || null,
        job_title: m.users.agency_memberships?.job_title || null,
      })),
      active_member_count: row.teams.team_memberships.length,
      members: canReadMembers
        ? row.teams.team_memberships.map((m) => ({
            id: m.users.id.toString(),
            name: m.users.name,
            email: m.users.email,
            role: m.users.agency_memberships?.role || null,
            job_title: m.users.agency_memberships?.job_title || null,
          }))
        : [],
    },
  }));
};

const assignTeamToClient = async (
  agencyId,
  clientId,
  teamId,
  actor,
  context = {}
) => {
  const assignment = await prisma.$transaction(async (tx) => {
    const { client } = await resolveClientAccess(agencyId, clientId, actor, {
      tx,
      requiredLevel: CLIENT_ACCESS_LEVELS.MANAGE,
      archivedAsBadRequest: true,
      lockClient: true,
    });

    const team = await tx.teams.findFirst({
      where: {
        id: teamId,
        agency_id: agencyId,
      },
      include: {
        departments: {
          select: { id: true, name: true },
        },
      },
    });

    if (!team) {
      throw createHttpError(404, 'Team not found in this agency');
    }

    if (team.status !== 'ACTIVE') {
      throw createHttpError(400, 'Cannot assign an inactive team to a client');
    }

    const existing = await tx.client_team_memberships.findUnique({
      where: {
        client_id_team_id: {
          client_id: clientId,
          team_id: teamId,
        },
      },
    });

    if (existing && existing.status === CLIENT_TEAM_STATUSES.ACTIVE) {
      throw createHttpError(409, 'Team is already assigned to this client');
    }

    const now = new Date();
    const record = existing
      ? await tx.client_team_memberships.update({
          where: { id: existing.id },
          data: {
            status: CLIENT_TEAM_STATUSES.ACTIVE,
            removed_at: null,
            updated_at: now,
          },
        })
      : await tx.client_team_memberships.create({
          data: {
            agency_id: agencyId,
            client_id: clientId,
            team_id: teamId,
            status: CLIENT_TEAM_STATUSES.ACTIVE,
          },
        });

    await recordActivity(tx, {
      agencyId,
      clientId,
      actor,
      action: 'CLIENT_TEAM_ASSIGNED',
      category: 'client',
      entityType: 'client_team',
      entityId: record.id,
      description: `Assigned team "${team.name}" to "${client.name}"`,
      metadata: {
        teamId: teamId.toString(),
        teamName: team.name,
        departmentName: team.departments?.name || null,
      },
    });

    return record;
  });

  await logSecurityEvent({
    eventType: 'CLIENT_TEAM_ASSIGNED',
    agencyId,
    userId: actor?.userId || null,
    ipAddress: context.ipAddress,
    metadata: {
      clientId: clientId.toString(),
      teamId: teamId.toString(),
    },
  });

  const teams = await listClientTeams(agencyId, clientId, actor);
  return teams.find((item) => item.id === assignment.id.toString()) || null;
};

const removeTeamFromClient = async (
  agencyId,
  clientId,
  teamId,
  actor,
  context = {}
) => {
  const removed = await prisma.$transaction(async (tx) => {
    const { client } = await resolveClientAccess(agencyId, clientId, actor, {
      tx,
      requiredLevel: CLIENT_ACCESS_LEVELS.MANAGE,
      archivedAsBadRequest: true,
      lockClient: true,
    });

    const existing = await tx.client_team_memberships.findFirst({
      where: {
        agency_id: agencyId,
        client_id: clientId,
        team_id: teamId,
      },
      include: {
        teams: {
          select: { id: true, name: true },
        },
      },
    });

    if (!existing) {
      throw createHttpError(404, 'Team assignment not found for this client');
    }

    if (existing.status === CLIENT_TEAM_STATUSES.REMOVED) {
      throw createHttpError(400, 'Team assignment is already removed');
    }

    const now = new Date();
    const saved = await tx.client_team_memberships.update({
      where: { id: existing.id },
      data: {
        status: CLIENT_TEAM_STATUSES.REMOVED,
        removed_at: now,
        updated_at: now,
      },
    });

    await recordActivity(tx, {
      agencyId,
      clientId,
      actor,
      action: 'CLIENT_TEAM_REMOVED',
      category: 'client',
      entityType: 'client_team',
      entityId: saved.id,
      description: `Removed team "${existing.teams.name}" from "${client.name}"`,
      metadata: {
        teamId: teamId.toString(),
        teamName: existing.teams.name,
      },
    });

    return {
      id: saved.id.toString(),
      client_id: saved.client_id.toString(),
      team_id: saved.team_id.toString(),
      status: saved.status,
      removed_at: saved.removed_at,
    };
  });

  await logSecurityEvent({
    eventType: 'CLIENT_TEAM_REMOVED',
    agencyId,
    userId: actor?.userId || null,
    ipAddress: context.ipAddress,
    metadata: {
      clientId: clientId.toString(),
      teamId: teamId.toString(),
    },
  });

  return removed;
};

const listTeamClients = async (
  agencyId,
  teamId,
  actor,
  { search, page = 1, limit = 20 } = {}
) => {
  const team = await prisma.teams.findFirst({
    where: {
      id: teamId,
      agency_id: agencyId,
    },
    select: {
      id: true,
      name: true,
      status: true,
    },
  });

  if (!team) {
    throw createHttpError(404, 'Team not found in this agency');
  }

  const accessibleWhere = buildAccessibleClientsWhere(agencyId, actor);
  const where = {
    ...accessibleWhere,
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    client_team_memberships: {
      some: {
        agency_id: agencyId,
        team_id: teamId,
        status: CLIENT_TEAM_STATUSES.ACTIVE,
      },
    },
  };

  const skip = (page - 1) * limit;
  const [clients, total] = await Promise.all([
    prisma.clients.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.clients.count({ where }),
  ]);

  const enriched = await enrichClientsWithAccessMetadata(
    agencyId,
    clients,
    actor
  );

  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    team: {
      id: team.id.toString(),
      name: team.name,
      status: team.status,
    },
    clients: enriched,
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

export {
  buildAccessibleClientsWhere,
  resolveClientAccess,
  hydrateUserProfiles,
  enrichClientsWithAccessMetadata,
  getClientOwner,
  setClientOwner,
  listOwnedClients,
  listAccessibleClientsForUser,
  getMyClientAccess,
  listClientAccessUsers,
  grantClientAccess,
  updateClientAccessLevel,
  revokeClientAccess,
  listClientTeams,
  assignTeamToClient,
  removeTeamFromClient,
  listTeamClients,
};
