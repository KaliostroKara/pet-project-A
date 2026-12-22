import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Loaded } from '../../components/ui/Loaded.tsx';
import { useToast } from '../../components/ui/Toast.tsx';
import { Button, Card, ErrorNote, Field } from '../../components/ui/index.tsx';
import { LEGAL_DATE, LEGAL_VERSION } from '../../content/site.ts';
import { fill, uk } from '../../content/uk.ts';
import { keys, useMe } from '../../hooks/queries.ts';
import { api, type Config as Values } from '../../lib/api.ts';

/** Allowed ranges of SPEC 5.3. The server checks them again. */
const ranges = {
  min_bet: [10, 1_000], daily_floor: [1_000, 1_000_000], cooldown_ms: [0, 10_000], deposit_min: [100, 10_000_000],
  deposit_max: [100, 10_000_000], roulette_max_bets: [1, 100], satellite_goal: [10_000, 100_000_000],
} as const;
type NumberKey = keyof typeof ranges;
const numbers = Object.keys(ranges) as NumberKey[];
const plain = new Intl.NumberFormat('uk-UA');

function ConfigForm({ saved, actorId }: { saved: Values; actorId: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const text = (key: keyof Values) => draft[key] ?? String(saved[key]);
  const edit = (key: keyof Values) => (e: { target: { value: string } }) => setDraft({ ...draft, [key]: e.target.value });

  const values = Object.fromEntries(numbers.map((key) => [key, /^\d+$/.test(text(key)) ? Number(text(key)) : NaN])) as Record<NumberKey, number>;
  const valid = (key: NumberKey) => values[key] >= ranges[key][0] && values[key] <= ranges[key][1]
    && (key !== 'min_bet' || values[key] % 10 === 0) && (key !== 'deposit_max' || values[key] >= values.deposit_min);

  const patch: Partial<Values> = {};
  for (const key of numbers) if (values[key] !== saved[key]) patch[key] = values[key];
  const [version, date] = [text('terms_version').trim(), text('terms_date')];
  const publishing = version !== saved.terms_version || date !== saved.terms_date;
  if (publishing) Object.assign(patch, { terms_version: version, terms_date: date });
  // Publishing a version that this very build does not contain would lock everyone out.
  const foreign = publishing && (version !== LEGAL_VERSION || date !== LEGAL_DATE);

  const save = useMutation({
    mutationFn: () => api.adminUpdateConfig(patch),
    onSuccess: () => {
      setDraft({});
      toast(uk.admin.configSaved, 'config');
    },
    onSettled: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.adminConfig(actorId) }),
      queryClient.invalidateQueries({ queryKey: keys.publicConfig }),
      queryClient.invalidateQueries({ queryKey: keys.satellite(actorId) }),
      queryClient.invalidateQueries({ queryKey: keys.me(actorId) }),
    ]),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Card className="grid gap-2 md:grid-cols-2">
        {numbers.map((key) => {
          const hint = fill(uk.admin.configRange, { min: plain.format(ranges[key][0]), max: plain.format(ranges[key][1]) });
          return (
            <Field key={key} label={uk.admin.configNames[key]} inputMode="numeric" autoComplete="off" value={text(key)} disabled={save.isPending}
              hint={hint} error={valid(key) ? undefined : hint} onChange={edit(key)} />
          );
        })}
      </Card>
      <Card className="grid gap-2 md:grid-cols-2">
        <p className="text-sm text-muted md:col-span-2">{uk.admin.termsHint}</p>
        <Field label={uk.admin.configNames.terms_version} maxLength={20} autoComplete="off" value={text('terms_version')} disabled={save.isPending} onChange={edit('terms_version')} />
        <Field label={uk.admin.configNames.terms_date} type="date" value={text('terms_date')} disabled={save.isPending} onChange={edit('terms_date')} />
        {foreign && <p role="alert" className="text-alarm md:col-span-2">{fill(uk.admin.termsMismatch, { version: LEGAL_VERSION, date: LEGAL_DATE })}</p>}
      </Card>
      {save.isError && <ErrorNote error={save.error} />}
      <Button type="submit" disabled={save.isPending || foreign || Object.keys(patch).length === 0 || !numbers.every(valid)}>{uk.admin.configSave}</Button>
    </form>
  );
}

export function Config() {
  const { data: me } = useMe();
  const config = useQuery({ queryKey: keys.adminConfig(me?.id ?? ''), queryFn: api.adminGetConfig, enabled: !!me, refetchOnMount: 'always' });
  return <Loaded query={config}>{(saved) => <ConfigForm saved={saved} actorId={me!.id} />}</Loaded>;
}
