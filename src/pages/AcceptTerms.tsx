import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSession } from '../app/session.tsx';
import { ConsentChecks, useConsentAllowed } from '../components/ConsentForm.tsx';
import { Button, ErrorNote } from '../components/ui/index.tsx';
import { LEGAL_VERSION } from '../content/site.ts';
import { uk } from '../content/uk.ts';
import { keys } from '../hooks/queries.ts';
import { api } from '../lib/api.ts';
import { reacceptance } from '../lib/legal.ts';

export function AcceptTerms() {
  const { userId, signOut } = useSession();
  const queryClient = useQueryClient();
  const [consented, setConsented] = useState(false);
  const consent = useConsentAllowed();

  const accept = useMutation({
    mutationFn: () => api.acceptTerms(LEGAL_VERSION),
    onSuccess: async () => {
      if (!userId) return;
      // Entering the club after consent runs the startup sequence again.
      queryClient.removeQueries({ queryKey: keys.startup(userId) });
      await queryClient.invalidateQueries({ queryKey: keys.me(userId) });
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: keys.publicConfig }),
  });

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-3xl text-flame">{reacceptance.title}</h1>
      <p>{reacceptance.text}</p>
      <ConsentChecks onChange={setConsented} />
      {consent.notice}
      {accept.isError && <ErrorNote error={accept.error} />}
      <Button disabled={!consented || !consent.allowed || accept.isPending} onClick={() => accept.mutate()}>
        {uk.legal.accept}
      </Button>
      <Button variant="secondary" onClick={() => void signOut()}>{uk.common.signOut}</Button>
    </div>
  );
}
