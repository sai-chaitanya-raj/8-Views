import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import {
  getAccessSecret,
  getRefreshSecret,
  getAccessTokenExpiresIn,
} from '../config/env.js';

const generateOpaqueToken = (bytes = 48) =>
  crypto.randomBytes(bytes).toString('base64url');

const hashRefreshToken = (rawToken) =>
  crypto
    .createHmac('sha256', getRefreshSecret())
    .update(String(rawToken))
    .digest('hex');

const hashOneTimeToken = (rawToken) =>
  crypto.createHash('sha256').update(String(rawToken)).digest('hex');

const signAccessToken = ({ userId, agencyId, role, sessionId }) =>
  jwt.sign(
    {
      userId: userId.toString(),
      agencyId: agencyId.toString(),
      role,
      sid: sessionId.toString(),
      type: 'access',
    },
    getAccessSecret(),
    { expiresIn: getAccessTokenExpiresIn() }
  );

const verifyAccessToken = (token) => {
  const decoded = jwt.verify(token, getAccessSecret());
  if (!decoded || decoded.type !== 'access' || !decoded.sid) {
    throw new Error('Invalid token type');
  }
  return decoded;
};

export {
  generateOpaqueToken,
  hashRefreshToken,
  hashOneTimeToken,
  signAccessToken,
  verifyAccessToken,
};
