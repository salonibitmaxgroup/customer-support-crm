"use client";

import { useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";

interface AnimatedNumberProps {
  value: number;
}

/**
 * Renders the real value on the server, then counts up to it on the client.
 * The text is never replaced with placeholder data.
 */
export function AnimatedNumber({ value }: AnimatedNumberProps) {
  const ref = useRef<HTMLSpanElement>(null);

  useGSAP(
    () => {
      const element = ref.current;
      if (!element) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      const counter = { current: 0 };
      gsap.to(counter, {
        current: value,
        duration: 1.1,
        ease: "power2.out",
        onUpdate: () => {
          element.textContent = String(Math.round(counter.current));
        },
        onComplete: () => {
          element.textContent = String(value);
        },
      });
    },
    { dependencies: [value] },
  );

  return <span ref={ref}>{value}</span>;
}