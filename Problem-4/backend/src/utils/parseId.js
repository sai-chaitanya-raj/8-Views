const MAX_PG_BIGINT = 9223372036854775807n;

const createHttpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const isPositiveBigIntString = (value) => {
  if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value)) {
    return false;
  }
  return BigInt(value) <= MAX_PG_BIGINT;
};

const parseId = (value, label = 'ID') => {
  if (!isPositiveBigIntString(value)) {
    throw createHttpError(400, `Invalid ${label}: must be a positive integer`);
  }
  return BigInt(value);
};

export {
  MAX_PG_BIGINT,
  createHttpError,
  isPositiveBigIntString,
  parseId,
};
