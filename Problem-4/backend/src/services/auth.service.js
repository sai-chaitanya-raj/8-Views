import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import {
  getAccessTokenExpiresIn,
  getRefreshTokenTtlMs,
  getPasswordResetTtlMs,
  getEmailVerifyTtlMs,
  getAppBaseUrl,
} from '../config/env.js';
import {
  generateOpaqueToken,
  hashRefreshToken,
  hashOneTimeToken,
  signAccessToken,
} from '../utils/tokens.js';
import {
  sendEmailVerification,
  sendPasswordReset,
  sendPasswordChangedNotification,
} from './email/email.service.js';
import {
  assertLoginAllowed,
  recordLoginFailure,
  recordLoginSuccess,
} from './loginProtection.service.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

const BCRYPT_ROUNDS = 12;

const sanitizeUser = (user, agency, membership) => {
  if (!membership) {
    throw createHttpError(403, 'Agency membership is suspended or inactive');
  }

  return {
    id: user.id.toString(),
    agency_id: user.agency_id.toString(),
    name: user.name,
    email: user.email,
    role: membership.role,
    membership_status: membership.status,
    job_title: membership.job_title ?? null,
    reports_to_membership_id: membership.reports_to_membership_id
      ? membership.reports_to_membership_id.toString()
      : null,
    email_verified: Boolean(user.email_verified),
    created_at: user.created_at,
    ...(agency && {
      agency: {
        id: agency.id.toString(),
        name: agency.name,
      },
    }),
  };
};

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

const issueAndSendEmailVerification = async (user, context = {}) => {
  const ttlMs = getEmailVerifyTtlMs();
  const expiresHours = Math.max(1, Math.round(ttlMs / (60 * 60 * 1000)));
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashOneTimeToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(Date.now() + ttlMs);

  const tokenRecord = await prisma.$transaction(async (tx) => {
    await tx.email_verification_tokens.updateMany({
      where: {
        user_id: user.id,
        agency_id: user.agency_id,
        used_at: null,
      },
      data: { used_at: now },
    });

    return tx.email_verification_tokens.create({
      data: {
        user_id: user.id,
        agency_id: user.agency_id,
        token_hash: tokenHash,
        expires_at: expiresAt,
      },
    });
  });

  const verifyUrl = `${getAppBaseUrl()}/verify-email?token=${encodeURIComponent(rawToken)}`;

  try {
    await sendEmailVerification({
      to: user.email,
      name: user.name,
      verifyUrl,
      expiresHours,
    });

    await logSecurityEvent({
      eventType: 'EMAIL_VERIFICATION_SENT',
      agencyId: user.agency_id,
      userId: user.id,
      ipAddress: context.ipAddress,
    });

    return true;
  } catch {
    await prisma.email_verification_tokens.update({
      where: { id: tokenRecord.id },
      data: { used_at: new Date() },
    });

    await logSecurityEvent({
      eventType: 'EMAIL_VERIFICATION_FAILED',
      agencyId: user.agency_id,
      userId: user.id,
      ipAddress: context.ipAddress,
    });

    return false;
  }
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

  await issueAndSendEmailVerification(result.user, context);

  return {
    accessToken: result.accessToken,
    token: result.accessToken,
    expiresIn: getAccessTokenExpiresIn(),
    refreshToken: result.rawRefreshToken,
    user: sanitizeUser(result.user, result.agency, result.membership),
  };
};

const login = async ({ email, password, agencyId, context = {} }) => {
  await assertLoginAllowed({ email, ipAddress: context.ipAddress });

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
    await recordLoginFailure({ email, ipAddress: context.ipAddress });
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
  const membership = user.agency_memberships;

  if (!membership || membership.agency_id !== user.agency_id || membership.status !== 'ACTIVE') {
    await logSecurityEvent({
      eventType: 'LOGIN_BLOCKED_INACTIVE_MEMBERSHIP',
      agencyId: user.agency_id,
      userId: user.id,
      ipAddress: context.ipAddress,
    });
    throw createHttpError(403, 'Agency membership is suspended or inactive');
  }

  recordLoginSuccess({ email, ipAddress: context.ipAddress });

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
        agency_memberships: true,
      },
    });

    const membership = user?.agency_memberships;
    if (
      !user ||
      !membership ||
      membership.agency_id !== session.agency_id ||
      membership.status !== 'ACTIVE'
    ) {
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
      agency_memberships: true,
    },
  });

  if (!user) {
    throw createHttpError(404, 'User not found');
  }

  const membership = user.agency_memberships;
  if (
    !membership ||
    membership.agency_id !== agencyId ||
    membership.status !== 'ACTIVE'
  ) {
    throw createHttpError(403, 'Agency membership is suspended or inactive');
  }

  return sanitizeUser(user, user.agencies, membership);
};

