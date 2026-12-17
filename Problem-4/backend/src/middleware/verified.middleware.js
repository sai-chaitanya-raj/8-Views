import { createHttpError } from '../utils/parseId.js';

const requireVerifiedEmail = (req, res, next) => {
  if (!req.user) {
    return next(createHttpError(401, 'Authentication required'));
  }

  if (!req.user.emailVerified) {
    const err = createHttpError(
      403,
      'Please verify your email address before accessing workspace resources'
    );
    err.code = 'EMAIL_NOT_VERIFIED';
    return next(err);
  }

  return next();
};

export { requireVerifiedEmail };
