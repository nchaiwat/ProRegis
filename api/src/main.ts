import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { buildCorsOriginChecker } from './common/api-security';
import { SafeHttpExceptionFilter } from './common/http-exception.filter';

const SENSITIVE_NO_STORE_PREFIXES = [
  '/auth',
  '/api/auth',
  '/v1/auth',
  '/api/v1/auth',
  '/settings',
  '/api/settings',
  '/backoffice/settings',
  '/api/backoffice/settings',
  '/users',
  '/api/users',
  '/v1/directory',
  '/api/v1/directory',
  '/directory',
  '/api/directory',
  '/v1/system/blueprint',
  '/api/v1/system/blueprint',
  '/system/blueprint',
  '/api/system/blueprint',
];

function getLocalIp(): string {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

async function bootstrap() {
  // ---------------------------------------------------------------------------
  // HTTPS support — ถ้ามี certs ให้รันแบบ HTTPS (สำหรับ mobile testing)
  // ---------------------------------------------------------------------------
  const certDir = path.join(process.cwd(), '..', 'web', 'certs');
  const keyPath = path.join(certDir, 'key.pem');
  const certPath = path.join(certDir, 'cert.pem');

  const useHttps = fs.existsSync(keyPath) && fs.existsSync(certPath);

  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    ...(useHttps && {
      httpsOptions: {
        key: fs.readFileSync(keyPath),
        cert: fs.readFileSync(certPath),
      },
    }),
  });

  // OWASP API4: Route-aware payload size limits (10MB for product image upload, 2MB for general JSON API)
  const json10mb = express.json({ limit: '10mb' });
  const json2mb = express.json({ limit: '2mb' });
  const urlencoded2mb = express.urlencoded({ extended: true, limit: '2mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const reqPath = (req.path || req.url || '').split('?')[0];
    if (reqPath === '/backoffice/upload-image' || reqPath === '/api/backoffice/upload-image') {
      return json10mb(req, res, next);
    }
    return json2mb(req, res, next);
  });
  app.use(urlencoded2mb);

  // OWASP API8: Security Headers & Cache-Control: no-store on sensitive auth/admin routes
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self)');
    const reqPath = (req.path || req.url || '').split('?')[0];
    if (SENSITIVE_NO_STORE_PREFIXES.some((prefix) => reqPath === prefix || reqPath.startsWith(`${prefix}/`))) {
      res.setHeader('Cache-Control', 'no-store, no-cache, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  // OWASP API8: Strict CORS Allowlist (never '*' with credentials: true)
  app.enableCors({
    origin: buildCorsOriginChecker(),
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    exposedHeaders: ['X-Session-Expired', 'Retry-After', 'X-CIAM-Framework-Version', 'X-Challenge-Expired'],
    credentials: true,
  });

  // OWASP API8: Safe Exception Filter (no stack traces / DB details on 500)
  app.useGlobalFilters(new SafeHttpExceptionFilter());

  const port = process.env.PORT ?? (useHttps ? 3444 : 3001);
  await app.listen(port, '0.0.0.0');

  const protocol = useHttps ? 'https' : 'http';
  console.log(`[NESTJS BACKEND] Running on ${protocol}://0.0.0.0:${port}`);
  if (useHttps) {
    const localIp = getLocalIp();
    console.log(`[NESTJS BACKEND] HTTPS enabled — LAN: https://${localIp}:${port}`);
  }
}
bootstrap();

