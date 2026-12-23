import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import { prisma } from '../../db';
import { resetDb } from '../helpers/db';

beforeEach(resetDb);
afterEach(() => vi.restoreAllMocks());

describe.each([
  ['/api/auth/request-link', 429],
  ['/api/public/parent-access/request-link', 202],
] as const)('%s network throttle', (url, limitedStatus) => {
  it('caps changing emails before allocating recipient buckets or looking up accounts', async () => {
    const app = createApp();
    const staffLookup = vi.spyOn(prisma.staffUser, 'findUnique');
    const parentLookup = vi.spyOn(prisma.registration, 'findMany');
    try {
      for (let i = 0; i < 30; i++) {
        expect((await app.inject({ method: 'POST', url, payload: { email: `unknown-${i}@example.test` } })).statusCode).toBe(202);
      }
      // Let the parent's deliberately detached lookups finish before counting.
      await new Promise<void>((resolve) => setImmediate(resolve));
      await vi.waitFor(() => expect(url.includes('parent-access') ? parentLookup : staffLookup).toHaveBeenCalledTimes(30));
      const buckets = await prisma.requestRateLimitBucket.count();
      for (let i = 30; i < 35; i++) {
        const response = await app.inject({ method: 'POST', url, payload: { email: `unknown-${i}@example.test` } });
        expect(response.statusCode).toBe(limitedStatus);
        expect(response.json()).toEqual(limitedStatus === 202 ? { status: 'sent' } : { error: 'try_again_later' });
      }
      expect(await prisma.requestRateLimitBucket.count()).toBe(buckets);
      expect(url.includes('parent-access') ? parentLookup : staffLookup).toHaveBeenCalledTimes(30);
      expect((await app.inject({ method: 'POST', url, remoteAddress: '198.51.100.2', payload: { email: 'different@example.test' } })).statusCode).toBe(202);
    } finally {
      await app.close();
    }
  });

  it('keeps the normalised email cap across different networks', async () => {
    const app = createApp();
    const lookup = url.includes('parent-access')
      ? vi.spyOn(prisma.registration, 'findMany')
      : vi.spyOn(prisma.staffUser, 'findUnique');
    try {
      for (let i = 0; i < 4; i++) {
        const response = await app.inject({ method: 'POST', url, remoteAddress: `198.51.100.${i + 1}`,
          payload: { email: i % 2 ? 'Same@Example.test' : 'same@example.test' },
        });
        expect(response.statusCode).toBe(202);
        expect(response.json()).toEqual({ status: 'sent' });
      }
      await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(3));
      expect(await prisma.requestRateLimitBucket.count()).toBe(5);
    } finally { await app.close(); }
  });

  it('enforces the network cap atomically for concurrent changing emails', async () => {
    const app = createApp();
    const lookup = url.includes('parent-access')
      ? vi.spyOn(prisma.registration, 'findMany')
      : vi.spyOn(prisma.staffUser, 'findUnique');
    try {
      const responses = await Promise.all(Array.from({ length: 36 }, (_, i) => app.inject({
        method: 'POST', url, payload: { email: `concurrent-${i}@example.test` },
      })));
      expect(responses.filter((response) => response.statusCode === 202)).toHaveLength(limitedStatus === 202 ? 36 : 30);
      await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(30));
      expect(await prisma.requestRateLimitBucket.count()).toBe(31);
    } finally { await app.close(); }
  });

  it('treats a missing limiter result as denied without looking up an email', async () => {
    const app = createApp();
    const staffLookup = vi.spyOn(prisma.staffUser, 'findUnique');
    const parentLookup = vi.spyOn(prisma.registration, 'findMany');
    vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([]);
    try {
      const response = await app.inject({ method: 'POST', url, payload: { email: 'parent@example.test' } });
      expect(response.statusCode).toBe(limitedStatus);
      expect(response.json()).toEqual(limitedStatus === 202 ? { status: 'sent' } : { error: 'try_again_later' });
      expect(staffLookup).not.toHaveBeenCalled();
      expect(parentLookup).not.toHaveBeenCalled();
      expect(await prisma.requestRateLimitBucket.count()).toBe(0);
    } finally { await app.close(); }
  });

  it('fails closed when the recipient limiter fails after the network check', async () => {
    const app = createApp();
    const staffLookup = vi.spyOn(prisma.staffUser, 'findUnique');
    const parentLookup = vi.spyOn(prisma.registration, 'findMany');
    const queryRaw = prisma.$queryRaw.bind(prisma);
    vi.spyOn(prisma, '$queryRaw').mockImplementationOnce(queryRaw).mockRejectedValueOnce(new Error('limiter unavailable'));
    try {
      expect((await app.inject({ method: 'POST', url, payload: { email: 'parent@example.test' } })).statusCode).toBe(500);
      expect(staffLookup).not.toHaveBeenCalled();
      expect(parentLookup).not.toHaveBeenCalled();
      expect(await prisma.requestRateLimitBucket.count()).toBe(1);
    } finally { await app.close(); }
  });

  it('fails closed when the network limiter fails, without lookups, buckets or mail', async () => {
    const app = createApp();
    const staffLookup = vi.spyOn(prisma.staffUser, 'findUnique');
    const parentLookup = vi.spyOn(prisma.registration, 'findMany');
    const send = vi.spyOn(app.testDeps.mailer, 'send');
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('limiter unavailable'));
    try {
      expect((await app.inject({ method: 'POST', url, payload: { email: 'parent@example.test' } })).statusCode).toBe(500);
      expect(staffLookup).not.toHaveBeenCalled();
      expect(parentLookup).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
      expect(await prisma.requestRateLimitBucket.count()).toBe(0);
    } finally {
      await app.close();
    }
  });
});
