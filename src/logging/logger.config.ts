import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Params } from 'nestjs-pino';

// Tests replace write() to read the logs.
export const logStream = {
  write: (line: string) => {
    process.stdout.write(line);
  },
};

// Use the caller's request id if it looks safe, otherwise create one.
function requestId(req: IncomingMessage, res: ServerResponse) {
  const given = req.headers['x-request-id'];
  const id = typeof given === 'string' && /^[\w-]{1,64}$/.test(given) ? given : randomUUID();
  res.setHeader('x-request-id', id);
  return id;
}

export function loggerOptions(level: string): Params {
  return {
    pinoHttp: [
      {
        level,
        genReqId: requestId,
        // Only these fields are logged, so tokens and passwords never are.
        serializers: {
          req: (req: { id: string; method: string; url: string }) => ({
            id: req.id,
            method: req.method,
            url: req.url,
          }),
          res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
        },
        // Keep other log lines small: add the request id, not the whole request.
        quietReqLogger: true,
        customLogLevel: (_req, res, error) => {
          if (error || res.statusCode >= 500) return 'error';
          return res.statusCode >= 400 ? 'warn' : 'info';
        },
        autoLogging: { ignore: (req) => req.url === '/health' },
      },
      logStream,
    ],
  };
}
