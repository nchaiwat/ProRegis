import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

/**
 * Global exception filter (OWASP API8:2023):
 * - Preserves NestJS HttpException payloads so frontend error flows remain intact.
 * - Maps payload-too-large errors cleanly to HTTP 413.
 * - Masks unexpected internal errors (HTTP 500) without exposing stack traces or DB internals.
 */
@Catch()
export class SafeHttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(SafeHttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        response.status(status).json({ statusCode: status, message: body });
      } else {
        response.status(status).json(body);
      }
      return;
    }

    const anyErr = exception as any;
    if (anyErr?.type === 'entity.too.large' || anyErr?.status === 413 || anyErr?.statusCode === 413) {
      response.status(HttpStatus.PAYLOAD_TOO_LARGE).json({
        statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
        message: 'ขนาดข้อมูลเกินขีดจำกัดที่ระบบอนุญาต (Payload Too Large)',
        error: 'Payload Too Large',
      });
      return;
    }

    const method = request?.method || 'UNKNOWN';
    const url = request?.url || 'UNKNOWN';
    this.logger.error(
      `Unhandled exception on ${method} ${url}: ${anyErr?.message || String(exception)}`,
      anyErr?.stack,
    );

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง',
      error: 'Internal Server Error',
    });
  }
}
