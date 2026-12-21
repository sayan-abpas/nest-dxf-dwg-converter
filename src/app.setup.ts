import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import helmet from 'helmet';
import * as path from 'path';
import { API_PREFIX } from './common/constants/common.constants';

/** HTTP configuration shared by main.ts and the end-to-end tests. */
export function setupApp(app: NestExpressApplication): void {
  app.use(
    helmet({
      // The server is often reached over plain HTTP on an intranet address.
      hsts: false,
      contentSecurityPolicy: {
        directives: {
          'img-src': ["'self'", 'data:'],
          'upgrade-insecure-requests': null,
        },
      },
    }),
  );

  // Behind IIS / nginx the client address comes from X-Forwarded-For; without
  // this the rate limiter would see every user as the proxy.
  if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', true);

  // Previews and plots are text heavy and compress very well.
  app.use(compression({ filter: () => true }));

  const origins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (origins.length) app.enableCors({ origin: origins, credentials: true });

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.setGlobalPrefix(API_PREFIX);
  app.useStaticAssets(path.join(__dirname, '..', 'public'));
}
