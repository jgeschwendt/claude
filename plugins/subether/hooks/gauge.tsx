/**
The gauge row under the prompt: the retired Rust statusline's line (../docs/index.html#gauge), drawn at the hint line's site
instead of a statusLine command, the engine's hint kept beneath.
*/
import {
  type EngineInterface,
  type Hook,
  type MatchedHook,
  type PluginState,
  type SessionUsage,
  type StreamHook,
  atom,
  read,
  update,
} from 'claude-code';

type Gauge = PluginState['subether']['gauge'];
type Limit = NonNullable<Gauge['limit']>;
type Samples = PluginState['subether']['samples'];

const effort = atom({ key: 'effort', plugin: 'subether' } as const, '');
const gauge = atom({ key: 'gauge', plugin: 'subether' } as const, {
  model: '',
  threshold: 0,
  window: 0,
});
const samples = atom({ key: 'samples', plugin: 'subether' } as const, []);

const EIGHTHS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉'];
const BAR = 20;
const CELL = 8;
const CENT_HALF = 0.005;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DIAL = 12;
const ETA_AT = 50;
/**
a limit's kind as the row names it; any other goes by its own name
*/
const LIMITS = new Map([
  ['five_hour', '5h'],
  ['seven_day', '7d'],
]);
const LIVE_SECONDS = 21_600;
const LONG_CONTEXT = 200_000;
// src/statusline.rs MARGIN: the row's printable region is narrower than the terminal, or it clips with `…`
const MARGIN = 4;
const MINUTE = 60;
const MS = 1000;
const PERCENT = 100;
const POLL_EVERY = 15_000;
const SAMPLES_KEPT = 40;
const ORANGE_AT = 75;
const RED_AT = 90;
const YELLOW_AT = 50;

const clamp = (pct: number): number => Math.min(PERCENT, Math.max(0, pct));

/**
When a limit resets, by the local wall clock: `10:50pm`, a limit longer than five hours with its day, `Tue 6:00pm`
*/
const clock = ({ kind, resetsAt }: Limit): string => {
  if (resetsAt === undefined) {
    return '';
  }
  const time = Temporal.Instant.from(resetsAt).toZonedDateTimeISO(Temporal.Now.timeZoneId());
  const day = kind === 'five_hour' ? '' : `${DAYS[time.dayOfWeek - 1]} `;
  const minute = String(time.minute).padStart(2, '0');
  return ` ↻ ${day}${time.hour % DIAL || DIAL}:${minute}${time.hour < DIAL ? 'am' : 'pm'}`;
};

/**
Seconds → `2h13m`, `40m`; rounded to minutes first, so 59.9m reads `1h0m`
*/
const dur = (seconds: number): string => {
  const minutes = Math.max(1, Math.round(seconds / MINUTE));
  return minutes < MINUTE ? `${minutes}m` : `${Math.floor(minutes / MINUTE)}h${minutes % MINUTE}m`;
};

/**
Time to auto-compact from the retained trend, ` ≈40m`: under a minute of trend is noise, past the
threshold there is nothing to project, and an idle session's decaying rate hides beyond 6h
*/
const etaOf = (trend: Samples, tokens: number, threshold: number): string => {
  const [first, last] = [trend[0], trend.at(-1)];
  if (first === undefined || last === undefined) {
    return '';
  }
  const span = (last.at - first.at) / MS;
  const left = ((threshold - tokens) * span) / (last.tokens - first.tokens);
  const isProjected = last.tokens > first.tokens && span >= MINUTE && left > 0;
  return isProjected && left < LIVE_SECONDS ? ` ≈${dur(left)}` : '';
};

/**
Muted green → yellow (50) → orange (75) → red (90): xterm-256 108/179/208/203
*/
const tone = (pct: number): string => {
  if (pct >= RED_AT) {
    return '#ff5f5f';
  }
  if (pct >= ORANGE_AT) {
    return '#ff8700';
  }
  return pct >= YELLOW_AT ? '#d7af5f' : '#87af87';
};

/**
`claude-haiku-5-5` → `Haiku 5.5`, `claude-opus-5-5[1m]` → `Opus 5.5[1m]`; any other id as is
*/
const pretty = (model: string): string => {
  const id = /^claude-(?<family>[a-z]+)-(?<major>\d+)-(?<minor>\d+)/u.exec(model);
  if (id?.groups === undefined) {
    return model;
  }
  const { family = '', major = '', minor = '' } = id.groups;
  const name = `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}.${minor}`;
  return `${name}${model.slice(id[0].length)}`;
};

/**
Payload text never reaches the row as an escape
*/
const printable = (text: string): string => text.replaceAll(/\p{Cc}/gu, '');

/**
The row's text, segment by segment (absent data leaves `""`), and the two tones
*/
const segments = (
  reading: Gauge,
  level: string,
  trend: Samples,
): { pct: number; text: Record<string, string>; used: number } => {
  const { limit, threshold, usd } = reading;
  const tokens = reading.tokens ?? 0;
  const pct = clamp(Math.round((tokens / threshold) * PERCENT));
  const used = clamp(Math.floor(limit?.percentUsed ?? 0));
  const flag = printable(level);
  const tier = tokens > LONG_CONTEXT ? '†' : '';
  return {
    pct,
    text: {
      eta: pct >= ETA_AT && tokens > 0 ? etaOf(trend, tokens, threshold) : '',
      flags: flag === '' || flag === 'high' ? ' ' : ` (${flag}) `,
      lead: limit === undefined ? '' : ` · ${LIMITS.get(limit.kind) ?? printable(limit.kind)} `,
      model: printable(pretty(reading.model)),
      percent: ` ${pct}%`,
      trail: limit === undefined ? '' : tier + clock(limit),
      usd: usd !== undefined && usd >= CENT_HALF ? ` · $${usd.toFixed(2)}` : '',
      used: limit === undefined ? '' : `${used}%`,
    },
    used,
  };
};

