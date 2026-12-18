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

const getEmployeeTeamScopes = async (agencyId, userId) => {
  const [memberRows, managerRows] = await Promise.all([
    prisma.team_memberships.findMany({
      where: {
        agency_id: agencyId,
        user_id: userId,
        status: MEMBERSHIP_STATUSES.ACTIVE,
        teams: { status: 'ACTIVE' },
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
        teams: { status: 'ACTIVE' },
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
        departments: { select: { id: true, name: true } },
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
      const sharedTeam = await prisma.team_memberships.findFirst({
        where: {
          agency_id: agencyId,
          user_id: dbId,
          status: MEMBERSHIP_STATUSES.ACTIVE,
          teams: {
            status: 'ACTIVE',
            OR: [
              {
                team_memberships: {
                  some: {
                    agency_id: agencyId,
                    user_id: actor.userId,
                    status: MEMBERSHIP_STATUSES.ACTIVE,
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
            ],
          },
        },
        select: { id: true },
      });
      if (!sharedTeam) {
        throw createHttpError(
          403,
          'You do not have access to this employee node'
        );
      }
    }
    return {
      entityType,
      dbId,
      node: {
        id: nodeId,
        entityType: 'employee',
        label: membership.users.name,
        meta: {
          role: membership.role,
          status: membership.status,
          jobTitle: membership.job_title || null,
          expandable: true,
        },
      },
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
                    select: { role: true, job_title: true, status: true },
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
                    select: { role: true, job_title: true, status: true },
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
      const eid = formatGraphNodeId('employee', mgr.users.id);
      if (
        builder.addNode({
          id: eid,
          entityType: 'employee',
          label: mgr.users.name,
          meta: {
            role: mgr.users.agency_memberships?.role || null,
            jobTitle: mgr.users.agency_memberships?.job_title || null,
            expandable: true,
          },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: eid,
          relationshipType: 'TEAM_MANAGED_BY',
          label: 'managed by',
        });
      }
    }

    for (const mem of members) {
      const eid = formatGraphNodeId('employee', mem.users.id);
      if (
        builder.addNode({
          id: eid,
          entityType: 'employee',
          label: mem.users.name,
          meta: {
            role: mem.users.agency_memberships?.role || null,
            jobTitle: mem.users.agency_memberships?.job_title || null,
            expandable: true,
          },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: eid,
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
      const eid = formatGraphNodeId('employee', owner.users.id);
      if (
        builder.addNode({
          id: eid,
          entityType: 'employee',
          label: owner.users.name,
          meta: {
            role: owner.role,
            jobTitle: owner.job_title || null,
            expandable: true,
          },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: eid,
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
                role: true,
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
                role: true,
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
      const mid = formatGraphNodeId('employee', managerNode.users.id);
      if (
        builder.addNode({
          id: mid,
          entityType: 'employee',
          label: managerNode.users.name,
          meta: {
            role: managerNode.role,
            jobTitle: managerNode.job_title || null,
            expandable: true,
          },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: mid,
          relationshipType: 'REPORTS_TO',
          label: 'reports to',
        });
      }
    }

    for (const rep of directReports) {
      const rid = formatGraphNodeId('employee', rep.users.id);
      if (
        builder.addNode({
          id: rid,
          entityType: 'employee',
          label: rep.users.name,
          meta: {
            role: rep.role,
            jobTitle: rep.job_title || null,
            expandable: true,
          },
        })
      ) {
        builder.addEdge({
          source: rid,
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
              role: true,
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
      const eid = formatGraphNodeId('employee', assignee.users.id);
      if (
        builder.addNode({
          id: eid,
          entityType: 'employee',
          label: assignee.users.name,
          meta: {
            role: assignee.role,
            jobTitle: assignee.job_title || null,
            expandable: true,
          },
        })
      ) {
        builder.addEdge({
          source: anchorId,
          target: eid,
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

  if (entityType === 'agency') {
    const [departmentCount, activeTeamCount, activeClientCount] =
      await Promise.all([
        prisma.departments.count({
          where: { agency_id: agencyId, status: 'ACTIVE' },
        }),
        prisma.teams.count({
          where: { agency_id: agencyId, status: 'ACTIVE' },
        }),
        prisma.clients.count({
          where: buildAccessibleClientsWhere(agencyId, actor),
        }),
      ]);
    return {
      node,
      details: {
        type: 'agency',
        name: record.name,
        departmentCount,
        activeTeamCount,
        accessibleClientCount: activeClientCount,
      },
    };
  }

  if (entityType === 'department') {
    return {
      node,
      details: {
        type: 'department',
        name: record.name,
        description: record.description || null,
        status: record.status,
        activeTeamCount: record._count.teams,
      },
    };
  }

  if (entityType === 'team') {
    const [clientCount, managerRows] = await Promise.all([
      prisma.client_team_memberships.count({
        where: {
          agency_id: agencyId,
          team_id: dbId,
          status: CLIENT_TEAM_STATUSES.ACTIVE,
          clients: buildAccessibleClientsWhere(agencyId, actor),
        },
      }),
      prisma.team_managers.findMany({
        where: { agency_id: agencyId, team_id: dbId },
        select: { users: { select: { id: true, name: true } } },
        take: 10,
      }),
    ]);
    return {
      node,
      details: {
        type: 'team',
        name: record.name,
        description: record.description || null,
        status: record.status,
        departmentName: record.departments?.name || null,
        activeMemberCount: record._count.team_memberships,
        accessibleClientCount: clientCount,
        managers: managerRows.map((m) => m.users.name),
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
    const teamCount = await prisma.team_memberships.count({
      where: {
        agency_id: agencyId,
        user_id: dbId,
        status: MEMBERSHIP_STATUSES.ACTIVE,
        teams: { status: 'ACTIVE' },
      },
    });
    return {
      node,
      details: {
        type: 'employee',
        name: record.users.name,
        role: record.role,
        status: record.status,
        jobTitle: record.job_title || null,
        activeTeamCount: teamCount,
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
  getGraphNode,
  getGraphNodeNeighbors,
  getGraphNodeDetails,
};
