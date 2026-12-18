import { z } from 'zod';
import { MAX_PG_BIGINT, createHttpError, isPositiveBigIntString } from '../utils/parseId.js';
import { ROLE_LIST } from '../config/permissions.js';

const GRAPH_ENTITY_TYPES = Object.freeze([
  'agency',
  'department',
  'team',
  'employee',
  'client',
  'task',
]);

const GRAPH_OVERVIEW_ENTITY_TYPES = Object.freeze([
  'agency',
  'department',
  'team',
  'client',
]);

const ORG_GRAPH_ENTITY_TYPES = Object.freeze([
  'agency',
  'department',
  'team',
  'employee',
]);

const ORG_GRAPH_RELATIONSHIP_TYPES = Object.freeze([
  'contains_department',
  'contains_team',
  'belongs_to_team',
  'reports_to',
  'manages_team',
]);

const GRAPH_RELATIONSHIP_TYPES = Object.freeze([
  'AGENCY_HAS_DEPARTMENT',
  'DEPARTMENT_HAS_TEAM',
  'AGENCY_HAS_CLIENT',
  'CLIENT_ASSIGNED_TEAM',
  'CLIENT_OWNED_BY',
  'CLIENT_HAS_TASK',
  'TEAM_HAS_MEMBER',
  'TEAM_MANAGED_BY',
  'TASK_ASSIGNED_TEAM',
  'TASK_ASSIGNED_USER',
  'TASK_DEPENDS_ON',
  'REPORTS_TO',
  ...ORG_GRAPH_RELATIONSHIP_TYPES,
]);

const NODE_ID_REGEX = /^(agency|department|team|employee|client|task):([1-9]\d{0,18})$/;

const clampInt = (rawValue, fallback, min, max) => {
  const num = Number(rawValue);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, num));
};

const getGraphLimits = () => ({
  defaultMaxNodes: clampInt(process.env.GRAPH_DEFAULT_MAX_NODES, 40, 1, 100),
  hardMaxNodes: clampInt(process.env.GRAPH_MAX_NODES, 100, 1, 100),
  defaultMaxEdges: clampInt(process.env.GRAPH_DEFAULT_MAX_EDGES, 80, 1, 200),
  hardMaxEdges: clampInt(process.env.GRAPH_MAX_EDGES, 200, 1, 200),
  hardMaxDepth: clampInt(process.env.GRAPH_MAX_DEPTH, 2, 1, 2),
  hardMaxPageSize: clampInt(process.env.GRAPH_MAX_PAGE_SIZE, 50, 1, 50),
});

const parseGraphNodeId = (value) => {
  if (typeof value !== 'string') {
    throw createHttpError(400, 'Invalid nodeId: expected entityType:id format');
  }
  const match = NODE_ID_REGEX.exec(value.trim());
  if (!match) {
    throw createHttpError(
      400,
      'Invalid nodeId: expected <entityType>:<positiveInteger>'
    );
  }
  const [, entityType, idStr] = match;
  if (!isPositiveBigIntString(idStr) || BigInt(idStr) > MAX_PG_BIGINT) {
    throw createHttpError(400, 'Invalid nodeId: identifier out of range');
  }
  return {
    entityType,
    dbId: BigInt(idStr),
    nodeId: `${entityType}:${idStr}`,
  };
};

const formatGraphNodeId = (entityType, dbId) => `${entityType}:${dbId.toString()}`;

const parseCsvEnumList = (allowedValues, label) =>
  z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (!val) return undefined;
      const parts = val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const item of parts) {
        if (!allowedValues.includes(item)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Invalid ${label} value: ${item}`,
          });
          return z.NEVER;
        }
      }
      return Array.from(new Set(parts));
    });

const optionalPositiveIdQuery = (label) =>
  z
    .string()
    .trim()
    .refine((val) => val === '' || isPositiveBigIntString(val), {
      message: `${label} must be a positive integer`,
    })
    .optional()
    .transform((val) => (val === '' ? undefined : val));

const graphOverviewQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  entity_types: parseCsvEnumList(GRAPH_OVERVIEW_ENTITY_TYPES, 'entity_types'),
  department_id: optionalPositiveIdQuery('department_id'),
  max_nodes: z.coerce.number().int().min(1).max(100).optional(),
  max_edges: z.coerce.number().int().min(1).max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const graphNeighborsQuerySchema = z.object({
  depth: z.coerce.number().int().min(1).max(2).default(1),
  relation_types: parseCsvEnumList(GRAPH_RELATIONSHIP_TYPES, 'relation_types'),
  max_nodes: z.coerce.number().int().min(1).max(100).optional(),
  max_edges: z.coerce.number().int().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const orgGraphOverviewQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  entity_types: parseCsvEnumList(ORG_GRAPH_ENTITY_TYPES, 'entity_types'),
  department_id: optionalPositiveIdQuery('department_id'),
  team_id: optionalPositiveIdQuery('team_id'),
  job_title: z.string().trim().max(100).optional(),
  role: z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (!val) return undefined;
      if (!ROLE_LIST.includes(val)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Invalid role value: ${val}`,
        });
        return z.NEVER;
      }
      return val;
    }),
  status: z.enum(['ACTIVE', 'INACTIVE', 'ALL']).default('ACTIVE'),
  include_teams: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => (val === undefined ? true : val === 'true')),
  max_nodes: z.coerce.number().int().min(1).max(100).optional(),
  max_edges: z.coerce.number().int().min(1).max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const orgExpandQuerySchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE', 'ALL']).default('ACTIVE'),
  max_nodes: z.coerce.number().int().min(1).max(100).optional(),
  max_edges: z.coerce.number().int().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

export {
  GRAPH_ENTITY_TYPES,
  GRAPH_OVERVIEW_ENTITY_TYPES,
  ORG_GRAPH_ENTITY_TYPES,
  ORG_GRAPH_RELATIONSHIP_TYPES,
  GRAPH_RELATIONSHIP_TYPES,
  getGraphLimits,
  parseGraphNodeId,
  formatGraphNodeId,
  graphOverviewQuerySchema,
  graphNeighborsQuerySchema,
  orgGraphOverviewQuerySchema,
  orgExpandQuerySchema,
};
