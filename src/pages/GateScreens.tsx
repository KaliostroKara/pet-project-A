import { useState } from 'react';
import { Button } from '../components/ui/index.tsx';
import { uk } from '../content/uk.ts';
import { useMe } from '../hooks/queries.ts';

export function Pending() {
  const me = useMe();
  const [checked, setChecked] = useState(false);

  // Approval changes the profile, and the guard then leaves this screen.
  const check = async () => {
    setChecked(false);
    const { isSuccess } = await me.refetch();
    setChecked(isSuccess);
  };

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-3xl text-flame">{uk.gate.pendingTitle}</h1>
      <p>{uk.gate.pending}</p>
      <Button onClick={() => void check()} disabled={me.isFetching}>{uk.gate.checkStatus}</Button>
      <p role="status" className="min-h-6 text-muted">{checked && uk.gate.stillPending}</p>
    </div>
  );
}

export function Blocked() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-3xl text-flame">{uk.gate.blockedTitle}</h1>
      <p>{uk.gate.blocked}</p>
    </div>
  );
}
