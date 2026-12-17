import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import {
  getAccessTokenExpiresIn,
  getRefreshTokenTtlMs,
} from '../config/env.js';
import {
  generateOpaqueToken,
  hashRefreshToken,
  signAccessToken,
} from '../utils/tokens.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

const BCRYPT_ROUNDS = 12;

const sanitizeUser = (user, agency, membership) => ({
  id: user.id.toString(),
  agency_id: user.agency_id.toString(),
  name: user.name,
  email: user.email,
  role: membership?.role || user.role,
  membership_status: membership?.status || 'ACTIVE',
  email_verified: Boolean(user.email_verified),
  created_at: user.created_at,
  ...(agency && {
    agency: {
      id: agency.id.toString(),
      name: agency.name,
    },
  }),
});

const createSessionAndAccessToken = async (
  tx,
  { user, membership, context = {} }
) => {
  const rawRefreshToken = generateOpaqueToken(48);
  const tokenHash = hashRefreshToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + getRefreshTokenTtlMs());

  const session = await tx.sessions.create({
    data: {
      family_id: crypto.randomUUID(),
      user_id: user.id,
      agency_id: user.agency_id,
      token_hash: tokenHash,
      user_agent: context.userAgent || null,
      ip_address: context.ipAddress || null,
      expires_at: expiresAt,
    },
  });

  const accessToken = signAccessToken({
    userId: user.id,
    agencyId: user.agency_id,
    role: membership.role,
    sessionId: session.id,
  });

  return { accessToken, rawRefreshToken, session };
};

const registerAgencyAndAdmin = async ({
  agencyName,
  name,
  email,
  password,
  context = {},
}) => {
  const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const result = await prisma.$transaction(async (tx) => {
    const agency = await tx.agencies.create({
      data: { name: agencyName },
    });

    const user = await tx.users.create({
      data: {
        agency_id: agency.id,
        name,
        email,
        password_hash,
        role: 'ADMIN',
        email_verified: false,
      },
    });

    const membership = await tx.agency_memberships.create({
      data: {
        user_id: user.id,
        agency_id: agency.id,
        role: 'ADMIN',
        status: 'ACTIVE',
      },
    });

    const { accessToken, rawRefreshToken } = await createSessionAndAccessToken(
      tx,
      { user, membership, context }
    );

    return { agency, user, membership, accessToken, rawRefreshToken };
  });

  await logSecurityEvent({
    eventType: 'AGENCY_REGISTERED',
    agencyId: result.agency.id,
    userId: result.user.id,
    ipAddress: context.ipAddress,
  });

  return {
    accessToken: result.accessToken,
    token: result.accessToken,
    expiresIn: getAccessTokenExpiresIn(),
    refreshToken: result.rawRefreshToken,
    user: sanitizeUser(result.user, result.agency, result.membership),
  };
};

const login = async ({ email, password, agencyId, context = {} }) => {
  const where = { email };
  if (agencyId) {
    where.agency_id = BigInt(agencyId);
  }

  const candidates = await prisma.users.findMany({
    where,
    include: {
      agencies: true,
      agency_memberships: true,
    },
  });

  const matches = [];
  for (const user of candidates) {
    const isValid = await bcrypt.compare(password, user.password_hash);
    if (isValid) {
      matches.push(user);
    }
  }

  if (matches.length === 0) {
    await logSecurityEvent({
      eventType: 'LOGIN_FAILED',
      agencyId: agencyId ? BigInt(agencyId) : null,
      ipAddress: context.ipAddress,
    });
    throw createHttpError(401, 'Invalid email or password');
  }

  if (matches.length > 1) {
    throw createHttpError(
      409,
      'Multiple agencies match this account; please specify agencyId'
    );
  }

  const user = matches[0];
  const membership = user.agency_memberships.find(
    (m) => m.agency_id === user.agency_id
  );

  if (!membership || membership.status !== 'ACTIVE') {
    await logSecurityEvent({
      eventType: 'LOGIN_BLOCKED_INACTIVE_MEMBERSHIP',
      agencyId: user.agency_id,
      userId: user.id,
      ipAddress: context.ipAddress,
    });
    throw createHttpError(403, 'Agency membership is suspended or inactive');
  }

  const { accessToken, rawRefreshToken } = await prisma.$transaction((tx) =>
    createSessionAndAccessToken(tx, { user, membership, context })
  );

  await logSecurityEvent({
    eventType: 'LOGIN_SUCCESS',
    agencyId: user.agency_id,
    userId: user.id,
    ipAddress: context.ipAddress,
  });

  return {
    accessToken,
    token: accessToken,
    expiresIn: getAccessTokenExpiresIn(),
    refreshToken: rawRefreshToken,
    user: sanitizeUser(user, user.agencies, membership),
  };
};