const getAgencyUsers = async (agencyId) => {
  const memberships = await prisma.agency_memberships.findMany({
    where: { agency_id: agencyId },
    include: {
      users: true,
    },
    orderBy: [{ users: { name: 'asc' } }, { id: 'asc' }],
  });

  return memberships.map((membership) =>
    sanitizeUser(membership.users, null, membership)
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

  await issueAndSendEmailVerification(created.user, context);

  return sanitizeUser(created.user, null, created.membership);
};

const assertRemainingActiveAdmin = async (
  tx,
  agencyId,
  excludedUserId,
  message
) => {
  const remainingAdmins = await tx.agency_memberships.count({
    where: {
      agency_id: agencyId,
      role: 'ADMIN',
      status: 'ACTIVE',
      user_id: { not: excludedUserId },
    },
  });

  if (remainingAdmins === 0) {
    throw createHttpError(400, message);
  }
};

const updateMemberRole = async ({
  agencyId,
  targetUserId,
  actorUserId,
  role,
  context = {},
}) => {
  if (targetUserId === actorUserId) {
    throw createHttpError(403, 'You cannot change your own role');
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM agencies WHERE id = ${agencyId} FOR UPDATE`;

    const membership = await tx.agency_memberships.findUnique({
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

    if (membership.role === 'ADMIN' && role !== 'ADMIN') {
      await assertRemainingActiveAdmin(
        tx,
        agencyId,
        targetUserId,
        'Cannot demote the last active agency admin'
      );
    }

    if (role !== 'ADMIN' && role !== 'MANAGER') {
      const directReportsCount = await tx.agency_memberships.count({
        where: {
          agency_id: agencyId,
          reports_to_membership_id: membership.id,
          status: 'ACTIVE',
        },
      });
      if (directReportsCount > 0) {
        throw createHttpError(
          400,
          'Cannot demote a manager who still has active direct reports. Reassign their direct reports first.'
        );
      }
    }

    const updatedMembership = await tx.agency_memberships.update({
      where: { id: membership.id },
      data: { role, updated_at: new Date() },
    });

    return { user: membership.users, updatedMembership };
  });

  await logSecurityEvent({
    eventType: 'MEMBER_ROLE_UPDATED',
    agencyId,
    userId: actorUserId,
    ipAddress: context.ipAddress,
    metadata: { targetUserId: targetUserId.toString(), role },
  });

  return sanitizeUser(updated.user, null, updated.updatedMembership);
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

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM agencies WHERE id = ${agencyId} FOR UPDATE`;

    const membership = await tx.agency_memberships.findUnique({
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

    if (status === 'SUSPENDED' && membership.role === 'ADMIN') {
      await assertRemainingActiveAdmin(
        tx,
        agencyId,
        targetUserId,
        'Cannot suspend the last active agency admin'
      );
    }

    if (status === 'SUSPENDED') {
      const activeDirectReportsCount = await tx.agency_memberships.count({
        where: {
          agency_id: agencyId,
          reports_to_membership_id: membership.id,
          status: 'ACTIVE',
        },
      });
      if (activeDirectReportsCount > 0) {
        throw createHttpError(
          400,
          'Cannot suspend a manager who still has active direct reports. Reassign their direct reports first.'
        );
      }
    }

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

    return { users: membership.users, updatedMembership };
  });

  await logSecurityEvent({
    eventType: 'MEMBER_STATUS_UPDATED',
    agencyId,
    userId: actorUserId,
    ipAddress: context.ipAddress,
    metadata: { targetUserId: targetUserId.toString(), status },
  });

  return sanitizeUser(updated.users, null, updated.updatedMembership);
};

const requestPasswordReset = async ({ email, agencyId, context = {} }) => {
  const genericResponse = {
    message:
      'Password reset link has been sent.',
  };

  const where = { email };
  if (agencyId) {
    where.agency_id = BigInt(agencyId);
  }

  const users = await prisma.users.findMany({
    where,
    include: {
      agency_memberships: true,
    },
  });

  const activeUsers = users.filter(
    (u) =>
      u.agency_memberships &&
      u.agency_memberships.agency_id === u.agency_id &&
      u.agency_memberships.status === 'ACTIVE'
  );

  if (activeUsers.length === 0) {
    await logSecurityEvent({
      eventType: 'PASSWORD_RESET_UNKNOWN_EMAIL',
      ipAddress: context.ipAddress,
    });
    return genericResponse;
  }

  const ttlMs = getPasswordResetTtlMs();
  const expiresMinutes = Math.round(ttlMs / 60000);

  for (const user of activeUsers) {
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashOneTimeToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(Date.now() + ttlMs);

    const tokenRecord = await prisma.$transaction(async (tx) => {
      await tx.password_reset_tokens.updateMany({
        where: {
          user_id: user.id,
          agency_id: user.agency_id,
          used_at: null,
        },
        data: { used_at: now },
      });

      return tx.password_reset_tokens.create({
        data: {
          user_id: user.id,
          agency_id: user.agency_id,
          token_hash: tokenHash,
          expires_at: expiresAt,
        },
      });
    });

    const resetUrl = `${getAppBaseUrl()}/reset-password?token=${encodeURIComponent(rawToken)}`;

    try {
      await sendPasswordReset({
        to: user.email,
        name: user.name,
        resetUrl,
        expiresMinutes,
      });

      await logSecurityEvent({
        eventType: 'PASSWORD_RESET_REQUESTED',
        agencyId: user.agency_id,
        userId: user.id,
        ipAddress: context.ipAddress,
      });
    } catch {
      await prisma.password_reset_tokens.update({
        where: { id: tokenRecord.id },
        data: { used_at: new Date() },
      });

      await logSecurityEvent({
        eventType: 'PASSWORD_RESET_EMAIL_FAILED',
        agencyId: user.agency_id,
        userId: user.id,
        ipAddress: context.ipAddress,
      });
    }
  }

  return genericResponse;
};

const resetPassword = async ({ token, password, context = {} }) => {
  const tokenHash = hashOneTimeToken(token);
  const now = new Date();
  const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const outcome = await prisma.$transaction(async (tx) => {
    const record = await tx.password_reset_tokens.findUnique({
      where: { token_hash: tokenHash },
    });

    if (!record || record.used_at !== null || record.expires_at <= now) {
      return { status: 'INVALID' };
    }

    const claimed = await tx.password_reset_tokens.updateMany({
      where: {
        id: record.id,
        used_at: null,
        expires_at: { gt: now },
      },
      data: { used_at: now },
    });

    if (claimed.count === 0) {
      return { status: 'INVALID' };
    }

    const membership = await tx.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: record.user_id,
          agency_id: record.agency_id,
        },
      },
      include: { users: true },
    });

    if (!membership || membership.status !== 'ACTIVE') {
      return { status: 'INACTIVE' };
    }

    await tx.users.update({
      where: {
        id_agency_id: {
          id: record.user_id,
          agency_id: record.agency_id,
        },
      },
      data: {
        password_hash,
        updated_at: now,
      },
    });

    await tx.password_reset_tokens.updateMany({
      where: {
        user_id: record.user_id,
        agency_id: record.agency_id,
        used_at: null,
      },
      data: { used_at: now },
    });

    await tx.sessions.updateMany({
      where: {
        user_id: record.user_id,
        agency_id: record.agency_id,
        revoked_at: null,
      },
      data: {
        revoked_at: now,
        revoke_reason: 'PASSWORD_RESET',
      },
    });

    return {
      status: 'OK',
      user: membership.users,
    };
  });

  if (outcome.status === 'INACTIVE') {
    throw createHttpError(403, 'Agency membership is suspended or inactive');
  }

  if (outcome.status !== 'OK') {
    await logSecurityEvent({
      eventType: 'PASSWORD_RESET_INVALID_TOKEN',
      ipAddress: context.ipAddress,
    });
    throw createHttpError(400, 'Invalid or expired password reset token');
  }

  await logSecurityEvent({
    eventType: 'PASSWORD_RESET_COMPLETED',
    agencyId: outcome.user.agency_id,
    userId: outcome.user.id,
    ipAddress: context.ipAddress,
  });

  try {
    await sendPasswordChangedNotification({
      to: outcome.user.email,
      name: outcome.user.name,
      changedAt: now.toISOString(),
    });
  } catch {
  }

  return {
    message: 'Password has been reset successfully. Please sign in with your new password.',
  };
};

