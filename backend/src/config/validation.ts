import Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(8080),
  DATABASE_URL: Joi.string().uri().required(),
  SUPABASE_URL: Joi.string().uri().required(),
  SUPABASE_SERVICE_ROLE_KEY: Joi.string().required(),
  SUPABASE_ANON_KEY: Joi.string().required(),
  JWT_PRIVATE_KEY: Joi.string().required(),
  JWT_PUBLIC_KEY: Joi.string().required(),
  REDIS_URL: Joi.string().uri().required(),
  FRONTEND_URL: Joi.string().required(),
  BACKEND_PUBLIC_URL: Joi.string().uri().optional(),
  SENTRY_DSN: Joi.string().uri().optional(),
  BULLMQ_PREFIX: Joi.string().default('agents-dashboard'),
  OPENAI_API_KEY: Joi.string().optional(),
  OPENAI_REALTIME_MODEL: Joi.string().optional(),
  OTEL_EXPORTER_OTLP_ENDPOINT: Joi.string().uri().optional(),
  OTEL_SERVICE_NAME: Joi.string().default('agents-backend')
});
