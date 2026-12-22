import { useRef, useState } from 'react';
import { uk } from '../../content/uk.ts';
import { assetUrl } from '../../lib/assets.ts';
import { Button } from '../ui/index.tsx';

const { items } = uk.banners;

/** Swiped by hand or moved with the buttons. It never moves by itself. */
export function Banners() {
  const strip = useRef<HTMLUListElement>(null);
  const [current, setCurrent] = useState(0);

  const show = (index: number) => {
    const list = strip.current;
    const next = (index + items.length) % items.length;
    setCurrent(next);
    list?.scrollTo?.({ left: next * list.clientWidth });
  };

  return (
    <section aria-label={uk.banners.label} className="flex min-w-0 flex-col gap-2 md:col-span-2">
      <ul
        ref={strip}
        onScroll={(e) => {
          const { scrollLeft, clientWidth } = e.currentTarget;
          if (clientWidth > 0) setCurrent(Math.round(scrollLeft / clientWidth));
        }}
        tabIndex={0}
        className="flex snap-x snap-mandatory overflow-x-auto scroll-smooth rounded-lg border-2 border-flame [scrollbar-width:none] motion-reduce:scroll-auto"
      >
        {items.map(({ image, title, text }) => {
          const url = assetUrl(`banners/${image}`);
          return (
            <li key={image} className="poster-rays relative grid min-h-44 w-full shrink-0 snap-start items-center bg-panel">
              {url && <img src={url} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />}
              <div className={`relative flex flex-col gap-2 p-4 ${url ? 'w-3/5 bg-ink/70 sm:w-1/3' : ''}`}>
                <p className="font-heading text-xl font-bold text-flame">{title}</p>
                <p className="text-sm">{text}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center justify-between">
        <Button variant="secondary" aria-label={uk.banners.previous} onClick={() => show(current - 1)}>←</Button>
        <span className="text-sm text-muted">{current + 1} / {items.length}</span>
        <Button variant="secondary" aria-label={uk.banners.next} onClick={() => show(current + 1)}>→</Button>
      </div>
    </section>
  );
}
