import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { legalTexts } from '../lib/legal.ts';

const components: Components = {
  h1: ({ children }) => <h1 className="mb-4 text-3xl text-flame">{children}</h1>,
  h2: ({ children }) => <h2 className="mt-8 mb-3 text-xl">{children}</h2>,
  p: ({ children }) => <p className="my-3 leading-relaxed">{children}</p>,
  ul: ({ children }) => <ul className="my-3 list-disc space-y-2 pl-6">{children}</ul>,
  ol: ({ children }) => <ol className="my-3 list-decimal space-y-2 pl-6">{children}</ol>,
  a: ({ href, children }) => <a href={href} className="text-flame underline underline-offset-4">{children}</a>,
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto" tabIndex={0}>
      <table className="min-w-[36rem] border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border border-line bg-panel p-2 text-left">{children}</th>,
  td: ({ children }) => <td className="border border-line p-2 align-top">{children}</td>,
};

export function LegalPage({ text }: { text: keyof typeof legalTexts }) {
  return (
    <article className="wrap-break-word">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>{legalTexts[text]}</Markdown>
    </article>
  );
}
