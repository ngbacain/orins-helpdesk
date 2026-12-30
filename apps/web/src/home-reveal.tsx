import type { RefObject } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(useGSAP, ScrollTrigger);

export default function HomeReveal({ scope }: { scope: RefObject<HTMLDivElement | null> }) {
  useGSAP(() => {
    const target = scope.current?.querySelector('[data-home-reveal]');
    if (!target || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    gsap.fromTo(target, { opacity: .92, y: 5 }, {
      opacity: 1, y: 0, duration: .24, ease: 'power2.out', immediateRender: false, clearProps: 'opacity,transform',
      scrollTrigger: { trigger: target, start: 'top 94%', once: true },
    });
  }, { scope });
  return null;
}
