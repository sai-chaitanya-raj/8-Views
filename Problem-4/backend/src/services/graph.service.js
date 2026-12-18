import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import {
  ROLES,
  MEMBERSHIP_STATUSES,
  CLIENT_ACCESS_LEVELS,
  CLIENT_TEAM_STATUSES,
} from '../config/permissions.js';
import {
  buildAccessibleClientsWhere,
  resolveClientAccess,
} from './clientPolicy.service.js';
import {
  buildAccessibleTasksWhere,
  canActorViewTask,
} from './taskAssignment.service.js';
import {
  getGraphLimits,
  parseGraphNodeId,
  formatGraphNodeId,
} from '../validations/graph.validation.js';

const MAX_HIERARCHY_DEPTH = 100;

const createGraphBuilder = (maxNodes, maxEdges) => {
  const nodeMap = new Map();
  const edgeMap = new Map();
  let truncated = false;

  const addNode = ({ id, entityType, label, meta = {} }) => {
    if (nodeMap.has(id)) return true;
    if (nodeMap.size >= maxNodes) {
      truncated = true;
      return false;
    }
    nodeMap.set(id, { id, entityType, label, meta });
    return true;
  };

  const addEdge = ({ source, target, relationshipType, label = '', meta = {} }) => {
    const id = `${relationshipType}:${source}->${target}`;
    if (edgeMap.has(id)) return true;
    if (!nodeMap.has(source) || !nodeMap.has(target)) {
      return false;
    }
    if (edgeMap.size >= maxEdges) {
      truncated = true;
      return false;
    }
    edgeMap.set(id, { id, source, target, relationshipType, label, meta });
    return true;
  };

  const finalize = () => {
    const nodes = Array.from(nodeMap.values());
    const validIds = new Set(nodes.map((n) => n.id));
    const edges = Array.from(edgeMap.values()).filter(
      (e) => validIds.has(e.source) && validIds.has(e.target)
    );
    return {
      nodes,
      edges,
      truncated,
    };
  };

  return {
    addNode,
    addEdge,
    finalize,
    hasNode: (id) => nodeMap.has(id),
    nodeCount: () => nodeMap.size,
  };
};

const canSeeSecurityRoles = (actor, targetUserId = null) =>
  actor?.role === ROLES.ADMIN ||
  actor?.role === ROLES.MANAGER ||
  (targetUserId !== null && actor?.userId === targetUserId);

const getEmployeeTeamScopes = async (agencyId, userId, { includeInactive = false } = {}) => {
  const teamStatusFilter = includeInactive ? {} : { status: 'ACTIVE' };
  const [memberRows, managerRows] = await Promise.all([
    prisma.team_memberships.findMany({
      where: {
        agency_id: agencyId,
        user_id: userId,
        status: MEMBERSHIP_STATUSES.ACTIVE,
        teams: teamStatusFilter,
      },
      select: {
        team_id: true,
        teams: { select: { department_id: true } },
      },
    }),
    prisma.team_managers.findMany({
      where: {
        agency_id: agencyId,
        user_id: userId,
        teams: teamStatusFilter,
      },
      select: {
        team_id: true,
        teams: { select: { department_id: true } },
      },
    }),
  ]);

  const teamIds = new Set();
  const deptIds = new Set();

  for (const r of [...memberRows, ...managerRows]) {
    teamIds.add(r.team_id);
    if (r.teams?.department_id) {
      deptIds.add(r.teams.department_id);
    }
  }

  return {
    teamIds: Array.from(teamIds),
    deptIds: Array.from(deptIds),
  };
};

const getEmployeeOrgVisibleUserIds = async (agencyId, actorUserId) => {
  const [selfMembership, empTeamScopes] = await Promise.all([
    prisma.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: actorUserId,
          agency_id: agencyId,
        },
      },
      select: { id: true, reports_to_membership_id: true },
    }),
    getEmployeeTeamScopes(agencyId, actorUserId),
  ]);

  const permittedUserIds = new Set([actorUserId]);

  const [ancestorUsers, peerRows, teammateRows, teamManagerRows] =
    await Promise.all([
      selfMembership
        ? prisma.$queryRaw`
            WITH RECURSIVE ancestors AS (
              SELECT id, user_id, reports_to_membership_id, ARRAY[id] AS path, 0 AS depth
              FROM agency_memberships
              WHERE id = ${selfMembership.id} AND agency_id = ${agencyId}
              UNION ALL
              SELECT m.id, m.user_id, m.reports_to_membership_id, a.path || m.id, a.depth + 1
              FROM agency_memberships m
              INNER JOIN ancestors a
                ON m.id = a.reports_to_membership_id
               AND m.agency_id = ${agencyId}
              WHERE NOT (m.id = ANY(a.path))
                AND a.depth < ${MAX_HIERARCHY_DEPTH}
            )
            SELECT user_id FROM ancestors
          `
        : Promise.resolve([]),
      selfMembership
        ? prisma.agency_memberships.findMany({
            where: {
              agency_id: agencyId,
              status: MEMBERSHIP_STATUSES.ACTIVE,
              OR: [
                { reports_to_membership_id: selfMembership.id },
                ...(selfMembership.reports_to_membership_id
                  ? [
                      {
                        reports_to_membership_id:
                          selfMembership.reports_to_membership_id,
                      },
                    ]
                  : []),
              ],
            },
            select: { user_id: true },
          })
        : Promise.resolve([]),
      empTeamScopes.teamIds.length > 0
        ? prisma.team_memberships.findMany({
            where: {
              agency_id: agencyId,
              team_id: { in: empTeamScopes.teamIds },
              status: MEMBERSHIP_STATUSES.ACTIVE,
              users: {
                agency_memberships: { status: MEMBERSHIP_STATUSES.ACTIVE },
              },
            },
            select: { user_id: true },
          })
        : Promise.resolve([]),
      empTeamScopes.teamIds.length > 0
        ? prisma.team_managers.findMany({
            where: {
              agency_id: agencyId,
              team_id: { in: empTeamScopes.teamIds },
              users: {
                agency_memberships: { status: MEMBERSHIP_STATUSES.ACTIVE },
              },
            },
            select: { user_id: true },
          })
        : Promise.resolve([]),
    ]);

  for (const r of [
    ...ancestorUsers,
    ...peerRows,
    ...teammateRows,
    ...teamManagerRows,
  ]) {
    if (r?.user_id !== undefined && r?.user_id !== null) {
      permittedUserIds.add(BigInt(r.user_id));
    }
  }

  return {
    permittedUserIds,
    teamScopes: empTeamScopes,
  };
};