const verifyEmail = async ({ token, context = {} }) => {
  const tokenHash = hashOneTimeToken(token);
  const now = new Date();

  const outcome = await prisma.$transaction(async (tx) => {
    const record = await tx.email_verification_tokens.findUnique({
      where: { token_hash: tokenHash },
    });

    if (!record || record.used_at !== null || record.expires_at <= now) {
      return { status: 'INVALID' };
    }

    const claimed = await tx.email_verification_tokens.updateMany({
      where: {
        id: record.id,
        used_at: null,
        expires_at: { gt: now },
      },
      data: { used_at: now },
    });

    if (claimed.count === 0) {
      return { status: 'INVALID' };
    }

    const user = await tx.users.findFirst({
      where: { id: record.user_id, agency_id: record.agency_id },
      include: {
        agencies: true,
        agency_memberships: true,
      },
    });

    if (!user) {
      return { status: 'INVALID' };
    }

    if (user.email_verified) {
      await tx.email_verification_tokens.updateMany({
        where: {
          user_id: user.id,
          agency_id: user.agency_id,
          used_at: null,
        },
        data: { used_at: now },
      });
      return { status: 'ALREADY_VERIFIED', user };
    }

    const updatedUser = await tx.users.update({
      where: {
        id_agency_id: {
          id: user.id,
          agency_id: user.agency_id,
        },
      },
      data: {
        email_verified: true,
        email_verified_at: now,
        updated_at: now,
      },
      include: {
        agencies: true,
        agency_memberships: true,
      },
    });

    await tx.email_verification_tokens.updateMany({
      where: {
        user_id: user.id,
        agency_id: user.agency_id,
        used_at: null,
      },
      data: { used_at: now },
    });

    return { status: 'VERIFIED', user: updatedUser };
  });

  if (outcome.status === 'INVALID') {
    await logSecurityEvent({
      eventType: 'EMAIL_VERIFICATION_INVALID_TOKEN',
      ipAddress: context.ipAddress,
    });
    throw createHttpError(400, 'Invalid or expired email verification token');
  }

  if (outcome.status === 'ALREADY_VERIFIED') {
    return {
      alreadyVerified: true,
      message: 'Email address is already verified.',
      user: sanitizeUser(
        outcome.user,
        outcome.user.agencies,
        outcome.user.agency_memberships
      ),
    };
  }

  await logSecurityEvent({
    eventType: 'EMAIL_VERIFIED',
    agencyId: outcome.user.agency_id,
    userId: outcome.user.id,
    ipAddress: context.ipAddress,
  });

  return {
    alreadyVerified: false,
    message: 'Email verified successfully.',
    user: sanitizeUser(
      outcome.user,
      outcome.user.agencies,
      outcome.user.agency_memberships
    ),
  };
};