const refreshSession = async ({ rawRefreshToken, context = {} }) => {
  if (!rawRefreshToken) {
    throw createHttpError(401, 'Refresh token is required');
  }

  const tokenHash = hashRefreshToken(rawRefreshToken);
  const now = new Date();

  const outcome = await prisma.$transaction(async (tx) => {
    const session = await tx.sessions.findUnique({
      where: { token_hash: tokenHash },
    });

    if (!session) {
      return { status: 'INVALID' };
    }

    if (session.revoked_at !== null || session.used_at !== null) {
      await tx.sessions.updateMany({
        where: { family_id: session.family_id, revoked_at: null },
        data: { revoked_at: now, revoke_reason: 'TOKEN_REUSE_DETECTED' },
      });
      return {
        status: 'REUSE',
        familyId: session.family_id,
        userId: session.user_id,
        agencyId: session.agency_id,
      };
    }

    if (session.expires_at <= now) {
      await tx.sessions.updateMany({
        where: { id: session.id, revoked_at: null },
        data: { revoked_at: now, revoke_reason: 'EXPIRED' },
      });
      return { status: 'EXPIRED' };
    }

    const claimed = await tx.sessions.updateMany({
      where: {
        id: session.id,
        used_at: null,
        revoked_at: null,
        expires_at: { gt: now },
      },
      data: { used_at: now },
    });

    if (claimed.count === 0) {
      await tx.sessions.updateMany({
        where: { family_id: session.family_id, revoked_at: null },
        data: { revoked_at: now, revoke_reason: 'CONCURRENT_REFRESH_DETECTED' },
      });
      return {
        status: 'REUSE',
        familyId: session.family_id,
        userId: session.user_id,
        agencyId: session.agency_id,
      };
    }

    const user = await tx.users.findFirst({
      where: { id: session.user_id, agency_id: session.agency_id },
      include: {
        agencies: true,
        agency_memberships: {
          where: { agency_id: session.agency_id },
        },
      },
    });

    const membership = user?.agency_memberships?.[0];
    if (!user || !membership || membership.status !== 'ACTIVE') {
      await tx.sessions.updateMany({
        where: { family_id: session.family_id, revoked_at: null },
        data: { revoked_at: now, revoke_reason: 'MEMBERSHIP_INACTIVE' },
      });
      return { status: 'INACTIVE_MEMBERSHIP' };
    }

    const newRawRefreshToken = generateOpaqueToken(48);
    const newTokenHash = hashRefreshToken(newRawRefreshToken);
    const newExpiresAt = new Date(Date.now() + getRefreshTokenTtlMs());

    const nextSession = await tx.sessions.create({
      data: {
        family_id: session.family_id,
        user_id: user.id,
        agency_id: user.agency_id,
        token_hash: newTokenHash,
        user_agent: context.userAgent || null,
        ip_address: context.ipAddress || null,
        expires_at: newExpiresAt,
      },
    });

    await tx.sessions.update({
      where: { id: session.id },
      data: { replaced_by_id: nextSession.id },
    });

    const accessToken = signAccessToken({
      userId: user.id,
      agencyId: user.agency_id,
      role: membership.role,
      sessionId: nextSession.id,
    });

    return {
      status: 'OK',
      accessToken,
      rawRefreshToken: newRawRefreshToken,
      user,
      membership,
    };
  });

  if (outcome.status === 'INVALID') {
    throw createHttpError(401, 'Invalid refresh token');
  }

  if (outcome.status === 'EXPIRED') {
    throw createHttpError(401, 'Refresh token expired');
  }

  if (outcome.status === 'REUSE') {
    await logSecurityEvent({
      eventType: 'REFRESH_TOKEN_REUSE_DETECTED',
      agencyId: outcome.agencyId,
      userId: outcome.userId,
      ipAddress: context.ipAddress,
      metadata: { familyId: outcome.familyId },
    });
    throw createHttpError(401, 'Refresh token reuse detected; session revoked');
  }

  if (outcome.status === 'INACTIVE_MEMBERSHIP') {
    throw createHttpError(403, 'Agency membership is suspended or inactive');
  }

  return {
    accessToken: outcome.accessToken,
    token: outcome.accessToken,
    expiresIn: getAccessTokenExpiresIn(),
    refreshToken: outcome.rawRefreshToken,
    user: sanitizeUser(outcome.user, outcome.user.agencies, outcome.membership),
  };
};

