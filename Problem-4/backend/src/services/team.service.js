import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import { ROLES, MEMBERSHIP_STATUSES } from '../config/permissions.js';

const TEAM_SUMMARY_INCLUDE = {
  departments: {
    select: {
      id: true,
      name: true,
      status: true,
    },
  },
  team_managers: {
    include: {
      users: {
        select: {
          id: true,
          name: true,
          email: true,
          agency_memberships: {
            select: {
              role: true,
              status: true,
            },
          },
        },
      },
    },
    orderBy: [{ assigned_at: 'asc' }, { id: 'asc' }],
  },
  _count: {
    select: {
      team_memberships: {
        where: { status: { not: 'REMOVED' } },
      },
    },
  },
};

const mapUniqueTeamConflict = (error) => {
  if (error?.code === 'P2002') {
    throw createHttpError(
      409,
      'A team with this name already exists in this department'
    );
  }
  throw error;
};

const assertEmployeeCanViewTeam = async (agencyId, teamId, actor) => {
  if (actor?.role !== ROLES.EMPLOYEE) return;

  const [memberRow, managerRow] = await Promise.all([
    prisma.team_memberships.findFirst({
      where: {
        agency_id: agencyId,
        team_id: teamId,
        user_id: actor.userId,
        status: { not: 'REMOVED' },
      },
      select: { id: true },
    }),
    prisma.team_managers.findFirst({
      where: {
        agency_id: agencyId,
        team_id: teamId,
        user_id: actor.userId,
      },
      select: { id: true },
    }),
  ]);

  if (!memberRow && !managerRow) {
    throw createHttpError(403, 'You can only view teams you belong to');
  }
};

