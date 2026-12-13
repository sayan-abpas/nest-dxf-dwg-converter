import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

/** Same error envelope as nest-abpas3. Unknown errors are never leaked. */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('GlobalExceptionFilter');

  catch(exception: any, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: any = 'Internal server error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      message = typeof body === 'string' ? body : (body as any).message;
    } else {
      this.logger.error(
        `Unhandled 500 on ${request.method} ${request.url}: ${exception?.message ?? exception}`,
        exception?.stack,
      );
    }

    if (response.headersSent) {
      response.end();
      return;
    }

    response.status(status).json({
      success: false,
      data: null,
      error: { statusCode: status, message },
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}
