import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import { ROLES, MEMBERSHIP_STATUSES } from '../config/permissions.js';
import { recordActivity } from './activity.service.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

const MAX_RECURSION_DEPTH = 100;

const canSeeEmails = (actor, targetUserId = null) =>
  actor?.role === ROLES.ADMIN ||
  actor?.role === ROLES.MANAGER ||
  (targetUserId !== null && actor?.userId === targetUserId);

const assertHierarchyUserReadable = (targetUserId, actor) => {
  if (actor?.role === ROLES.EMPLOYEE && targetUserId !== actor.userId) {
    throw createHttpError(
      403,
      'You can only view your own reporting hierarchy details'
    );
  }
};

const assertValidManagerMembership = (managerMembership) => {
  if (managerMembership.status !== MEMBERSHIP_STATUSES.ACTIVE) {
    throw createHttpError(
      400,
      'Cannot assign a suspended user as a reporting manager'
    );
  }

  if (
    managerMembership.role !== ROLES.ADMIN &&
    managerMembership.role !== ROLES.MANAGER
  ) {
    throw createHttpError(
      400,
      'Only active ADMIN or MANAGER members can be assigned as reporting managers'
    );
  }
};

const assertNoCircularReporting = async (
  tx,
  agencyId,
  subjectMembershipId,
  targetManagerMembershipId
) => {
  const conflict = await tx.$queryRaw`
    WITH RECURSIVE ancestors AS (
      SELECT id, reports_to_membership_id, ARRAY[id] AS path, 0 AS depth
      FROM agency_memberships
      WHERE id = ${targetManagerMembershipId} AND agency_id = ${agencyId}
      UNION ALL
      SELECT m.id, m.reports_to_membership_id, a.path || m.id, a.depth + 1
      FROM agency_memberships m
      INNER JOIN ancestors a
        ON m.id = a.reports_to_membership_id
       AND m.agency_id = ${agencyId}
      WHERE NOT (m.id = ANY(a.path))
        AND a.depth < ${MAX_RECURSION_DEPTH}
    )
    SELECT id FROM ancestors WHERE id = ${subjectMembershipId} LIMIT 1
  `;

  if (Array.isArray(conflict) && conflict.length > 0) {
    throw createHttpError(
      400,
      'Circular reporting relationship detected: assignment would create a loop'
    );
  }
};

