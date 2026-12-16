import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { IconChevronLeft, IconChevronRight } from './icons';

/**
 * A row of tabs that never hides tabs silently: when the row is wider than its panel it scrolls,
 * shows a faded edge and an arrow on each side that has more tabs, follows the mouse wheel, keeps
 * the open tab in view and lets the arrow keys move between tabs.
 */
export function TabStrip({ className, label, active, children }: { className: string; label: string; active: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ l: false, r: false });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const l = el.scrollLeft > 2;
    const r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdge((e) => (e.l === l && e.r === r ? e : { l, r }));
  }, []);

  // Watch size, scroll and the set of tabs; updates wait for the next frame so they never chain.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const later = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    update();
    const ro = new ResizeObserver(later);
    const watch = () => {
      ro.disconnect();
      ro.observe(el);
      for (const c of Array.from(el.children)) ro.observe(c);
      later();
    };
    watch();
    const mo = new MutationObserver(watch);
    mo.observe(el, { childList: true });
    el.addEventListener('scroll', later, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      el.removeEventListener('scroll', later);
    };
  }, [update]);

  // keep the open tab fully in view, clear of the arrows
  useEffect(() => {
    const el = ref.current;
    const on = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el || !on) return;
    const pad = 28;
    const left = on.offsetLeft - el.offsetLeft;
    if (left - pad < el.scrollLeft) el.scrollLeft = Math.max(0, left - pad);
    else if (left + on.offsetWidth + pad > el.scrollLeft + el.clientWidth) el.scrollLeft = left + on.offsetWidth + pad - el.clientWidth;
  }, [active, update]);

  const page = (dir: number) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * Math.max(60, el.clientWidth * 0.7), behavior: 'smooth' });
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    const tabs = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
    const i = tabs.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[n]!.focus();
    tabs[n]!.click();
  };

  return (
    <div className={'tabstrip' + (edge.l ? ' more-l' : '') + (edge.r ? ' more-r' : '')}>
      <div
        ref={ref}
        className={className}
        role="tablist"
        aria-label={label}
        onKeyDown={onKey}
        onWheel={(e) => {
          const el = ref.current;
          if (el && el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
        }}
      >
        {children}
      </div>
      {edge.l && (
        <button className="ts-arrow l" tabIndex={-1} aria-label={`Show earlier ${label.toLowerCase()}`} onClick={() => page(-1)}>
          <IconChevronLeft size={14} />
        </button>
      )}
      {edge.r && (
        <button className="ts-arrow r" tabIndex={-1} aria-label={`Show more ${label.toLowerCase()}`} onClick={() => page(1)}>
          <IconChevronRight size={14} />
        </button>
      )}
    </div>
  );
}
