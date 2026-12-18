import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import { verifyAccessToken } from '../utils/tokens.js';

const authenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(createHttpError(401, 'Authentication required'));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(createHttpError(401, 'Authentication required'));
  }

  let decoded;
  try {
    decoded = verifyAccessToken(token);
  } catch {
    return next(createHttpError(401, 'Invalid or expired authentication token'));
  }

  try {
    const userId = BigInt(decoded.userId);
    const agencyId = BigInt(decoded.agencyId);
    const sessionId = BigInt(decoded.sid);

    const session = await prisma.sessions.findFirst({
      where: {
        id: sessionId,
        user_id: userId,
        agency_id: agencyId,
        revoked_at: null,
        expires_at: { gt: new Date() },
      },
      include: {
        users: {
          include: {
            agency_memberships: {
              where: { agency_id: agencyId },
            },
          },
        },
      },
    });

    if (!session || !session.users) {
      return next(createHttpError(401, 'Session has expired or been revoked'));
    }

    const membership = session.users.agency_memberships?.[0];
    if (!membership || membership.status !== 'ACTIVE') {
      return next(createHttpError(403, 'Agency membership is suspended or inactive'));
    }

    req.user = {
      userId,
      userName: session.users.name,
      agencyId,
      role: membership.role,
      membershipStatus: membership.status,
      emailVerified: Boolean(session.users.email_verified),
      sessionId,
    };

    return next();
  } catch {
    return next(createHttpError(401, 'Invalid or expired authentication token'));
  }
};

export default authenticate;
