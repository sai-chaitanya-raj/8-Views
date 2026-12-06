const jwt = require('jsonwebtoken');
const { createHttpError } = require('../utils/parseId');
const { getJwtSecret } = require('../services/auth.service');

const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(createHttpError(401, 'Authentication required'));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(createHttpError(401, 'Authentication required'));
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    req.user = {
      userId: BigInt(decoded.userId),
      agencyId: BigInt(decoded.agencyId),
      role: decoded.role,
    };
    return next();
  } catch {
    return next(createHttpError(401, 'Invalid or expired authentication token'));
  }
};

module.exports = authenticate;