const logoutSession = async ({ rawRefreshToken, sessionId, context = {} }) => {
  const now = new Date();
  let revokedSession = null;

  if (rawRefreshToken) {
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const session = await prisma.sessions.findUnique({
      where: { token_hash: tokenHash },
    });
    if (session && !session.revoked_at) {
      await prisma.sessions.update({
        where: { id: session.id },
        data: { revoked_at: now, revoke_reason: 'USER_LOGOUT' },
      });
      revokedSession = session;
    }
  } else if (sessionId) {
    const session = await prisma.sessions.findUnique({
      where: { id: BigInt(sessionId) },
    });
    if (session && !session.revoked_at) {
      await prisma.sessions.update({
        where: { id: session.id },
        data: { revoked_at: now, revoke_reason: 'USER_LOGOUT' },
      });
      revokedSession = session;
    }
  }

  if (revokedSession) {
    await logSecurityEvent({
      eventType: 'LOGOUT',
      agencyId: revokedSession.agency_id,
      userId: revokedSession.user_id,
      ipAddress: context.ipAddress,
    });
  }
};

const logoutAllSessions = async ({ userId, agencyId, context = {} }) => {
  const now = new Date();
  const result = await prisma.sessions.updateMany({
    where: {
      user_id: userId,
      agency_id: agencyId,
      revoked_at: null,
    },
    data: {
      revoked_at: now,
      revoke_reason: 'USER_LOGOUT_ALL',
    },
  });

  await logSecurityEvent({
    eventType: 'LOGOUT_ALL',
    agencyId,
    userId,
    ipAddress: context.ipAddress,
    metadata: { revokedCount: result.count },
  });

  return { revokedCount: result.count };
};

const getProfile = async (userId, agencyId) => {
  const user = await prisma.users.findFirst({
    where: {
      id: userId,
      agency_id: agencyId,
    },
    include: {
      agencies: true,
      agency_memberships: {
        where: { agency_id: agencyId },
      },
    },
  });

  if (!user) {
    throw createHttpError(404, 'User not found');
  }

  return sanitizeUser(user, user.agencies, user.agency_memberships?.[0]);
};

const getAgencyUsers = async (agencyId) => {
  const users = await prisma.users.findMany({
    where: { agency_id: agencyId },
    include: {
      agency_memberships: {
        where: { agency_id: agencyId },
      },
    },
    orderBy: { name: 'asc' },
  });

  return users.map((user) =>
    sanitizeUser(user, null, user.agency_memberships?.[0])
  );
};

