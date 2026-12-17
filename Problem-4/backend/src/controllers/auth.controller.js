import * as authService from '../services/auth.service.js';
import { parseId } from '../utils/parseId.js';
import {
  REFRESH_COOKIE_NAME,
  setAuthCookies,
  clearAuthCookies,
  verifyCsrfForCookieEndpoint,
} from '../utils/cookies.js';
import { getClientIp, getUserAgent } from '../utils/securityLogger.js';
import { verifyAccessToken } from '../utils/tokens.js';

const buildContext = (req) => ({
  ipAddress: getClientIp(req),
  userAgent: getUserAgent(req),
});

const register = async (req, res, next) => {
  try {
    const result = await authService.registerAgencyAndAdmin({
      ...req.body,
      context: buildContext(req),
    });

    setAuthCookies(res, result.refreshToken);

    res.status(201).json({
      success: true,
      message: 'Agency and admin account created successfully',
      data: {
        accessToken: result.accessToken,
        token: result.token,
        expiresIn: result.expiresIn,
        user: result.user,
      },
    });
  } catch (error) {
    next(error);
  }
};

const login = async (req, res, next) => {
  try {
    const result = await authService.login({
      ...req.body,
      context: buildContext(req),
    });

    setAuthCookies(res, result.refreshToken);

    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        accessToken: result.accessToken,
        token: result.token,
        expiresIn: result.expiresIn,
        user: result.user,
      },
    });
  } catch (error) {
    next(error);
  }
};

const refresh = async (req, res, next) => {
  try {
    verifyCsrfForCookieEndpoint(req);
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];

    const result = await authService.refreshSession({
      rawRefreshToken,
      context: buildContext(req),
    });

    setAuthCookies(res, result.refreshToken);

    res.status(200).json({
      success: true,
      message: 'Session refreshed successfully',
      data: {
        accessToken: result.accessToken,
        token: result.token,
        expiresIn: result.expiresIn,
        user: result.user,
      },
    });
  } catch (error) {
    if (error.statusCode === 401 || error.statusCode === 403) {
      clearAuthCookies(res);
    }
    next(error);
  }
};

const logout = async (req, res, next) => {
  try {
    verifyCsrfForCookieEndpoint(req);
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];

    let sessionId = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const decoded = verifyAccessToken(authHeader.slice(7).trim());
        sessionId = decoded.sid;
      } catch {
      }
    }

    await authService.logoutSession({
      rawRefreshToken,
      sessionId,
      context: buildContext(req),
    });

    clearAuthCookies(res);

    res.status(200).json({
      success: true,
      message: 'Logged out successfully',
    });
  } catch (error) {
    next(error);
  }
};

const logoutAll = async (req, res, next) => {
  try {
    const result = await authService.logoutAllSessions({
      userId: req.user.userId,
      agencyId: req.user.agencyId,
      context: buildContext(req),
    });

    clearAuthCookies(res);

    res.status(200).json({
      success: true,
      message: 'All sessions logged out successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const getMe = async (req, res, next) => {
  try {
    const user = await authService.getProfile(
      req.user.userId,
      req.user.agencyId
    );
    res.status(200).json({
      success: true,
      data: user,
    });
  } catch (error) {
    next(error);
  }
};

const getAgencyUsers = async (req, res, next) => {
  try {
    const users = await authService.getAgencyUsers(req.user.agencyId);
    res.status(200).json({
      success: true,
      count: users.length,
      data: users,
    });
  } catch (error) {
    next(error);
  }
};

const createAgencyUser = async (req, res, next) => {
  try {
    const user = await authService.createAgencyUser(
      req.user.agencyId,
      req.body,
      buildContext(req)
    );
    res.status(201).json({
      success: true,
      message: 'Agency member created successfully',
      data: user,
    });
  } catch (error) {
    next(error);
  }
};

const updateMemberRole = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const user = await authService.updateMemberRole({
      agencyId: req.user.agencyId,
      targetUserId,
      actorUserId: req.user.userId,
      role: req.body.role,
      context: buildContext(req),
    });
    res.status(200).json({
      success: true,
      message: 'Member role updated successfully',
      data: user,
    });
  } catch (error) {
    next(error);
  }
};

const updateMemberStatus = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const user = await authService.updateMemberStatus({
      agencyId: req.user.agencyId,
      targetUserId,
      actorUserId: req.user.userId,
      status: req.body.status,
      context: buildContext(req),
    });
    res.status(200).json({
      success: true,
      message: 'Member status updated successfully',
      data: user,
    });
  } catch (error) {
    next(error);
  }
};

const forgotPassword = async (req, res, next) => {
  try {
    const result = await authService.requestPasswordReset({
      ...req.body,
      context: buildContext(req),
    });
    res.status(200).json({
      success: true,
      message: result.message,
    });
  } catch (error) {
    next(error);
  }
};

const resetPassword = async (req, res, next) => {
  try {
    const result = await authService.resetPassword({
      ...req.body,
      context: buildContext(req),
    });
    clearAuthCookies(res);
    res.status(200).json({
      success: true,
      message: result.message,
    });
  } catch (error) {
    next(error);
  }
};

const verifyEmail = async (req, res, next) => {
  try {
    const result = await authService.verifyEmail({
      ...req.body,
      context: buildContext(req),
    });
    res.status(200).json({
      success: true,
      message: result.message,
      data: {
        alreadyVerified: result.alreadyVerified,
        user: result.user,
      },
    });
  } catch (error) {
    next(error);
  }
};

const resendVerification = async (req, res, next) => {
  try {
    let authenticatedUser = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const decoded = verifyAccessToken(authHeader.slice(7).trim());
        authenticatedUser = {
          userId: BigInt(decoded.userId),
          agencyId: BigInt(decoded.agencyId),
        };
      } catch {
      }
    }

    const result = await authService.resendVerification({
      ...req.body,
      authenticatedUser,
      context: buildContext(req),
    });
    res.status(200).json({
      success: true,
      message: result.message,
    });
  } catch (error) {
    next(error);
  }
};

export {
  register,
  login,
  refresh,
  logout,
  logoutAll,
  getMe,
  getAgencyUsers,
  createAgencyUser,
  updateMemberRole,
  updateMemberStatus,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerification,
};
