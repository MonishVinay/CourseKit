import { BITS_HYDERABAD_DOMAIN, parseBitsHyderabadStudentEmail } from '@coursekit/shared';
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbPool } from '../db/client.js';
import {
  AppError,
  clearSessionCookie,
  createSession,
  deleteSessionByToken,
  getStudentFromRequest,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  upsertStudentFromVerifiedEmail,
} from '../services/auth.js';

const OAUTH_STATE_COOKIE = 'coursekit_oauth_state';

function signOAuthPayload(payload: object, secret: string): string {
  const json = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(json).digest('base64url');
  return `${json}.${sig}`;
}

function verifyOAuthPayload(token: string, secret: string): { state: string; verifier: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [json, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(json).digest('base64url');
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
    return null;
  }
  const parsed = JSON.parse(Buffer.from(json, 'base64url').toString('utf8'));
  if (!parsed?.state || !parsed?.verifier) return null;
  return parsed;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  db: DbPool,
  config: AppConfig,
): Promise<void> {
  app.get('/api/auth/config', async () => {
    const googleConfigured =
      Boolean(config.googleClientId) &&
      Boolean(config.googleClientSecret) &&
      !config.googleClientId.startsWith('your-google-client-id');

    return {
      googleEnabled: googleConfigured,
      devAuthEnabled: config.enableDevAuth,
      allowedDomain: BITS_HYDERABAD_DOMAIN,
    };
  });

  app.get('/api/auth/me', async (request, reply) => {
    const student = await getStudentFromRequest(db, request, config);
    if (!student) {
      return reply.status(401).send({ error: 'UNAUTHENTICATED', message: 'Not signed in.' });
    }
    return { student };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const token = request.cookies?.[SESSION_COOKIE_NAME];
    if (token) {
      await deleteSessionByToken(db, token, config);
    }
    clearSessionCookie(reply, config);
    return { ok: true };
  });

  app.get('/api/auth/google', async (_request, reply) => {
    if (
      !config.googleClientId ||
      !config.googleClientSecret ||
      config.googleClientId.startsWith('your-google-client-id')
    ) {
      throw new AppError(
        503,
        'GOOGLE_OAUTH_NOT_CONFIGURED',
        'Google OAuth is not configured on this server.',
      );
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

    const signedCookie = signOAuthPayload({ state, verifier }, config.sessionSecret);
    reply.setCookie(OAUTH_STATE_COOKIE, signedCookie, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      path: '/api/auth/google',
      maxAge: 600,
    });

    const params = new URLSearchParams({
      client_id: config.googleClientId,
      redirect_uri: config.googleCallbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      hd: BITS_HYDERABAD_DOMAIN,
      prompt: 'select_account',
    });

    return reply.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });

  app.get('/api/auth/google/callback', async (request, reply) => {
    const query = request.query as { code?: string; state?: string; error?: string };
    const redirectError = (msg: string) =>
      reply.redirect(`${config.appOrigin}/login?authError=${encodeURIComponent(msg)}`);

    if (query.error) {
      return redirectError(`Google sign-in failed: ${query.error}`);
    }

    if (!query.code || !query.state) {
      return redirectError('Missing authorization code or state from Google.');
    }

    const rawStateCookie = request.cookies?.[OAUTH_STATE_COOKIE];
    reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/api/auth/google' });

    if (!rawStateCookie) {
      return redirectError('OAuth session expired. Please try signing in again.');
    }

    const verifiedPayload = verifyOAuthPayload(rawStateCookie, config.sessionSecret);
    if (!verifiedPayload || verifiedPayload.state !== query.state) {
      return redirectError('Invalid OAuth state. Please try signing in again.');
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: query.code,
        client_id: config.googleClientId,
        client_secret: config.googleClientSecret,
        redirect_uri: config.googleCallbackUrl,
        grant_type: 'authorization_code',
        code_verifier: verifiedPayload.verifier,
      }),
    });

    if (!tokenRes.ok) {
      return redirectError('Failed to verify Google authorization code.');
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return redirectError('Missing access token from Google.');
    }

    const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });

    if (!userInfoRes.ok) {
      return redirectError('Could not retrieve Google account profile.');
    }

    const userInfo = (await userInfoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      hd?: string;
      name?: string;
    };

    if (!userInfo.email || userInfo.email_verified !== true) {
      return redirectError('Your Google account must have a verified email address.');
    }

    if (userInfo.hd && userInfo.hd.toLowerCase() !== BITS_HYDERABAD_DOMAIN) {
      return redirectError(`Only @${BITS_HYDERABAD_DOMAIN} accounts are permitted.`);
    }

    const parsedEmail = parseBitsHyderabadStudentEmail(userInfo.email);
    if (!parsedEmail.valid) {
      return redirectError(parsedEmail.reason);
    }

    const student = await upsertStudentFromVerifiedEmail(db, {
      email: userInfo.email,
      emailVerified: true,
      googleSub: userInfo.sub ?? null,
      displayName: userInfo.name ?? null,
    });

    const session = await createSession(db, student.id, config);
    setSessionCookie(reply, session.token, session.expiresAt, config);

    const nextPath = student.onboardingCompleted ? '/dashboard' : '/onboarding';
    return reply.redirect(`${config.appOrigin}${nextPath}`);
  });

  // Development-only authentication routes (strictly disabled in production)
  if (config.enableDevAuth && config.nodeEnv !== 'production') {
    app.get('/api/auth/dev/accounts', async () => {
      const res = await db.query<{
        username: string;
        email: string;
        admission_batch: number;
        degree_type: string | null;
        effective_programme_code: string | null;
        current_semester: string | null;
        onboarding_completed: boolean;
      }>(
        `SELECT username, email, admission_batch, degree_type, effective_programme_code,
                current_semester, onboarding_completed
         FROM students
         WHERE username IN ('5-9047', '4-9101', '4-9205', '3-9318', '5-9112', '4-9412')
         ORDER BY username ASC`,
      );
      return { accounts: res.rows };
    });

    const DevLoginSchema = z.object({
      email: z.string().email(),
    });

    app.post(
      '/api/auth/dev/login',
      {
        config: {
          rateLimit: {
            max: 60,
            timeWindow: '1 minute',
          },
        },
      },
      async (request, reply) => {
        const body = DevLoginSchema.parse(request.body);
        const student = await upsertStudentFromVerifiedEmail(db, {
          email: body.email,
          emailVerified: true,
          googleSub: null,
        });
        const session = await createSession(db, student.id, config);
        setSessionCookie(reply, session.token, session.expiresAt, config);
        return { student };
      },
    );
  }
}
