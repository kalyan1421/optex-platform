import {
  applyDecorators,
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';

/**
 * `?requestId=`: the client's own id for one customer action (migration 0110).
 *
 * The client sends the same id on every try of the same action. When the server
 * did the work but its answer was lost, the next try is recognised and changes
 * nothing, instead of adding a second unit or storing a second prescription.
 * Optional: without one, a route behaves as it did before.
 *
 * In the query, not the body, on purpose. The API refuses body fields it does
 * not know (`forbidNonWhitelisted`), and the storefront goes live minutes before
 * the API that comes with it, so for that time a body field would have failed
 * every add to cart. A query parameter is ignored by an API that predates it.
 */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{7,63}$/;

/** Validates the optional `requestId` query value. */
@Injectable()
export class RequestIdPipe implements PipeTransform<unknown, string | undefined> {
  transform(value: unknown): string | undefined {
    if (value === undefined || value === '') return undefined;
    if (typeof value !== 'string' || !REQUEST_ID_PATTERN.test(value)) {
      throw new BadRequestException(
        'requestId must be 8 to 64 letters, digits, dots, dashes or underscores.',
      );
    }
    return value;
  }
}

/** Documents `?requestId=` on a route. */
export const ApiRequestId = (): MethodDecorator =>
  applyDecorators(
    ApiQuery({
      name: 'requestId',
      required: false,
      schema: { type: 'string', pattern: REQUEST_ID_PATTERN.source },
      description:
        'The same id on every try of one customer action. A repeat changes nothing and is ' +
        'answered as if it were the first.',
    }),
  );
