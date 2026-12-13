import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';

@Injectable()
export class RequestLoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(req: Request, res: Response, next: NextFunction) {
    const { method, originalUrl } = req;
    const startTime = Date.now();

    res.on('finish', () => {
      const line = `${method} ${originalUrl} ${res.statusCode} - ${Date.now() - startTime}ms`;
      if (res.statusCode >= 400) this.logger.error(line);
      else this.logger.log(line);
    });

    next();
  }
}
