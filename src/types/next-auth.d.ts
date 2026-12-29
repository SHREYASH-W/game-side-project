import type { DefaultSession, User } from '@auth/core/types';

// NextAuth v5 types the session/JWT callbacks against @auth/core, so the core
// interfaces are augmented too; the `next-auth` augmentations cover code that
// imports Session/User/JWT types directly from "next-auth".
declare module '@auth/core/types' {
  interface User {
    username?: string;
    role?: string;
    status?: string;
  }
}

declare module 'next-auth' {
  interface Session {
    user?: User & DefaultSession['user'];
  }

  interface User {
    username?: string;
    role?: string;
    status?: string;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id?: string;
    username?: string;
    role?: string;
    status?: string;
  }
}
