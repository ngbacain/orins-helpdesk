import Lenis from 'lenis';

const nativeScroll = '.table-wrap, .kanban, .react-aria-ModalOverlay, .choice-popover, .menu-popover, [data-lenis-prevent]';
const dialog = '[role="dialog"], .react-aria-ModalOverlay';

export function startDesktopScroll() {
  const lenis = new Lenis({
    autoRaf: true,
    duration: .24,
    easing: progress => 1 - (1 - progress) ** 3,
    smoothWheel: true,
    prevent: node => node instanceof Element && Boolean(node.closest(nativeScroll)),
    virtualScroll: () => !document.querySelector(dialog),
  });
  const observer = new MutationObserver(() => {
    if (lenis.isScrolling && document.querySelector(dialog)) lenis.reset();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => { observer.disconnect(); lenis.destroy(); };
}
