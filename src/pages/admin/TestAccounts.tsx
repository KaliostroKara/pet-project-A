import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Card, ErrorNote, Field } from '../../components/ui/index.tsx';
import { uk } from '../../content/uk.ts';
import { keys, useMe } from '../../hooks/queries.ts';
import { api, ApiError, errorText } from '../../lib/api.ts';
import { UserList } from './Users.tsx';

const suggestUsername = () => `test_${crypto.randomUUID().slice(0, 6)}`;

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 grow">
        <span className="block text-sm text-muted">{label}</span>
        <code className="break-all">{value}</code>
      </span>
      <Button variant="secondary" onClick={() => void copy()}>{copied ? uk.common.copied : uk.common.copy}</Button>
    </div>
  );
}

export function TestAccounts() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const [username, setUsername] = useState(suggestUsername);

  const create = useMutation({
    mutationFn: async () => {
      const result = await api.createTestUser(username.trim());
      if (result === 'username_taken') throw new Error(uk.auth.usernameTaken);
      return result;
    },
    onSuccess: () => setUsername(suggestUsername()),
    onSettled: () => me && queryClient.invalidateQueries({ queryKey: keys.adminUsers(me.id) }),
  });

  const failure = create.error instanceof ApiError
    ? create.error.outcomeUnknown ? uk.admin.createUnknown : errorText(create.error)
    : create.error?.message;

  return (
    <>
      <Card className="flex flex-col gap-3">
        <Field label={uk.auth.username} hint={uk.auth.usernameHint} maxLength={20} value={username} onChange={(e) => setUsername(e.target.value)} />
        <Button disabled={create.isPending} onClick={() => create.mutate()}>{uk.admin.createTest}</Button>
        {failure && <ErrorNote error={failure} />}
        {create.data && (
          <div className="flex flex-col gap-3 border-t border-line pt-3">
            <p className="font-semibold">{uk.admin.createdTitle}</p>
            <CopyRow key={create.data.email} label={uk.auth.email} value={create.data.email} />
            <CopyRow key={create.data.password} label={uk.auth.password} value={create.data.password} />
          </div>
        )}
      </Card>
      <UserList status={null} select={(user) => user.is_test} />
    </>
  );
}
