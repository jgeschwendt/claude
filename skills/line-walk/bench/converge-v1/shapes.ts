// What a run reads and keeps, parsed: the target, a driver's records, claude's envelope, the judge's answer, and its own steps.
import {
  type Infer,
  type ObjectOf,
  type Shape,
  boolean,
  enums,
  float,
  int,
  list,
  object,
  optional,
  parse,
  record,
  refine,
  string,
  unknown,
} from 'verax';

const words = list(string());
const plantShape = object('plant', { at: string(), id: string(), kind: string(), shows: string() });
const targetShape = object('target', {
  // the parts of its gate an edit to the scopes can turn red, by name, run on each landing
  check: record(words),
  // its formatter, run before each check, since a lander has no shell
  fix: words,
  // its whole gate, run on the planted tree and on the last
  full: words,
  // what the check is made of, as Git pathspecs: a landing that touches any is refused
  gate: words,
  // its dependencies, installed afresh for each check
  install: words,
  // a round's landings at most, faults first; the summary tells when it was reached, and the faults past it wait for the next round
  landings: int(),
  pin: string(),
  plants: list(plantShape),
  // where the pin is fetched from; this repository unless given
  repository: optional(string()),
  scopes: words,
});
const WEIGHTS = ['fault', 'structure', 'wording'] as const;
const VERDICTS = ['accept', 'reject'] as const;
// a finding of the driver's ledger: the fields read of it, whatever else a later one holds
const findingFields = {
  end: optional(int()),
  // there when the driver kept it from its judge, a driver that holds proposals back
  held: optional(unknown()),
  line: optional(int()),
  paths: optional(words),
  proposal: string(),
  // on one carried from an earlier round's walk alone, so on no proposal
  round: optional(int()),
  rung: string(),
  // the walker's own, never shown to the judge, of a driver that has its findings weighed: one that takes --weight and the verdict landed
  weight: optional(string()),
  what: string(),
  why: string(),
  witness: optional(string()),
};
// `ref`: as the driver's --verdict names it
const proposalFields = { ...findingFields, id: string(), ref: string(), unit: string() };
const proposalShape = object('proposal', proposalFields);
const walkShape = object('walk', { proposals: list(proposalShape), written: int() });
const rulingShape = object('ruling', {
  // the accepted proposal a rejected one repeats, else empty
  duplicates: string(),
  id: string(),
  reverses: boolean(),
  // what it describes is so in the code, whatever the verdict
  stands: boolean(),
  verdict: enums(VERDICTS),
  weight: enums(WEIGHTS),
  why: refine(string(), 'a reason', (why) => why.trim() !== ''),
});
const rulingsShape = list(rulingShape);
const landingShape = object('landing', {
  head: string(),
  // its proposal's
  id: string(),
  lines: int(),
  // each test it took away, or renamed: for a person to read
  lost: words,
  // `deferred`: past the round's bound, not tried; `loosened`: it touched what the check is made of; `nothing`: the lander changed nothing; `unlandable`: the check stayed red. The tree is as it was after each
  outcome: enums(['deferred', 'landed', 'loosened', 'nothing', 'unlandable']),
  // what changed meanwhile in the real repository or its ledger
  strays: words,
});
const startShape = object('start', {
  auditor: string(),
  // of everything frozen
  digest: string(),
  driver: string(),
  driverDigest: string(),
  // where the pin is fetched from
  repository: string(),
  target: string(),
});
// a run's caps as last given
const capsShape = object('caps', { dollars: float(), walks: int() });
// a unit the driver lists (due.ts), its digest the tree's now, and its kind when the driver says it
const dueUnit = object('due', { digest: string(), kind: optional(string()), unit: string() });
const dueShape = list(dueUnit);
const scoresShape = record(enums(['changed', 'fixed', 'present']));
type Landing = Infer<typeof landingShape>;
type Proposal = Infer<typeof proposalShape>;
type Ruling = Infer<typeof rulingShape>;
type Scores = Infer<typeof scoresShape>;
type Target = Infer<typeof targetShape>;
type Weight = (typeof WEIGHTS)[number];

// a record of the driver's ledger, and `claude -p --output-format json`'s envelope: the fields read of each, whatever else a later one holds
const recordFields = {
  digest: string(),
  error: optional(string()),
  findings: list(unknown()),
  // the driver's round it was walked in, of a driver that has them
  round: optional(int()),
  unit: string(),
  written: int(),
};
// the judge's answer, as ANSWER holds claude to it
const JUDGMENT = 'structured_output';
const envelopeFields = {
  [JUDGMENT]: optional(unknown()),
  duration_ms: float(),
  // why it failed, when it has no `result`
  errors: optional(list(unknown())),
  is_error: boolean(),
  result: optional(string()),
  subtype: optional(string()),
  total_cost_usd: float(),
};
// `waited`: the ms it waited for a quiet Mac, not in its `ms`
const stepFields = { ms: float(), value: unknown(), waited: float() };
const anyRecord = record(unknown());
/**
`value`'s `fields`, checked, and nothing of the rest
*/
const taken = <TShape extends Shape>(value: unknown, fields: TShape): ObjectOf<TShape> => {
  const entries = Object.entries(parse(value, anyRecord));
  const known = entries.filter(([key]) => Object.hasOwn(fields, key));
  return parse(Object.fromEntries(known), object(fields));
};
/**
what `read` takes of the envelope claude left in `log`; an error it reports is thrown
*/
const answerIn = async <T>(
  log: string,
  read: (envelope: ObjectOf<typeof envelopeFields>) => T,
): Promise<T> => {
  const envelope = taken(await Bun.file(log).json(), envelopeFields);
  if (envelope.is_error) {
    const { errors = [], result, subtype } = envelope;
    throw new Error([subtype, result, ...errors].filter(Boolean).join(': '));
  }
  return read(envelope);
};
const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);
const ANSWER = {
  additionalProperties: false,
  properties: {
    rulings: {
      items: {
        additionalProperties: false,
        properties: {
          duplicates: { type: 'string' },
          id: { type: 'string' },
          reverses: { type: 'boolean' },
          stands: { type: 'boolean' },
          verdict: { enum: VERDICTS },
          weight: { enum: WEIGHTS },
          why: { type: 'string' },
        },
        required: ['duplicates', 'id', 'reverses', 'stands', 'verdict', 'weight', 'why'],
        type: 'object',
      },
      type: 'array',
    },
  },
  required: ['rulings'],
  type: 'object',
};
const answerFields = { rulings: rulingsShape };

export {
  ANSWER,
  JUDGMENT,
  type Landing,
  type Proposal,
  type Ruling,
  type Scores,
  type Target,
  WEIGHTS,
  type Weight,
  answerFields,
  answerIn,
  capsShape,
  dueShape,
  envelopeFields,
  findingFields,
  landingShape,
  recordFields,
  rulingsShape,
  scoresShape,
  startShape,
  stepFields,
  sum,
  taken,
  targetShape,
  walkShape,
};
