declare module 'claude-code' {
  interface PluginState {
    subether: {
      /** `<session> <agent> <root>` of each atlas a loop has in its context, the agent "" on the main loop */
      atlas: string[];
      /** the gauge's effort flag: the main loop's last `turn.step` effort, "" on a model without one */
      effort: string;
      /** the gauge's last usage reading, `window` 0 until the first */
      gauge: Gauge;
      /** whether a composer prompt was seen yet, so a `--bg` session's opening prompt (its launcher's brief) is told apart */
      opened: boolean;
      /** the session's recalls, oldest first: the seed its first prompt ran, then each pull the agent ran */
      recalls: Recall[];
      /** the open errors `/clear` or `/exit` was last refused over, as nociceptor listed them, "" until one was and once a stop does not find errors open */
      refused: string;
      /** the gauge's token trend for its ≈ETA, oldest first */
      samples: Sample[];
      /** the pane's rows pressed away from their default (the newest recall open, the rest shut), by key */
      toggled: string[];
      /** whether the session was held over a nociceptor that has not answered since */
      unheard: boolean;
    };
  }
}

/** one usage reading as the gauge row draws it */
export interface Gauge {
  /** of the account's limits the last response reported, the one nearest its end, as `$.session.usage()` gives it */
  limit?: { kind: string; percentUsed: number; resetsAt?: string };
  /** `$.session.model()`, as /model shows it */
  model: string;
  /** the tokens auto-compact fires at; the window when auto-compact is off */
  threshold: number;
  tokens?: number;
  usd?: number;
  /** the model's context window `threshold` was resolved for */
  window: number;
}

/** one recall as the pane draws it: the seed's stdout as attached, or a pull's result as the model read it */
export interface Recall {
  /** when it answered, in `$.clock.now()` milliseconds */
  at: number;
  /** why the seed attached nothing (`Error: exited 2: …`, a timeout); absent when it ran */
  error?: string;
  /** the session it ran for: a first prompt under another id seeds again */
  session: string;
  /** the seed's stderr: its stats line, and a failed stage's cause */
  stderr?: string;
  /** what was attached (after the cap) or read */
  text: string;
  /** who asked: the mod at the first prompt, or the agent */
  who: 'agent' | 'seed';
}

/** one `{at, tokens}` observation, `at` in `$.clock.now()` milliseconds */
export interface Sample {
  at: number;
  tokens: number;
}
