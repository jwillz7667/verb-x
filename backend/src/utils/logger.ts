import pino from 'pino';
import type { LoggerService } from '@nestjs/common';

export const createNestLogger = (): LoggerService => {
  const isProduction = process.env.NODE_ENV === 'production';
  const baseLogger = pino({
    level: isProduction ? 'info' : 'debug',
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie']
    },
    transport: isProduction
      ? undefined
      : {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard'
          }
        }
  });

  return baseLogger as unknown as LoggerService;
};
