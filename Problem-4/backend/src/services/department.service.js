import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import { ROLES } from '../config/permissions.js';

const mapUniqueDepartmentConflict = (error) => {
  if (error?.code === 'P2002') {
    throw createHttpError(
      409,
      'A department with this name already exists in the agency'
    );
  }
  throw error;
};

const listDepartments = async (
  agencyId,
  { search, status, page = 1, limit = 20 } = {},
  actor = null
) => {
  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const where = {
    agency_id: agencyId,
  };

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
    where.teams = {
      some: {
        agency_id: agencyId,
        OR: [
          {
            team_memberships: {
              some: {
                user_id: actor.userId,
                status: { not: 'REMOVED' },
              },
            },
          },
          {
            team_managers: {
              some: {
                user_id: actor.userId,
              },
            },
          },
        ],
      },
    };
  }

  const skip = (page - 1) * limit;

  const [departments, total] = await Promise.all([
    prisma.departments.findMany({
      where,
      include: {
        _count: {
          select: {
            teams: isEmployee
              ? {
                  where: {
                    OR: [
                      {
                        team_memberships: {
                          some: {
                            user_id: actor.userId,
                            status: { not: 'REMOVED' },
                          },
                        },
                      },
                      {
                        team_managers: {
                          some: {
                            user_id: actor.userId,
                          },
                        },
                      },
                    ],
                  },
                }
              : true,
          },
        },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip,
      take: limit,
    }),
    prisma.departments.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    departments,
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

const getDepartmentById = async (agencyId, departmentId, actor = null) => {
  const isEmployee = actor?.role === ROLES.EMPLOYEE;

  const department = await prisma.departments.findFirst({
    where: {
      id: departmentId,
      agency_id: agencyId,
    },
    include: {
      teams: {
        where: isEmployee
          ? {
              OR: [
                {
                  team_memberships: {
                    some: {
                      user_id: actor.userId,
                      status: { not: 'REMOVED' },
                    },
                  },
                },
                {
                  team_managers: {
                    some: {
                      user_id: actor.userId,
                    },
                  },
                },
              ],
            }
          : undefined,
        include: {
          _count: {
            select: {
              team_memberships: {
                where: { status: { not: 'REMOVED' } },
              },
              team_managers: true,
            },
          },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      },
      _count: {
        select: { teams: true },
      },
    },
  });

  if (!department) {
    throw createHttpError(404, 'Department not found');
  }

  if (isEmployee && department.teams.length === 0) {
    throw createHttpError(
      403,
      'You can only view departments containing teams assigned to you'
    );
  }

  return department;
};

const createDepartment = async (agencyId, data) => {
  try {
    return await prisma.$transaction(async (tx) => {
      const duplicate = await tx.departments.findFirst({
        where: {
          agency_id: agencyId,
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
          'A department with this name already exists in the agency'
        );
      }

      return tx.departments.create({
        data: {
          agency_id: agencyId,
          name: data.name,
          description: data.description ?? null,
          status: data.status || 'ACTIVE',
        },
        include: {
          _count: {
            select: { teams: true },
          },
        },
      });
    });
  } catch (error) {
    mapUniqueDepartmentConflict(error);
  }
};

const updateDepartment = async (agencyId, departmentId, data) => {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM departments WHERE id = ${departmentId} AND agency_id = ${agencyId} FOR UPDATE`;

      const existing = await tx.departments.findFirst({
        where: {
          id: departmentId,
          agency_id: agencyId,
        },
      });

      if (!existing) {
        throw createHttpError(404, 'Department not found');
      }

      if (data.name !== undefined) {
        const duplicate = await tx.departments.findFirst({
          where: {
            agency_id: agencyId,
            id: { not: departmentId },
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
            'A department with this name already exists in the agency'
          );
        }
      }

      return tx.departments.update({
        where: {
          id_agency_id: {
            id: departmentId,
            agency_id: agencyId,
          },
        },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.description !== undefined
            ? { description: data.description }
            : {}),
          updated_at: new Date(),
        },
        include: {
          _count: {
            select: { teams: true },
          },
        },
      });
    });
  } catch (error) {
    mapUniqueDepartmentConflict(error);
  }
};

const setDepartmentStatus = async (agencyId, departmentId, status) => {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM departments WHERE id = ${departmentId} AND agency_id = ${agencyId} FOR UPDATE`;

    const existing = await tx.departments.findFirst({
      where: {
        id: departmentId,
        agency_id: agencyId,
      },
    });

    if (!existing) {
      throw createHttpError(404, 'Department not found');
    }

    if (existing.status === status) {
      throw createHttpError(
        400,
        `Department is already ${status.toLowerCase()}`
      );
    }

    return tx.departments.update({
      where: {
        id_agency_id: {
          id: departmentId,
          agency_id: agencyId,
        },
      },
      data: {
        status,
        updated_at: new Date(),
      },
      include: {
        _count: {
          select: { teams: true },
        },
      },
    });
  });
};

export {
  listDepartments,
  getDepartmentById,
  createDepartment,
  updateDepartment,
  setDepartmentStatus,
};