const resendVerification = async ({
  email,
  agencyId,
  authenticatedUser = null,
  context = {},
}) => {
  const genericResponse = {
    message:
      'If an unverified account matches your request, a verification email has been sent.',
  };

  if (authenticatedUser) {
    const user = await prisma.users.findFirst({
      where: {
        id: authenticatedUser.userId,
        agency_id: authenticatedUser.agencyId,
      },
    });
    if (!user) {
      throw createHttpError(404, 'User not found');
    }
    if (user.email_verified) {
      return { message: 'Email address is already verified.' };
    }
    const sent = await issueAndSendEmailVerification(user, context);
    if (!sent) {
      throw createHttpError(
        502,
        'Unable to send verification email right now. Please check email delivery settings and try again.'
      );
    }
    return { message: 'Verification email sent.' };
  }

  if (!email) {
    return genericResponse;
  }

  const where = { email };
  if (agencyId) {
    where.agency_id = BigInt(agencyId);
  }

  const users = await prisma.users.findMany({
    where,
    include: { agency_memberships: true },
  });

  const targets = users.filter(
    (u) =>
      !u.email_verified &&
      u.agency_memberships &&
      u.agency_memberships.agency_id === u.agency_id &&
      u.agency_memberships.status === 'ACTIVE'
  );

  for (const user of targets) {
    await issueAndSendEmailVerification(user, context);
  }

  return genericResponse;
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
  requestPasswordReset,
  resetPassword,
  verifyEmail,
  resendVerification,
  sanitizeUser,
};
