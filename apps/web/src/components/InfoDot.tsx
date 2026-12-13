import { useEffect, useRef, useState } from 'react';
import './InfoDot.css';

/**
 * A small (i) beside a word: its explanation on hover, focus, tap and to screen readers.
 * Shared by Portfolio and the Bots pages (bots/glossary.ts); kept here so a page uses it without loading the portfolio.
 */
export function InfoDot({ title }: { title: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <span className="pfa__infowrap" ref={rootRef} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="pfa__info"
        title={title}
        aria-label={title}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.2" /><path d="M8 7.2v4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /><circle cx="8" cy="5" r="0.8" fill="currentColor" /></svg>
      </button>
      {open && (
        <span className="pfa__tip" role="tooltip">
          {title}
        </span>
      )}
    </span>
  );
}