/**
The tokens auto-compact fires at, the window when it is off. `SessionContextUsage` carries `tokens`,
`window` and `percent` (against the window) only; `autoCompactThreshold` rides the /context
breakdown, whose `summary` form is counted locally and sends no request. The Rust derived it from
the env, settings files, ~/.claude.json and per-model tables; none of that is ported.
*/
const thresholdOf = async ($: EngineInterface, window: number): Promise<number> => {
  const usage = await $.session.usage({ breakdown: 'summary' });
  return usage.context.breakdown?.autoCompactThreshold ?? window;
};

/**
Keep a token sample at most every 15 s, the newest 40 (≈ 10 minutes); a token drop (/compact,
/clear) or a backwards clock clears them
*/
const sample = async ($: EngineInterface, tokens: number, now: number): Promise<void> => {
  const was = await read($, samples);
  const last = was.at(-1);
  const kept = last !== undefined && (tokens < last.tokens || last.at > now) ? [] : was;
  const newest = kept.at(-1);
  if (tokens > 0 && (newest === undefined || now - newest.at >= POLL_EVERY)) {
    await update($, samples, () => [...kept.slice(1 - SAMPLES_KEPT), { at: now, tokens }]);
  }
};

type Usage = Pick<SessionUsage, 'context' | 'cost' | 'rateLimits'>;

/**
One usage reading as the gauge keeps it: the limit nearest its end, the threshold carried over while the window holds
*/
const readingOf = async ($: EngineInterface, usage: Usage, prior: Gauge): Promise<Gauge> => {
  const { tokens, window } = usage.context;
  const [limit] = usage.rateLimits.toSorted((one, two) => two.percentUsed - one.percentUsed);
  return {
    limit,
    model: await $.session.model(),
    threshold: prior.window === window ? prior.threshold : await thresholdOf($, window),
    tokens,
    usd: usage.cost?.usd,
    window,
  };
};

/**
Write one usage reading: its samples, then the gauge when it moved
*/
const take = async ($: EngineInterface, usage: Usage): Promise<void> => {
  const prior = await read($, gauge);
  const next = await readingOf($, usage, prior);
  await sample($, next.tokens ?? 0, await $.clock.now());
  if (JSON.stringify(next) !== JSON.stringify(prior)) {
    await update($, gauge, () => next);
  }
};

const poll = async ($: EngineInterface): Promise<void> => {
  const usage = await $.session.usage();
  await take($, usage);
};

/**
The gauge row, `<model> (<flags>) <bar> <pct>% ≈<eta> · $<cost> · <limit> <used>%† ↻ <reset>`, its bar
taking what the rest leaves of the window (a 20-cell bar until it is measured), the engine's hint
beneath. `fast` is never a flag: no session-level fast mode reaches a mod.
*/
const hint: MatchedHook<'ui.render', { component: 'PromptHint' }> = async ($, e, next) => {
  const reading = await read($, gauge);
  if (reading.window === 0) {
    return next(e);
  }
  const { pct, text, used } = segments(reading, await read($, effort), await read($, samples));
  const width =
    e.viewport === undefined
      ? BAR
      : e.viewport.columns - MARGIN - Object.values(text).join('').length;
  const eighths = Math.round((pct / PERCENT) * Math.max(0, width) * CELL);
  const filled = '█'.repeat(Math.floor(eighths / CELL)) + (EIGHTHS[eighths % CELL] ?? '');
  const { Box, Text } = $.ui.resolve(e);
  const beneath = await next(e);
  return (
    <Box flexDirection="column">
      <Box>
        <Text weight="bold">{text.model}</Text>
        <Text dimColor>{text.flags}</Text>
        <Text color={tone(pct)}>{filled}</Text>
        <Text color="#444444">{'░'.repeat(Math.max(0, width - filled.length))}</Text>
        <Text color={tone(pct)}>{text.percent}</Text>
        <Text dimColor>{`${text.eta}${text.usd}${text.lead}`}</Text>
        <Text color={tone(used)}>{text.used}</Text>
        <Text dimColor>{text.trail}</Text>
      </Box>
      {beneath}
    </Box>
  );
};

const measure: Hook<'session.measure'> = async ($, e, next) => {
  await take($, e);
  return next(e);
};

const logged = ($: EngineInterface, work: Promise<void>): void => {
  work.catch((error: unknown) => {
    $.ui.log(`gauge: ${String(error)}`);
  });
};

/**
One reading at the start, so the row is up before the first turn; then, in an interactive session,
poll `$.session.usage()` (free without `breakdown`) every 15 s, so mid-turn growth shows
*/
const start: Hook<'session.start'> = async ($, e, next) => {
  logged($, poll($));
  if (e.isInteractive) {
    $.clock.every(POLL_EVERY, () => {
      logged($, poll($));
    });
  }
  return next(e);
};

/**
The main loop's effort, kept for the flags: a mod sees it per request only
*/
const step: StreamHook<'turn.step'> = async function* step($, e, next) {
  const level = e.effort === undefined ? '' : String(e.effort);
  if (e.agentId === undefined && level !== (await read($, effort))) {
    await update($, effort, () => level);
  }
  return yield* next(e);
};

export { hint, measure, start, step };
