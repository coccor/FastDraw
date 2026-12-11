// One button that switches between the light and the dark theme; it shows the one you would switch to.
import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { setTheme, useTheme } from './theme.ts';

// item: as a menu item, with its label written out (the editor's menu, on a phone)
export function ThemeToggle({ className, item, onPick }: { className?: string; item?: boolean; onPick?: () => void }) {
  const theme = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'dark' ? 'Dark theme' : 'Light theme';
  if (item) return (
    <button type="button" role="menuitem" className={className} onClick={() => { onPick?.(); setTheme(next); }}>
      {next === 'dark' ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}{label}
    </button>
  );
  return (
    <button type="button" className={className} aria-label={label} title={label} onClick={() => setTheme(next)}>
      {next === 'dark' ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
    </button>
  );
}
