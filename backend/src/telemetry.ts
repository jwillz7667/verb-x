import { NodeSDK } from '@opentelemetry/sdk-node';
import { trace, context } from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { SentrySpanProcessor } from '@sentry/opentelemetry-node';
import { Resource } from '@opentelemetry/resources';
import { SemanticResourceAttributes } from '@opentelemetry/semantic-conventions';

let sdk: NodeSDK | null = null;

export async function configureTelemetry(): Promise<NodeSDK> {
  if (sdk) {
    return sdk;
  }

  const resource = new Resource({
    [SemanticResourceAttributes.SERVICE_NAME]:
      process.env.OTEL_SERVICE_NAME ?? 'agents-backend',
    [SemanticResourceAttributes.SERVICE_VERSION]: process.env.npm_package_version ?? '0.1.0'
  });

  const exporters = [];

  if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
    exporters.push(
      new OTLPTraceExporter({
        url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT
      })
    );
  }

  const spanProcessor = new SentrySpanProcessor({
    sentry: {
      dsn: process.env.SENTRY_DSN,
      tracesSampleRate: parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '0.1')
    }
  });

  sdk = new NodeSDK({
    spanProcessor,
    resource,
    traceExporter: exporters[0]
  });

  await sdk.start();
  return sdk;
}

export async function shutdownTelemetry(): Promise<void> {
  if (!sdk) {
    return;
  }

  await sdk.shutdown();
  sdk = null;
}

export function getCurrentSpan() {
  return trace.getSpan(context.active());
}
