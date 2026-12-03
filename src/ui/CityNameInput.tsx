import { useEffect, useRef, useState } from 'react';
import { cityName } from '../core/names';
import { mulberry32 } from '../core/rng';

/** A text field that commits a city name on Enter or blur (one undo step), Escape cancels. */
export function CityNameInput(props: {
  value: string;
  onCommit: (name: string) => void;
  onDone?: () => void;
  autoFocus?: boolean;
  className?: string;
  taken?: string[];
  showDice?: boolean;
}) {
  const { value, onCommit, onDone, autoFocus, className, taken = [], showDice } = props;
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (autoFocus) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [autoFocus]);

  const commit = (name = draft) => {
    const n = name.trim();
    if (n && n !== value) onCommit(n);
    else setDraft(value);
    onDone?.();
  };
  const randomName = () => {
    const rng = mulberry32(Math.floor(Math.random() * 2 ** 31));
    let n = cityName(rng);
    for (let i = 0; i < 50 && (taken.includes(n) || n === value); i++) n = cityName(rng);
    setDraft(n);
    ref.current?.focus();
  };

  return (
    <span className={`city-name-wrap ${className ?? ''}`}>
      <input
        ref={ref}
        className="city-name"
        value={draft}
        maxLength={40}
        aria-label="City name"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => {
          if (cancelled.current) {
            cancelled.current = false;
            return;
          }
          // Clicking the dice button keeps editing.
          if (e.relatedTarget && (e.relatedTarget as HTMLElement).dataset.dice) return;
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') {
            cancelled.current = true;
            setDraft(value);
            onDone?.();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {showDice && (
        <button data-dice="1" className="dice" title="Random name" onMouseDown={(e) => e.preventDefault()} onClick={randomName}>
          🎲
        </button>
      )}
    </span>
  );
}