const listTeams = async (
  agencyId,
  { search, department_id: departmentId, status, page = 1, limit = 20 } = {},
  actor = null
) => {
  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const where = {
    agency_id: agencyId,
  };

  if (departmentId) {
    where.department_id = BigInt(departmentId);
  }

  if (status) {
    where.status = status;
  }

  if (search) {
    where.name = {
      contains: search,
      mode: 'insensitive',
    };
  }

  if (isEmployee) {
    where.OR = [
      {
        team_memberships: {
          some: {
            agency_id: agencyId,
            user_id: actor.userId,
            status: { not: 'REMOVED' },
          },
        },
      },
      {
        team_managers: {
          some: {
            agency_id: agencyId,
            user_id: actor.userId,
          },
        },
      },
    ];
  }

  const skip = (page - 1) * limit;

  const [teams, total] = await Promise.all([
    prisma.teams.findMany({
      where,
      include: TEAM_SUMMARY_INCLUDE,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip,
      take: limit,
    }),
    prisma.teams.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    teams,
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

const getTeamById = async (agencyId, teamId, actor = null) => {
  const team = await prisma.teams.findFirst({
    where: {
      id: teamId,
      agency_id: agencyId,
    },
    include: TEAM_SUMMARY_INCLUDE,
  });

  if (!team) {
    throw createHttpError(404, 'Team not found');
  }

  await assertEmployeeCanViewTeam(agencyId, teamId, actor);

  return team;
};

const createTeam = async (agencyId, data) => {
  const departmentId = BigInt(data.department_id);

  try {
    return await prisma.$transaction(async (tx) => {
      const department = await tx.departments.findFirst({
        where: {
          id: departmentId,
          agency_id: agencyId,
        },
      });

      if (!department) {
        throw createHttpError(404, 'Department not found');
      }

      if (department.status !== 'ACTIVE') {
        throw createHttpError(
          400,
          'Cannot create a team in an inactive department'
        );
      }

      const duplicate = await tx.teams.findFirst({
        where: {
          agency_id: agencyId,
          department_id: departmentId,
          name: {
            equals: data.name,
            mode: 'insensitive',
          },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw createHttpError(
          409,
          'A team with this name already exists in this department'
        );
      }

      return tx.teams.create({
        data: {
          agency_id: agencyId,
          department_id: departmentId,
          name: data.name,
          description: data.description ?? null,
          status: data.status || 'ACTIVE',
        },
        include: TEAM_SUMMARY_INCLUDE,
      });
    });
  } catch (error) {
    mapUniqueTeamConflict(error);
  }
};

const updateTeam = async (agencyId, teamId, data) => {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM teams WHERE id = ${teamId} AND agency_id = ${agencyId} FOR UPDATE`;

      const existing = await tx.teams.findFirst({
        where: {
          id: teamId,
          agency_id: agencyId,
        },
      });

      if (!existing) {
        throw createHttpError(404, 'Team not found');
      }

      const targetDepartmentId =
        data.department_id !== undefined
          ? BigInt(data.department_id)
          : existing.department_id;
      const targetName = data.name !== undefined ? data.name : existing.name;

      if (targetDepartmentId !== existing.department_id) {
        const targetDepartment = await tx.departments.findFirst({
          where: {
            id: targetDepartmentId,
            agency_id: agencyId,
          },
        });

        if (!targetDepartment) {
          throw createHttpError(404, 'Department not found');
        }

        if (targetDepartment.status !== 'ACTIVE') {
          throw createHttpError(
            400,
            'Cannot move team to an inactive department'
          );
        }
      }

      const duplicate = await tx.teams.findFirst({
        where: {
          agency_id: agencyId,
          department_id: targetDepartmentId,
          id: { not: teamId },
          name: {
            equals: targetName,
            mode: 'insensitive',
          },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw createHttpError(
          409,
          'A team with this name already exists in this department'
        );
      }

      return tx.teams.update({
        where: {
          id_agency_id: {
            id: teamId,
            agency_id: agencyId,
          },
        },
        data: {
          ...(data.department_id !== undefined
            ? { department_id: targetDepartmentId }
            : {}),
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.description !== undefined
            ? { description: data.description }
            : {}),
          updated_at: new Date(),
        },
        include: TEAM_SUMMARY_INCLUDE,
      });
    });
  } catch (error) {
    mapUniqueTeamConflict(error);
  }
};

const setTeamStatus = async (agencyId, teamId, status) => {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM teams WHERE id = ${teamId} AND agency_id = ${agencyId} FOR UPDATE`;

    const existing = await tx.teams.findFirst({
      where: {
        id: teamId,
        agency_id: agencyId,
      },
      include: {
        departments: {
          select: { status: true },
        },
      },
    });

    if (!existing) {
      throw createHttpError(404, 'Team not found');
    }

    if (existing.status === status) {
      throw createHttpError(400, `Team is already ${status.toLowerCase()}`);
    }

    if (status === 'ACTIVE' && existing.departments?.status !== 'ACTIVE') {
      throw createHttpError(
        400,
        'Cannot activate a team belonging to an inactive department'
      );
    }

    return tx.teams.update({
      where: {
        id_agency_id: {
          id: teamId,
          agency_id: agencyId,
        },
      },
      data: {
        status,
        updated_at: new Date(),
      },
      include: TEAM_SUMMARY_INCLUDE,
    });
  });
};

const listTeamMembers = async (
  agencyId,
  teamId,
  { status, page = 1, limit = 20 } = {},
  actor = null
) => {
  const team = await prisma.teams.findFirst({
    where: { id: teamId, agency_id: agencyId },
    select: { id: true },
  });

  if (!team) {
    throw createHttpError(404, 'Team not found');
  }

  await assertEmployeeCanViewTeam(agencyId, teamId, actor);

  const where = {
    agency_id: agencyId,
    team_id: teamId,
    ...(status && status !== 'all'
      ? { status }
      : status === 'all'
      ? {}
      : { status: { in: ['ACTIVE', 'INACTIVE'] } }),
  };

  const skip = (page - 1) * limit;

  const [members, total] = await Promise.all([
    prisma.team_memberships.findMany({
      where,
      include: {
        users: {
          select: {
            id: true,
            name: true,
            email: true,
            email_verified: true,
            agency_memberships: {
              select: {
                role: true,
                status: true,
              },
            },
          },
        },
      },
      orderBy: [{ joined_at: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.team_memberships.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    members,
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

const addTeamMember = async (
  agencyId,
  teamId,
  { user_id: rawUserId, status = 'ACTIVE' }
) => {
  const targetUserId = BigInt(rawUserId);

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM teams WHERE id = ${teamId} AND agency_id = ${agencyId} FOR UPDATE`;

    const team = await tx.teams.findFirst({
      where: {
        id: teamId,
        agency_id: agencyId,
      },
      select: { id: true, status: true },
    });

    if (!team) {
      throw createHttpError(404, 'Team not found');
    }

    if (team.status !== 'ACTIVE') {
      throw createHttpError(400, 'Cannot add members to an inactive team');
    }

    const agencyMembership = await tx.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: targetUserId,
          agency_id: agencyId,
        },
      },
    });

    if (!agencyMembership) {
      throw createHttpError(404, 'User not found in this agency');
    }

    if (agencyMembership.status !== MEMBERSHIP_STATUSES.ACTIVE) {
      throw createHttpError(
        400,
        'Cannot add a suspended agency member to a team'
      );
    }

    const existing = await tx.team_memberships.findUnique({
      where: {
        team_id_user_id: {
          team_id: teamId,
          user_id: targetUserId,
        },
      },
    });

    const memberInclude = {
      users: {
        select: {
          id: true,
          name: true,
          email: true,
          email_verified: true,
          agency_memberships: {
            select: {
              role: true,
              status: true,
            },
          },
        },
      },
    };

    const now = new Date();

    if (existing) {
      if (existing.status !== 'REMOVED') {
        throw createHttpError(409, 'User is already a member of this team');
      }

      return tx.team_memberships.update({
        where: { id: existing.id },
        data: {
          status,
          joined_at: now,
          removed_at: null,
          updated_at: now,
        },
        include: memberInclude,
      });
    }

    return tx.team_memberships.create({
      data: {
        agency_id: agencyId,
        team_id: teamId,
        user_id: targetUserId,
        status,
        joined_at: now,
      },
      include: memberInclude,
    });
  });
};

const updateTeamMemberStatus = async (agencyId, teamId, targetUserId, status) => {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM teams WHERE id = ${teamId} AND agency_id = ${agencyId} FOR UPDATE`;

    const existing = await tx.team_memberships.findFirst({
      where: {
        agency_id: agencyId,
        team_id: teamId,
        user_id: targetUserId,
      },
    });

    if (!existing || existing.status === 'REMOVED') {
      throw createHttpError(404, 'Team membership not found');
    }

    if (existing.status === status) {
      throw createHttpError(
        400,
        `Team membership is already ${status.toLowerCase()}`
      );
    }

    return tx.team_memberships.update({
      where: { id: existing.id },
      data: {
        status,
        updated_at: new Date(),
      },
      include: {
        users: {
          select: {
            id: true,
            name: true,
            email: true,
            email_verified: true,
            agency_memberships: {
              select: {
                role: true,
                status: true,
              },
            },
          },
        },
      },
    });
  });
};

const removeTeamMember = async (agencyId, teamId, targetUserId) => {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM teams WHERE id = ${teamId} AND agency_id = ${agencyId} FOR UPDATE`;

    const team = await tx.teams.findFirst({
      where: { id: teamId, agency_id: agencyId },
      select: { id: true },
    });

    if (!team) {
      throw createHttpError(404, 'Team not found');
    }

    const existing = await tx.team_memberships.findFirst({
      where: {
        agency_id: agencyId,
        team_id: teamId,
        user_id: targetUserId,
      },
    });

    if (!existing || existing.status === 'REMOVED') {
      throw createHttpError(404, 'Team membership not found');
    }

    const now = new Date();
    return tx.team_memberships.update({
      where: { id: existing.id },
      data: {
        status: 'REMOVED',
        removed_at: now,
        updated_at: now,
      },
    });
  });
};

const listUserTeams = async (agencyId, targetUserId, actor = null) => {
  if (actor?.role === ROLES.EMPLOYEE && targetUserId !== actor.userId) {
    throw createHttpError(
      403,
      'You can only view your own team memberships'
    );
  }

  const agencyMembership = await prisma.agency_memberships.findUnique({
    where: {
      user_id_agency_id: {
        user_id: targetUserId,
        agency_id: agencyId,
      },
    },
    select: { id: true },
  });

  if (!agencyMembership) {
    throw createHttpError(404, 'User not found in this agency');
  }

  return prisma.team_memberships.findMany({
    where: {
      agency_id: agencyId,
      user_id: targetUserId,
      status: { not: 'REMOVED' },
    },
    include: {
      teams: {
        include: {
          departments: {
            select: {
              id: true,
              name: true,
              status: true,
            },
          },
        },
      },
    },
    orderBy: [{ joined_at: 'desc' }, { id: 'desc' }],
  });
};

const assignTeamManager = async (agencyId, teamId, rawUserId) => {
  const targetUserId = BigInt(rawUserId);

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM teams WHERE id = ${teamId} AND agency_id = ${agencyId} FOR UPDATE`;

    const team = await tx.teams.findFirst({
      where: { id: teamId, agency_id: agencyId },
      select: { id: true, status: true },
    });

    if (!team) {
      throw createHttpError(404, 'Team not found');
    }

    if (team.status !== 'ACTIVE') {
      throw createHttpError(400, 'Cannot assign managers to an inactive team');
    }

    const agencyMembership = await tx.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: targetUserId,
          agency_id: agencyId,
        },
      },
    });

    if (!agencyMembership) {
      throw createHttpError(404, 'User not found in this agency');
    }

    if (agencyMembership.status !== MEMBERSHIP_STATUSES.ACTIVE) {
      throw createHttpError(
        400,
        'Cannot assign a suspended agency member as team manager'
      );
    }

    if (
      agencyMembership.role !== ROLES.ADMIN &&
      agencyMembership.role !== ROLES.MANAGER
    ) {
      throw createHttpError(
        400,
        'Only ADMIN or MANAGER members can be assigned as team managers'
      );
    }

    const existing = await tx.team_managers.findUnique({
      where: {
        team_id_user_id: {
          team_id: teamId,
          user_id: targetUserId,
        },
      },
    });

    if (existing) {
      throw createHttpError(409, 'User is already a manager of this team');
    }

    return tx.team_managers.create({
      data: {
        agency_id: agencyId,
        team_id: teamId,
        user_id: targetUserId,
      },
      include: {
        users: {
          select: {
            id: true,
            name: true,
            email: true,
            agency_memberships: {
              select: {
                role: true,
                status: true,
              },
            },
          },
        },
      },
    });
  });
};

const removeTeamManager = async (agencyId, teamId, targetUserId) => {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM teams WHERE id = ${teamId} AND agency_id = ${agencyId} FOR UPDATE`;

    const team = await tx.teams.findFirst({
      where: { id: teamId, agency_id: agencyId },
      select: { id: true },
    });

    if (!team) {
      throw createHttpError(404, 'Team not found');
    }

    const deleted = await tx.team_managers.deleteMany({
      where: {
        agency_id: agencyId,
        team_id: teamId,
        user_id: targetUserId,
      },
    });

    if (deleted.count === 0) {
      throw createHttpError(404, 'Team manager assignment not found');
    }

    return {
      team_id: teamId.toString(),
      user_id: targetUserId.toString(),
      removed: true,
    };
  });
};

export {
  listTeams,
  getTeamById,
  createTeam,
  updateTeam,
  setTeamStatus,
  listTeamMembers,
  addTeamMember,
  updateTeamMemberStatus,
  removeTeamMember,
  listUserTeams,
  assignTeamManager,
  removeTeamManager,
};
