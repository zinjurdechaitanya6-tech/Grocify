import 'dotenv/config';
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { json } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const trustProxy = process.env.TRUST_PROXY?.trim();
  if (trustProxy === 'true' || trustProxy === '1') {
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
  } else if (trustProxy && Number.isFinite(Number(trustProxy)) && Number(trustProxy) > 0) {
    app.getHttpAdapter().getInstance().set('trust proxy', Math.floor(Number(trustProxy)));
  }
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(json({ limit: '8mb' }));
  const configuredOrigins = [process.env.WEB_ORIGIN, process.env.WEB_ORIGINS]
    .filter((value): value is string => Boolean(value))
    .flatMap((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean));
  const devOrigins =
    process.env.NODE_ENV === 'production'
      ? []
      : ['http://localhost:3002', 'http://localhost:3003'];
  const allowedOrigins = [...new Set([...devOrigins, ...configuredOrigins])];
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Idempotency-Key'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  const port = Number(process.env.API_PORT || 3001);
  await app.listen(port);
}

bootstrap();
