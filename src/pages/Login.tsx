import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button, ErrorNote, Field } from '../components/ui/index.tsx';
import { uk } from '../content/uk.ts';
import { supabase } from '../lib/supabase.ts';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const login = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error(error.status === 400 ? uk.auth.badCredentials : uk.errors.network);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate();
  };

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-3xl text-flame">{uk.auth.loginTitle}</h1>
      <Field label={uk.auth.email} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field label={uk.auth.password} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      {login.isError && <ErrorNote error={login.error.message} />}
      <Button type="submit" disabled={login.isPending || !email || !password}>{uk.auth.login}</Button>
      <Link to="/register" className="inline-flex min-h-11 items-center underline underline-offset-4">{uk.auth.toRegister}</Link>
    </form>
  );
}