const hydrateMembershipOrgDetails = async (
  agencyId,
  memberships,
  actor = null
) => {
  if (!memberships || memberships.length === 0) return [];

  const userIds = Array.from(new Set(memberships.map((m) => m.user_id)));
  const parentIds = Array.from(
    new Set(memberships.map((m) => m.reports_to_membership_id).filter(Boolean))
  );

  const [teamMemberRows, teamManagerRows, parentMemberships] = await Promise.all([
    prisma.team_memberships.findMany({
      where: {
        agency_id: agencyId,
        user_id: { in: userIds },
        status: { not: 'REMOVED' },
      },
      include: {
        teams: {
          include: {
            departments: {
              select: { id: true, name: true, status: true },
            },
          },
        },
      },
    }),
    prisma.team_managers.findMany({
      where: {
        agency_id: agencyId,
        user_id: { in: userIds },
      },
      include: {
        teams: {
          include: {
            departments: {
              select: { id: true, name: true, status: true },
            },
          },
        },
      },
    }),
    parentIds.length > 0
      ? prisma.agency_memberships.findMany({
          where: {
            agency_id: agencyId,
            id: { in: parentIds },
          },
          include: {
            users: { select: { id: true, name: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  const parentMap = new Map(
    parentMemberships.map((p) => [
      p.id.toString(),
      {
        membership_id: p.id.toString(),
        user_id: p.user_id.toString(),
        name: p.users?.name || 'Manager',
        job_title: p.job_title ?? null,
        role: p.role,
        status: p.status,
      },
    ])
  );

  const teamsByUser = new Map();
  const deptsByUser = new Map();

  const attachOrg = (userId, team, membershipType) => {
    if (!team) return;
    const key = userId.toString();
    if (!teamsByUser.has(key)) teamsByUser.set(key, new Map());
    if (!deptsByUser.has(key)) deptsByUser.set(key, new Map());

    const teamMap = teamsByUser.get(key);
    const existingTeam = teamMap.get(team.id.toString());
    if (!existingTeam) {
      teamMap.set(team.id.toString(), {
        id: team.id.toString(),
        name: team.name,
        status: team.status,
        department_id: team.department_id.toString(),
        department_name: team.departments?.name || null,
        relation: membershipType,
      });
    } else if (membershipType === 'manager' && existingTeam.relation !== 'manager') {
      existingTeam.relation = 'member+manager';
    }

    if (team.departments) {
      deptsByUser.get(key).set(team.departments.id.toString(), {
        id: team.departments.id.toString(),
        name: team.departments.name,
        status: team.departments.status,
      });
    }
  };

  for (const tm of teamMemberRows) {
    attachOrg(tm.user_id, tm.teams, 'member');
  }
  for (const mgr of teamManagerRows) {
    attachOrg(mgr.user_id, mgr.teams, 'manager');
  }

  return memberships.map((m) => {
    const key = m.user_id.toString();
    const showEmail = canSeeEmails(actor, m.user_id);
    const parentInfo = m.reports_to_membership_id
      ? parentMap.get(m.reports_to_membership_id.toString()) || null
      : null;

    return {
      membership_id: m.id.toString(),
      user_id: key,
      agency_id: m.agency_id.toString(),
      name: m.users?.name || 'Member',
      ...(showEmail && m.users?.email ? { email: m.users.email } : {}),
      role: m.role,
      status: m.status,
      job_title: m.job_title ?? null,
      reports_to_membership_id: m.reports_to_membership_id
        ? m.reports_to_membership_id.toString()
        : null,
      reports_to_user_id: parentInfo ? parentInfo.user_id : null,
      reports_to: parentInfo,
      direct_reports_count: m._count?.direct_reports ?? 0,
      teams: teamsByUser.has(key)
        ? Array.from(teamsByUser.get(key).values())
        : [],
      departments: deptsByUser.has(key)
        ? Array.from(deptsByUser.get(key).values())
        : [],
      created_at: m.created_at ? m.created_at.toISOString() : null,
      updated_at: m.updated_at ? m.updated_at.toISOString() : null,
    };
  });
};

const fetchAncestorMembershipIds = async (agencyId, startMembershipId) => {
  const rows = await prisma.$queryRaw`
    WITH RECURSIVE ancestors AS (
      SELECT id, reports_to_membership_id, ARRAY[id] AS path, 0 AS depth
      FROM agency_memberships
      WHERE id = ${startMembershipId} AND agency_id = ${agencyId}
      UNION ALL
      SELECT m.id, m.reports_to_membership_id, a.path || m.id, a.depth + 1
      FROM agency_memberships m
      INNER JOIN ancestors a
        ON m.id = a.reports_to_membership_id
       AND m.agency_id = ${agencyId}
      WHERE NOT (m.id = ANY(a.path))
        AND a.depth < ${MAX_RECURSION_DEPTH}
    )
    SELECT id, depth FROM ancestors ORDER BY depth DESC
  `;
  return rows;
};

const assignOrChangeManager = async (
  agencyId,
  targetUserId,
  managerUserId,
  actor,
  context = {},
  { requireUnassigned = false } = {}
) => {
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM agencies WHERE id = ${agencyId} FOR UPDATE`;

    const subjectMembership = await tx.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: targetUserId,
          agency_id: agencyId,
        },
      },
      include: {
        users: { select: { id: true, name: true, email: true } },
      },
    });

    if (!subjectMembership) {
      throw createHttpError(404, 'User not found in this agency');
    }

    if (subjectMembership.status !== MEMBERSHIP_STATUSES.ACTIVE) {
      throw createHttpError(
        400,
        'Cannot update reporting manager for a suspended membership'
      );
    }

    if (requireUnassigned && subjectMembership.reports_to_membership_id !== null) {
      throw createHttpError(
        409,
        'User already has a reporting manager; use change manager instead'
      );
    }

    const previousManagerMembershipId =
      subjectMembership.reports_to_membership_id;
    let previousManagerInfo = null;
    if (previousManagerMembershipId) {
      previousManagerInfo = await tx.agency_memberships.findUnique({
        where: { id: previousManagerMembershipId },
        include: { users: { select: { id: true, name: true } } },
      });
    }

    let nextManagerMembership = null;
    if (managerUserId !== null) {
      if (targetUserId === managerUserId) {
        throw createHttpError(400, 'A user cannot report to themselves');
      }

      nextManagerMembership = await tx.agency_memberships.findUnique({
        where: {
          user_id_agency_id: {
            user_id: managerUserId,
            agency_id: agencyId,
          },
        },
        include: {
          users: { select: { id: true, name: true, email: true } },
        },
      });

      if (!nextManagerMembership) {
        throw createHttpError(404, 'Reporting manager not found in this agency');
      }

      assertValidManagerMembership(nextManagerMembership);

      await assertNoCircularReporting(
        tx,
        agencyId,
        subjectMembership.id,
        nextManagerMembership.id
      );
    }

    const nextManagerMembershipId = nextManagerMembership
      ? nextManagerMembership.id
      : null;

    const saved = await tx.agency_memberships.update({
      where: { id: subjectMembership.id },
      data: {
        reports_to_membership_id: nextManagerMembershipId,
        updated_at: now,
      },
      include: {
        users: { select: { id: true, name: true, email: true } },
        _count: { select: { direct_reports: true } },
      },
    });

    const isRemoving =
      previousManagerMembershipId !== null && nextManagerMembershipId === null;
    const isInitialAssign =
      previousManagerMembershipId === null && nextManagerMembershipId !== null;
    const eventAction = isRemoving
      ? 'REPORTING_MANAGER_REMOVED'
      : isInitialAssign
      ? 'REPORTING_MANAGER_ASSIGNED'
      : 'REPORTING_MANAGER_CHANGED';

    const subjectName = subjectMembership.users?.name || 'Employee';
    const prevName = previousManagerInfo?.users?.name || 'Unassigned';
    const nextName = nextManagerMembership?.users?.name || 'None (Root)';

    if (previousManagerMembershipId !== nextManagerMembershipId) {
      await recordActivity(tx, {
        agencyId,
        clientId: null,
        actor,
        action: eventAction,
        category: 'hierarchy',
        entityType: 'agency_membership',
        entityId: saved.id,
        description: isRemoving
          ? `Removed reporting manager for ${subjectName}`
          : isInitialAssign
          ? `Assigned ${nextName} as reporting manager for ${subjectName}`
          : `Changed reporting manager for ${subjectName} from ${prevName} to ${nextName}`,
        metadata: {
          affectedUserId: targetUserId.toString(),
          affectedUserName: subjectName,
          previousManagerUserId: previousManagerInfo
            ? previousManagerInfo.user_id.toString()
            : null,
          previousManagerName: previousManagerInfo ? prevName : null,
          newManagerUserId: nextManagerMembership
            ? nextManagerMembership.user_id.toString()
            : null,
          newManagerName: nextManagerMembership ? nextName : null,
        },
      });
    }

    return {
      saved,
      eventAction,
      changed: previousManagerMembershipId !== nextManagerMembershipId,
    };
  });

  if (updated.changed) {
    await logSecurityEvent({
      eventType: updated.eventAction,
      agencyId,
      userId: actor?.userId || null,
      ipAddress: context.ipAddress,
      metadata: {
        targetUserId: targetUserId.toString(),
        managerUserId: managerUserId !== null ? managerUserId.toString() : null,
      },
    });
  }

  const hydrated = await hydrateMembershipOrgDetails(
    agencyId,
    [updated.saved],
    actor
  );
  return hydrated[0];
};

const removeReportingManager = async (
  agencyId,
  targetUserId,
  actor,
  context = {}
) => {
  const existing = await prisma.agency_memberships.findUnique({
    where: {
      user_id_agency_id: {
        user_id: targetUserId,
        agency_id: agencyId,
      },
    },
    select: { id: true, reports_to_membership_id: true },
  });

  if (!existing) {
    throw createHttpError(404, 'User not found in this agency');
  }

  if (existing.reports_to_membership_id === null) {
    throw createHttpError(
      400,
      'User does not currently have a reporting manager'
    );
  }

  return assignOrChangeManager(agencyId, targetUserId, null, actor, context, {
    requireUnassigned: false,
  });
};

const reassignDirectReports = async (
  agencyId,
  fromUserId,
  toUserId,
  actor,
  context = {}
) => {
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM agencies WHERE id = ${agencyId} FOR UPDATE`;

    const fromMembership = await tx.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: fromUserId,
          agency_id: agencyId,
        },
      },
      include: { users: { select: { id: true, name: true } } },
    });

    if (!fromMembership) {
      throw createHttpError(404, 'Source manager not found in this agency');
    }

    const directReports = await tx.agency_memberships.findMany({
      where: {
        agency_id: agencyId,
        reports_to_membership_id: fromMembership.id,
      },
      select: { id: true, user_id: true },
    });

    if (directReports.length === 0) {
      return {
        reassignedCount: 0,
        fromUserId: fromUserId.toString(),
        toUserId: toUserId !== null ? toUserId.toString() : null,
      };
    }

    let toMembership = null;
    if (toUserId !== null) {
      if (toUserId === fromUserId) {
        throw createHttpError(
          400,
          'Cannot reassign direct reports to the same manager'
        );
      }

      toMembership = await tx.agency_memberships.findUnique({
        where: {
          user_id_agency_id: {
            user_id: toUserId,
            agency_id: agencyId,
          },
        },
        include: { users: { select: { id: true, name: true } } },
      });

      if (!toMembership) {
        throw createHttpError(404, 'Target manager not found in this agency');
      }

      assertValidManagerMembership(toMembership);

      await assertNoCircularReporting(
        tx,
        agencyId,
        fromMembership.id,
        toMembership.id
      );
    }

    const updateRes = await tx.agency_memberships.updateMany({
      where: {
        agency_id: agencyId,
        reports_to_membership_id: fromMembership.id,
      },
      data: {
        reports_to_membership_id: toMembership ? toMembership.id : null,
        updated_at: now,
      },
    });

    const fromName = fromMembership.users?.name || 'Manager';
    const toName = toMembership?.users?.name || 'Root level';

    await recordActivity(tx, {
      agencyId,
      clientId: null,
      actor,
      action: 'REPORTING_SUBTREE_REASSIGNED',
      category: 'hierarchy',
      entityType: 'agency_membership',
      entityId: fromMembership.id,
      description: `Reassigned ${updateRes.count} direct report(s) from ${fromName} to ${toName}`,
      metadata: {
        fromUserId: fromUserId.toString(),
        toUserId: toUserId !== null ? toUserId.toString() : null,
        reassignedCount: updateRes.count,
      },
    });

    return {
      reassignedCount: updateRes.count,
      fromUserId: fromUserId.toString(),
      toUserId: toUserId !== null ? toUserId.toString() : null,
    };
  });

  if (result.reassignedCount > 0) {
    await logSecurityEvent({
      eventType: 'REPORTING_SUBTREE_REASSIGNED',
      agencyId,
      userId: actor?.userId || null,
      ipAddress: context.ipAddress,
      metadata: result,
    });
  }

  return result;
};

const updateJobTitle = async (
  agencyId,
  targetUserId,
  jobTitle,
  actor,
  context = {}
) => {
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM agencies WHERE id = ${agencyId} FOR UPDATE`;

    const existing = await tx.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: targetUserId,
          agency_id: agencyId,
        },
      },
      include: {
        users: { select: { id: true, name: true, email: true } },
      },
    });

    if (!existing) {
      throw createHttpError(404, 'User not found in this agency');
    }

    const updated = await tx.agency_memberships.update({
      where: { id: existing.id },
      data: {
        job_title: jobTitle,
        updated_at: now,
      },
      include: {
        users: { select: { id: true, name: true, email: true } },
        _count: { select: { direct_reports: true } },
      },
    });

    if ((existing.job_title ?? null) !== (jobTitle ?? null)) {
      await recordActivity(tx, {
        agencyId,
        clientId: null,
        actor,
        action: 'JOB_TITLE_UPDATED',
        category: 'hierarchy',
        entityType: 'agency_membership',
        entityId: updated.id,
        description: `Updated job title for ${existing.users?.name || 'Member'} to ${
          jobTitle || 'Unassigned'
        }`,
        metadata: {
          affectedUserId: targetUserId.toString(),
          previousJobTitle: existing.job_title ?? null,
          newJobTitle: jobTitle ?? null,
        },
      });
    }

    return {
      updated,
      changed: (existing.job_title ?? null) !== (jobTitle ?? null),
    };
  });

  if (result.changed) {
    await logSecurityEvent({
      eventType: 'JOB_TITLE_UPDATED',
      agencyId,
      userId: actor?.userId || null,
      ipAddress: context.ipAddress,
      metadata: {
        targetUserId: targetUserId.toString(),
        jobTitle: jobTitle ?? null,
      },
    });
  }

  const hydrated = await hydrateMembershipOrgDetails(
    agencyId,
    [result.updated],
    actor
  );
  return hydrated[0];
};

const getDirectManager = async (agencyId, targetUserId, actor = null) => {
  assertHierarchyUserReadable(targetUserId, actor);

  const membership = await prisma.agency_memberships.findUnique({
    where: {
      user_id_agency_id: {
        user_id: targetUserId,
        agency_id: agencyId,
      },
    },
    select: { id: true, reports_to_membership_id: true },
  });

  if (!membership) {
    throw createHttpError(404, 'User not found in this agency');
  }

  if (!membership.reports_to_membership_id) {
    return null;
  }

  const managerMembership = await prisma.agency_memberships.findFirst({
    where: {
      id: membership.reports_to_membership_id,
      agency_id: agencyId,
    },
    include: {
      users: { select: { id: true, name: true, email: true } },
      _count: { select: { direct_reports: true } },
    },
  });

  if (!managerMembership) return null;

  const hydrated = await hydrateMembershipOrgDetails(
    agencyId,
    [managerMembership],
    actor
  );
  return hydrated[0] || null;
};

const getDirectReports = async (
  agencyId,
  targetUserId,
  { page = 1, limit = 20 } = {},
  actor = null
) => {
  assertHierarchyUserReadable(targetUserId, actor);

  const managerMembership = await prisma.agency_memberships.findUnique({
    where: {
      user_id_agency_id: {
        user_id: targetUserId,
        agency_id: agencyId,
      },
    },
    select: { id: true },
  });

  if (!managerMembership) {
    throw createHttpError(404, 'User not found in this agency');
  }

  const skip = (page - 1) * limit;
  const where = {
    agency_id: agencyId,
    reports_to_membership_id: managerMembership.id,
  };

  const [rows, total] = await Promise.all([
    prisma.agency_memberships.findMany({
      where,
      include: {
        users: { select: { id: true, name: true, email: true } },
        _count: { select: { direct_reports: true } },
      },
      orderBy: [{ users: { name: 'asc' } }, { id: 'asc' }],
      skip,
      take: limit,
    }),
    prisma.agency_memberships.count({ where }),
  ]);

  const hydrated = await hydrateMembershipOrgDetails(agencyId, rows, actor);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    reports: hydrated,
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

const getAncestorsAndChain = async (agencyId, targetUserId, actor = null) => {
  assertHierarchyUserReadable(targetUserId, actor);

  const subject = await prisma.agency_memberships.findUnique({
    where: {
      user_id_agency_id: {
        user_id: targetUserId,
        agency_id: agencyId,
      },
    },
    select: { id: true },
  });

  if (!subject) {
    throw createHttpError(404, 'User not found in this agency');
  }

  const rawRows = await fetchAncestorMembershipIds(agencyId, subject.id);
  const orderedIds = rawRows.map((r) => r.id);

  const memberships = await prisma.agency_memberships.findMany({
    where: {
      agency_id: agencyId,
      id: { in: orderedIds },
    },
    include: {
      users: { select: { id: true, name: true, email: true } },
      _count: { select: { direct_reports: true } },
    },
  });

  const membershipMap = new Map(memberships.map((m) => [m.id.toString(), m]));
  const orderedMemberships = orderedIds
    .map((id) => membershipMap.get(id.toString()))
    .filter(Boolean);

  const hydrated = await hydrateMembershipOrgDetails(
    agencyId,
    orderedMemberships,
    actor
  );

  const ancestors = hydrated.slice(0, Math.max(0, hydrated.length - 1));
  return {
    ancestors,
    chain: hydrated,
  };
};

const getDescendants = async (
  agencyId,
  targetUserId,
  { max_depth: maxDepth = 50, limit = 200 } = {},
  actor = null
) => {
  assertHierarchyUserReadable(targetUserId, actor);

  const root = await prisma.agency_memberships.findUnique({
    where: {
      user_id_agency_id: {
        user_id: targetUserId,
        agency_id: agencyId,
      },
    },
    select: { id: true },
  });

  if (!root) {
    throw createHttpError(404, 'User not found in this agency');
  }

  const effectiveMaxDepth = Math.min(maxDepth, MAX_RECURSION_DEPTH);
  const fetchLimit = limit + 1;

  const cteRows = await prisma.$queryRaw`
    WITH RECURSIVE tree AS (
      SELECT id, reports_to_membership_id, ARRAY[id] AS path, 0 AS depth
      FROM agency_memberships
      WHERE id = ${root.id} AND agency_id = ${agencyId}
      UNION ALL
      SELECT m.id, m.reports_to_membership_id, tree.path || m.id, tree.depth + 1
      FROM agency_memberships m
      INNER JOIN tree
        ON m.reports_to_membership_id = tree.id
       AND m.agency_id = ${agencyId}
      WHERE NOT (m.id = ANY(tree.path))
        AND tree.depth < ${effectiveMaxDepth}
    )
    SELECT id, depth FROM tree WHERE depth > 0 ORDER BY depth ASC, id ASC LIMIT ${fetchLimit}
  `;

  const truncated = cteRows.length > limit;
  const boundedRows = truncated ? cteRows.slice(0, limit) : cteRows;
  const depthById = new Map(boundedRows.map((r) => [r.id.toString(), r.depth]));

  const memberships =
    boundedRows.length > 0
      ? await prisma.agency_memberships.findMany({
          where: {
            agency_id: agencyId,
            id: { in: boundedRows.map((r) => r.id) },
          },
          include: {
            users: { select: { id: true, name: true, email: true } },
            _count: { select: { direct_reports: true } },
          },
        })
      : [];

  const membershipMap = new Map(memberships.map((m) => [m.id.toString(), m]));
  const ordered = boundedRows
    .map((r) => membershipMap.get(r.id.toString()))
    .filter(Boolean);

  const hydrated = await hydrateMembershipOrgDetails(agencyId, ordered, actor);

  return {
    descendants: hydrated.map((node) => ({
      ...node,
      depth: depthById.get(node.membership_id) ?? 1,
    })),
    truncated,
  };
};

const getUserHierarchyProfile = async (agencyId, targetUserId, actor = null) => {
  assertHierarchyUserReadable(targetUserId, actor);

  const [{ chain, ancestors }, directReportsPage] = await Promise.all([
    getAncestorsAndChain(agencyId, targetUserId, actor),
    getDirectReports(agencyId, targetUserId, { page: 1, limit: 20 }, actor),
  ]);

  const selfNode = chain[chain.length - 1] || null;
  const directManager =
    ancestors.length > 0 ? ancestors[ancestors.length - 1] : null;

  return {
    employee: selfNode,
    direct_manager: directManager,
    direct_reports: directReportsPage.reports,
    direct_reports_pagination: directReportsPage.pagination,
    ancestors,
    reporting_chain: chain,
  };
};

const buildHierarchyTreeNodes = (nodes) => {
  const nodeMap = new Map(nodes.map((n) => [n.membership_id, { ...n, children: [] }]));
  const roots = [];

  for (const node of nodeMap.values()) {
    const parentId = node.reports_to_membership_id;
    if (parentId && nodeMap.has(parentId)) {
      nodeMap.get(parentId).children.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
};

const getOrganizationHierarchy = async (
  agencyId,
  filters = {},
  actor = null
) => {
  const {
    search,
    department_id: departmentId,
    team_id: teamId,
    job_title: jobTitle,
    role,
    status,
    root_user_id: rootUserId,
    limit = 200,
  } = filters;

  if (actor?.role === ROLES.EMPLOYEE) {
    const selfMembership = await prisma.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: actor.userId,
          agency_id: agencyId,
        },
      },
      select: { id: true, reports_to_membership_id: true },
    });

    if (!selfMembership) {
      return { nodes: [], tree: [], total: 0, truncated: false };
    }

    const ancestorRows = await fetchAncestorMembershipIds(
      agencyId,
      selfMembership.id
    );
    const permittedIds = new Set(ancestorRows.map((r) => r.id));

    const peerRows = await prisma.agency_memberships.findMany({
      where: {
        agency_id: agencyId,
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
      select: { id: true },
    });

    for (const p of peerRows) {
      permittedIds.add(p.id);
    }

    const memberships = await prisma.agency_memberships.findMany({
      where: {
        agency_id: agencyId,
        id: { in: Array.from(permittedIds) },
      },
      include: {
        users: { select: { id: true, name: true, email: true } },
        _count: { select: { direct_reports: true } },
      },
      orderBy: [{ users: { name: 'asc' } }, { id: 'asc' }],
    });

    let nodes = await hydrateMembershipOrgDetails(agencyId, memberships, actor);
    if (search) {
      const q = search.toLowerCase();
      nodes = nodes.filter(
        (n) =>
          n.name.toLowerCase().includes(q) ||
          (n.job_title && n.job_title.toLowerCase().includes(q))
      );
    }

    return {
      nodes,
      tree: buildHierarchyTreeNodes(nodes),
      total: nodes.length,
      truncated: false,
      scope: 'permitted',
    };
  }

  let scopedMembershipIds = null;

  if (rootUserId) {
    const rootMembership = await prisma.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: BigInt(rootUserId),
          agency_id: agencyId,
        },
      },
      select: { id: true },
    });
    if (!rootMembership) {
      throw createHttpError(404, 'Root user not found in this agency');
    }
    const subtreeRows = await prisma.$queryRaw`
      WITH RECURSIVE tree AS (
        SELECT id, reports_to_membership_id, ARRAY[id] AS path, 0 AS depth
        FROM agency_memberships
        WHERE id = ${rootMembership.id} AND agency_id = ${agencyId}
        UNION ALL
        SELECT m.id, m.reports_to_membership_id, tree.path || m.id, tree.depth + 1
        FROM agency_memberships m
        INNER JOIN tree
          ON m.reports_to_membership_id = tree.id
         AND m.agency_id = ${agencyId}
        WHERE NOT (m.id = ANY(tree.path))
          AND tree.depth < ${MAX_RECURSION_DEPTH}
      )
      SELECT id FROM tree LIMIT ${limit}
    `;
    scopedMembershipIds = subtreeRows.map((r) => r.id);
  }

  let orgUserIdFilter = null;
  if (teamId || departmentId) {
    const teamWhere = {
      agency_id: agencyId,
      ...(teamId ? { id: BigInt(teamId) } : {}),
      ...(departmentId ? { department_id: BigInt(departmentId) } : {}),
    };
    const matchingTeams = await prisma.teams.findMany({
      where: teamWhere,
      select: { id: true },
    });
    const teamIds = matchingTeams.map((t) => t.id);
    if (teamIds.length === 0) {
      return { nodes: [], tree: [], total: 0, truncated: false, scope: 'agency' };
    }

    const [members, managers] = await Promise.all([
      prisma.team_memberships.findMany({
        where: {
          agency_id: agencyId,
          team_id: { in: teamIds },
          status: { not: 'REMOVED' },
        },
        select: { user_id: true },
      }),
      prisma.team_managers.findMany({
        where: {
          agency_id: agencyId,
          team_id: { in: teamIds },
        },
        select: { user_id: true },
      }),
    ]);

    const uidSet = new Set([
      ...members.map((m) => m.user_id),
      ...managers.map((m) => m.user_id),
    ]);
    orgUserIdFilter = Array.from(uidSet);
    if (orgUserIdFilter.length === 0) {
      return { nodes: [], tree: [], total: 0, truncated: false, scope: 'agency' };
    }
  }

  const where = {
    agency_id: agencyId,
    ...(scopedMembershipIds ? { id: { in: scopedMembershipIds } } : {}),
    ...(orgUserIdFilter ? { user_id: { in: orgUserIdFilter } } : {}),
    ...(role ? { role } : {}),
    ...(status ? { status } : {}),
    ...(jobTitle
      ? { job_title: { contains: jobTitle, mode: 'insensitive' } }
      : {}),
    ...(search
      ? {
          OR: [
            { users: { name: { contains: search, mode: 'insensitive' } } },
            { job_title: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.agency_memberships.findMany({
      where,
      include: {
        users: { select: { id: true, name: true, email: true } },
        _count: { select: { direct_reports: true } },
      },
      orderBy: [{ users: { name: 'asc' } }, { id: 'asc' }],
      take: limit,
    }),
    prisma.agency_memberships.count({ where }),
  ]);

  const nodes = await hydrateMembershipOrgDetails(agencyId, rows, actor);

  return {
    nodes,
    tree: buildHierarchyTreeNodes(nodes),
    total,
    truncated: total > nodes.length,
    scope: 'agency',
  };
};

const getDepartmentHierarchy = async (agencyId, departmentId, actor = null) => {
  const department = await prisma.departments.findFirst({
    where: { id: departmentId, agency_id: agencyId },
    select: { id: true, name: true, status: true },
  });

  if (!department) {
    throw createHttpError(404, 'Department not found');
  }

  if (actor?.role === ROLES.EMPLOYEE) {
    const memberInDept = await prisma.teams.findFirst({
      where: {
        agency_id: agencyId,
        department_id: departmentId,
        OR: [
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
        ],
      },
      select: { id: true },
    });
    if (!memberInDept) {
      throw createHttpError(
        403,
        'You can only view hierarchy for departments containing your teams'
      );
    }
  }

  const result = await getOrganizationHierarchy(
    agencyId,
    { department_id: departmentId.toString(), limit: 500 },
    actor
  );

  return {
    department: {
      id: department.id.toString(),
      name: department.name,
      status: department.status,
    },
    ...result,
  };
};

const getTeamHierarchy = async (agencyId, teamId, actor = null) => {
  const team = await prisma.teams.findFirst({
    where: { id: teamId, agency_id: agencyId },
    select: {
      id: true,
      name: true,
      status: true,
      department_id: true,
      departments: { select: { id: true, name: true } },
    },
  });

  if (!team) {
    throw createHttpError(404, 'Team not found');
  }

  if (actor?.role === ROLES.EMPLOYEE) {
    const [mem, mgr] = await Promise.all([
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

    if (!mem && !mgr) {
      throw createHttpError(403, 'You can only view hierarchy for teams you belong to');
    }
  }

  const result = await getOrganizationHierarchy(
    agencyId,
    { team_id: teamId.toString(), limit: 500 },
    actor
  );

  return {
    team: {
      id: team.id.toString(),
      name: team.name,
      status: team.status,
      department_id: team.department_id.toString(),
      department_name: team.departments?.name || null,
    },
    ...result,
  };
};

export {
  assignOrChangeManager,
  removeReportingManager,
  reassignDirectReports,
  updateJobTitle,
  getDirectManager,
  getDirectReports,
  getAncestorsAndChain,
  getDescendants,
  getUserHierarchyProfile,
  getOrganizationHierarchy,
  getDepartmentHierarchy,
  getTeamHierarchy,
};
