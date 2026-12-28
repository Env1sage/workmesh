import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { env } from './common/env.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule);
app.set('trust proxy', env.TRUST_PROXY);
app.setGlobalPrefix('api/v1');
app.use(helmet());
app.enableShutdownHooks();
await app.listen(env.PORT, env.HOST);
