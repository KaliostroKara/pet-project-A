import { ErrorNote } from '../components/ui/index.tsx';
import { uk } from '../content/uk.ts';

/**
 * Shown instead of a page whose code did not arrive or that crashed. Browsers may remember a failed
 * module until the next page load, so the retry reloads, but only once the site answers again:
 * reloading offline would replace the app with the browser's own error page.
 */
export function PageFailed() {
  const reload = () => {
    fetch(window.location.origin, { cache: 'no-store' }).then(() => window.location.reload(), () => undefined);
  };
  return <ErrorNote error={uk.common.pageFailed} onRetry={reload} />;
}
