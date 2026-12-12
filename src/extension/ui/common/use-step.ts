import {useEffect, useState} from 'react';

/** True when the OS or the app's own Reduce motion setting asks for stillness. */
export const motionOff = () =>
  typeof matchMedia === 'function' &&
  (matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reducedMotion === 'true');

/** A value that steps 0…count-1 every `ms`, held at `still` (default: the last step) when motion is off. */
export function useStep(count: number, ms: number, still = count - 1) {
  const [step, setStep] = useState(() => (motionOff() ? still : 0));
  useEffect(() => {
    if (motionOff()) return;
    const timer = setInterval(() => setStep(value => (value + 1) % count), ms);
    return () => clearInterval(timer);
  }, [count, ms]);
  return step;
}
