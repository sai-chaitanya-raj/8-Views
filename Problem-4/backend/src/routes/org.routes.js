import express from 'express';
const router = express.Router();

import {
  getDepartments,
  getDepartmentById,
  createDepartment,
  updateDepartment,
  activateDepartment,
  deactivateDepartment,
  getTeams,
  getTeamById,
  createTeam,
  updateTeam,
  activateTeam,
  deactivateTeam,
  getTeamMembers,
  addTeamMember,
  updateTeamMemberStatus,
  removeTeamMember,
  getUserTeams,
  assignTeamManager,
  removeTeamManager,
} from '../controllers/org.controller.js';

import authenticate from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { authorizePermissions } from '../middleware/rbac.middleware.js';
import { requireVerifiedEmail } from '../middleware/verified.middleware.js';
import { PERMISSION_KEYS } from '../config/permissions.js';

import {
  createDepartmentSchema,
  updateDepartmentSchema,
  listDepartmentsQuerySchema,
  createTeamSchema,
  updateTeamSchema,
  listTeamsQuerySchema,
  addTeamMemberSchema,
  updateTeamMemberStatusSchema,
  listTeamMembersQuerySchema,
  assignTeamManagerSchema,
} from '../validations/org.validation.js';
import { getTeamClients } from '../controllers/clientAccess.controller.js';
import { listTeamClientsQuerySchema } from '../validations/clientAccess.validation.js';

router.use(authenticate, requireVerifiedEmail);

router.get(
  '/departments',
  authorizePermissions(PERMISSION_KEYS.DEPARTMENT_READ),
  validate(listDepartmentsQuerySchema, 'query'),
  getDepartments
);

router.get(
  '/departments/:departmentId',
  authorizePermissions(PERMISSION_KEYS.DEPARTMENT_READ),
  getDepartmentById
);

router.post(
  '/departments',
  authorizePermissions(PERMISSION_KEYS.DEPARTMENT_CREATE),
  validate(createDepartmentSchema),
  createDepartment
);

router.patch(
  '/departments/:departmentId',
  authorizePermissions(PERMISSION_KEYS.DEPARTMENT_UPDATE),
  validate(updateDepartmentSchema),
  updateDepartment
);

router.patch(
  '/departments/:departmentId/activate',
  authorizePermissions(PERMISSION_KEYS.DEPARTMENT_MANAGE),
  activateDepartment
);

router.patch(
  '/departments/:departmentId/deactivate',
  authorizePermissions(PERMISSION_KEYS.DEPARTMENT_MANAGE),
  deactivateDepartment
);

router.get(
  '/teams',
  authorizePermissions(PERMISSION_KEYS.ORG_TEAM_READ),
  validate(listTeamsQuerySchema, 'query'),
  getTeams
);

router.get(
  '/teams/:teamId',
  authorizePermissions(PERMISSION_KEYS.ORG_TEAM_READ),
  getTeamById
);

router.post(
  '/teams',
  authorizePermissions(PERMISSION_KEYS.ORG_TEAM_CREATE),
  validate(createTeamSchema),
  createTeam
);

router.patch(
  '/teams/:teamId',
  authorizePermissions(PERMISSION_KEYS.ORG_TEAM_UPDATE),
  validate(updateTeamSchema),
  updateTeam
);

router.patch(
  '/teams/:teamId/activate',
  authorizePermissions(PERMISSION_KEYS.ORG_TEAM_MANAGE),
  activateTeam
);

router.patch(
  '/teams/:teamId/deactivate',
  authorizePermissions(PERMISSION_KEYS.ORG_TEAM_MANAGE),
  deactivateTeam
);

router.get(
  '/teams/:teamId/members',
  authorizePermissions(PERMISSION_KEYS.TEAM_MEMBER_READ),
  validate(listTeamMembersQuerySchema, 'query'),
  getTeamMembers
);

router.post(
  '/teams/:teamId/members',
  authorizePermissions(PERMISSION_KEYS.TEAM_MEMBER_MANAGE),
  validate(addTeamMemberSchema),
  addTeamMember
);

router.patch(
  '/teams/:teamId/members/:userId/status',
  authorizePermissions(PERMISSION_KEYS.TEAM_MEMBER_MANAGE),
  validate(updateTeamMemberStatusSchema),
  updateTeamMemberStatus
);

router.delete(
  '/teams/:teamId/members/:userId',
  authorizePermissions(PERMISSION_KEYS.TEAM_MEMBER_MANAGE),
  removeTeamMember
);

router.get(
  '/users/:userId/teams',
  authorizePermissions(PERMISSION_KEYS.ORG_TEAM_READ, PERMISSION_KEYS.TEAM_MEMBER_READ),
  getUserTeams
);

router.post(
  '/teams/:teamId/managers',
  authorizePermissions(PERMISSION_KEYS.TEAM_MANAGER_MANAGE),
  validate(assignTeamManagerSchema),
  assignTeamManager
);

router.delete(
  '/teams/:teamId/managers/:userId',
  authorizePermissions(PERMISSION_KEYS.TEAM_MANAGER_MANAGE),
  removeTeamManager
);

router.get(
  '/teams/:teamId/clients',
  authorizePermissions(PERMISSION_KEYS.ORG_TEAM_READ, PERMISSION_KEYS.CLIENT_READ),
  validate(listTeamClientsQuerySchema, 'query'),
  getTeamClients
);

export default router;
