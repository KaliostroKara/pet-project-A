import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { RouterProvider } from 'react-router';
import { ToastProvider } from '../components/ui/Toast.tsx';
import { queryClient } from './queryClient.ts';
import { router } from './router.tsx';
import { SessionProvider } from './session.tsx';

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </SessionProvider>
      </QueryClientProvider>
    </MotionConfig>
  );
}
