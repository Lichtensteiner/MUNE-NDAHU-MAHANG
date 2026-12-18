import React, { useEffect, useRef, useState } from 'react';
import { motion, useInView, useReducedMotion } from 'framer-motion';

export const TEMPLE_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  yOffset?: number;
}

/**
 * Déclenche une apparition progressive au défilement via Intersection Observer
 * (géré nativement par Framer Motion whileInView), respectant prefers-reduced-motion.
 */
export const ScrollReveal: React.FC<ScrollRevealProps> = ({
  children,
  className = '',
  delay = 0,
  yOffset = 18,
}) => {
  const shouldReduce = useReducedMotion();

  return (
    <motion.div
      initial={shouldReduce ? { opacity: 1 } : { opacity: 0, y: yOffset }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{
        duration: shouldReduce ? 0 : 0.55,
        delay: shouldReduce ? 0 : delay,
        ease: TEMPLE_EASE,
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

interface AnimatedCounterProps {
  target: number;
  durationMs?: number;
  suffix?: string;
  className?: string;
}

/**
 * Compteur animé déclenché à l'entrée dans le champ visuel,
 * avec formatage tabular-nums et respect de prefers-reduced-motion.
 */
export const AnimatedCounter: React.FC<AnimatedCounterProps> = ({
  target,
  durationMs = 800,
  suffix = '',
  className = '',
}) => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const shouldReduce = useReducedMotion();
  const [display, setDisplay] = useState(shouldReduce ? target : 0);

  useEffect(() => {
    if (!inView) return;
    if (shouldReduce) {
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(eased * target));
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [inView, target, durationMs, shouldReduce]);

  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {display}
      {suffix}
    </span>
  );
};

interface ParallaxFrameProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Conteneur à parallaxe subtile basée sur le défilement,
 * optimisée GPU (transform uniquement) et désactivée si prefers-reduced-motion est actif.
 */
export const ParallaxFrame: React.FC<ParallaxFrameProps> = ({
  children,
  className = '',
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const shouldReduce = useReducedMotion();
  const [offsetY, setOffsetY] = useState(0);

  useEffect(() => {
    if (shouldReduce) return;
    let ticking = false;

    const update = () => {
      if (!ref.current) return;
      const rect = ref.current.getBoundingClientRect();
      const viewportH = window.innerHeight || 800;
      const centerRatio = (rect.top + rect.height / 2 - viewportH / 2) / viewportH;
      const clamped = Math.max(-1, Math.min(1, centerRatio));
      setOffsetY(clamped * -12);
      ticking = false;
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [shouldReduce]);

  return (
    <div ref={ref} className={`overflow-hidden ${className}`}>
      <div
        className="w-full h-full will-change-transform transition-transform duration-150 ease-out"
        style={{
          transform: shouldReduce ? 'none' : `translate3d(0, ${offsetY.toFixed(1)}px, 0) scale(1.04)`,
        }}
      >
        {children}
      </div>
    </div>
  );
};
