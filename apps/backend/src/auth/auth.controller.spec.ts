import { ForbiddenException } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AuthService } from './auth.service';
import { AuthController } from './auth.controller';

describe('Google code login', () => {
  const service = { loginWithGoogleCode: jest.fn() };
  const controller = new AuthController(service as unknown as AuthService);
  const response = {} as Response;

  function request(origin: string | undefined, requestedWith?: string): Request {
    return { headers: {}, get: (name: string) => {
      if (name.toLowerCase() === 'origin') return origin;
      if (name.toLowerCase() === 'x-requested-with') return requestedWith;
      return undefined;
    } } as Request;
  }

  beforeEach(() => { process.env.NODE_ENV = 'test'; service.loginWithGoogleCode.mockReset(); });

  it('rejects an untrusted origin or missing CSRF header before exchanging the code', () => {
    expect(() => controller.loginWithGoogleCode({ code: 'test-auth-code' }, request('https://evil.example', 'XMLHttpRequest'), response)).toThrow(ForbiddenException);
    expect(() => controller.loginWithGoogleCode({ code: 'test-auth-code' }, request('http://localhost:5173'), response)).toThrow(ForbiddenException);
    expect(service.loginWithGoogleCode).not.toHaveBeenCalled();
  });

  it('accepts the trusted browser origin with the CSRF header', () => {
    controller.loginWithGoogleCode({ code: 'test-auth-code' }, request('http://localhost:5173', 'XMLHttpRequest'), response);
    expect(service.loginWithGoogleCode).toHaveBeenCalledWith('test-auth-code', 'http://localhost:5173', response, null);
  });
});
