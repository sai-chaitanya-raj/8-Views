import * as authService from '../services/auth.service.js';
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

export {
  register,
  login,
  refresh,
  logout,
  logoutAll,
  getMe,
  getAgencyUsers,
};
