import prisma from '../lib/prisma.js';

const getClientIp = (req) => {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req?.ip || req?.socket?.remoteAddress || '').slice(0, 64) || null;
};

const getUserAgent = (req) => {
  const ua = req?.headers?.['user-agent'];
  return typeof ua === 'string' ? ua.slice(0, 500) : null;
};

const logSecurityEvent = async ({
  eventType,
  agencyId = null,
  userId = null,
  ipAddress = null,
  metadata = null,
}) => {
  try {
    console.info(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'security',
        eventType,
        agencyId: agencyId ? agencyId.toString() : null,
        userId: userId ? userId.toString() : null,
        ipAddress,
        ...(metadata ? { metadata } : {}),
      })
    );

    await prisma.security_events.create({
      data: {
        event_type: eventType,
        agency_id: agencyId ? BigInt(agencyId) : null,
        user_id: userId ? BigInt(userId) : null,
        ip_address: ipAddress || null,
        metadata: metadata || undefined,
      },
    });
  } catch {
  }
};

export { getClientIp, getUserAgent, logSecurityEvent };
