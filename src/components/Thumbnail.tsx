import { useEffect, useRef, useState, type ReactNode } from 'react';
import { invoke } from '../lib/tauri';

// Drawing a picture starts a process on the Mac, so only a few run at a time.
const MAX_RUNNING = 4;
let running = 0;
const waiting: (() => void)[] = [];

async function load(id: string, stillWanted: () => boolean): Promise<string | null> {
  if (running >= MAX_RUNNING) await new Promise<void>(go => waiting.push(go));
  running++;
  try {
    if (!stillWanted()) return null;
    const bytes = await invoke<ArrayBuffer>('item_thumbnail', { id });
    return stillWanted() ? URL.createObjectURL(new Blob([bytes])) : null;
  } catch {
    return null; // No preview for this file; the icon stays.
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/** Picture of a listed file, loaded once it scrolls into view. Shows `fallback` until then. */
export default function Thumbnail({ id, fallback, className = '' }: { id: string; fallback: ReactNode; className?: string }) {
  const box = useRef<HTMLSpanElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let wanted = true;
    let made: string | null = null;
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      seen.disconnect();
      load(id, () => wanted).then(result => {
        made = result;
        if (wanted) setUrl(result);
        else if (result) URL.revokeObjectURL(result);
      });
    }, { rootMargin: '200px' });
    seen.observe(el);
    return () => {
      wanted = false;
      seen.disconnect();
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);

  return (
    <span ref={box} aria-hidden className={`grid place-items-center overflow-hidden ${className}`}>
      {url ? <img src={url} alt="" className="w-full h-full object-cover" onError={() => setUrl(null)} /> : fallback}
    </span>
  );
}
