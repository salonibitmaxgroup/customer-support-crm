"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";

gsap.registerPlugin(useGSAP);

interface AnimatedPageProps {
  children: ReactNode;
}

/**
 * Route-level entrance motion. Only elements explicitly marked with
 * data-reveal or data-reveal-row are animated, so ordinary content is
 * never touched. useGSAP reverts every tween on navigation and unmount.
 *
 * Hydration safety: the children are server-rendered, and Next.js can
 * hydrate route segments in separate Suspense boundaries. Mutating those
 * DOM nodes from a layout effect before every boundary has hydrated makes
 * React report an attribute mismatch (GSAP writes inline opacity,
 * visibility and transform styles). We therefore wait until after the
 * first paint, when hydration has settled, and only then start the
 * entrance animation. The initial client render matches the server HTML
 * because `ready` is false on both sides.
 */
export function AnimatedPage({ children }: AnimatedPageProps) {
  const container = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let frame = 0;
    let secondFrame = 0;

    // Two frames: one lets React finish the current commit, the next lets
    // any remaining hydration work and the first paint complete.
    frame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => setReady(true));
    });

    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(secondFrame);
    };
  }, []);

  useGSAP(
    () => {
      if (!ready) return;

      const root = container.current;
      if (!root) return;

      const reveals = gsap.utils.toArray<HTMLElement>("[data-reveal]", root);
      const rows = gsap.utils.toArray<HTMLElement>("[data-reveal-row]", root);
      if (reveals.length === 0 && rows.length === 0) return;

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        gsap.set([...reveals, ...rows], { clearProps: "opacity,visibility,transform" });
        return;
      }

      if (reveals.length > 0) {
        gsap.fromTo(
          reveals,
          { autoAlpha: 0, y: 14 },
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.5,
            ease: "power2.out",
            stagger: 0.07,
            clearProps: "opacity,visibility,transform",
          },
        );
      }

      if (rows.length > 0) {
        gsap.fromTo(
          rows,
          { autoAlpha: 0, y: 6 },
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.35,
            ease: "power1.out",
            stagger: 0.03,
            delay: 0.12,
            clearProps: "opacity,visibility,transform",
          },
        );
      }

      const bars = gsap.utils.toArray<HTMLElement>("[data-bar]", root);
      bars.forEach((bar) => {
        const width = bar.style.width;
        if (!width) return;
        gsap.fromTo(
          bar,
          { width: 0 },
          { width, duration: 0.9, ease: "power2.out", delay: 0.25 },
        );
      });
    },
    { scope: container, dependencies: [pathname, ready], revertOnUpdate: true },
  );

  return (
    <div ref={container} className="motion-page">
      {children}
    </div>
  );
}