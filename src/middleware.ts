import { NextResponse } from 'next/server';

import NextAuth from 'next-auth';

import { authConfig } from '@/lib/auth.config';

const { auth } = NextAuth(authConfig);

const PLAYER_PAGES = ['/profile', '/transactions', '/leaderboard'];

function isPlayerPage(pathname: string): boolean {
  return pathname.startsWith('/casino') || PLAYER_PAGES.includes(pathname);
}

export default auth((req) => {
  const { nextUrl } = req;
  const pathname = nextUrl.pathname;
  const session = req.auth;
  const isLoggedIn = Boolean(session?.user?.id);
  const role = session?.user?.role;
  const status = session?.user?.status;

  const isAdminArea = pathname === '/admin' || pathname.startsWith('/admin/');
  const isAuthPage = pathname === '/login' || pathname === '/register';
  const isProtectedPage = isAdminArea || isPlayerPage(pathname);

  if (!isLoggedIn) {
    if (isProtectedPage) {
      const loginUrl = new URL('/login', nextUrl.origin);
      loginUrl.searchParams.set('callbackUrl', nextUrl.toString());
      return Response.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  const isAdmin = role === 'OWNER' || role === 'ADMIN';

  // Authenticated users never see the login or register pages again.
  if (isAuthPage) {
    const destination = isAdmin ? '/admin' : '/casino';
    return Response.redirect(new URL(destination, nextUrl.origin));
  }

  // Admin pages are gated against the live database role in the admin layout
  // and every admin API route. Keeping the middleware check to authentication
  // lets newly promoted administrators enter without a stale-JWT redirect,
  // while players are still redirected server-side before any admin page renders.
  if (isPlayerPage(pathname) && !isAdmin && status !== 'APPROVED') {
    return Response.redirect(new URL('/pending', nextUrl.origin));
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    '/admin/:path*',
    '/casino/:path*',
    '/profile',
    '/transactions',
    '/leaderboard',
    '/login',
    '/register',
  ],
};
