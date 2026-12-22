import { useState, type ReactNode } from 'react';
import { fill, uk } from '../../content/uk.ts';
import { Dialog } from './Dialog.tsx';
import { Button, Field } from './index.tsx';

/** A step that cannot be undone. The admin types the name of what it affects first (SPEC 10). */
export function ConfirmDialog({ title, name, action, disabled = false, onConfirm, onCancel, children }: {
  title: string; name: string; action: string; disabled?: boolean; onConfirm: () => void; onCancel: () => void; children: ReactNode;
}) {
  const [typed, setTyped] = useState('');
  return (
    <Dialog title={title} onCancel={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm();
        }}
        className="flex flex-col gap-4"
      >
        {children}
        <Field label={fill(uk.admin.typeName, { name })} autoComplete="off" autoCapitalize="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={onCancel}>{uk.common.cancel}</Button>
          <Button type="submit" disabled={disabled || typed.trim() !== name}>{action}</Button>
        </div>
      </form>
    </Dialog>
  );
}