const createAgencyUser = async (
  agencyId,
  { name, email, password, role = 'EMPLOYEE' },
  context = {}
) => {
  const existing = await prisma.users.findUnique({
    where: {
      agency_id_email: {
        agency_id: agencyId,
        email,
      },
    },
  });

  if (existing) {
    throw createHttpError(409, 'A user with this email already exists in the agency');
  }

  const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.users.create({
      data: {
        agency_id: agencyId,
        name,
        email,
        password_hash,
        role,
        email_verified: false,
      },
    });

    const membership = await tx.agency_memberships.create({
      data: {
        user_id: user.id,
        agency_id: agencyId,
        role,
        status: 'ACTIVE',
      },
    });

    return { user, membership };
  });

  await logSecurityEvent({
    eventType: 'AGENCY_USER_CREATED',
    agencyId,
    userId: created.user.id,
    ipAddress: context.ipAddress,
    metadata: { role },
  });

  return sanitizeUser(created.user, null, created.membership);
};

const updateMemberRole = async ({
  agencyId,
  targetUserId,
  actorUserId,
  role,
  context = {},
}) => {
  const membership = await prisma.agency_memberships.findUnique({
    where: {
      user_id_agency_id: {
        user_id: targetUserId,
        agency_id: agencyId,
      },
    },
    include: { users: true },
  });

  if (!membership) {
    throw createHttpError(404, 'User not found in this agency');
  }

  if (targetUserId === actorUserId && role !== 'ADMIN') {
    const otherAdmins = await prisma.agency_memberships.count({
      where: {
        agency_id: agencyId,
        role: 'ADMIN',
        status: 'ACTIVE',
        user_id: { not: actorUserId },
      },
    });
    if (otherAdmins === 0) {
      throw createHttpError(400, 'Cannot demote the last active agency admin');
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const updatedMembership = await tx.agency_memberships.update({
      where: { id: membership.id },
      data: { role, updated_at: new Date() },
    });

    const updatedUser = await tx.users.update({
      where: { id_agency_id: { id: targetUserId, agency_id: agencyId } },
      data: { role, updated_at: new Date() },
    });

    return { updatedUser, updatedMembership };
  });

  await logSecurityEvent({
    eventType: 'MEMBER_ROLE_UPDATED',
    agencyId,
    userId: actorUserId,
    ipAddress: context.ipAddress,
    metadata: { targetUserId: targetUserId.toString(), role },
  });

  return sanitizeUser(updated.updatedUser, null, updated.updatedMembership);
};

const updateMemberStatus = async ({
  agencyId,
  targetUserId,
  actorUserId,
  status,
  context = {},
}) => {
  if (targetUserId === actorUserId && status === 'SUSPENDED') {
    throw createHttpError(400, 'You cannot suspend your own membership');
  }

  const membership = await prisma.agency_memberships.findUnique({
    where: {
      user_id_agency_id: {
        user_id: targetUserId,
        agency_id: agencyId,
      },
    },
    include: { users: true },
  });

  if (!membership) {
    throw createHttpError(404, 'User not found in this agency');
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const updatedMembership = await tx.agency_memberships.update({
      where: { id: membership.id },
      data: { status, updated_at: now },
    });

    if (status === 'SUSPENDED') {
      await tx.sessions.updateMany({
        where: {
          user_id: targetUserId,
          agency_id: agencyId,
          revoked_at: null,
        },
        data: {
          revoked_at: now,
          revoke_reason: 'MEMBERSHIP_SUSPENDED',
        },
      });
    }

    return updatedMembership;
  });

  await logSecurityEvent({
    eventType: 'MEMBER_STATUS_UPDATED',
    agencyId,
    userId: actorUserId,
    ipAddress: context.ipAddress,
    metadata: { targetUserId: targetUserId.toString(), status },
  });

  return sanitizeUser(membership.users, null, updated);
};

export {
  registerAgencyAndAdmin,
  login,
  refreshSession,
  logoutSession,
  logoutAllSessions,
  getProfile,
  getAgencyUsers,
  createAgencyUser,
  updateMemberRole,
  updateMemberStatus,
  sanitizeUser,
};
