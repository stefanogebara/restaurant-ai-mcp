/**
 * Sentry Error Tracking - Frontend
 *
 * Initializes Sentry for React error tracking and performance monitoring.
 * Uses the v7 React Router integration to match react-router-dom v7.x.
 */

import { useEffect } from 'react';
import * as Sentry from '@sentry/react';
import { redactEnvelope } from './redactDemoToken';
import { createRoutesFromChildren, matchRoutes, useLocation, useNavigationType } from 'react-router-dom';

// The one way out of the browser: errors, breadcrumbs, transactions and session
// replays. No demo token passes, whatever field an address sits in.
function redactingTransport(options: Parameters<typeof Sentry.makeFetchTransport>[0]) {
  const transport = Sentry.makeFetchTransport(options);
  return { ...transport, send: (envelope: Parameters<typeof transport.send>[0]) => transport.send(redactEnvelope(envelope)) };
}

export function initSentry() {
  // Only initialize in production with DSN configured
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  const environment = import.meta.env.MODE;

  if (dsn && environment === 'production') {
    Sentry.init({
      dsn,
      environment,
      transport: redactingTransport,

      // Performance Monitoring with React Router v7 instrumentation
      // (react-router-dom is v7.x — using the v6 integration caused
      // navigation interception bugs that redirected dashboard pages)
      integrations: [
        Sentry.reactRouterV7BrowserTracingIntegration({
          useEffect,
          useLocation,
          useNavigationType,
          createRoutesFromChildren,
          matchRoutes,
        }),
        Sentry.replayIntegration({
          maskAllText: false,
          blockAllMedia: false,
          // A compressed recording cannot be read by redactingTransport.
          useCompression: false,
        }),
      ],

      // Performance monitoring - capture 10% of transactions
      tracesSampleRate: 0.1,

      // Session Replay - capture 10% of sessions, 100% of error sessions
      replaysSessionSampleRate: 0.1,
      replaysOnErrorSampleRate: 1.0,

      // Release tracking
      release: import.meta.env.VITE_VERCEL_GIT_COMMIT_SHA || 'development',

      // Error filtering
      beforeSend(event) {
        // Don't send errors from browser extensions
        if (event.exception) {
          const error = event.exception.values?.[0];
          if (error?.stacktrace?.frames?.some(frame =>
            frame.filename?.includes('chrome-extension://') ||
            frame.filename?.includes('moz-extension://')
          )) {
            return null;
          }
        }

        return event;
      },

      // Ignore certain errors
      ignoreErrors: [
        // Network errors
        'NetworkError',
        'Network request failed',
        'Failed to fetch',
        // Browser extension errors
        'ResizeObserver loop limit exceeded',
        'Non-Error promise rejection captured',
      ],
    });

    console.log('✅ Sentry initialized for error tracking');
    return true;
  }

  console.log('ℹ️ Sentry not initialized (missing VITE_SENTRY_DSN or not in production)');
  return false;
}

// Export Sentry for manual error tracking
export { Sentry };
