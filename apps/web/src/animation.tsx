import { createContext, lazy, Suspense, useContext, useEffect, useState, type ReactNode, type RefObject } from 'react';
import { AnimatePresence, LazyMotion, m, MotionConfig, type MotionProps } from 'motion/react';
import { Button, Modal, type ButtonProps, type ModalOverlayProps } from 'react-aria-components';

const reducedMotion = '(prefers-reduced-motion: reduce)';
const desktopScroll = '(min-width: 600px) and (pointer: fine) and (prefers-reduced-motion: no-preference)';
const features = () => import('./motion-features.js').then(module => module.default);
const HomeReveal = lazy(() => import('./home-reveal.js'));
const MotionPreference = createContext(false);
const PressButton = m.create(Button);
const AnimatedModal = m.create(Modal);
const ease = [0.22, 1, 0.36, 1] as const;
type AriaProps<T extends { children?: unknown }> = Omit<T, keyof MotionProps> & Pick<T, 'children'>;

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

export function useDesktopScroll(active: boolean) {
  const eligible = useMedia(desktopScroll);
  useEffect(() => {
    if (!eligible || !active) return;
    let disposed = false;
    let destroy: (() => void) | undefined;
    void import('./desktop-scroll.js').then(({ startDesktopScroll }) => {
      if (!disposed && window.matchMedia(desktopScroll).matches) destroy = startDesktopScroll();
    }).catch(() => {});
    return () => { disposed = true; destroy?.(); };
  }, [eligible, active]);
}

export function AppMotion({ children }: { children: ReactNode }) {
  const reduced = useMedia(reducedMotion);
  return <MotionPreference.Provider value={reduced}>
    <MotionConfig reducedMotion="user">
      <LazyMotion features={features} strict>{children}</LazyMotion>
    </MotionConfig>
  </MotionPreference.Provider>;
}

export function ButtonMotion(props: AriaProps<ButtonProps>) {
  const reduced = useContext(MotionPreference);
  if (reduced) return <Button {...props} />;
  return <PressButton {...props} data-motion-button="" whileTap={{ scale: 0.975 }} transition={{ duration: .15, ease }} />;
}

export function ScreenMotion({ children }: { children: ReactNode }) {
  const reduced = useContext(MotionPreference);
  return <m.div data-motion-screen="" initial={reduced ? false : { opacity: .95, y: 4 }}
    animate={{ opacity: 1, y: 0 }} transition={{ duration: reduced ? 0 : .19, ease }}>
    {children}
  </m.div>;
}

export function RevealOnHome({ scope }: { scope: RefObject<HTMLElement | null> }) {
  const reduced = useContext(MotionPreference);
  return reduced ? null : <Suspense fallback={null}><HomeReveal scope={scope} /></Suspense>;
}

export function ListItemMotion({ children }: { children: ReactNode }) {
  const reduced = useContext(MotionPreference);
  return <m.li data-motion-list-item="" initial={reduced ? false : { opacity: .92, y: 4 }} animate={{ opacity: 1, y: 0 }}
    transition={{ duration: reduced ? 0 : .18, ease }}>{children}</m.li>;
}

export function StageMotion({ children, hidden }: { children: ReactNode; hidden: boolean }) {
  const reduced = useContext(MotionPreference);
  return <m.div className="form-stage" data-motion-stage="" hidden={hidden} initial={false}
    animate={hidden && !reduced ? { opacity: .93, y: 5 } : { opacity: 1, y: 0 }}
    transition={{ duration: hidden || reduced ? 0 : .17, ease }}>{children}</m.div>;
}

export function SheetMotion({ children }: { children: ReactNode }) {
  const reduced = useContext(MotionPreference);
  return <m.div className="choice-surface" initial={reduced ? false : { opacity: .92, y: 7 }} animate={{ opacity: 1, y: 0 }}
    transition={{ duration: reduced ? 0 : .18, ease }}>{children}</m.div>;
}

export function ModalMotion(props: AriaProps<ModalOverlayProps>) {
  const reduced = useContext(MotionPreference);
  return <AnimatedModal {...props} data-motion-modal="" initial={reduced ? false : { opacity: .9, y: 8 }} animate={{ opacity: 1, y: 0 }}
    exit={reduced ? undefined : { opacity: .9, y: 5 }} transition={{ duration: reduced ? 0 : .18, ease }} />;
}

export { AnimatePresence };