const getGraphOverview = async (agencyId, actor, query = {}) => {
  const limits = getGraphLimits();
  const maxNodes = Math.min(
    query.max_nodes || limits.defaultMaxNodes,
    limits.hardMaxNodes
  );
  const maxEdges = Math.min(
    query.max_edges || limits.defaultMaxEdges,
    limits.hardMaxEdges
  );
  const page = query.page || 1;
  const limit = Math.min(query.limit || 20, limits.hardMaxPageSize);
  const skip = (page - 1) * limit;
  const search = query.search?.trim() || '';
  const allowedTypes = query.entity_types
    ? new Set(query.entity_types)
    : null;
  const includeType = (t) => !allowedTypes || allowedTypes.has(t);

  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const empScope = isEmployee
    ? await getEmployeeTeamScopes(agencyId, actor.userId)
    : null;

  if (query.department_id) {
    const deptId = BigInt(query.department_id);
    const deptExists = await prisma.departments.findFirst({
      where: { id: deptId, agency_id: agencyId },
      select: { id: true },
    });
    if (!deptExists) {
      throw createHttpError(404, 'Department not found in this agency');
    }
    if (isEmployee && !empScope.deptIds.some((id) => id === deptId)) {
      throw createHttpError(
        403,
        'You do not have graph access to this department'
      );
    }
  }

  const departmentWhere = {
    agency_id: agencyId,
    status: 'ACTIVE',
    ...(query.department_id ? { id: BigInt(query.department_id) } : {}),
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    ...(isEmployee ? { id: { in: empScope.deptIds } } : {}),
  };

  if (isEmployee && query.department_id) {
    departmentWhere.id = BigInt(query.department_id);
  }

  const teamWhere = {
    agency_id: agencyId,
    status: 'ACTIVE',
    departments: { status: 'ACTIVE' },
    ...(query.department_id ? { department_id: BigInt(query.department_id) } : {}),
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    ...(isEmployee ? { id: { in: empScope.teamIds } } : {}),
  };

  const clientBaseWhere = buildAccessibleClientsWhere(agencyId, actor);
  const clientWhere = {
    ...clientBaseWhere,
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    ...(query.department_id
      ? {
          client_team_memberships: {
            some: {
              agency_id: agencyId,
              status: CLIENT_TEAM_STATUSES.ACTIVE,
              teams: {
                status: 'ACTIVE',
                department_id: BigInt(query.department_id),
              },
            },
          },
        }
      : {}),
  };

  const [agency, departments, teams, clients, totalClients] = await Promise.all([
    prisma.agencies.findUnique({
      where: { id: agencyId },
      select: { id: true, name: true },
    }),
    includeType('department')
      ? prisma.departments.findMany({
          where: departmentWhere,
          select: {
            id: true,
            name: true,
            status: true,
            _count: { select: { teams: { where: { status: 'ACTIVE' } } } },
          },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          take: limit,
        })
      : Promise.resolve([]),
    includeType('team')
      ? prisma.teams.findMany({
          where: teamWhere,
          select: {
            id: true,
            name: true,
            status: true,
            department_id: true,
            _count: {
              select: {
                team_memberships: {
                  where: { status: MEMBERSHIP_STATUSES.ACTIVE },
                },
              },
            },
          },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          take: limit,
        })
      : Promise.resolve([]),
    includeType('client')
      ? prisma.clients.findMany({
          where: clientWhere,
          select: {
            id: true,
            name: true,
            status: true,
            client_team_memberships: {
              where: {
                agency_id: agencyId,
                status: CLIENT_TEAM_STATUSES.ACTIVE,
                teams: { status: 'ACTIVE' },
              },
              select: { team_id: true },
            },
          },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
        })
      : Promise.resolve([]),
    includeType('client')
      ? prisma.clients.count({ where: clientWhere })
      : Promise.resolve(0),
  ]);

  if (!agency) {
    throw createHttpError(404, 'Agency not found');
  }

  const builder = createGraphBuilder(maxNodes, maxEdges);
  const hasAnyMatches =
    departments.length > 0 || teams.length > 0 || clients.length > 0;
  const agencyMatchesSearch =
    !search || agency.name.toLowerCase().includes(search.toLowerCase());

  if (includeType('agency') && (hasAnyMatches || agencyMatchesSearch)) {
    builder.addNode({
      id: formatGraphNodeId('agency', agency.id),
      entityType: 'agency',
      label: agency.name,
      meta: { expandable: true },
    });
  }

  const agencyNodeId = formatGraphNodeId('agency', agency.id);

  for (const dept of departments) {
    const deptNodeId = formatGraphNodeId('department', dept.id);
    if (
      builder.addNode({
        id: deptNodeId,
        entityType: 'department',
        label: dept.name,
        meta: {
          status: dept.status,
          teamCount: dept._count.teams,
          expandable: true,
        },
      })
    ) {
      builder.addEdge({
        source: agencyNodeId,
        target: deptNodeId,
        relationshipType: 'AGENCY_HAS_DEPARTMENT',
        label: 'has department',
      });
    }
  }

  for (const team of teams) {
    const teamNodeId = formatGraphNodeId('team', team.id);
    const deptNodeId = formatGraphNodeId('department', team.department_id);
    if (
      builder.addNode({
        id: teamNodeId,
        entityType: 'team',
        label: team.name,
        meta: {
          status: team.status,
          memberCount: team._count.team_memberships,
          departmentId: team.department_id.toString(),
          expandable: true,
        },
      })
    ) {
      builder.addEdge({
        source: deptNodeId,
        target: teamNodeId,
        relationshipType: 'DEPARTMENT_HAS_TEAM',
        label: 'has team',
      });
    }
  }

  for (const client of clients) {
    const clientNodeId = formatGraphNodeId('client', client.id);
    if (
      builder.addNode({
        id: clientNodeId,
        entityType: 'client',
        label: client.name,
        meta: {
          status: client.status,
          expandable: true,
        },
      })
    ) {
      let linkedTeam = false;
      for (const link of client.client_team_memberships) {
        const teamNodeId = formatGraphNodeId('team', link.team_id);
        if (builder.hasNode(teamNodeId)) {
          builder.addEdge({
            source: clientNodeId,
            target: teamNodeId,
            relationshipType: 'CLIENT_ASSIGNED_TEAM',
            label: 'supported by',
          });
          linkedTeam = true;
        }
      }
      if (!linkedTeam) {
        builder.addEdge({
          source: agencyNodeId,
          target: clientNodeId,
          relationshipType: 'AGENCY_HAS_CLIENT',
          label: 'manages client',
        });
      }
    }
  }

  const graph = builder.finalize();
  const totalPages = Math.max(1, Math.ceil(totalClients / limit));

  return {
    nodes: graph.nodes,
    edges: graph.edges,
    meta: {
      view: 'overview',
      agencyId: agency.id.toString(),
      scope: isEmployee ? 'employee_scoped' : 'agency',
      truncated: graph.truncated,
      limits: {
        maxNodes,
        maxEdges,
        maxDepth: limits.hardMaxDepth,
        maxPageSize: limits.hardMaxPageSize,
      },
      counts: {
        returnedNodes: graph.nodes.length,
        returnedEdges: graph.edges.length,
        totalMatchingClients: totalClients,
      },
      pagination: {
        page,
        limit,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    },
  };
};

const formatEmployeeNode = (membership, actor) => {
  const showRole = canSeeSecurityRoles(actor, membership.user_id);
  return {
    id: formatGraphNodeId('employee', membership.user_id),
    entityType: 'employee',
    label: membership.users.name,
    meta: {
      ...(showRole ? { role: membership.role } : {}),
      status: membership.status,
      jobTitle: membership.job_title || null,
      expandable: true,
    },
  };
};

const getOrganizationGraphOverview = async (agencyId, actor, query = {}) => {
  const limits = getGraphLimits();
  const maxNodes = Math.min(
    query.max_nodes || limits.defaultMaxNodes,
    limits.hardMaxNodes
  );
  const maxEdges = Math.min(
    query.max_edges || limits.defaultMaxEdges,
    limits.hardMaxEdges
  );
  const page = query.page || 1;
  const limit = Math.min(query.limit || 20, limits.hardMaxPageSize);
  const skip = (page - 1) * limit;
  const search = query.search?.trim() || '';
  const statusFilter = query.status || 'ACTIVE';
  const jobTitleFilter = query.job_title?.trim() || '';
  const roleFilter = query.role || null;
  const isEmployee = actor?.role === ROLES.EMPLOYEE;

  if (roleFilter && !canSeeSecurityRoles(actor)) {
    throw createHttpError(
      403,
      'You are not authorized to filter the organization graph by security role'
    );
  }

  if (statusFilter !== 'ACTIVE' && isEmployee) {
    throw createHttpError(
      403,
      'Employees can only view active organization entities'
    );
  }

  const empOrgContext = isEmployee
    ? await getEmployeeOrgVisibleUserIds(agencyId, actor.userId)
    : null;

  if (query.department_id) {
    const deptId = BigInt(query.department_id);
    const dept = await prisma.departments.findFirst({
      where: { id: deptId, agency_id: agencyId },
      select: { id: true },
    });
    if (!dept) {
      throw createHttpError(404, 'Department not found in this agency');
    }
    if (isEmployee && !empOrgContext.teamScopes.deptIds.some((id) => id === deptId)) {
      throw createHttpError(
        403,
        'You do not have organization graph access to this department'
      );
    }
  }

  if (query.team_id) {
    const teamId = BigInt(query.team_id);
    const team = await prisma.teams.findFirst({
      where: { id: teamId, agency_id: agencyId },
      select: { id: true },
    });
    if (!team) {
      throw createHttpError(404, 'Team not found in this agency');
    }
    if (isEmployee && !empOrgContext.teamScopes.teamIds.some((id) => id === teamId)) {
      throw createHttpError(
        403,
        'You do not have organization graph access to this team'
      );
    }
  }

  const allowedTypes = query.entity_types
    ? new Set(query.entity_types)
    : null;
  const includeType = (t) => !allowedTypes || allowedTypes.has(t);

  const hasEmployeeFilter = Boolean(
    search || jobTitleFilter || roleFilter || query.team_id
  );
  const orgStatusClause =
    statusFilter === 'ALL' ? {} : { status: statusFilter };

  const departmentWhere = {
    agency_id: agencyId,
    ...orgStatusClause,
    ...(query.department_id ? { id: BigInt(query.department_id) } : {}),
    ...(query.team_id
      ? { teams: { some: { id: BigInt(query.team_id), agency_id: agencyId } } }
      : {}),
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    ...(isEmployee ? { id: { in: empOrgContext.teamScopes.deptIds } } : {}),
  };

  const teamWhere = {
    agency_id: agencyId,
    ...orgStatusClause,
    ...(query.department_id ? { department_id: BigInt(query.department_id) } : {}),
    ...(query.team_id ? { id: BigInt(query.team_id) } : {}),
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    ...(isEmployee ? { id: { in: empOrgContext.teamScopes.teamIds } } : {}),
  };

  const shouldQueryEmployees =
    includeType('employee') &&
    (hasEmployeeFilter || (allowedTypes && allowedTypes.has('employee')));

  const membershipStatusClause =
    statusFilter === 'ACTIVE'
      ? { status: MEMBERSHIP_STATUSES.ACTIVE }
      : statusFilter === 'INACTIVE'
      ? { status: { not: MEMBERSHIP_STATUSES.ACTIVE } }
      : {};

  const employeeTeamScopeClauses = [];
  if (query.team_id) {
    const tid = BigInt(query.team_id);
    employeeTeamScopeClauses.push({
      OR: [
        {
          users: {
            team_memberships: {
              some: {
                agency_id: agencyId,
                team_id: tid,
                status: MEMBERSHIP_STATUSES.ACTIVE,
              },
            },
          },
        },
        {
          users: {
            team_managers: {
              some: {
                agency_id: agencyId,
                team_id: tid,
              },
            },
          },
        },
      ],
    });
  } else if (query.department_id) {
    const did = BigInt(query.department_id);
    employeeTeamScopeClauses.push({
      OR: [
        {
          users: {
            team_memberships: {
              some: {
                agency_id: agencyId,
                status: MEMBERSHIP_STATUSES.ACTIVE,
                teams: { department_id: did, status: 'ACTIVE' },
              },
            },
          },
        },
        {
          users: {
            team_managers: {
              some: {
                agency_id: agencyId,
                teams: { department_id: did, status: 'ACTIVE' },
              },
            },
          },
        },
      ],
    });
  }

  const employeeWhere = {
    agency_id: agencyId,
    ...membershipStatusClause,
    ...(isEmployee
      ? { user_id: { in: Array.from(empOrgContext.permittedUserIds) } }
      : {}),
    ...(roleFilter ? { role: roleFilter } : {}),
    ...(jobTitleFilter
      ? { job_title: { contains: jobTitleFilter, mode: 'insensitive' } }
      : {}),
    ...(search
      ? {
          OR: [
            { users: { name: { contains: search, mode: 'insensitive' } } },
            { job_title: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
    ...(employeeTeamScopeClauses.length > 0
      ? { AND: employeeTeamScopeClauses }
      : {}),
  };

  const [agency, departments, teams, employees, totalEmployees] =
    await Promise.all([
      prisma.agencies.findUnique({
        where: { id: agencyId },
        select: { id: true, name: true },
      }),
      includeType('department') && !jobTitleFilter && !roleFilter
        ? prisma.departments.findMany({
            where: departmentWhere,
            select: {
              id: true,
              name: true,
              status: true,
              _count: { select: { teams: { where: { status: 'ACTIVE' } } } },
            },
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            take: limit,
          })
        : Promise.resolve([]),
      includeType('team') && query.include_teams !== false && !jobTitleFilter && !roleFilter
        ? prisma.teams.findMany({
            where: teamWhere,
            select: {
              id: true,
              name: true,
              status: true,
              department_id: true,
              _count: {
                select: {
                  team_memberships: {
                    where: { status: MEMBERSHIP_STATUSES.ACTIVE },
                  },
                },
              },
            },
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            take: limit,
          })
        : Promise.resolve([]),
      shouldQueryEmployees
        ? prisma.agency_memberships.findMany({
            where: employeeWhere,
            select: {
              id: true,
              user_id: true,
              role: true,
              status: true,
              job_title: true,
              reports_to_membership_id: true,
              users: {
                select: {
                  id: true,
                  name: true,
                  team_memberships: {
                    where: {
                      agency_id: agencyId,
                      status: MEMBERSHIP_STATUSES.ACTIVE,
                      teams: { status: 'ACTIVE' },
                    },
                    select: { team_id: true },
                  },
                  team_managers: {
                    where: {
                      agency_id: agencyId,
                      teams: { status: 'ACTIVE' },
                    },
                    select: { team_id: true },
                  },
                },
              },
            },
            orderBy: [{ users: { name: 'asc' } }, { id: 'asc' }],
            skip,
            take: limit,
          })
        : Promise.resolve([]),
      shouldQueryEmployees
        ? prisma.agency_memberships.count({ where: employeeWhere })
        : Promise.resolve(0),
    ]);

  if (!agency) {
    throw createHttpError(404, 'Agency not found');
  }

  const builder = createGraphBuilder(maxNodes, maxEdges);
  const agencyNodeId = formatGraphNodeId('agency', agency.id);

  const hasMatches =
    departments.length > 0 || teams.length > 0 || employees.length > 0;
  const agencyMatchesSearch =
    !search &&
    !jobTitleFilter &&
    !roleFilter &&
    !query.department_id &&
    !query.team_id
      ? true
      : Boolean(
          search &&
            !jobTitleFilter &&
            !roleFilter &&
            agency.name.toLowerCase().includes(search.toLowerCase())
        );

  if (includeType('agency') && (hasMatches || agencyMatchesSearch)) {
    builder.addNode({
      id: agencyNodeId,
      entityType: 'agency',
      label: agency.name,
      meta: { expandable: true },
    });
  }

  for (const dept of departments) {
    const deptNodeId = formatGraphNodeId('department', dept.id);
    if (
      builder.addNode({
        id: deptNodeId,
        entityType: 'department',
        label: dept.name,
        meta: {
          status: dept.status,
          teamCount: dept._count.teams,
          expandable: true,
        },
      })
    ) {
      builder.addEdge({
        source: agencyNodeId,
        target: deptNodeId,
        relationshipType: 'contains_department',
        label: 'contains',
      });
    }
  }

  for (const team of teams) {
    const teamNodeId = formatGraphNodeId('team', team.id);
    const deptNodeId = formatGraphNodeId('department', team.department_id);
    if (
      builder.addNode({
        id: teamNodeId,
        entityType: 'team',
        label: team.name,
        meta: {
          status: team.status,
          memberCount: team._count.team_memberships,
          departmentId: team.department_id.toString(),
          expandable: true,
        },
      })
    ) {
      builder.addEdge({
        source: deptNodeId,
        target: teamNodeId,
        relationshipType: 'contains_team',
        label: 'contains',
      });
    }
  }

  const membershipIdToUserId = new Map();
  for (const emp of employees) {
    membershipIdToUserId.set(emp.id.toString(), emp.user_id);
  }

  for (const emp of employees) {
    const empNodeId = formatGraphNodeId('employee', emp.user_id);
    if (!builder.addNode(formatEmployeeNode(emp, actor))) {
      continue;
    }

    if (emp.status === MEMBERSHIP_STATUSES.ACTIVE) {
      for (const tm of emp.users.team_memberships || []) {
        const teamNodeId = formatGraphNodeId('team', tm.team_id);
        if (builder.hasNode(teamNodeId)) {
          builder.addEdge({
            source: empNodeId,
            target: teamNodeId,
            relationshipType: 'belongs_to_team',
            label: 'belongs to',
          });
        }
      }

      for (const mgr of emp.users.team_managers || []) {
        const teamNodeId = formatGraphNodeId('team', mgr.team_id);
        if (builder.hasNode(teamNodeId)) {
          builder.addEdge({
            source: empNodeId,
            target: teamNodeId,
            relationshipType: 'manages_team',
            label: 'manages',
          });
        }
      }
    }
  }

  for (const emp of employees) {
    if (emp.status !== MEMBERSHIP_STATUSES.ACTIVE || !emp.reports_to_membership_id) {
      continue;
    }
    const mgrUserId = membershipIdToUserId.get(
      emp.reports_to_membership_id.toString()
    );
    if (mgrUserId) {
      builder.addEdge({
        source: formatGraphNodeId('employee', emp.user_id),
        target: formatGraphNodeId('employee', mgrUserId),
        relationshipType: 'reports_to',
        label: 'reports to',
      });
    }
  }

  const graph = builder.finalize();
  const totalPages = Math.max(1, Math.ceil(totalEmployees / limit));

  return {
    nodes: graph.nodes,
    edges: graph.edges,
    meta: {
      view: 'organization_overview',
      agencyId: agency.id.toString(),
      scope: isEmployee ? 'employee_scoped' : 'agency',
      truncated: graph.truncated,
      limits: {
        maxNodes,
        maxEdges,
        maxDepth: limits.hardMaxDepth,
        maxPageSize: limits.hardMaxPageSize,
      },
      counts: {
        returnedNodes: graph.nodes.length,
        returnedEdges: graph.edges.length,
        totalMatchingEmployees: totalEmployees,
      },
      pagination: {
        page,
        limit,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    },
  };
};

const expandOrganizationDepartment = async (
  agencyId,
  departmentId,
  actor,
  query = {}
) => {
  const limits = getGraphLimits();
  const maxNodes = Math.min(
    query.max_nodes || limits.defaultMaxNodes,
    limits.hardMaxNodes
  );
  const maxEdges = Math.min(
    query.max_edges || limits.defaultMaxEdges,
    limits.hardMaxEdges
  );
  const limit = Math.min(query.limit || 25, limits.hardMaxPageSize);
  const statusFilter = query.status || 'ACTIVE';
  const isEmployee = actor?.role === ROLES.EMPLOYEE;

  if (statusFilter !== 'ACTIVE' && isEmployee) {
    throw createHttpError(
      403,
      'Employees can only view active organization entities'
    );
  }

  const anchor = await resolveAuthorizedNode(
    agencyId,
    formatGraphNodeId('department', departmentId),
    actor
  );

  const empScope = isEmployee
    ? await getEmployeeTeamScopes(agencyId, actor.userId)
    : null;

  const teamWhere = {
    agency_id: agencyId,
    department_id: departmentId,
    ...(statusFilter === 'ALL' ? {} : { status: statusFilter }),
    ...(isEmployee ? { id: { in: empScope.teamIds } } : {}),
  };

  const teams = await prisma.teams.findMany({
    where: teamWhere,
    select: {
      id: true,
      name: true,
      status: true,
      department_id: true,
      _count: {
        select: {
          team_memberships: { where: { status: MEMBERSHIP_STATUSES.ACTIVE } },
        },
      },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: limit,
  });

  const builder = createGraphBuilder(maxNodes, maxEdges);
  builder.addNode(anchor.node);

  for (const tm of teams) {
    const tid = formatGraphNodeId('team', tm.id);
    if (
      builder.addNode({
        id: tid,
        entityType: 'team',
        label: tm.name,
        meta: {
          status: tm.status,
          memberCount: tm._count.team_memberships,
          departmentId: tm.department_id.toString(),
          expandable: true,
        },
      })
    ) {
      builder.addEdge({
        source: anchor.node.id,
        target: tid,
        relationshipType: 'contains_team',
        label: 'contains',
      });
    }
  }

  const graph = builder.finalize();
  return {
    anchorNodeId: anchor.node.id,
    nodes: graph.nodes,
    edges: graph.edges,
    meta: {
      view: 'organization_department_expand',
      truncated: graph.truncated,
      limits: {
        maxNodes,
        maxEdges,
        maxDepth: 1,
        maxPageSize: limits.hardMaxPageSize,
      },
      counts: {
        returnedNodes: graph.nodes.length,
        returnedEdges: graph.edges.length,
      },
    },
  };
};

const expandOrganizationTeam = async (agencyId, teamId, actor, query = {}) => {
  const limits = getGraphLimits();
  const maxNodes = Math.min(
    query.max_nodes || limits.defaultMaxNodes,
    limits.hardMaxNodes
  );
  const maxEdges = Math.min(
    query.max_edges || limits.defaultMaxEdges,
    limits.hardMaxEdges
  );
  const limit = Math.min(query.limit || 25, limits.hardMaxPageSize);

  const anchor = await resolveAuthorizedNode(
    agencyId,
    formatGraphNodeId('team', teamId),
    actor
  );

  const [members, managers] = await Promise.all([
    prisma.team_memberships.findMany({
      where: {
        agency_id: agencyId,
        team_id: teamId,
        status: MEMBERSHIP_STATUSES.ACTIVE,
        users: {
          agency_memberships: { status: MEMBERSHIP_STATUSES.ACTIVE },
        },
      },
      select: {
        users: {
          select: {
            id: true,
            name: true,
            agency_memberships: {
              select: {
                id: true,
                user_id: true,
                role: true,
                status: true,
                job_title: true,
              },
            },
          },
        },
      },
      orderBy: [{ users: { name: 'asc' } }],
      take: limit,
    }),
    prisma.team_managers.findMany({
      where: {
        agency_id: agencyId,
        team_id: teamId,
        users: {
          agency_memberships: { status: MEMBERSHIP_STATUSES.ACTIVE },
        },
      },
      select: {
        users: {
          select: {
            id: true,
            name: true,
            agency_memberships: {
              select: {
                id: true,
                user_id: true,
                role: true,
                status: true,
                job_title: true,
              },
            },
          },
        },
      },
      orderBy: [{ users: { name: 'asc' } }],
      take: limit,
    }),
  ]);

  const builder = createGraphBuilder(maxNodes, maxEdges);
  builder.addNode(anchor.node);

  if (anchor.record.departments) {
    const deptNodeId = formatGraphNodeId('department', anchor.record.departments.id);
    if (
      builder.addNode({
        id: deptNodeId,
        entityType: 'department',
        label: anchor.record.departments.name,
        meta: {
          status: anchor.record.departments.status || 'ACTIVE',
          expandable: true,
        },
      })
    ) {
      builder.addEdge({
        source: deptNodeId,
        target: anchor.node.id,
        relationshipType: 'contains_team',
        label: 'contains',
      });
    }
  }

  for (const mgr of managers) {
    const m = mgr.users.agency_memberships;
    if (!m) continue;
    const empNode = formatEmployeeNode({ ...m, users: mgr.users }, actor);
    if (builder.addNode(empNode)) {
      builder.addEdge({
        source: empNode.id,
        target: anchor.node.id,
        relationshipType: 'manages_team',
        label: 'manages',
      });
    }
  }

  for (const mem of members) {
    const m = mem.users.agency_memberships;
    if (!m) continue;
    const empNode = formatEmployeeNode({ ...m, users: mem.users }, actor);
    if (builder.addNode(empNode)) {
      builder.addEdge({
        source: empNode.id,
        target: anchor.node.id,
        relationshipType: 'belongs_to_team',
        label: 'belongs to',
      });
    }
  }

  const graph = builder.finalize();
  return {
    anchorNodeId: anchor.node.id,
    nodes: graph.nodes,
    edges: graph.edges,
    meta: {
      view: 'organization_team_expand',
      truncated: graph.truncated,
      limits: {
        maxNodes,
        maxEdges,
        maxDepth: 1,
        maxPageSize: limits.hardMaxPageSize,
      },
      counts: {
        returnedNodes: graph.nodes.length,
        returnedEdges: graph.edges.length,
      },
    },
  };
};

const expandOrganizationEmployee = async (
  agencyId,
  targetUserId,
  actor,
  query = {}
) => {
  const limits = getGraphLimits();
  const maxNodes = Math.min(
    query.max_nodes || limits.defaultMaxNodes,
    limits.hardMaxNodes
  );
  const maxEdges = Math.min(
    query.max_edges || limits.defaultMaxEdges,
    limits.hardMaxEdges
  );
  const limit = Math.min(query.limit || 25, limits.hardMaxPageSize);

  const anchor = await resolveAuthorizedNode(
    agencyId,
    formatGraphNodeId('employee', targetUserId),
    actor
  );

  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const empContext = isEmployee
    ? await getEmployeeOrgVisibleUserIds(agencyId, actor.userId)
    : null;

  const isAnchorActive = anchor.record.status === MEMBERSHIP_STATUSES.ACTIVE;

  const [managerMembership, directReports, memberTeams, managedTeams] =
    await Promise.all([
      isAnchorActive && anchor.record.reports_to_membership_id
        ? prisma.agency_memberships.findFirst({
            where: {
              id: anchor.record.reports_to_membership_id,
              agency_id: agencyId,
              status: MEMBERSHIP_STATUSES.ACTIVE,
            },
            select: {
              user_id: true,
              role: true,
              status: true,
              job_title: true,
              users: { select: { id: true, name: true } },
            },
          })
        : Promise.resolve(null),
      isAnchorActive
        ? prisma.agency_memberships.findMany({
            where: {
              agency_id: agencyId,
              reports_to_membership_id: anchor.record.id,
              status: MEMBERSHIP_STATUSES.ACTIVE,
              ...(isEmployee
                ? { user_id: { in: Array.from(empContext.permittedUserIds) } }
                : {}),
            },
            select: {
              user_id: true,
              role: true,
              status: true,
              job_title: true,
              users: { select: { id: true, name: true } },
            },
            orderBy: [{ users: { name: 'asc' } }],
            take: limit,
          })
        : Promise.resolve([]),
      isAnchorActive
        ? prisma.team_memberships.findMany({
            where: {
              agency_id: agencyId,
              user_id: targetUserId,
              status: MEMBERSHIP_STATUSES.ACTIVE,
              teams: {
                status: 'ACTIVE',
                ...(isEmployee
                  ? { id: { in: empContext.teamScopes.teamIds } }
                  : {}),
              },
            },
            select: {
              teams: {
                select: {
                  id: true,
                  name: true,
                  status: true,
                  department_id: true,
                },
              },
            },
            take: limit,
          })
        : Promise.resolve([]),
      isAnchorActive
        ? prisma.team_managers.findMany({
            where: {
              agency_id: agencyId,
              user_id: targetUserId,
              teams: {
                status: 'ACTIVE',
                ...(isEmployee
                  ? { id: { in: empContext.teamScopes.teamIds } }
                  : {}),
              },
            },
            select: {
              teams: {
                select: {
                  id: true,
                  name: true,
                  status: true,
                  department_id: true,
                },
              },
            },
            take: limit,
          })
        : Promise.resolve([]),
    ]);

  const builder = createGraphBuilder(maxNodes, maxEdges);
  builder.addNode(anchor.node);

  if (
    managerMembership &&
    (!isEmployee ||
      empContext.permittedUserIds.has(managerMembership.user_id))
  ) {
    const mgrNode = formatEmployeeNode(managerMembership, actor);
    if (builder.addNode(mgrNode)) {
      builder.addEdge({
        source: anchor.node.id,
        target: mgrNode.id,
        relationshipType: 'reports_to',
        label: 'reports to',
      });
    }
  }

  for (const rep of directReports) {
    const repNode = formatEmployeeNode(rep, actor);
    if (builder.addNode(repNode)) {
      builder.addEdge({
        source: repNode.id,
        target: anchor.node.id,
        relationshipType: 'reports_to',
        label: 'reports to',
      });
    }
  }

  for (const tm of memberTeams) {
    const tid = formatGraphNodeId('team', tm.teams.id);
    if (
      builder.addNode({
        id: tid,
        entityType: 'team',
        label: tm.teams.name,
        meta: {
          status: tm.teams.status,
          departmentId: tm.teams.department_id.toString(),
          expandable: true,
        },
      })
    ) {
      builder.addEdge({
        source: anchor.node.id,
        target: tid,
        relationshipType: 'belongs_to_team',
        label: 'belongs to',
      });
    }
  }

  for (const mgr of managedTeams) {
    const tid = formatGraphNodeId('team', mgr.teams.id);
    if (
      builder.addNode({
        id: tid,
        entityType: 'team',
        label: mgr.teams.name,
        meta: {
          status: mgr.teams.status,
          departmentId: mgr.teams.department_id.toString(),
          expandable: true,
        },
      })
    ) {
      builder.addEdge({
        source: anchor.node.id,
        target: tid,
        relationshipType: 'manages_team',
        label: 'manages',
      });
    }
  }

  const graph = builder.finalize();
  return {
    anchorNodeId: anchor.node.id,
    nodes: graph.nodes,
    edges: graph.edges,
    meta: {
      view: 'organization_employee_expand',
      truncated: graph.truncated,
      limits: {
        maxNodes,
        maxEdges,
        maxDepth: 1,
        maxPageSize: limits.hardMaxPageSize,
      },
      counts: {
        returnedNodes: graph.nodes.length,
        returnedEdges: graph.edges.length,
      },
    },
  };
};

const resolveAuthorizedNode = async (agencyId, rawNodeId, actor) => {
  const { entityType, dbId, nodeId } = parseGraphNodeId(rawNodeId);
  const isEmployee = actor?.role === ROLES.EMPLOYEE;

  if (entityType === 'agency') {
    if (dbId !== agencyId) {
      throw createHttpError(404, 'Agency node not found');
    }
    const agency = await prisma.agencies.findUnique({
      where: { id: agencyId },
      select: { id: true, name: true, created_at: true },
    });
    if (!agency) {
      throw createHttpError(404, 'Agency not found');
    }
    return {
      entityType,
      dbId,
      node: {
        id: nodeId,
        entityType: 'agency',
        label: agency.name,
        meta: { expandable: true },
      },
      record: agency,
    };
  }

  if (entityType === 'department') {
    const dept = await prisma.departments.findFirst({
      where: { id: dbId, agency_id: agencyId },
      select: {
        id: true,
        name: true,
        description: true,
        status: true,
        _count: { select: { teams: { where: { status: 'ACTIVE' } } } },
      },
    });
    if (!dept) {
      throw createHttpError(404, 'Department not found');
    }
    if (isEmployee) {
      const empScope = await getEmployeeTeamScopes(agencyId, actor.userId);
      if (!empScope.deptIds.some((id) => id === dbId)) {
        throw createHttpError(
          403,
          'You do not have access to this department node'
        );
      }
    }
    return {
      entityType,
      dbId,
      node: {
        id: nodeId,
        entityType: 'department',
        label: dept.name,
        meta: {
          status: dept.status,
          teamCount: dept._count.teams,
          expandable: true,
        },
      },
      record: dept,
    };
  }

  if (entityType === 'team') {
    const team = await prisma.teams.findFirst({
      where: { id: dbId, agency_id: agencyId },
      select: {
        id: true,
        name: true,
        description: true,
        status: true,
        department_id: true,
        departments: { select: { id: true, name: true, status: true } },
        _count: {
          select: {
            team_memberships: { where: { status: MEMBERSHIP_STATUSES.ACTIVE } },
          },
        },
      },
    });
    if (!team) {
      throw createHttpError(404, 'Team not found');
    }
    if (isEmployee) {
      const empScope = await getEmployeeTeamScopes(agencyId, actor.userId);
      if (!empScope.teamIds.some((id) => id === dbId)) {
        throw createHttpError(403, 'You do not have access to this team node');
      }
    }
    return {
      entityType,
      dbId,
      node: {
        id: nodeId,
        entityType: 'team',
        label: team.name,
        meta: {
          status: team.status,
          departmentId: team.department_id.toString(),
          memberCount: team._count.team_memberships,
          expandable: true,
        },
      },
      record: team,
    };
  }

  if (entityType === 'client') {
    const resolved = await resolveClientAccess(agencyId, dbId, actor, {
      requiredLevel: CLIENT_ACCESS_LEVELS.VIEW,
    });
    return {
      entityType,
      dbId,
      node: {
        id: nodeId,
        entityType: 'client',
        label: resolved.client.name,
        meta: {
          status: resolved.client.status,
          effectiveAccessLevel: resolved.effectiveAccessLevel,
          expandable: true,
        },
      },
      record: resolved.client,
      resolvedAccess: resolved,
    };
  }

  if (entityType === 'employee') {
    const membership = await prisma.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: dbId,
          agency_id: agencyId,
        },
      },
      select: {
        id: true,
        user_id: true,
        role: true,
        status: true,
        job_title: true,
        reports_to_membership_id: true,
        users: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });
    if (!membership) {
      throw createHttpError(404, 'Employee not found in this agency');
    }
    if (isEmployee && dbId !== actor.userId) {
      const empContext = await getEmployeeOrgVisibleUserIds(
        agencyId,
        actor.userId
      );
      if (!empContext.permittedUserIds.has(dbId)) {
        throw createHttpError(
          403,
          'You do not have access to this employee node'
        );
      }
    }
    return {
      entityType,
      dbId,
      node: formatEmployeeNode(membership, actor),
      record: membership,
    };
  }

  const task = await prisma.tasks.findFirst({
    where: { id: dbId, agency_id: agencyId },
    select: {
      id: true,
      agency_id: true,
      client_id: true,
      assigned_to: true,
      title: true,
      status: true,
      priority: true,
      due_date: true,
      clients: {
        select: { id: true, name: true, archived_at: true },
      },
    },
  });
  if (!task || task.clients?.archived_at) {
    throw createHttpError(404, 'Task not found');
  }
  const canView = await canActorViewTask(agencyId, task, actor);
  if (!canView) {
    throw createHttpError(403, 'You do not have access to this task node');
  }
  return {
    entityType,
    dbId,
    node: {
      id: nodeId,
      entityType: 'task',
      label: task.title,
      meta: {
        status: task.status,
        priority: task.priority,
        dueDate: task.due_date ? task.due_date.toISOString().slice(0, 10) : null,
        expandable: true,
      },
    },
    record: task,
  };
};

const getGraphNode = async (agencyId, rawNodeId, actor) => {
  const resolved = await resolveAuthorizedNode(agencyId, rawNodeId, actor);
  return {
    node: resolved.node,
  };
};

const getGraphNodeNeighbors = async (agencyId, rawNodeId, actor, query = {}) => {
  const limits = getGraphLimits();
  const depth = Math.min(query.depth || 1, limits.hardMaxDepth);
  const maxNodes = Math.min(
    query.max_nodes || limits.defaultMaxNodes,
    limits.hardMaxNodes
  );
  const maxEdges = Math.min(
    query.max_edges || limits.defaultMaxEdges,
    limits.hardMaxEdges
  );
  const limit = Math.min(query.limit || 20, limits.hardMaxPageSize);
  const allowedRelations = query.relation_types
    ? new Set(query.relation_types)
    : null;

  const anchor = await resolveAuthorizedNode(agencyId, rawNodeId, actor);
  const builder = createGraphBuilder(maxNodes, maxEdges);
  builder.addNode(anchor.node);

  const allowRel = (rel) => !allowedRelations || allowedRelations.has(rel);
  const { entityType, dbId, record } = anchor;
  const anchorId = anchor.node.id;
  const accessibleTasksWhere = buildAccessibleTasksWhere(agencyId, actor);
  const accessibleClientsWhere = buildAccessibleClientsWhere(agencyId, actor);
  const isEmployee = actor?.role === ROLES.EMPLOYEE;

  if (entityType === 'agency') {
    const empScope = isEmployee
      ? await getEmployeeTeamScopes(agencyId, actor.userId)
      : null;
    const [depts, clients] = await Promise.all([
      allowRel('AGENCY_HAS_DEPARTMENT')
        ? prisma.departments.findMany({
            where: {
              agency_id: agencyId,
              status: 'ACTIVE',
              ...(isEmployee ? { id: { in: empScope.deptIds } } : {}),
            },
            select: { id: true, name: true, status: true },
            orderBy: [{ name: 'asc' }],
            take: limit,
          })
        : Promise.resolve([]),
      allowRel('AGENCY_HAS_CLIENT')
        ? prisma.clients.findMany({
            where: accessibleClientsWhere,
            select: { id: true, name: true, status: true },
            orderBy: [{ name: 'asc' }],
            take: limit,
          })
        : Promise.resolve([]),
    ]);

    for (const d of depts) {
      const nid = formatGraphNodeId('department', d.id);
      if (
        builder.addNode({
          id: nid,
          entityType: 'department',
          label: d.name,
          meta: { status: d.status, expandable: true },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: nid,
          relationshipType: 'AGENCY_HAS_DEPARTMENT',
          label: 'has department',
        });
      }
    }

    for (const c of clients) {
      const nid = formatGraphNodeId('client', c.id);
      if (
        builder.addNode({
          id: nid,
          entityType: 'client',
          label: c.name,
          meta: { status: c.status, expandable: true },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: nid,
          relationshipType: 'AGENCY_HAS_CLIENT',
          label: 'manages client',
        });
      }
    }
  } else if (entityType === 'department') {
    const empScope = isEmployee
      ? await getEmployeeTeamScopes(agencyId, actor.userId)
      : null;
    const [agency, teams] = await Promise.all([
      allowRel('AGENCY_HAS_DEPARTMENT')
        ? prisma.agencies.findUnique({
            where: { id: agencyId },
            select: { id: true, name: true },
          })
        : Promise.resolve(null),
      allowRel('DEPARTMENT_HAS_TEAM')
        ? prisma.teams.findMany({
            where: {
              agency_id: agencyId,
              department_id: dbId,
              status: 'ACTIVE',
              ...(isEmployee ? { id: { in: empScope.teamIds } } : {}),
            },
            select: { id: true, name: true, status: true },
            orderBy: [{ name: 'asc' }],
            take: limit,
          })
        : Promise.resolve([]),
    ]);

    if (agency) {
      const aid = formatGraphNodeId('agency', agency.id);
      if (
        builder.addNode({
          id: aid,
          entityType: 'agency',
          label: agency.name,
          meta: { expandable: true },
        })
      ) {
        builder.addEdge({
          source: aid,
          target: anchorId,
          relationshipType: 'AGENCY_HAS_DEPARTMENT',
          label: 'has department',
        });
      }
    }

    for (const tm of teams) {
      const tid = formatGraphNodeId('team', tm.id);
      if (
        builder.addNode({
          id: tid,
          entityType: 'team',
          label: tm.name,
          meta: { status: tm.status, expandable: true },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: tid,
          relationshipType: 'DEPARTMENT_HAS_TEAM',
          label: 'has team',
        });
      }
    }
  } else if (entityType === 'team') {
    const [members, managers, clientLinks, taskLinks] = await Promise.all([
      allowRel('TEAM_HAS_MEMBER')
        ? prisma.team_memberships.findMany({
            where: {
              agency_id: agencyId,
              team_id: dbId,
              status: MEMBERSHIP_STATUSES.ACTIVE,
              users: {
                agency_memberships: { status: MEMBERSHIP_STATUSES.ACTIVE },
              },
            },
            select: {
              users: {
                select: {
                  id: true,
                  name: true,
                  agency_memberships: {
                    select: { user_id: true, role: true, job_title: true, status: true },
                  },
                },
              },
            },
            take: limit,
          })
        : Promise.resolve([]),
      allowRel('TEAM_MANAGED_BY')
        ? prisma.team_managers.findMany({
            where: {
              agency_id: agencyId,
              team_id: dbId,
              users: {
                agency_memberships: { status: MEMBERSHIP_STATUSES.ACTIVE },
              },
            },
            select: {
              users: {
                select: {
                  id: true,
                  name: true,
                  agency_memberships: {
                    select: { user_id: true, role: true, job_title: true, status: true },
                  },
                },
              },
            },
            take: limit,
          })
        : Promise.resolve([]),
      allowRel('CLIENT_ASSIGNED_TEAM')
        ? prisma.client_team_memberships.findMany({
            where: {
              agency_id: agencyId,
              team_id: dbId,
              status: CLIENT_TEAM_STATUSES.ACTIVE,
              clients: accessibleClientsWhere,
            },
            select: {
              clients: { select: { id: true, name: true, status: true } },
            },
            take: limit,
          })
        : Promise.resolve([]),
      allowRel('TASK_ASSIGNED_TEAM')
        ? prisma.task_team_assignments.findMany({
            where: {
              agency_id: agencyId,
              team_id: dbId,
              status: 'ACTIVE',
              tasks: accessibleTasksWhere,
            },
            select: {
              tasks: {
                select: {
                  id: true,
                  title: true,
                  status: true,
                  priority: true,
                },
              },
            },
            take: limit,
          })
        : Promise.resolve([]),
    ]);

    if (record.departments && allowRel('DEPARTMENT_HAS_TEAM')) {
      const did = formatGraphNodeId('department', record.departments.id);
      if (
        builder.addNode({
          id: did,
          entityType: 'department',
          label: record.departments.name,
          meta: { status: 'ACTIVE', expandable: true },
        })
      ) {
        builder.addEdge({
          source: did,
          target: anchorId,
          relationshipType: 'DEPARTMENT_HAS_TEAM',
          label: 'has team',
        });
      }
    }

    for (const mgr of managers) {
      const m = mgr.users.agency_memberships;
      if (!m) continue;
      const empNode = formatEmployeeNode({ ...m, users: mgr.users }, actor);
      if (builder.addNode(empNode)) {
        builder.addEdge({
          source: anchorId,
          target: empNode.id,
          relationshipType: 'TEAM_MANAGED_BY',
          label: 'managed by',
        });
      }
    }

    for (const mem of members) {
      const m = mem.users.agency_memberships;
      if (!m) continue;
      const empNode = formatEmployeeNode({ ...m, users: mem.users }, actor);
      if (builder.addNode(empNode)) {
        builder.addEdge({
          source: anchorId,
          target: empNode.id,
          relationshipType: 'TEAM_HAS_MEMBER',
          label: 'has member',
        });
      }
    }

    for (const cl of clientLinks) {
      const cid = formatGraphNodeId('client', cl.clients.id);
      if (
        builder.addNode({
          id: cid,
          entityType: 'client',
          label: cl.clients.name,
          meta: { status: cl.clients.status, expandable: true },
        })
      ) {
        builder.addEdge({
          source: cid,
          target: anchorId,
          relationshipType: 'CLIENT_ASSIGNED_TEAM',
          label: 'supported by',
        });
      }
    }

    for (const tl of taskLinks) {
      const tid = formatGraphNodeId('task', tl.tasks.id);
      if (
        builder.addNode({
          id: tid,
          entityType: 'task',
          label: tl.tasks.title,
          meta: {
            status: tl.tasks.status,
            priority: tl.tasks.priority,
            expandable: true,
          },
        })
      ) {
        builder.addEdge({
          source: tid,
          target: anchorId,
          relationshipType: 'TASK_ASSIGNED_TEAM',
          label: 'assigned to team',
        });
      }
    }
  } else if (entityType === 'client') {
    const [owner, teamLinks, tasks] = await Promise.all([
      record.owner_user_id && allowRel('CLIENT_OWNED_BY')
        ? prisma.agency_memberships.findUnique({
            where: {
              user_id_agency_id: {
                user_id: record.owner_user_id,
                agency_id: agencyId,
              },
            },
            select: {
              user_id: true,
              role: true,
              status: true,
              job_title: true,
              users: { select: { id: true, name: true } },
            },
          })
        : Promise.resolve(null),
      allowRel('CLIENT_ASSIGNED_TEAM')
        ? prisma.client_team_memberships.findMany({
            where: {
              agency_id: agencyId,
              client_id: dbId,
              status: CLIENT_TEAM_STATUSES.ACTIVE,
              teams: { status: 'ACTIVE' },
            },
            select: {
              teams: { select: { id: true, name: true, status: true } },
            },
            take: limit,
          })
        : Promise.resolve([]),
      allowRel('CLIENT_HAS_TASK')
        ? prisma.tasks.findMany({
            where: {
              ...accessibleTasksWhere,
              client_id: dbId,
            },
            select: { id: true, title: true, status: true, priority: true },
            orderBy: [{ created_at: 'desc' }],
            take: limit,
          })
        : Promise.resolve([]),
    ]);

    if (owner) {
      const empNode = formatEmployeeNode(owner, actor);
      if (builder.addNode(empNode)) {
        builder.addEdge({
          source: anchorId,
          target: empNode.id,
          relationshipType: 'CLIENT_OWNED_BY',
          label: 'owned by',
        });
      }
    }

    for (const tl of teamLinks) {
      const tid = formatGraphNodeId('team', tl.teams.id);
      if (
        builder.addNode({
          id: tid,
          entityType: 'team',
          label: tl.teams.name,
          meta: { status: tl.teams.status, expandable: true },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: tid,
          relationshipType: 'CLIENT_ASSIGNED_TEAM',
          label: 'supported by',
        });
      }
    }

    for (const t of tasks) {
      const tid = formatGraphNodeId('task', t.id);
      if (
        builder.addNode({
          id: tid,
          entityType: 'task',
          label: t.title,
          meta: { status: t.status, priority: t.priority, expandable: true },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: tid,
          relationshipType: 'CLIENT_HAS_TASK',
          label: 'has task',
        });
      }
    }
  } else if (entityType === 'employee') {
    const canSeeDirectReports =
      actor?.role === ROLES.ADMIN || actor?.role === ROLES.MANAGER;
    const [managerNode, directReports, teams, ownedClients, assignedTasks] =
      await Promise.all([
        record.reports_to_membership_id && allowRel('REPORTS_TO')
          ? prisma.agency_memberships.findFirst({
              where: {
                id: record.reports_to_membership_id,
                agency_id: agencyId,
              },
              select: {
                user_id: true,
                role: true,
                status: true,
                job_title: true,
                users: { select: { id: true, name: true } },
              },
            })
          : Promise.resolve(null),
        canSeeDirectReports && allowRel('REPORTS_TO')
          ? prisma.agency_memberships.findMany({
              where: {
                agency_id: agencyId,
                reports_to_membership_id: record.id,
                status: MEMBERSHIP_STATUSES.ACTIVE,
              },
              select: {
                user_id: true,
                role: true,
                status: true,
                job_title: true,
                users: { select: { id: true, name: true } },
              },
              take: limit,
            })
          : Promise.resolve([]),
        allowRel('TEAM_HAS_MEMBER')
          ? prisma.team_memberships.findMany({
              where: {
                agency_id: agencyId,
                user_id: dbId,
                status: MEMBERSHIP_STATUSES.ACTIVE,
                teams: { status: 'ACTIVE' },
              },
              select: {
                teams: { select: { id: true, name: true, status: true } },
              },
              take: limit,
            })
          : Promise.resolve([]),
        allowRel('CLIENT_OWNED_BY')
          ? prisma.clients.findMany({
              where: {
                ...accessibleClientsWhere,
                owner_user_id: dbId,
              },
              select: { id: true, name: true, status: true },
              take: limit,
            })
          : Promise.resolve([]),
        allowRel('TASK_ASSIGNED_USER')
          ? prisma.tasks.findMany({
              where: {
                ...accessibleTasksWhere,
                assigned_to: dbId,
              },
              select: { id: true, title: true, status: true, priority: true },
              take: limit,
            })
          : Promise.resolve([]),
      ]);

    if (managerNode) {
      const empNode = formatEmployeeNode(managerNode, actor);
      if (builder.addNode(empNode)) {
        builder.addEdge({
          source: anchorId,
          target: empNode.id,
          relationshipType: 'REPORTS_TO',
          label: 'reports to',
        });
      }
    }

    for (const rep of directReports) {
      const empNode = formatEmployeeNode(rep, actor);
      if (builder.addNode(empNode)) {
        builder.addEdge({
          source: empNode.id,
          target: anchorId,
          relationshipType: 'REPORTS_TO',
          label: 'reports to',
        });
      }
    }

    for (const tm of teams) {
      const tid = formatGraphNodeId('team', tm.teams.id);
      if (
        builder.addNode({
          id: tid,
          entityType: 'team',
          label: tm.teams.name,
          meta: { status: tm.teams.status, expandable: true },
        })
      ) {
        builder.addEdge({
          source: tid,
          target: anchorId,
          relationshipType: 'TEAM_HAS_MEMBER',
          label: 'has member',
        });
      }
    }

    for (const cl of ownedClients) {
      const cid = formatGraphNodeId('client', cl.id);
      if (
        builder.addNode({
          id: cid,
          entityType: 'client',
          label: cl.name,
          meta: { status: cl.status, expandable: true },
        })
      ) {
        builder.addEdge({
          source: cid,
          target: anchorId,
          relationshipType: 'CLIENT_OWNED_BY',
          label: 'owned by',
        });
      }
    }

    for (const t of assignedTasks) {
      const tid = formatGraphNodeId('task', t.id);
      if (
        builder.addNode({
          id: tid,
          entityType: 'task',
          label: t.title,
          meta: { status: t.status, priority: t.priority, expandable: true },
        })
      ) {
        builder.addEdge({
          source: tid,
          target: anchorId,
          relationshipType: 'TASK_ASSIGNED_USER',
          label: 'assigned to',
        });
      }
    }
  } else if (entityType === 'task') {
    const [assignee, teamLinks, prereqLinks] = await Promise.all([
      record.assigned_to && allowRel('TASK_ASSIGNED_USER')
        ? prisma.agency_memberships.findUnique({
            where: {
              user_id_agency_id: {
                user_id: record.assigned_to,
                agency_id: agencyId,
              },
            },
            select: {
              user_id: true,
              role: true,
              status: true,
              job_title: true,
              users: { select: { id: true, name: true } },
            },
          })
        : Promise.resolve(null),
      allowRel('TASK_ASSIGNED_TEAM')
        ? prisma.task_team_assignments.findMany({
            where: {
              agency_id: agencyId,
              task_id: dbId,
              status: 'ACTIVE',
              teams: { status: 'ACTIVE' },
            },
            select: {
              teams: { select: { id: true, name: true, status: true } },
            },
            take: limit,
          })
        : Promise.resolve([]),
      allowRel('TASK_DEPENDS_ON')
        ? prisma.task_dependencies.findMany({
            where: {
              agency_id: agencyId,
              task_id: dbId,
              tasks_task_dependencies_depends_on_task_id_agency_idTotasks:
                accessibleTasksWhere,
            },
            select: {
              tasks_task_dependencies_depends_on_task_id_agency_idTotasks: {
                select: { id: true, title: true, status: true, priority: true },
              },
            },
            take: limit,
          })
        : Promise.resolve([]),
    ]);

    if (record.clients && allowRel('CLIENT_HAS_TASK')) {
      const cid = formatGraphNodeId('client', record.clients.id);
      if (
        builder.addNode({
          id: cid,
          entityType: 'client',
          label: record.clients.name,
          meta: { status: 'active', expandable: true },
        })
      ) {
        builder.addEdge({
          source: cid,
          target: anchorId,
          relationshipType: 'CLIENT_HAS_TASK',
          label: 'has task',
        });
      }
    }

    if (assignee) {
      const empNode = formatEmployeeNode(assignee, actor);
      if (builder.addNode(empNode)) {
        builder.addEdge({
          source: anchorId,
          target: empNode.id,
          relationshipType: 'TASK_ASSIGNED_USER',
          label: 'assigned to',
        });
      }
    }

    for (const tl of teamLinks) {
      const tid = formatGraphNodeId('team', tl.teams.id);
      if (
        builder.addNode({
          id: tid,
          entityType: 'team',
          label: tl.teams.name,
          meta: { status: tl.teams.status, expandable: true },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: tid,
          relationshipType: 'TASK_ASSIGNED_TEAM',
          label: 'assigned to team',
        });
      }
    }

    for (const dep of prereqLinks) {
      const prereq =
        dep.tasks_task_dependencies_depends_on_task_id_agency_idTotasks;
      if (!prereq) continue;
      const pid = formatGraphNodeId('task', prereq.id);
      if (
        builder.addNode({
          id: pid,
          entityType: 'task',
          label: prereq.title,
          meta: {
            status: prereq.status,
            priority: prereq.priority,
            expandable: true,
          },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: pid,
          relationshipType: 'TASK_DEPENDS_ON',
          label: 'depends on',
        });
      }
    }
  }

  const graph = builder.finalize();

  return {
    anchorNodeId: anchorId,
    nodes: graph.nodes,
    edges: graph.edges,
    meta: {
      view: 'neighbors',
      depth,
      truncated: graph.truncated,
      limits: {
        maxNodes,
        maxEdges,
        maxDepth: limits.hardMaxDepth,
        maxPageSize: limits.hardMaxPageSize,
      },
      counts: {
        returnedNodes: graph.nodes.length,
        returnedEdges: graph.edges.length,
      },
    },
  };
};

const getGraphNodeDetails = async (agencyId, rawNodeId, actor) => {
  const resolved = await resolveAuthorizedNode(agencyId, rawNodeId, actor);
  const { entityType, dbId, node, record } = resolved;
  const isEmployee = actor?.role === ROLES.EMPLOYEE;

  if (entityType === 'agency') {
    if (isEmployee) {
      const empContext = await getEmployeeOrgVisibleUserIds(
        agencyId,
        actor.userId
      );
      return {
        node,
        details: {
          type: 'agency',
          name: record.name,
          departmentCount: empContext.teamScopes.deptIds.length,
          teamCount: empContext.teamScopes.teamIds.length,
          visibleEmployeeCount: empContext.permittedUserIds.size,
        },
      };
    }

    const [departmentCount, activeTeamCount, visibleEmployeeCount] =
      await Promise.all([
        prisma.departments.count({
          where: { agency_id: agencyId, status: 'ACTIVE' },
        }),
        prisma.teams.count({
          where: { agency_id: agencyId, status: 'ACTIVE' },
        }),
        prisma.agency_memberships.count({
          where: { agency_id: agencyId, status: MEMBERSHIP_STATUSES.ACTIVE },
        }),
      ]);
    return {
      node,
      details: {
        type: 'agency',
        name: record.name,
        departmentCount,
        teamCount: activeTeamCount,
        visibleEmployeeCount,
      },
    };
  }

  if (entityType === 'department') {
    const empScope = isEmployee
      ? await getEmployeeTeamScopes(agencyId, actor.userId)
      : null;

    const teams = await prisma.teams.findMany({
      where: {
        agency_id: agencyId,
        department_id: dbId,
        status: 'ACTIVE',
        ...(isEmployee ? { id: { in: empScope.teamIds } } : {}),
      },
      select: {
        id: true,
        name: true,
        status: true,
        team_memberships: {
          where: {
            agency_id: agencyId,
            status: MEMBERSHIP_STATUSES.ACTIVE,
            users: {
              agency_memberships: { status: MEMBERSHIP_STATUSES.ACTIVE },
            },
          },
          select: { user_id: true },
        },
        team_managers: {
          where: {
            agency_id: agencyId,
            users: {
              agency_memberships: { status: MEMBERSHIP_STATUSES.ACTIVE },
            },
          },
          select: { user_id: true },
        },
      },
      orderBy: [{ name: 'asc' }],
    });

    const empIds = new Set();
    for (const tm of teams) {
      for (const m of tm.team_memberships) empIds.add(m.user_id.toString());
      for (const mgr of tm.team_managers) empIds.add(mgr.user_id.toString());
    }

    return {
      node,
      details: {
        type: 'department',
        name: record.name,
        description: record.description || null,
        status: record.status,
        teams: teams.map((t) => ({
          id: formatGraphNodeId('team', t.id),
          name: t.name,
          status: t.status,
        })),
        relevantEmployeeCount: empIds.size,
      },
    };
  }

  if (entityType === 'team') {
    const [managerRows, memberRows] = await Promise.all([
      prisma.team_managers.findMany({
        where: {
          agency_id: agencyId,
          team_id: dbId,
          users: {
            agency_memberships: { status: MEMBERSHIP_STATUSES.ACTIVE },
          },
        },
        select: {
          users: {
            select: {
              id: true,
              name: true,
              agency_memberships: { select: { role: true, job_title: true } },
            },
          },
        },
        orderBy: [{ users: { name: 'asc' } }],
        take: 25,
      }),
      prisma.team_memberships.findMany({
        where: {
          agency_id: agencyId,
          team_id: dbId,
          status: MEMBERSHIP_STATUSES.ACTIVE,
          users: {
            agency_memberships: { status: MEMBERSHIP_STATUSES.ACTIVE },
          },
        },
        select: {
          users: {
            select: {
              id: true,
              name: true,
              agency_memberships: { select: { role: true, job_title: true } },
            },
          },
        },
        orderBy: [{ users: { name: 'asc' } }],
        take: 50,
      }),
    ]);

    return {
      node,
      details: {
        type: 'team',
        name: record.name,
        description: record.description || null,
        status: record.status,
        department: record.departments
          ? {
              id: formatGraphNodeId('department', record.departments.id),
              name: record.departments.name,
            }
          : null,
        managers: managerRows.map((m) => ({
          id: formatGraphNodeId('employee', m.users.id),
          name: m.users.name,
          jobTitle: m.users.agency_memberships?.job_title || null,
          ...(canSeeSecurityRoles(actor, m.users.id)
            ? { role: m.users.agency_memberships?.role || null }
            : {}),
        })),
        members: memberRows.map((m) => ({
          id: formatGraphNodeId('employee', m.users.id),
          name: m.users.name,
          jobTitle: m.users.agency_memberships?.job_title || null,
          ...(canSeeSecurityRoles(actor, m.users.id)
            ? { role: m.users.agency_memberships?.role || null }
            : {}),
        })),
        activeMemberCount: record._count.team_memberships,
        relevantMemberCount: memberRows.length,
      },
    };
  }

  if (entityType === 'client') {
    const [taskCount, teamCount] = await Promise.all([
      prisma.tasks.count({
        where: {
          ...buildAccessibleTasksWhere(agencyId, actor),
          client_id: dbId,
        },
      }),
      prisma.client_team_memberships.count({
        where: {
          agency_id: agencyId,
          client_id: dbId,
          status: CLIENT_TEAM_STATUSES.ACTIVE,
          teams: { status: 'ACTIVE' },
        },
      }),
    ]);
    return {
      node,
      details: {
        type: 'client',
        name: record.name,
        status: record.status,
        effectiveAccessLevel: resolved.resolvedAccess.effectiveAccessLevel,
        accessibleTaskCount: taskCount,
        assignedTeamCount: teamCount,
      },
    };
  }

  if (entityType === 'employee') {
    const empContext = isEmployee
      ? await getEmployeeOrgVisibleUserIds(agencyId, actor.userId)
      : null;

    const [memberTeams, managedTeams, reportingManager, directReports] =
      await Promise.all([
        prisma.team_memberships.findMany({
          where: {
            agency_id: agencyId,
            user_id: dbId,
            status: MEMBERSHIP_STATUSES.ACTIVE,
            teams: {
              status: 'ACTIVE',
              ...(isEmployee
                ? { id: { in: empContext.teamScopes.teamIds } }
                : {}),
            },
          },
          select: {
            teams: {
              select: {
                id: true,
                name: true,
                departments: { select: { id: true, name: true } },
              },
            },
          },
          orderBy: [{ teams: { name: 'asc' } }],
        }),
        prisma.team_managers.findMany({
          where: {
            agency_id: agencyId,
            user_id: dbId,
            teams: {
              status: 'ACTIVE',
              ...(isEmployee
                ? { id: { in: empContext.teamScopes.teamIds } }
                : {}),
            },
          },
          select: {
            teams: {
              select: {
                id: true,
                name: true,
                departments: { select: { id: true, name: true } },
              },
            },
          },
          orderBy: [{ teams: { name: 'asc' } }],
        }),
        record.reports_to_membership_id
          ? prisma.agency_memberships.findFirst({
              where: {
                id: record.reports_to_membership_id,
                agency_id: agencyId,
                status: MEMBERSHIP_STATUSES.ACTIVE,
              },
              select: {
                user_id: true,
                job_title: true,
                users: { select: { id: true, name: true } },
              },
            })
          : Promise.resolve(null),
        prisma.agency_memberships.findMany({
          where: {
            agency_id: agencyId,
            reports_to_membership_id: record.id,
            status: MEMBERSHIP_STATUSES.ACTIVE,
            ...(isEmployee
              ? { user_id: { in: Array.from(empContext.permittedUserIds) } }
              : {}),
          },
          select: {
            user_id: true,
            job_title: true,
            users: { select: { id: true, name: true } },
          },
          orderBy: [{ users: { name: 'asc' } }],
          take: 25,
        }),
      ]);

    const deptMap = new Map();
    for (const row of [...memberTeams, ...managedTeams]) {
      const dept = row.teams?.departments;
      if (dept) {
        deptMap.set(dept.id.toString(), {
          id: formatGraphNodeId('department', dept.id),
          name: dept.name,
        });
      }
    }

    const visibleManager =
      reportingManager &&
      (!isEmployee ||
        empContext.permittedUserIds.has(reportingManager.user_id))
        ? {
            id: formatGraphNodeId('employee', reportingManager.users.id),
            name: reportingManager.users.name,
            jobTitle: reportingManager.job_title || null,
          }
        : null;

    return {
      node,
      details: {
        type: 'employee',
        name: record.users.name,
        ...(canSeeSecurityRoles(actor, dbId) ? { role: record.role } : {}),
        status: record.status,
        jobTitle: record.job_title || null,
        departments: Array.from(deptMap.values()),
        teams: memberTeams.map((t) => ({
          id: formatGraphNodeId('team', t.teams.id),
          name: t.teams.name,
        })),
        teamsManaged: managedTeams.map((t) => ({
          id: formatGraphNodeId('team', t.teams.id),
          name: t.teams.name,
        })),
        reportingManager: visibleManager,
        directReports: directReports.map((r) => ({
          id: formatGraphNodeId('employee', r.users.id),
          name: r.users.name,
          jobTitle: r.job_title || null,
        })),
      },
    };
  }

  return {
    node,
    details: {
      type: 'task',
      title: record.title,
      status: record.status,
      priority: record.priority,
      dueDate: record.due_date ? record.due_date.toISOString().slice(0, 10) : null,
      clientName: record.clients?.name || null,
    },
  };
};

export {
  getGraphOverview,
  getOrganizationGraphOverview,
  expandOrganizationDepartment,
  expandOrganizationTeam,
  expandOrganizationEmployee,
  getGraphNode,
  getGraphNodeNeighbors,
  getGraphNodeDetails,
};
