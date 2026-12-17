import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw createHttpError(500, 'JWT_SECRET is not configured on the server');
  }
  return secret;
};

const signToken = (user) => {
  return jwt.sign(
    {
      userId: user.id.toString(),
      agencyId: user.agency_id.toString(),
      role: user.role,
    },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
};

const sanitizeUser = (user, agency) => ({
  id: user.id.toString(),
  agency_id: user.agency_id.toString(),
  name: user.name,
  email: user.email,
  role: user.role,
  created_at: user.created_at,
  ...(agency && {
    agency: {
      id: agency.id.toString(),
      name: agency.name,
    },
  }),
});

const registerAgencyAndAdmin = async ({
  agencyName,
  name,
  email,
  password,
}) => {
  const password_hash = await bcrypt.hash(password, 10);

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
      },
    });

    await tx.agency_memberships.create({
      data: {
        user_id: user.id,
        agency_id: agency.id,
        role: 'ADMIN',
        status: 'ACTIVE',
      },
    });

    return { agency, user };
  });

  const token = signToken(result.user);
  return {
    token,
    user: sanitizeUser(result.user, result.agency),
  };
};

const login = async ({ email, password, agencyId }) => {
  const where = { email };
  if (agencyId) {
    where.agency_id = BigInt(agencyId);
  }

  const candidates = await prisma.users.findMany({
    where,
    include: { agencies: true },
  });

  const matches = [];
  for (const user of candidates) {
    const isValid = await bcrypt.compare(password, user.password_hash);
    if (isValid) {
      matches.push(user);
    }
  }

  if (matches.length === 0) {
    throw createHttpError(401, 'Invalid email or password');
  }

  if (matches.length > 1) {
    throw createHttpError(
      409,
      'Multiple agencies match this account; please specify agencyId'
    );
  }

  const user = matches[0];
  const token = signToken(user);

  return {
    token,
    user: sanitizeUser(user, user.agencies),
  };
};

const getProfile = async (userId, agencyId) => {
  const user = await prisma.users.findFirst({
    where: {
      id: userId,
      agency_id: agencyId,
    },
    include: {
      agencies: true,
    },
  });

  if (!user) {
    throw createHttpError(404, 'User not found');
  }

  return sanitizeUser(user, user.agencies);
};

const getAgencyUsers = async (agencyId) => {
  const users = await prisma.users.findMany({
    where: { agency_id: agencyId },
    orderBy: { name: 'asc' },
  });

  return users.map((user) => sanitizeUser(user));
};

export {
  registerAgencyAndAdmin,
  login,
  getProfile,
  getAgencyUsers,
  getJwtSecret,
};
