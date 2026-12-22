import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Loaded } from '../../components/ui/Loaded.tsx';
import { useToast } from '../../components/ui/Toast.tsx';
import { Button, Card, ErrorNote } from '../../components/ui/index.tsx';
import { placeholderLegend, situations } from '../../content/situations.ts';
import { fill, uk } from '../../content/uk.ts';
import { keys, useMe } from '../../hooks/queries.ts';
import { api, type AdminPhrase } from '../../lib/api.ts';
import { placeholders } from '../../lib/phrases.ts';

type Draft = Omit<AdminPhrase, 'source_no'>;
const pairOf = (p: Pick<AdminPhrase, 'mascot' | 'situation'>) => `${p.mascot}/${p.situation}`;
const pairName = (p: Pick<AdminPhrase, 'mascot' | 'situation'>) => `${uk.mascots[p.mascot]} · ${situations[p.situation]?.name ?? p.situation}`;
const samples = Object.fromEntries(Object.entries(placeholderLegend).map(([key, { sample }]) => [key, sample]));
const braces = (names: string[]) => names.map((n) => `{${n}}`).join(', ');

function PhraseForm({ draft, busy, onSave, onCancel }: { draft: Draft; busy: boolean; onSave: (p: Draft) => void; onCancel: () => void }) {
  const [text, setText] = useState(draft.text);
  const id = useId();
  const usable = ['name', ...(situations[draft.situation]?.values ?? [])];
  const missing = placeholders(text).filter((p) => !usable.includes(p));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({ ...draft, text: text.trim() });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label htmlFor={id} className="font-semibold">{uk.admin.phraseText}</label>
      <textarea id={id} rows={4} maxLength={300} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} className="w-full rounded-md border border-line bg-ink p-3" />
      <p className="text-sm text-muted">{fill(uk.admin.phraseLegend, { list: usable.map((p) => `{${p}} — ${placeholderLegend[p]!.meaning}`).join(', ') })}</p>
      {missing.length > 0 && <p role="alert" className="text-sm text-alarm">{fill(uk.admin.phraseHidden, { list: braces(missing) })}</p>}
      {text.trim() !== '' && <p className="break-words rounded-md bg-cream p-3 text-ink"><span className="font-semibold">{uk.admin.phrasePreview}:</span> {fill(text, samples)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || text.trim() === '' || missing.length > 0}>{uk.admin.phraseSave}</Button>
        <Button variant="secondary" disabled={busy} onClick={onCancel}>{uk.common.cancel}</Button>
      </div>
    </form>
  );
}

function Editor({ phrases, actorId }: { phrases: AdminPhrase[]; actorId: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const pairs = [...new Map(phrases.map((p) => [pairOf(p), p])).values()].sort((a, b) => pairName(a).localeCompare(pairName(b), 'uk'));
  const [pair, setPair] = useState(() => pairOf(pairs[0]!));
  const [draft, setDraft] = useState<Draft | null>(null);
  const shown = phrases.filter((p) => pairOf(p) === pair);

  const save = useMutation({
    mutationFn: api.adminSavePhrase,
    onSuccess: () => {
      setDraft(null);
      toast(uk.admin.phraseSaved, 'phrase');
    },
    onSettled: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.adminPhrases(actorId) }),
      queryClient.invalidateQueries({ queryKey: keys.phrases(actorId) }),
    ]),
  });
  const add = () => {
    const { mascot, situation } = shown[0]!;
    // The id is chosen once, so sending the same form again cannot create a second phrase.
    setDraft({ id: crypto.randomUUID(), mascot, situation, text: '', active: true });
  };
  const form = draft && <PhraseForm key={draft.id} draft={draft} busy={save.isPending} onSave={(p) => save.mutate(p)} onCancel={() => setDraft(null)} />;

  return (
    <>
      <label className="flex flex-col gap-1 font-semibold">
        {uk.admin.phraseSituation}
        <select
          value={pair} className="min-h-11 w-full rounded-md border border-line bg-panel px-3 font-normal"
          onChange={(e) => {
            setDraft(null);
            setPair(e.target.value);
          }}
        >
          {pairs.map((p) => <option key={pairOf(p)} value={pairOf(p)}>{pairName(p)}</option>)}
        </select>
      </label>
      {save.isError && <ErrorNote error={save.error} />}
      <ul className="flex flex-col gap-3">
        {shown.map((p) => (
          <li key={p.id}>
            <Card className="flex flex-col gap-2">
              {draft?.id === p.id ? form : (
                <>
                  <p className={`break-words ${p.active ? '' : 'text-muted'}`}>{p.text}{!p.active && ` (${uk.admin.phraseIsOff})`}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" disabled={save.isPending} onClick={() => setDraft(p)}>{uk.admin.phraseEdit}</Button>
                    <Button variant="secondary" disabled={save.isPending} onClick={() => save.mutate({ ...p, active: !p.active })}>{p.active ? uk.admin.phraseOff : uk.admin.phraseOn}</Button>
                  </div>
                </>
              )}
            </Card>
          </li>
        ))}
      </ul>
      {draft && !shown.some((p) => p.id === draft.id) ? <Card>{form}</Card> : <Button onClick={add}>{uk.admin.phraseAdd}</Button>}
    </>
  );
}

export function Phrases() {
  const { data: me } = useMe();
  const phrases = useQuery({ queryKey: keys.adminPhrases(me?.id ?? ''), queryFn: api.adminPhrases, enabled: !!me, refetchOnMount: 'always' });
  return <Loaded query={phrases}>{(all) => (all.length === 0 ? <p className="text-muted">{uk.admin.empty}</p> : <Editor phrases={all} actorId={me!.id} />)}</Loaded>;
}
