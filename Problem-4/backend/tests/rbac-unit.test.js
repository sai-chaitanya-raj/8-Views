import { describe, test, expect, jest } from '@jest/globals';
import {
  ROLES,
  ROLE_LIST,
  PERMISSION_KEYS,
  ROLE_PERMISSIONS,
  hasPermission,
  hasAnyPermission,
} from '../src/config/permissions.js';
import {
  authorizePermissions,
  enforceAllowedBodyFields,
} from '../src/middleware/rbac.middleware.js';
import { parseId } from '../src/utils/parseId.js';

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

describe('RBAC Unit Tests (Permissions, Field Whitelisting & ID Validation)', () => {
  test('defines exact permissions for all four roles', () => {
    expect(ROLE_LIST).toEqual(['ADMIN', 'MANAGER', 'EMPLOYEE', 'VIEWER']);

    expect(hasPermission(ROLES.ADMIN, PERMISSION_KEYS.CLIENT_ARCHIVE)).toBe(true);
    expect(hasPermission(ROLES.ADMIN, PERMISSION_KEYS.CLIENT_RESTORE)).toBe(true);
    expect(hasPermission(ROLES.ADMIN, PERMISSION_KEYS.CLIENT_ARCHIVED_READ)).toBe(true);
    expect(hasPermission(ROLES.ADMIN, PERMISSION_KEYS.TEAM_INVITE)).toBe(true);
    expect(hasPermission(ROLES.ADMIN, PERMISSION_KEYS.TEAM_ROLE_UPDATE)).toBe(true);
    expect(hasPermission(ROLES.ADMIN, PERMISSION_KEYS.TEAM_SUSPEND)).toBe(true);
    expect(hasPermission(ROLES.ADMIN, PERMISSION_KEYS.TASK_UPDATE_ALL)).toBe(true);

    expect(hasPermission(ROLES.MANAGER, PERMISSION_KEYS.CLIENT_CREATE)).toBe(true);
    expect(hasPermission(ROLES.MANAGER, PERMISSION_KEYS.CLIENT_ARCHIVE)).toBe(false);
    expect(hasPermission(ROLES.MANAGER, PERMISSION_KEYS.CLIENT_RESTORE)).toBe(false);
    expect(hasPermission(ROLES.MANAGER, PERMISSION_KEYS.TEAM_READ)).toBe(true);
    expect(hasPermission(ROLES.MANAGER, PERMISSION_KEYS.TEAM_INVITE)).toBe(false);
    expect(hasPermission(ROLES.MANAGER, PERMISSION_KEYS.TEAM_ROLE_UPDATE)).toBe(false);
    expect(hasPermission(ROLES.MANAGER, PERMISSION_KEYS.TEAM_SUSPEND)).toBe(false);

    expect(hasPermission(ROLES.EMPLOYEE, PERMISSION_KEYS.CLIENT_READ)).toBe(true);
    expect(hasPermission(ROLES.EMPLOYEE, PERMISSION_KEYS.TASK_READ_OWN)).toBe(true);
    expect(hasPermission(ROLES.EMPLOYEE, PERMISSION_KEYS.TASK_UPDATE_OWN_STATUS)).toBe(true);
    expect(hasPermission(ROLES.EMPLOYEE, PERMISSION_KEYS.TASK_READ_ALL)).toBe(false);
    expect(hasPermission(ROLES.EMPLOYEE, PERMISSION_KEYS.TEAM_READ)).toBe(false);

    expect(hasPermission(ROLES.VIEWER, PERMISSION_KEYS.CLIENT_READ)).toBe(true);
    expect(hasPermission(ROLES.VIEWER, PERMISSION_KEYS.TASK_READ_ALL)).toBe(true);
    expect(hasPermission(ROLES.VIEWER, PERMISSION_KEYS.TASK_UPDATE_OWN_STATUS)).toBe(false);
    expect(hasPermission(ROLES.VIEWER, PERMISSION_KEYS.TEAM_READ)).toBe(false);
    expect(ROLE_PERMISSIONS.UNKNOWN).toBeUndefined();
  });

  test('hasAnyPermission checks membership status and permission match', () => {
    expect(
      hasAnyPermission(ROLES.MANAGER, [
        PERMISSION_KEYS.CLIENT_ARCHIVE,
        PERMISSION_KEYS.TASK_CREATE,
      ])
    ).toBe(true);
    expect(
      hasAnyPermission(ROLES.VIEWER, [
        PERMISSION_KEYS.CLIENT_ARCHIVE,
        PERMISSION_KEYS.TASK_CREATE,
      ])
    ).toBe(false);
  });

  test('authorizePermissions rejects unauthenticated, suspended, and unauthorized actors', async () => {
    const middleware = authorizePermissions(PERMISSION_KEYS.CLIENT_ARCHIVE);

    const next1 = jest.fn();
    await middleware({ user: null }, createMockRes(), next1);
    expect(next1).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 401 })
    );

    const next2 = jest.fn();
    await middleware(
      { user: { role: 'ADMIN', membershipStatus: 'SUSPENDED' } },
      createMockRes(),
      next2
    );
    expect(next2).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 403 })
    );

    const next3 = jest.fn();
    await middleware(
      {
        user: { role: 'MANAGER', membershipStatus: 'ACTIVE', agencyId: 1n, userId: 1n },
        ip: '127.0.0.1',
        headers: {},
        originalUrl: '/api/v1/clients/1/archive',
        method: 'PATCH',
      },
      createMockRes(),
      next3
    );
    expect(next3).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 403 })
    );

    const next4 = jest.fn();
    await middleware(
      { user: { role: 'ADMIN', membershipStatus: 'ACTIVE' } },
      createMockRes(),
      next4
    );
    expect(next4).toHaveBeenCalledWith();
  });

  test('enforceAllowedBodyFields blocks disallowed fields on employee updates', async () => {
    const middleware = enforceAllowedBodyFields((role) =>
      role === ROLES.EMPLOYEE ? ['status'] : null
    );

    const blockedNext = jest.fn();
    await middleware(
      {
        user: { role: ROLES.EMPLOYEE, membershipStatus: 'ACTIVE', agencyId: 1n, userId: 2n },
        ip: '127.0.0.1',
        headers: {},
        originalUrl: '/api/v1/tasks/1',
        method: 'PATCH',
        body: { status: 'in_progress', title: 'Hijack', agency_id: '999' },
      },
      createMockRes(),
      blockedNext
    );
    expect(blockedNext).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 403,
        message: expect.stringContaining('title'),
      })
    );

    const allowedNext = jest.fn();
    await middleware(
      {
        user: { role: ROLES.EMPLOYEE, membershipStatus: 'ACTIVE' },
        body: { status: 'in_progress' },
      },
      createMockRes(),
      allowedNext
    );
    expect(allowedNext).toHaveBeenCalledWith();
  });

  test('parseId accepts valid positive BigInt IDs and rejects overflow/zero/alpha', () => {
    expect(parseId('42', 'clientId')).toBe(42n);
    expect(() => parseId('0', 'clientId')).toThrow(/Invalid clientId/);
    expect(() => parseId('-5', 'clientId')).toThrow(/Invalid clientId/);
    expect(() => parseId('9223372036854775808', 'clientId')).toThrow(
      /Invalid clientId/
    );
    expect(() => parseId('abc', 'clientId')).toThrow(/Invalid clientId/);
  });
});
