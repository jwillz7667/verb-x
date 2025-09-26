const { withSentryConfig } = require('@sentry/nextjs');

const nextConfig = {
  reactStrictMode: true,
  experimental: {
    appDir: true
  },
  sentry: {
    hideSourceMaps: true
  }
};

module.exports = withSentryConfig(nextConfig, {
  silent: true,
  captureConsole: true
});
