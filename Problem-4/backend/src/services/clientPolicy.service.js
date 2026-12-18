import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import {
  ROLES,
  MEMBERSHIP_STATUSES,
  CLIENT_ACCESS_LEVELS,
  CLIENT_MEMBERSHIP_STATUSES,
  CLIENT_TEAM_STATUSES,
} from '../config/permissions.js';

const ACCESS_RANK = Object.freeze({
  NONE: 0,
  [CLIENT_ACCESS_LEVELS.VIEW]: 1,
  [CLIENT_ACCESS_LEVELS.EDIT]: 2,
  [CLIENT_ACCESS_LEVELS.MANAGE]: 3,
});

const highestLevel = (levels) => {
  let best = null;
  let bestRank = 0;
  for (const level of levels) {
    if (!level) continue;
    const rank = ACCESS_RANK[level] || 0;
    if (rank > bestRank) {
      bestRank = rank;
      best = level;
    }
  }
  return best;
};

const buildAccessibleClientsWhere = (agencyId, actor = null) => {
  const baseWhere = {
    agency_id: agencyId,
    archived_at: null,
  };

  if (actor?.role === ROLES.EMPLOYEE) {
    return {
      ...baseWhere,
      OR: [
        { owner_user_id: actor.userId },
        {
          client_memberships: {
            some: {
              agency_id: agencyId,
              user_id: actor.userId,
              status: CLIENT_MEMBERSHIP_STATUSES.ACTIVE,
            },
          },
        },
        {
          client_team_memberships: {
            some: {
              agency_id: agencyId,
              status: CLIENT_TEAM_STATUSES.ACTIVE,
              teams: {
                status: 'ACTIVE',
                team_memberships: {
                  some: {
                    agency_id: agencyId,
                    user_id: actor.userId,
                    status: MEMBERSHIP_STATUSES.ACTIVE,
                  },
                },
              },
            },
          },
        },
        {
          tasks: {
            some: {
              agency_id: agencyId,
              assigned_to: actor.userId,
            },
          },
        },
      ],
    };
  }

  return baseWhere;
};

const resolveClientAccess = async (
  agencyId,
  clientId,
  actor = null,
  {
    tx = prisma,
    requiredLevel = CLIENT_ACCESS_LEVELS.VIEW,
    includeArchived = false,
    archivedAsBadRequest = false,
    lockClient = false,
  } = {}
) => {
  if (lockClient) {
    await tx.$queryRaw`SELECT id FROM clients WHERE id = ${clientId} AND agency_id = ${agencyId} FOR UPDATE`;
  }

  const client = await tx.clients.findFirst({
    where: {
      id: clientId,
      agency_id: agencyId,
    },
  });

  if (!client) {
    throw createHttpError(404, 'Client not found');
  }

  if (client.archived_at && !includeArchived) {
    if (archivedAsBadRequest) {
      throw createHttpError(400, 'Cannot modify an archived client');
    }
    throw createHttpError(404, 'Client not found');
  }

  if (!actor?.role) {
    return {
      client,
      effectiveAccessLevel: CLIENT_ACCESS_LEVELS.MANAGE,
      sources: ['SYSTEM'],
      isOwner: false,
      directAccessLevel: null,
      assignedTeamIds: [],
    };
  }

  const role = actor.role;

  if (role === ROLES.ADMIN) {
    return {
      client,
      effectiveAccessLevel: CLIENT_ACCESS_LEVELS.MANAGE,
      sources: ['AGENCY_ADMIN'],
      isOwner: client.owner_user_id === actor.userId,
      directAccessLevel: CLIENT_ACCESS_LEVELS.MANAGE,
      assignedTeamIds: [],
    };
  }

  if (role === ROLES.VIEWER) {
    const level = CLIENT_ACCESS_LEVELS.VIEW;
    if ((ACCESS_RANK[level] || 0) < (ACCESS_RANK[requiredLevel] || 0)) {
      throw createHttpError(403, 'Viewers have read-only client access');
    }
    return {
      client,
      effectiveAccessLevel: level,
      sources: ['AGENCY_VIEWER'],
      isOwner: false,
      directAccessLevel: CLIENT_ACCESS_LEVELS.VIEW,
      assignedTeamIds: [],
    };
  }

  const [directMembership, matchingTeams, assignedTask] = await Promise.all([
    tx.client_memberships.findFirst({
      where: {
        agency_id: agencyId,
        client_id: clientId,
        user_id: actor.userId,
        status: CLIENT_MEMBERSHIP_STATUSES.ACTIVE,
      },
      select: {
        access_level: true,
      },
    }),
    tx.client_team_memberships.findMany({
      where: {
        agency_id: agencyId,
        client_id: clientId,
        status: CLIENT_TEAM_STATUSES.ACTIVE,
        teams: {
          status: 'ACTIVE',
          team_memberships: {
            some: {
              agency_id: agencyId,
              user_id: actor.userId,
              status: MEMBERSHIP_STATUSES.ACTIVE,
            },
          },
        },
      },
      select: {
        team_id: true,
      },
    }),
    tx.tasks.findFirst({
      where: {
        agency_id: agencyId,
        client_id: clientId,
        assigned_to: actor.userId,
      },
      select: { id: true },
    }),
  ]);

  const isOwner = client.owner_user_id === actor.userId;
  const sources = [];
  const candidateLevels = [];

  if (role === ROLES.MANAGER) {
    sources.push('AGENCY_MANAGER');
    candidateLevels.push(CLIENT_ACCESS_LEVELS.MANAGE);
  }
  if (isOwner) {
    sources.push('PRIMARY_OWNER');
    candidateLevels.push(CLIENT_ACCESS_LEVELS.MANAGE);
  }
  if (directMembership) {
    sources.push('DIRECT_ACCESS');
    candidateLevels.push(directMembership.access_level);
  }
  if (matchingTeams.length > 0) {
    sources.push('TEAM_ACCESS');
    candidateLevels.push(CLIENT_ACCESS_LEVELS.VIEW);
  }
  if (assignedTask) {
    sources.push('TASK_ASSIGNMENT');
    candidateLevels.push(CLIENT_ACCESS_LEVELS.VIEW);
  }

  const effectiveAccessLevel = highestLevel(candidateLevels);

  if (!effectiveAccessLevel) {
    throw createHttpError(403, 'You do not have access to this client');
  }

  if (
    (ACCESS_RANK[effectiveAccessLevel] || 0) < (ACCESS_RANK[requiredLevel] || 0)
  ) {
    throw createHttpError(
      403,
      `Insufficient client access level: ${requiredLevel} required`
    );
  }

  return {
    client,
    effectiveAccessLevel,
    sources,
    isOwner,
    directAccessLevel: directMembership?.access_level || null,
    assignedTeamIds: matchingTeams.map((t) => t.team_id),
  };
};

export {
  ACCESS_RANK,
  highestLevel,
  buildAccessibleClientsWhere,
  resolveClientAccess,
};
