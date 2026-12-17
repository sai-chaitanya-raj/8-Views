import { createHttpError } from '../utils/parseId.js';
import { MEMBERSHIP_STATUSES } from '../config/permissions.js';
import { getClientIp, logSecurityEvent } from '../utils/securityLogger.js';

const authorizeRoles = (...allowedRoles) => {
  return async (req, res, next) => {
    if (!req.user) {
      return next(createHttpError(401, 'Authentication required'));
    }

    if (req.user.membershipStatus !== MEMBERSHIP_STATUSES.ACTIVE) {
      return next(createHttpError(403, 'Agency membership is suspended or inactive'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      await logSecurityEvent({
        eventType: 'RBAC_ACCESS_DENIED',
        agencyId: req.user.agencyId,
        userId: req.user.userId,
        ipAddress: getClientIp(req),
        metadata: {
          role: req.user.role,
          allowedRoles,
          method: req.method,
          path: req.originalUrl,
        },
      });
      return next(
        createHttpError(403, 'You do not have permission to perform this action')
      );
    }

    return next();
  };
};

export { authorizeRoles };
