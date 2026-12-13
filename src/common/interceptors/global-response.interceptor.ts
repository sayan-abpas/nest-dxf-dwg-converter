import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { FormattedResponse } from '../interfaces/interfaces';

/** Same response envelope as nest-abpas3. File responses are passed through. */
@Injectable()
export class ResponseFormatterInterceptor<T> implements NestInterceptor<
  T,
  FormattedResponse<T> | T
> {
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<FormattedResponse<T> | T> {
    const response = context.switchToHttp().getResponse();

    return next.handle().pipe(
      map((data) => {
        if (data instanceof StreamableFile) return data as T;
        const statusCode = response.statusCode;
        return {
          success: statusCode >= 200 && statusCode < 300,
          data,
          error: null,
        };
      }),
    );
  }
}
