import NextAuth, { CredentialsSignin } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';

import { authConfig } from './auth.config';
import { prisma } from './prisma';
import { consume, clientIpFromRequest } from './rate-limit';
import { loginSchema } from './validation/auth';

class InvalidCredentialsError extends CredentialsSignin {
  code = 'invalid_credentials';
}

class TooManyAttemptsError extends CredentialsSignin {
  code = 'too_many_attempts';
}

class PendingApprovalError extends CredentialsSignin {
  code = 'pending_approval';
}

class AccountRejectedError extends CredentialsSignin {
  code = 'account_rejected';
}

class AccountSuspendedError extends CredentialsSignin {
  code = 'account_suspended';
}

class AccountBannedError extends CredentialsSignin {
  code = 'account_banned';
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        identifier: { label: 'Username or email', type: 'text' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, request) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) {
          throw new InvalidCredentialsError();
        }

        const ip =
          request instanceof Request ? clientIpFromRequest(request) : 'unknown';
        const limited = consume(`login:${ip}`, 10, 60_000);
        if (!limited.ok) {
          throw new TooManyAttemptsError();
        }

        const { identifier, password } = parsed.data;
        const user = await prisma.user.findFirst({
          where: {
            OR: [{ username: identifier }, { email: identifier }],
          },
        });

        if (!user) {
          throw new InvalidCredentialsError();
        }

        const passwordMatches = await bcrypt.compare(password, user.passwordHash);
        if (!passwordMatches) {
          throw new InvalidCredentialsError();
        }

        const isAdmin = user.role === 'OWNER' || user.role === 'ADMIN';
        if (!isAdmin) {
          switch (user.status) {
            case 'PENDING':
              throw new PendingApprovalError();
            case 'REJECTED':
              throw new AccountRejectedError();
            case 'SUSPENDED':
              throw new AccountSuspendedError();
            case 'BANNED':
              throw new AccountBannedError();
            case 'APPROVED':
              break;
            default:
              throw new InvalidCredentialsError();
          }
        }

        await prisma.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() },
        });

        return {
          id: user.id,
          username: user.username,
          role: user.role,
          status: user.status,
        };
      },
    }),
  ],
});
