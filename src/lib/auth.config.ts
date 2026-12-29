import type { NextAuthConfig } from 'next-auth';
import type { User } from '@auth/core/types';

// Edge-safe auth configuration: imported by src/middleware.ts, so it must never
// pull in bcrypt, Prisma or any Node-only dependency. The Credentials provider
// (which needs both) is merged in src/lib/auth.ts for server runtime only.
export const authConfig = {
  pages: {
    signIn: '/login',
  },
  session: {
    strategy: 'jwt',
  },
  trustHost: true,
  secret: process.env.NEXTAUTH_SECRET,
  providers: [],
  callbacks: {
    authorized() {
      // Fine-grained redirects (login / pending / role routing) are implemented
      // in src/middleware.ts, which wraps this config. Authenticated-or-not is
      // therefore always allowed through the authorized hook itself.
      return true;
    },
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.username = user.username;
        token.role = user.role;
        token.status = user.status;
      }
      return token;
    },
    session({ session, token }) {
      const user = session.user as
        | (User & { id?: string; username?: string; role?: string; status?: string })
        | undefined;
      if (user) {
        user.id = (token.id as string | undefined) ?? '';
        user.username = (token.username as string | undefined) ?? '';
        user.role = (token.role as string | undefined) ?? 'PLAYER';
        user.status = (token.status as string | undefined) ?? 'PENDING';
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
