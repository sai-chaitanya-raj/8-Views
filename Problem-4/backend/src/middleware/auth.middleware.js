import jwt from 'jsonwebtoken';
import { createHttpError } from '../utils/parseId.js';
import { getJwtSecret } from '../services/auth.service.js';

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

export default authenticate;
