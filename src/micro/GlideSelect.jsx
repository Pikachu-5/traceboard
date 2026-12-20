// React Bits Glide Select. Supports a voice action group in addition to listboxes.

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Check } from 'lucide-react';

import './GlideSelect.css';

const SIZES = {
  sm: { chip: 32, row: 28, font: 12 },
  md: { chip: 38, row: 34, font: 13 },
  lg: { chip: 44, row: 40, font: 14 }
};
const GAP = 1;
const MENU_GAP = 6;

const norm = o => (typeof o === 'string' ? { value: o, label: o } : o);
const textOf = it => (typeof it.label === 'string' ? it.label : it.value);
const typeaheadIndex = (items, from, ch) => {
  const c = ch.toLowerCase();
  const n = items.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (textOf(items[i]).toLowerCase().startsWith(c)) return i;
  }
  return from;
};

export default function GlideSelect({
  options = [],
  value,
  defaultValue,
  onChange,
  placeholder = 'Select…',
  showTags = true,
  accentColor = 'var(--accent)',
  surfaceColor = 'var(--paper)',
  highlightColor = 'var(--wash)',
  textColor = 'var(--ink)',
  size = 'md',
  radius = 8,
  menuWidth = 176,
  placement = 'bottom',
  align = 'left',
  popDuration = 180,
  glideDuration = 220,
  rememberPosition = true,
  disabled = false,
  ariaLabel = 'Select',
  triggerContent,
  actions = false,
  className = ''
}) {
  const items = options.map(norm);
  const [inner, setInner] = useState(defaultValue ?? '');
  const current = value ?? inner;
  const selected = items.findIndex(it => it.value === current);
  const [phase, setPhase] = useState('closed');
  const [active, setActive] = useState(null);
  const [side, setSide] = useState(placement);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const highlightRef = useRef(null);
  const instant = useRef(false);
  const closeTimer = useRef(undefined);
  const scrub = useRef(null);
  const id = useId();
  const S = SIZES[size] ?? SIZES.md;
  const step = S.row + GAP;
  const popOut = Math.round((popDuration * 2) / 3);

  useLayoutEffect(() => {
    if (phase !== 'open') return;
    const el = menuRef.current;
    const root = rootRef.current;
    if (!el || !root) return;
    // Explorer clips content to its frame. Leave room to scroll every option.
    const list = el.querySelector('.glide-select__list');
    const fit = () => {
      const r = root.getBoundingClientRect();
      const boundary = root.closest('.tree')?.getBoundingClientRect();
      const above = r.top - (boundary?.top ?? 0);
      const below = (boundary?.bottom ?? window.innerHeight) - r.bottom;
      const padding = MENU_GAP + 14;
      const need = Math.min(items.length * step - GAP, 340) + padding;
      const preferred = placement === 'bottom' ? below : above;
      const next = preferred >= need ? placement : (below >= above ? 'bottom' : 'top');
      setSide(next);
      const room = (next === 'bottom' ? below : above) - padding;
      list.style.maxHeight = Math.min(340, Math.max(S.row, room)) + 'px';
      list.style.touchAction = list.scrollHeight > list.clientHeight ? 'pan-y' : 'none';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(root.closest('.tree') || document.documentElement);
    el.style.transitionDuration = instant.current ? '0ms' : '';
    el.dataset.state = 'closed';
    void el.offsetHeight;
    el.dataset.state = 'open';
    const p = highlightRef.current;
    if (p) {
      p.style.transition = 'none';
      p.style.transform = `translateY(${Math.max(0, selected) * step}px)`;
      p.style.opacity = '0';
      void p.offsetHeight;
      p.style.transition = '';
    }
    return () => observer.disconnect();
  }, [phase, items.length, placement, step, S.row]);

  useLayoutEffect(() => {
    const p = highlightRef.current;
    if (!p || phase !== 'open') return;
    if (active === null) {
      p.style.opacity = '0';
      return;
    }
    if ((instant.current || p.style.opacity === '0') && !scrub.current) {
      const list = p.parentElement;
      const top = active * step;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (top + step > list.scrollTop + list.clientHeight)
        list.scrollTop = top + step - list.clientHeight;
    }
    const jump = instant.current || p.style.opacity !== '1';
    p.style.transitionDuration = jump ? '0ms, 150ms' : '';
    p.style.transform = `translateY(${active * step}px)`;
    p.style.opacity = '1';
    instant.current = false;
  }, [active, phase, step]);

  const open = viaKey => {
    if (disabled || !items.length) return;
    clearTimeout(closeTimer.current);
    instant.current = viaKey;
    setActive(selected >= 0 ? selected : viaKey ? 0 : null);
    setPhase('open');
  };
  const close = mode => {
    setActive(null);
    clearTimeout(closeTimer.current);
    const el = menuRef.current;
    scrub.current = null;
    if (mode === 'instant' || !el || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPhase('closed');
      return;
    }
    el.style.transitionDuration = '';
    el.dataset.state = 'closed';
    setPhase('closing');
    closeTimer.current = setTimeout(() => setPhase('closed'), popOut + 20);
  };
  const pick = (i, viaKey) => {
    const it = items[i];
    if (!it) {
      close('instant');
      return;
    }
    if (it.value !== current) {
      if (value === undefined) setInner(it.value);
      onChange?.(it.value, it);
      if (!viaKey && rootRef.current) rootRef.current.dataset.swap = '';
    }
    close(viaKey ? 'instant' : 'pop');
    triggerRef.current?.focus({ preventScroll: true });
  };

  const onTriggerKey = e => {
    const k = e.key;
    const n = items.length;
    const cur = active ?? Math.max(0, selected);
    if (phase !== 'open') {
      if (k === 'Enter' || k === ' ' || k === 'ArrowDown' || k === 'ArrowUp') {
        e.preventDefault();
        open(true);
      }
      return;
    }
    const go = i => {
      e.preventDefault();
      instant.current = true;
      setActive(Math.min(n - 1, Math.max(0, i)));
    };
    if (k === 'ArrowDown' || k === 'ArrowUp') go(active === null ? cur : cur + (k === 'ArrowDown' ? 1 : -1));
    else if (k === 'Home' || k === 'End') go(k === 'Home' ? 0 : n - 1);
    else if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      pick(cur, true);
    } else if (k === 'Escape' || k === 'Tab') {
      if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); }
      close('instant');
    } else if (k.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) go(typeaheadIndex(items, cur, k));
  };

  useEffect(() => {
    if (phase === 'closed') return undefined;
    const onDown = e => {
      if (rootRef.current && !rootRef.current.contains(e.target)) close('pop');
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);
  useEffect(() => {
    if (disabled && phase !== 'closed') close('instant');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled]);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const rowAt = y => {
    const s = scrub.current;
    if (!s) return null;
    const i = Math.floor((y - s.top) / step);
    return i >= 0 && i < items.length ? i : null;
  };
  const onListDown = e => {
    if (scrub.current || e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    scrub.current = { id: e.pointerId, top: e.currentTarget.getBoundingClientRect().top - e.currentTarget.scrollTop };
    instant.current = true;
    setActive(rowAt(e.clientY));
  };
  const onListMove = e => {
    // Opening or animating a menu under a stationary pointer fires pointerover.
    // Only real pointer movement should take selection away from the keyboard.
    if (!scrub.current) {
      if (e.pointerType === 'touch') return;
      const row = e.target.closest('[data-index]');
      if (row && Number(row.dataset.index) !== active) setActive(Number(row.dataset.index));
      return;
    }
    if (scrub.current.id !== e.pointerId) return;
    const i = rowAt(e.clientY);
    if (i !== active) setActive(i);
  };
  const onListUp = e => {
    if (!scrub.current || scrub.current.id !== e.pointerId) return;
    const i = e.type === 'pointerup' ? rowAt(e.clientY) : null;
    scrub.current = null;
    if (i !== null) pick(i, false);
    else if (!rememberPosition) setActive(null);
  };

  const origin = `${side === 'bottom' ? 'top' : 'bottom'} ${align}`;
  return (
    <div
      ref={rootRef}
      onBlur={e=>{if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close('instant')}}
      className={`glide-select${className ? ` ${className}` : ''}`}
      data-size={size}
      data-disabled={disabled ? '' : undefined}
      style={{
        '--gs-accent': accentColor,
        '--gs-surface': surfaceColor,
        '--gs-highlight': highlightColor,
        '--gs-text': textColor,
        '--gs-radius': `${radius}px`,
        '--gs-inner-radius': `${Math.max(3, radius - 4)}px`,
        '--gs-chip': `${S.chip}px`,
        '--gs-row': `${S.row}px`,
        '--gs-font': `${S.font}px`,
        '--gs-menu-w': `${menuWidth}px`,
        '--gs-pop': `${popDuration}ms`,
        '--gs-pop-out': `${popOut}ms`,
        '--gs-glide': `${glideDuration}ms`,
        '--gs-origin': origin
      }}
      onAnimationEnd={e => {
        if (e.animationName === 'gs-swap' && rootRef.current) delete rootRef.current.dataset.swap;
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        role={actions ? undefined : "combobox"}
        aria-haspopup={actions ? undefined : "listbox"}
        aria-expanded={phase === 'open'}
        aria-controls={phase === 'open' ? `${id}-list` : undefined}
        aria-activedescendant={!actions && phase === 'open' && active !== null ? `${id}-${active}` : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        className="glide-select__trigger"
        onPointerDown={e => {
          if (e.button !== 0 || disabled) return;
          e.currentTarget.focus({ preventScroll: true });
          if (phase === 'open') close('pop');
          else open(false);
        }}
        onClick={e => {
          if (e.detail !== 0) return;
          if (phase === 'open') close('instant');
          else open(true);
        }}
        onKeyDown={e=>{
          if(actions && phase==='open' && e.key==='Tab'&&!e.shiftKey)return
          onTriggerKey(e)
        }}
      >
        <span className="glide-select__label" key={current} data-empty={selected < 0 ? '' : undefined}>
          {triggerContent ?? (selected >= 0 ? items[selected].label : placeholder)}
        </span>
        <span className="glide-select__chevron" aria-hidden="true">
          <ChevronDown size={15} />
        </span>
      </button>
      {phase !== 'closed' ? (
        <div ref={menuRef} className="glide-select__menu" data-state="open" data-side={side} data-align={align}>
          <div
            id={`${id}-list`}
            role={actions ? "group" : "listbox"}
            aria-label={ariaLabel}
            className="glide-select__list"
            data-live={active !== null ? '' : undefined}
            onPointerLeave={() => {
              if (!scrub.current && !rememberPosition) setActive(null);
            }}
            onPointerDown={onListDown}
            onPointerMove={onListMove}
            onPointerUp={onListUp}
            onPointerCancel={onListUp}
            onLostPointerCapture={onListUp}
          >
            <span ref={highlightRef} className="glide-select__highlight" aria-hidden="true" />
            {items.map((it, i) => (
              <div
                key={it.value}
                id={`${id}-${i}`}
                role={actions ? "button" : "option"}
                tabIndex={actions ? 0 : undefined}
                aria-pressed={actions ? i === selected : undefined}
                onFocus={()=>setActive(i)}
                onKeyDown={e=>{
                  if(e.key==="Enter"||e.key===" "){e.preventDefault();pick(i,true)}
                  if(e.key==="Escape"){e.stopPropagation();close("instant");triggerRef.current?.focus()}
                }}
                aria-selected={actions ? undefined : i === selected}
                onClick={e => {
                  if (e.detail === 0) pick(i, true);
                }}
                data-index={i}
                className="glide-select__option"
              >
                <span className="glide-select__name">{it.label}</span>
                {showTags && it.tag ? <span className="glide-select__tag">{it.tag}</span> : null}
                <span className="glide-select__check" data-on={i === selected ? '' : undefined} aria-hidden="true">
                  <Check size={15} />
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
