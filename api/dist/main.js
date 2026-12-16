"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const core_1 = require("@nestjs/core");
const app_module_1 = require("./app.module");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const os = __importStar(require("os"));
const express = __importStar(require("express"));
const api_security_1 = require("./common/api-security");
const http_exception_filter_1 = require("./common/http-exception.filter");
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
function getLocalIp() {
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
    const certDir = path.join(process.cwd(), '..', 'web', 'certs');
    const keyPath = path.join(certDir, 'key.pem');
    const certPath = path.join(certDir, 'cert.pem');
    const useHttps = fs.existsSync(keyPath) && fs.existsSync(certPath);
    const app = await core_1.NestFactory.create(app_module_1.AppModule, {
        bodyParser: false,
        ...(useHttps && {
            httpsOptions: {
                key: fs.readFileSync(keyPath),
                cert: fs.readFileSync(certPath),
            },
        }),
    });
    const json10mb = express.json({ limit: '10mb' });
    const json2mb = express.json({ limit: '2mb' });
    const urlencoded2mb = express.urlencoded({ extended: true, limit: '2mb' });
    app.use((req, res, next) => {
        const reqPath = (req.path || req.url || '').split('?')[0];
        if (reqPath === '/backoffice/upload-image' || reqPath === '/api/backoffice/upload-image') {
            return json10mb(req, res, next);
        }
        return json2mb(req, res, next);
    });
    app.use(urlencoded2mb);
    app.use((req, res, next) => {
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
    app.enableCors({
        origin: (0, api_security_1.buildCorsOriginChecker)(),
        methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
        exposedHeaders: ['X-Session-Expired', 'Retry-After', 'X-CIAM-Framework-Version', 'X-Challenge-Expired'],
        credentials: true,
    });
    app.useGlobalFilters(new http_exception_filter_1.SafeHttpExceptionFilter());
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
//# sourceMappingURL=main.js.map