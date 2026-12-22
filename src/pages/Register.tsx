import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ConsentChecks, useConsentAllowed } from '../components/ConsentForm.tsx';
import { Button, ErrorNote, Field } from '../components/ui/index.tsx';
import { LEGAL_VERSION } from '../content/site.ts';
import { uk } from '../content/uk.ts';
import { api } from '../lib/api.ts';
import { supabase } from '../lib/supabase.ts';

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function useUsernameCheck(username: string) {
  const debounced = useDebounced(username, 350);
  const check = useQuery({
    queryKey: ['check-username', debounced],
    queryFn: () => api.checkUsername(debounced),
    enabled: debounced !== '',
    staleTime: 5_000,
  });
  const settled = debounced === username && check.data;
  return {
    ok: settled === 'ok',
    error: settled === 'taken' ? uk.auth.usernameTaken
      : settled === 'invalid' ? uk.auth.usernameInvalid
      : check.isError ? uk.errors.network : undefined,
    hint: username === '' ? uk.auth.usernameHint : settled === 'ok' ? uk.auth.usernameOk : uk.auth.usernameChecking,
    refetch: check.refetch,
  };
}

function signUpErrorText(code: string | undefined, status: number | undefined): string {
  if (code === 'user_already_exists' || code === 'email_exists') return uk.auth.emailTaken;
  if (code === 'weak_password') return uk.auth.weakPassword;
  if (code === 'validation_failed' || code === 'email_address_invalid') return uk.auth.emailInvalid;
  return status ? uk.errors.internal : uk.errors.network;
}

export function Register() {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [consented, setConsented] = useState(false);
  const usernameCheck = useUsernameCheck(username);
  const consent = useConsentAllowed();

  const signUp = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            username,
            terms_version: LEGAL_VERSION,
            age_confirmed: true,
            accepted_terms: true,
            read_privacy: true,
            acknowledged_satire: true,
          },
        },
      });
      if (error) {
        // The name may have been taken since the last check. The trigger error itself is opaque.
        void usernameCheck.refetch();
        throw new Error(signUpErrorText(error.code, error.status));
      }
    },
  });

  const ready = usernameCheck.ok && email.includes('@') && password.length >= 8 && consented && consent.allowed;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready && !signUp.isPending) signUp.mutate();
  };

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-3xl text-flame">{uk.auth.registerTitle}</h1>
      <Field
        label={uk.auth.username} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={20} required
        value={username} onChange={(e) => setUsername(e.target.value)}
        hint={usernameCheck.hint} error={usernameCheck.error}
      />
      <Field label={uk.auth.email} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field
        label={uk.auth.password} type="password" autoComplete="new-password" minLength={8} required
        hint={uk.auth.passwordHint} value={password} onChange={(e) => setPassword(e.target.value)}
      />
      <ConsentChecks onChange={setConsented} />
      {consent.notice}
      {signUp.isError && <ErrorNote error={signUp.error.message} />}
      <Button type="submit" disabled={!ready || signUp.isPending}>{uk.auth.register}</Button>
      <Link to="/login" className="inline-flex min-h-11 items-center underline underline-offset-4">{uk.auth.toLogin}</Link>
    </form>
  );
}
