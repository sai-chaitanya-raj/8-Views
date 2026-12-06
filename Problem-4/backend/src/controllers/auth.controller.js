const authService = require('../services/auth.service');

const register = async (req, res, next) => {
  try {
    const result = await authService.registerAgencyAndAdmin(req.body);
    res.status(201).json({
      success: true,
      message: 'Agency and admin account created successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const login = async (req, res, next) => {
  try {
    const result = await authService.login(req.body);
    res.status(200).json({
      success: true,
      message: 'Login successful',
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

module.exports = {
  register,
  login,
  getMe,
  getAgencyUsers,
};
