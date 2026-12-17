import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

describe('Comprehensive Input Validation & Bounds Checks', () => {
  let agencyId;
  let token;

  beforeAll(async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Validation_Agency__',
      name: 'Validation Admin',
      email: 'validation-admin@example.com',
      password: 'Password123!',
    });
    agencyId = BigInt(res.body.data.user.agency_id);
    token = res.body.data.accessToken;
    await prisma.users.updateMany({
      where: { agency_id: agencyId },
      data: { email_verified: true, email_verified_at: new Date() },
    });
  });

  afterAll(async () => {
    if (agencyId) {
      await prisma.email_verification_tokens.deleteMany({
        where: { agency_id: agencyId },
      });
      await prisma.sessions.deleteMany({ where: { agency_id: agencyId } });
      await prisma.clients.deleteMany({ where: { agency_id: agencyId } });
      await prisma.agency_memberships.deleteMany({
        where: { agency_id: agencyId },
      });
      await prisma.users.deleteMany({ where: { agency_id: agencyId } });
      await prisma.agencies.delete({ where: { id: agencyId } });
    }
    await prisma.security_events.deleteMany({ where: { agency_id: agencyId } });
    await prisma.$disconnect();
  });

  test('rejects invalid phone formats including 11-digit local numbers, letters, and misplaced +', async () => {
    const invalidPhones = [
      '12345678901',
      '123456789',
      'abcdefghij',
      '98+76543210',
      '+123456789',
      '+1234567890123456',
    ];

    for (const phone of invalidPhones) {
      const res = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Bad Phone Client', phone });
      expect(res.status).toBe(400);
      expect(res.body.errors[0].field).toBe('phone');
    }

    const validPhones = [
      '9876543210',
      '+91 9876543210',
      '+1 (555) 234-5678',
      '',
    ];

    for (const phone of validPhones) {
      const res = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Good Phone Client', phone, email: '  CAPS@Example.COM ' });
      expect(res.status).toBe(201);
      expect(res.body.data.email).toBe('caps@example.com');
    }
  });

  test('rejects out-of-range BigInt IDs, huge page numbers, and empty update payloads with 400', async () => {
    const hugeId = '999999999999999999999999';
    expect(
      (
        await request(app)
          .get(`/api/v1/clients/${hugeId}`)
          .set('Authorization', `Bearer ${token}`)
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .get('/api/v1/clients?page=999999999')
          .set('Authorization', `Bearer ${token}`)
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post('/api/v1/tasks/1/dependencies')
          .set('Authorization', `Bearer ${token}`)
          .send({ depends_on_task_id: hugeId })
      ).status
    ).toBe(400);

    const created = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Patch Check' });

    const emptyPatch = await request(app)
      .patch(`/api/v1/clients/${created.body.data.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(emptyPatch.status).toBe(400);

    const badPhonePatch = await request(app)
      .patch(`/api/v1/clients/${created.body.data.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ phone: '12345678901' });
    expect(badPhonePatch.status).toBe(400);
  });

  test('enforces strong password rules consistently across registration and member creation', async () => {
    for (const weakPwd of ['onlyletters', '12345678', 'short1a']) {
      const regRes = await request(app).post('/api/v1/auth/register').send({
        agencyName: 'Weak Pwd Agency',
        name: 'Weak User',
        email: 'weak@example.com',
        password: weakPwd,
      });
      expect(regRes.status).toBe(400);

      const userRes = await request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Weak Member',
          email: 'weak-member@example.com',
          password: weakPwd,
          role: 'EMPLOYEE',
        });
      expect(userRes.status).toBe(400);
    }
  });
});
