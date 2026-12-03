import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { enterpriseRateTracker } from './enterprise-rate-tracker';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

describe('Enterprise rate key', () => {
  const secret = 'fixture-secret-only-for-rate-tracker-tests';
  const original = process.env.JWT_ACCESS_SECRET;
  const jwt = new JwtService({ secret });
  const sign = (sub: number) => jwt.sign({ sub, typ: 'access' }, { expiresIn: 60 });
  const context = (guarded: boolean) => {
    const handler = () => undefined;
    if (guarded) Reflect.defineMetadata(GUARDS_METADATA, [JwtAuthGuard], handler);
    return { getClass: () => class Fixture {}, getHandler: () => handler } as ExecutionContext;
  };
  const request = (token: string, path = '/api/admin/access/customers', method = 'GET') => ({
    path, method, ip: '127.0.0.1', headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': '203.0.113.1' },
  }) as Request;

  beforeAll(() => { process.env.JWT_ACCESS_SECRET = secret; });
  afterAll(() => {
    if (original === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = original;
  });

  it('separates signed accounts behind one IP on protected reads', () => {
    expect(enterpriseRateTracker(request(sign(1)), context(true))).toBe('account:1');
    expect(enterpriseRateTracker(request(sign(2)), context(true))).toBe('account:2');
  });

  it('keeps IP scope for unverifiable credentials, public routes and checkout', () => {
    expect(enterpriseRateTracker(request('not-a-token'), context(true))).toBe('ip:127.0.0.1');
    expect(enterpriseRateTracker(request(sign(1), '/api/products'), context(false))).toBe('ip:127.0.0.1');
    expect(enterpriseRateTracker(request(sign(1), '/api/orders', 'POST'), context(true))).toBe('ip:127.0.0.1');
  });
});
