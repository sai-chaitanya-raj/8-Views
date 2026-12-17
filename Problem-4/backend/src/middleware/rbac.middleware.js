import { createHttpError } from '../utils/parseId.js';
import {
  MEMBERSHIP_STATUSES,
  hasAnyPermission,
} from '../config/permissions.js';
import { getClientIp, logSecurityEvent } from '../utils/securityLogger.js';

const ensureActiveMembership = (req, next) => {
  if (!req.user) {
    next(createHttpError(401, 'Authentication required'));
    return false;
  }

  if (req.user.membershipStatus !== MEMBERSHIP_STATUSES.ACTIVE) {
    next(createHttpError(403, 'Agency membership is suspended or inactive'));
    return false;
  }

  return true;
};

const authorizeRoles = (...allowedRoles) => {
  return async (req, res, next) => {
    if (!ensureActiveMembership(req, next)) return;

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

const authorizePermissions = (...requiredPermissions) => {
  return async (req, res, next) => {
    if (!ensureActiveMembership(req, next)) return;

    if (!hasAnyPermission(req.user.role, requiredPermissions)) {
      await logSecurityEvent({
        eventType: 'RBAC_PERMISSION_DENIED',
        agencyId: req.user.agencyId,
        userId: req.user.userId,
        ipAddress: getClientIp(req),
        metadata: {
          role: req.user.role,
          requiredPermissions,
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

const enforceAllowedBodyFields = (resolveAllowedFields) => {
  return async (req, res, next) => {
    if (!ensureActiveMembership(req, next)) return;

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return next();
    }

    const allowed = resolveAllowedFields(req.user.role);
    if (!allowed) {
      return next();
    }

    const bodyKeys = Object.keys(req.body);
    const forbidden = bodyKeys.filter((key) => !allowed.includes(key));

    if (forbidden.length > 0) {
      await logSecurityEvent({
        eventType: 'RBAC_FIELD_ACCESS_DENIED',
        agencyId: req.user.agencyId,
        userId: req.user.userId,
        ipAddress: getClientIp(req),
        metadata: {
          role: req.user.role,
          forbiddenFields: forbidden,
          method: req.method,
          path: req.originalUrl,
        },
      });
      return next(
        createHttpError(
          403,
          `Your role cannot modify restricted field(s): ${forbidden.join(', ')}`
        )
      );
    }

    return next();
  };
};

export { authorizeRoles, authorizePermissions, enforceAllowedBodyFields };
