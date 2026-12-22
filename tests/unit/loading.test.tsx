import { screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { on, open, profile } from './harness.tsx';

vi.mock('../../src/pages/Rules.tsx', () => { throw new Error('Failed to fetch dynamically imported module'); });

it('keeps the menu when the code of a page does not arrive', async () => {
  on('get_me', () => ({ data: profile }));
  const user = open('/history');
  expect((await screen.findByRole('heading', { level: 1, name: 'Історія' }))).toBeTruthy();
  expect(document.title).toBe('Історія · Патріоти');
  await user.click(screen.getByRole('link', { name: 'Правила' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Сторінка не завантажилася');
  expect(document.title).toBe('Правила · Патріоти');
  await user.click(screen.getByRole('link', { name: 'Каса' }));
  await waitFor(() => expect(screen.queryByText(/Сторінка не завантажилася/)).toBeNull());
});
