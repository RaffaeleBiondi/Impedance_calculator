import { useEffect, useState } from 'react';
import { KEYS, storage } from '../io/storage';
import { applyTheme, loadTheme, type ThemeChoice } from './theme';
import { IconAuto, IconMoon, IconSun } from './icons';

const OPTIONS: { id: ThemeChoice; label: string; icon: () => JSX.Element }[] = [
  { id: 'auto', label: 'Auto', icon: IconAuto }, { id: 'light', label: 'Light', icon: IconSun }, { id: 'dark', label: 'Dark', icon: IconMoon },
];

export function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeChoice>(loadTheme);
  useEffect(() => { applyTheme(theme); }, [theme]);
  const choose = (t: ThemeChoice) => { setTheme(t); storage.set(KEYS.theme, t); };
  return (
    <div className="themetoggle seg" role="group" aria-label="Theme">
      {OPTIONS.map((o) => (
        <button key={o.id} type="button" aria-pressed={theme === o.id} title={o.label}
          onClick={() => choose(o.id)}><o.icon /><span className="tt-lbl">{o.label}</span></button>
      ))}
    </div>
  );
}
