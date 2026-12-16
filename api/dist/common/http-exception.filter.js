"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var SafeHttpExceptionFilter_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.SafeHttpExceptionFilter = void 0;
const common_1 = require("@nestjs/common");
let SafeHttpExceptionFilter = SafeHttpExceptionFilter_1 = class SafeHttpExceptionFilter {
    logger = new common_1.Logger(SafeHttpExceptionFilter_1.name);
    catch(exception, host) {
        const ctx = host.switchToHttp();
        const response = ctx.getResponse();
        const request = ctx.getRequest();
        if (exception instanceof common_1.HttpException) {
            const status = exception.getStatus();
            const body = exception.getResponse();
            if (typeof body === 'string') {
                response.status(status).json({ statusCode: status, message: body });
            }
            else {
                response.status(status).json(body);
            }
            return;
        }
        const anyErr = exception;
        if (anyErr?.type === 'entity.too.large' || anyErr?.status === 413 || anyErr?.statusCode === 413) {
            response.status(common_1.HttpStatus.PAYLOAD_TOO_LARGE).json({
                statusCode: common_1.HttpStatus.PAYLOAD_TOO_LARGE,
                message: 'ขนาดข้อมูลเกินขีดจำกัดที่ระบบอนุญาต (Payload Too Large)',
                error: 'Payload Too Large',
            });
            return;
        }
        const method = request?.method || 'UNKNOWN';
        const url = request?.url || 'UNKNOWN';
        this.logger.error(`Unhandled exception on ${method} ${url}: ${anyErr?.message || String(exception)}`, anyErr?.stack);
        response.status(common_1.HttpStatus.INTERNAL_SERVER_ERROR).json({
            statusCode: common_1.HttpStatus.INTERNAL_SERVER_ERROR,
            message: 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง',
            error: 'Internal Server Error',
        });
    }
};
exports.SafeHttpExceptionFilter = SafeHttpExceptionFilter;
exports.SafeHttpExceptionFilter = SafeHttpExceptionFilter = SafeHttpExceptionFilter_1 = __decorate([
    (0, common_1.Catch)()
], SafeHttpExceptionFilter);
//# sourceMappingURL=http-exception.filter.js.map