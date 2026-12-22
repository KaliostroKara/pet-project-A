import { Link } from 'react-router';
import { uk } from '../content/uk.ts';
import type { CommandPhase } from '../hooks/useCommand.ts';
import { Button } from './ui/index.tsx';

/** Shown while the server's answer to a confirmed action is not known. */
export function CommandStatus({ phase, onCheck }: { phase: CommandPhase; onCheck: () => void }) {
  if (phase !== 'checking' && phase !== 'unknown') return null;
  return (
    <div className="flex flex-col gap-3 rounded-md border border-gold p-3">
      <p role="status">{phase === 'checking' ? uk.command.checking : uk.command.unknown}</p>
      {phase === 'unknown' && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={onCheck}>{uk.command.checkAgain}</Button>
          <Link to="/history" className="inline-flex min-h-11 items-center underline underline-offset-4">{uk.command.history}</Link>
        </div>
      )}
    </div>
  );
}
