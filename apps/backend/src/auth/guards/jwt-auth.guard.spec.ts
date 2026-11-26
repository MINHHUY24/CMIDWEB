import { UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const guard = new JwtAuthGuard();

  it('returns 401 when no JWT produced an authenticated user', () => {
    expect(() => guard.handleRequest(null, null)).toThrow(
      UnauthorizedException,
    );
  });

  it('returns 401 when Passport reports an invalid JWT', () => {
    expect(() => guard.handleRequest(new Error('invalid token'), null)).toThrow(
      UnauthorizedException,
    );
  });

  it('allows the user Passport validated', () => {
    const user = { id: 17 };

    expect(guard.handleRequest(null, user)).toBe(user);
  });
});
