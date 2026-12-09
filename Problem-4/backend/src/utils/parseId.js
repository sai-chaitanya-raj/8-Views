const createHttpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const parseId = (value, label = 'ID') => {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw createHttpError(400, `Invalid ${label}: must be a positive integer`);
  }
  return BigInt(value);
};

export {
  createHttpError,
  parseId,
};
