// whenAborted: `act` once `signal` aborts, at once if it has. A signal fires its event once, so a listener added after it
// waits for good: every end a run has is heard through here, whenever it came.

/**
`act` run when `signal` aborts, now if it has; what is returned stops it being run
*/
const whenAborted = (signal: AbortSignal, act: () => void): (() => void) => {
  if (signal.aborted) {
    act();
  }
  signal.addEventListener('abort', act, { once: true });
  return () => {
    signal.removeEventListener('abort', act);
  };
};
/**
once `signal` aborts, now if it has
*/
const abortedOf = async (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    whenAborted(signal, resolve);
  });

export { abortedOf, whenAborted };
