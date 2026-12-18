import * as departmentService from '../services/department.service.js';
import * as teamService from '../services/team.service.js';
import { parseId } from '../utils/parseId.js';

const serializeDepartment = (department) => ({
  id: department.id.toString(),
  agency_id: department.agency_id.toString(),
  name: department.name,
  description: department.description ?? null,
  status: department.status,
  created_at: department.created_at ? department.created_at.toISOString() : null,
  updated_at: department.updated_at ? department.updated_at.toISOString() : null,
  team_count: department._count?.teams ?? (Array.isArray(department.teams) ? department.teams.length : 0),
  ...(Array.isArray(department.teams) && {
    teams: department.teams.map((team) => ({
      id: team.id.toString(),
      agency_id: team.agency_id.toString(),
      department_id: team.department_id.toString(),
      name: team.name,
      description: team.description ?? null,
      status: team.status,
      member_count: team._count?.team_memberships ?? 0,
      manager_count: team._count?.team_managers ?? 0,
      created_at: team.created_at ? team.created_at.toISOString() : null,
      updated_at: team.updated_at ? team.updated_at.toISOString() : null,
    })),
  }),
});

const serializeTeamManager = (manager) => ({
  id: manager.id.toString(),
  user_id: manager.user_id.toString(),
  team_id: manager.team_id.toString(),
  assigned_at: manager.assigned_at ? manager.assigned_at.toISOString() : null,
  user: manager.users
    ? {
        id: manager.users.id.toString(),
        name: manager.users.name,
        email: manager.users.email,
        role: manager.users.agency_memberships?.role || null,
        membership_status: manager.users.agency_memberships?.status || null,
      }
    : null,
});

const serializeTeam = (team) => ({
  id: team.id.toString(),
  agency_id: team.agency_id.toString(),
  department_id: team.department_id.toString(),
  name: team.name,
  description: team.description ?? null,
  status: team.status,
  created_at: team.created_at ? team.created_at.toISOString() : null,
  updated_at: team.updated_at ? team.updated_at.toISOString() : null,
  member_count: team._count?.team_memberships ?? 0,
  department: team.departments
    ? {
        id: team.departments.id.toString(),
        name: team.departments.name,
        status: team.departments.status,
      }
    : null,
  managers: Array.isArray(team.team_managers)
    ? team.team_managers.map(serializeTeamManager)
    : [],
});

const serializeTeamMember = (member) => ({
  id: member.id.toString(),
  agency_id: member.agency_id.toString(),
  team_id: member.team_id.toString(),
  user_id: member.user_id.toString(),
  status: member.status,
  joined_at: member.joined_at ? member.joined_at.toISOString() : null,
  removed_at: member.removed_at ? member.removed_at.toISOString() : null,
  created_at: member.created_at ? member.created_at.toISOString() : null,
  updated_at: member.updated_at ? member.updated_at.toISOString() : null,
  user: member.users
    ? {
        id: member.users.id.toString(),
        name: member.users.name,
        email: member.users.email,
        email_verified: Boolean(member.users.email_verified),
        role: member.users.agency_memberships?.role || null,
        membership_status: member.users.agency_memberships?.status || null,
      }
    : null,
});

const getDepartments = async (req, res, next) => {
  try {
    const result = await departmentService.listDepartments(
      req.user.agencyId,
      req.validatedQuery || {},
      req.user
    );

    res.status(200).json({
      success: true,
      count: result.departments.length,
      pagination: result.pagination,
      data: result.departments.map(serializeDepartment),
    });
  } catch (error) {
    next(error);
  }
};

const getDepartmentById = async (req, res, next) => {
  try {
    const departmentId = parseId(req.params.departmentId, 'departmentId');
    const department = await departmentService.getDepartmentById(
      req.user.agencyId,
      departmentId,
      req.user
    );

    res.status(200).json({
      success: true,
      data: serializeDepartment(department),
    });
  } catch (error) {
    next(error);
  }
};

const createDepartment = async (req, res, next) => {
  try {
    const created = await departmentService.createDepartment(
      req.user.agencyId,
      req.body
    );

    res.status(201).json({
      success: true,
      message: 'Department created successfully',
      data: serializeDepartment(created),
    });
  } catch (error) {
    next(error);
  }
};

const updateDepartment = async (req, res, next) => {
  try {
    const departmentId = parseId(req.params.departmentId, 'departmentId');
    const updated = await departmentService.updateDepartment(
      req.user.agencyId,
      departmentId,
      req.body
    );

    res.status(200).json({
      success: true,
      message: 'Department updated successfully',
      data: serializeDepartment(updated),
    });
  } catch (error) {
    next(error);
  }
};

const activateDepartment = async (req, res, next) => {
  try {
    const departmentId = parseId(req.params.departmentId, 'departmentId');
    const updated = await departmentService.setDepartmentStatus(
      req.user.agencyId,
      departmentId,
      'ACTIVE'
    );

    res.status(200).json({
      success: true,
      message: 'Department activated successfully',
      data: serializeDepartment(updated),
    });
  } catch (error) {
    next(error);
  }
};

