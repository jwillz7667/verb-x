import 'reflect-metadata';
import { Logger } from 'pino';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app/app.module.js';
import { configureTelemetry } from './telemetry.js';
import { createNestLogger } from './utils/logger.js';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard.js';

async function bootstrap(): Promise<void> {
  const telemetry = await configureTelemetry();
  const logger = createNestLogger();

  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    logger
  });

  app.useLogger(logger as Logger);

  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'readyz', method: undefined },
      { path: 'livez', method: undefined },
      { path: 'twilio/(.*)', method: undefined }
    ]
  });

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-eval'"]
        }
      }
    })
  );

  app.enableCors({
    origin: process.env.FRONTEND_URL?.split(',') ?? ['http://localhost:3000'],
    credentials: true
  });

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true
    })
  );

  app.useGlobalGuards(app.get(JwtAuthGuard), app.get(ThrottlerGuard));

  const swaggerConfig = new DocumentBuilder()
    .setTitle('AI Agents Dashboard API')
    .setDescription('REST contract for the agents, workflows, tracing, and realtime voice services')
    .setVersion('1.0.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' })
    .addServer({ url: '/api/v1', description: 'Relative server' })
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig, {
    include: [],
    deepScanRoutes: true
  });
  SwaggerModule.setup('docs', app, document, {
    explorer: true,
    swaggerOptions: {
      persistAuthorization: true
    }
  });

  const port = Number.parseInt(process.env.PORT ?? '8080', 10);
  await app.listen(port, '0.0.0.0');

  logger.log(`Backend server listening on port ${port}`);

  const shutdown = async () => {
    await app.close();
    await telemetry.shutdown();
    logger.log('Backend server gracefully shut down');
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

bootstrap().catch((error) => {
  console.error('Fatal bootstrap error', error);
  process.exit(1);
});
