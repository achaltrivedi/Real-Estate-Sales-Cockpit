import { NextResponse, type NextRequest } from 'next/server';
import { accessMode, SESSION_COOKIE, verifySession } from './lib/session';

/** Every page and the live stream need a session once DASHBOARD_PASSWORD is set. */
export async function middleware(req: NextRequest) {
  const secret = process.env.DASHBOARD_PASSWORD;
  const mode = accessMode(secret, !!process.env.VERCEL);
  if (mode === 'locked')
    return new NextResponse('Dashboard locked: set DASHBOARD_PASSWORD on the host and redeploy.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  if (!secret) return NextResponse.next();
  if (await verifySession(secret, req.cookies.get(SESSION_COOKIE)?.value))
    return NextResponse.next();
  if (req.nextUrl.pathname.startsWith('/api/')) return new NextResponse(null, { status: 401 });
  const login = new URL('/login', req.url);
  login.searchParams.set('next', req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/((?!login|_next/static|_next/image|favicon.ico).*)'],
};