const deactivateDepartment = async (req, res, next) => {
  try {
    const departmentId = parseId(req.params.departmentId, 'departmentId');
    const updated = await departmentService.setDepartmentStatus(
      req.user.agencyId,
      departmentId,
      'INACTIVE'
    );

    res.status(200).json({
      success: true,
      message: 'Department deactivated successfully',
      data: serializeDepartment(updated),
    });
  } catch (error) {
    next(error);
  }
};

const getTeams = async (req, res, next) => {
  try {
    const result = await teamService.listTeams(
      req.user.agencyId,
      req.validatedQuery || {},
      req.user
    );

    res.status(200).json({
      success: true,
      count: result.teams.length,
      pagination: result.pagination,
      data: result.teams.map(serializeTeam),
    });
  } catch (error) {
    next(error);
  }
};

const getTeamById = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const team = await teamService.getTeamById(
      req.user.agencyId,
      teamId,
      req.user
    );

    res.status(200).json({
      success: true,
      data: serializeTeam(team),
    });
  } catch (error) {
    next(error);
  }
};

const createTeam = async (req, res, next) => {
  try {
    const created = await teamService.createTeam(req.user.agencyId, req.body);

    res.status(201).json({
      success: true,
      message: 'Team created successfully',
      data: serializeTeam(created),
    });
  } catch (error) {
    next(error);
  }
};

const updateTeam = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const updated = await teamService.updateTeam(
      req.user.agencyId,
      teamId,
      req.body
    );

    res.status(200).json({
      success: true,
      message: 'Team updated successfully',
      data: serializeTeam(updated),
    });
  } catch (error) {
    next(error);
  }
};

const activateTeam = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const updated = await teamService.setTeamStatus(
      req.user.agencyId,
      teamId,
      'ACTIVE'
    );

    res.status(200).json({
      success: true,
      message: 'Team activated successfully',
      data: serializeTeam(updated),
    });
  } catch (error) {
    next(error);
  }
};

const deactivateTeam = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const updated = await teamService.setTeamStatus(
      req.user.agencyId,
      teamId,
      'INACTIVE'
    );

    res.status(200).json({
      success: true,
      message: 'Team deactivated successfully',
      data: serializeTeam(updated),
    });
  } catch (error) {
    next(error);
  }
};

const getTeamMembers = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const result = await teamService.listTeamMembers(
      req.user.agencyId,
      teamId,
      req.validatedQuery || {},
      req.user
    );

    res.status(200).json({
      success: true,
      count: result.members.length,
      pagination: result.pagination,
      data: result.members.map(serializeTeamMember),
    });
  } catch (error) {
    next(error);
  }
};

const addTeamMember = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const member = await teamService.addTeamMember(
      req.user.agencyId,
      teamId,
      req.body
    );

    res.status(201).json({
      success: true,
      message: 'Team member added successfully',
      data: serializeTeamMember(member),
    });
  } catch (error) {
    next(error);
  }
};

const updateTeamMemberStatus = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const userId = parseId(req.params.userId, 'userId');
    const updated = await teamService.updateTeamMemberStatus(
      req.user.agencyId,
      teamId,
      userId,
      req.body.status
    );

    res.status(200).json({
      success: true,
      message: 'Team membership status updated successfully',
      data: serializeTeamMember(updated),
    });
  } catch (error) {
    next(error);
  }
};

const removeTeamMember = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const userId = parseId(req.params.userId, 'userId');
    const removed = await teamService.removeTeamMember(
      req.user.agencyId,
      teamId,
      userId
    );

    res.status(200).json({
      success: true,
      message: 'Team member removed successfully',
      data: {
        id: removed.id.toString(),
        team_id: removed.team_id.toString(),
        user_id: removed.user_id.toString(),
        status: removed.status,
      },
    });
  } catch (error) {
    next(error);
  }
};

const getUserTeams = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const memberships = await teamService.listUserTeams(
      req.user.agencyId,
      targetUserId,
      req.user
    );

    res.status(200).json({
      success: true,
      count: memberships.length,
      data: memberships.map((m) => ({
        id: m.id.toString(),
        team_id: m.team_id.toString(),
        user_id: m.user_id.toString(),
        status: m.status,
        joined_at: m.joined_at ? m.joined_at.toISOString() : null,
        team: m.teams
          ? {
              id: m.teams.id.toString(),
              name: m.teams.name,
              description: m.teams.description ?? null,
              status: m.teams.status,
              department_id: m.teams.department_id.toString(),
              department: m.teams.departments
                ? {
                    id: m.teams.departments.id.toString(),
                    name: m.teams.departments.name,
                    status: m.teams.departments.status,
                  }
                : null,
            }
          : null,
      })),
    });
  } catch (error) {
    next(error);
  }
};

const assignTeamManager = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const assigned = await teamService.assignTeamManager(
      req.user.agencyId,
      teamId,
      req.body.user_id
    );

    res.status(201).json({
      success: true,
      message: 'Team manager assigned successfully',
      data: serializeTeamManager(assigned),
    });
  } catch (error) {
    next(error);
  }
};

const removeTeamManager = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const userId = parseId(req.params.userId, 'userId');
    const result = await teamService.removeTeamManager(
      req.user.agencyId,
      teamId,
      userId
    );

    res.status(200).json({
      success: true,
      message: 'Team manager removed successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export {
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
};
