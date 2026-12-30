import { Moon, Sun } from 'lucide-react';
import { ButtonMotion as Button } from './animation.js';
import { copy } from './i18n/index.js';
import { icon } from './ui.js';

export type GlassTheme = 'light' | 'dark';

export function GlassThemeButton({ theme, toggle }: { theme: GlassTheme; toggle: () => void }) {
  return <Button className="icon-button glass-theme-button" aria-label={copy.temaGelap}
    aria-pressed={theme === 'dark'} onPress={toggle}>
    {theme === 'dark' ? <Sun {...icon} /> : <Moon {...icon} />}
  </Button>;
}
