// Every workflow run whole against scripted agents: healthy, it walks every phase to its good end; with any one agent dead, it says so; and what should hold the good end back does.
import { describe, expect, test } from 'bun:test';
import { parse, scalar } from 'verax';
import { flows } from './flows.ts';

type Schema = {
  enum?: string[];
  items?: Schema;
  properties?: Record<string, Schema>;
  type?: string;
};
type Options = { label?: string; phase: string; schema: Schema };
type Agent = (prompt: string, options: Options) => unknown;
type Thunk = () => unknown;
type Stage = (value: unknown, item: unknown, index: number) => unknown;
type Run = (input: unknown, agent: Agent) => Promise<Record<string, unknown>>;
// where an answer stands: the nth call of that agent, the nth of its list, what it was asked
type Spot = { call: number; place: number; prompt: string };
type Said = boolean | number | string | unknown[] | ((spot: Spot) => unknown);
// by field, or by `agent.field`, where the plain answer would not do
type Say = Record<string, Said>;
// `dead`: the agents that die, `deaths`: at how many of their first calls, all unless it says, `lived`: how many of those they live through; `spentBy`: the phase that leaves the token target nearly spent; `fleet`: how many are started, where the size of the ask decides it
type Case = {
  args?: object | string;
  dead?: RegExp;
  deaths?: number;
  end: RegExp;
  fleet?: number;
  lived?: number;
  never?: string;
  say?: Say;
  spentBy?: string;
};
type Flow = {
  args: object;
  cases: Record<string, Case>;
  good: RegExp;
  // a dead one costs nothing here: what follows finds the work done
  harmless?: RegExp;
  say: Say;
};

const DENSE = 60;
// eight to put together: in each of two units, or from two finders
const FOUND = 8;
// one more than the looks that close a part
const ROUNDS = 3;
const LARGE = 900;
const TOP = 20;
// the agents each starts on the work its case holds
const ASKED = 16;
const DEBUGGED = 20;
const HUNTED = 9;
const RANKED = 5;
const REFINED = 10;
const RESEARCHED = 31;
const REVIEWED = 25;
const isAgain = ({ call }: Spot): boolean => call > 1;
const UNITS = 13;
const MANY = 25;
const unit = ({ place, prompt }: Spot): string =>
  Array.from(prompt.matchAll(/^- (?<id>.+)\n {2}needed for/gmu), ([, id = '']) => id)[place - 1] ??
  'none';

// each on a page of its own
const manyClaims = (): unknown =>
  Array.from({ length: DENSE }, (_claim, at) => ({
    claim: 'c',
    id: `C${at}`,
    independent: 0,
    loadBearing: true,
    note: '',
    sources: [],
    status: 'unverified',
    sub: '',
  }));

// a judge not told what the caller gave rests on a claim nobody verified
const givenContext = ({ prompt }: Spot): string =>
  prompt.includes('read /r') ? 'none' : 'frame.options1 #1';

// more findings than one checker takes, the first two the same one: checked once, and none of the rest is lost, whatever numbers come back
const metTwice = (each: number, end: RegExp): Case => ({
  end,
  say: {
    findings: Array.from({ length: each }, () => ({
      claim: 'c',
      file: 'f',
      line: 1,
      scenario: 's',
      severity: 'low',
    })),
    groups: [[1, 2], [2, TOP * MANY], []],
  },
});

const FLOWS: Record<string, Flow> = {
  'execute-plan': {
    args: { plan: 'p.md' },
    cases: {
      'a limit, in words, for builder and reviewer': {
        end: /"BUILT","limit":"only stage 1","next":"[^"]*limited to this: only stage 1/u,
        never: 'Settle',
        say: {
          // what it rests on was built before, and is no stage of this run
          dependsOn: ['0'],
          deviations: ({ prompt }) => (prompt.includes('only stage 1') ? [] : ['stage 2']),
          limit: 'only stage 1',
          unfinished: ({ prompt }) => (prompt.includes('only stage 1') ? '' : 'why'),
        },
      },
      'a mend that does not hold': {
        end: /NOT BUILT","next":"settle what is open.*said to be mended, but/u,
        say: { holds: false },
      },
      'a question its repairer left': {
        end: /NOT BUILT.*which token\?/u,
        never: 'Review',
        say: { 'repair:Read.stages1.id.unfinished': 'which token?' },
      },
      'a stage already built is not built again': {
        end: /"BUILT"/u,
        never: 'Execute',
        say: { built: true, deviations: [] },
      },
      'a stage its builder gave up': {
        end: /NOT BUILT","limit":"two stages","next":"[^"]*within the same `limit`/u,
        never: 'Review',
        say: { 'implement:Read.stages1.id.unfinished': 'why', 'limit': 'two stages' },
      },
      'each stage in its own repo': {
        // one gate is run by each review, so each repo gets its own
        end: /built in \/r, then \/gigareview what [^"]* built in \/t"/u,
        say: {
          deviations: [],
          dir: ({ prompt }) => /, in (?<dir>\S+)\.\n/u.exec(prompt)?.groups?.['dir'],
          stages: ['/r', '/t', '/r'].map((where, at) => ({
            brief: '',
            built: false,
            dependsOn: [],
            files: [],
            gate: 'g',
            id: `s${at}`,
            title: '',
            where,
          })),
        },
      },
      'red after its repair': { end: /NOT BUILT/u, never: 'Review', say: { green: false } },
      'red once settled': {
        end: /NOT BUILT","next":"mend what keeps the gate/u,
        say: { 'gate:settled.green': false },
      },
      'what is no plan': {
        end: /"stopped":"notes/u,
        never: 'Execute',
        say: { 'Read.problem': 'notes' },
      },
    },
    good: /"verdict":"BUILT"/u,
    harmless: /^repair/u,
    say: { 'gate:settled.green': true, 'green': isAgain, 'state': 'mended' },
  },
  'gigadebug': {
    args: { symptom: 'x' },
    cases: {
      'a cause on a long path': { end: /"verified":true/u, fleet: DEBUGGED, say: { lines: LARGE } },
      'a cause outside the repo': { end: /outside this repo/u, say: { outcome: 'outside' } },
      'a fix that does not verify': { end: /"verified":false/u, say: { passed: false } },
      'a fix that fails': { end: /did not get there/u, say: { outcome: 'failed' } },
      'a suite red before it': {
        end: /"next":"[^"]*each failure in `red`/u,
        say: { red: ['another'] },
      },
      'each agent dead once': {
        dead: /^(?!reproduce|fix|verify)/u,
        deaths: 1,
        end: /"verified":true/u,
      },
      'more causes than one run tells apart': {
        end: /"next":"nothing was changed: gather.*so none was tested/u,
        never: 'Fix',
        say: {
          'merge.causes': Array.from({ length: TOP }, () => ({ claim: 'c', from: [], kill: 'k' })),
        },
      },
      'one undecided': {
        end: /1 inconclusive/u,
        never: 'Fix',
        say: { 'test #2.verdict': 'inconclusive' },
      },
      'the cause alone, in words': {
        end: /"cause":"[^"]+","next":"nothing was changed, as asked/u,
        never: 'Fix',
        say: { mayFix: false },
      },
      'two causes left': {
        // a hunt that fails counts as one that found nothing
        end: /each failure in `red`.*"red":\["another"\].*"found":0.*2 causes survived/u,
        never: 'Fix',
        say: { 'red': ['another'], 'test #2.verdict': 'supports' },
      },
    },
    good: /"verified":true/u,
    say: { 'noCause': [], 'test #1.verdict': 'supports', 'verdict': 'refutes' },
  },
  'gigadecide': {
    args: { decision: 'x' },
    cases: {
      'an option never weighed': {
        dead: /^attack /u,
        end: /"stopped":"an agent died twice[^"]*","next":"run it again/u,
        never: 'Judge',
      },
      'an outvoted judge on an unverified crux': {
        end: /"verdict":"frame\.options1/u,
        say: {
          'judge 3.choice': 'frame.options2',
          'judge 3.crux': 'frame.options2 #2',
          'statuses': ({ prompt }) =>
            prompt.includes('"frame.options2"') ? ['verified', 'unverified'] : ['verified'],
        },
      },
      'an unverified crux': {
        end: /"verdict":null.*run the probe/u,
        say: { statuses: ['unverified'] },
      },
      'each agent dead once': { dead: /./u, deaths: 1, end: /"verdict":"/u },
      'what its words give, to every judge': {
        end: /"verdict":"/u,
        say: {
          'context': 'read /r',
          'judge 1.crux': givenContext,
          'judge 2.crux': givenContext,
          'judge 3.crux': givenContext,
          'statuses': ['unverified'],
        },
      },
    },
    good: /"verdict":"frame/u,
    say: {},
  },
  'gigahunt': {
    args: { target: '/r' },
    cases: {
      'a file its hunter passed over': {
        end: /PARTIAL.*hunt again.*"uncovered":\["big\.ts × /u,
        say: { unread: ['big.ts'] },
      },
      'all but one lens, as an option': {
        args: { focus: 'everything but security' },
        end: /"lenses":\["correctness","robustness and concurrency"\]/u,
        say: {
          focus: ({ prompt }) =>
            prompt.includes('everything but security') ? ['correctness', 'robustness'] : [],
        },
      },
      'every lens by name': {
        end: /"lenses":\["correctness","robustness and concurrency","security"\]/u,
        say: { focus: ['all'] },
      },
      'more units than one run takes': {
        end: /^(?!.*"at":"u12).*PARTIAL.*hunt again[^"]*`lenses`.*"scope":"\/r, no server".*past the 12/u,
        say: {
          scope: '/r, no server',
          units: Array.from({ length: UNITS }, (_unit, at) => ({
            lines: 1,
            name: `u${at}`,
            paths: ['p'],
          })),
        },
      },
      'one defect seen twice': { end: /"also":\[/u, say: { same: ({ place }) => place - 1 } },
      'one defect seen twice among many': metTwice(FOUND, /"found":14[,}].*"also":\["f:1: c s"\]/u),
      'one of two places not there': {
        end: /"stopped":"[^"]*no such/u,
        never: 'Hunt',
        say: { problem: 'no such' },
      },
      'two lenses, in words': {
        end: /"lenses":\["correctness","security"\]/u,
        say: { focus: ['correctness', 'security'] },
      },
      'units too large for one finder': { end: /COMPLETE/u, fleet: HUNTED, say: { lines: LARGE } },
      'what nobody could show': {
        end: /rule on each PLAUSIBLE/u,
        say: { verdict: 'PLAUSIBLE' },
      },
    },
    good: /"verdict":"COMPLETE","next":"mend/u,
    say: { same: 0 },
  },
  'gigamigrate': {
    args: { change: 'x', where: ['/b', '/c'] },
    cases: {
      'a fault that stands': { end: /"verdict":"OPEN".*still stand/u, say: { faults: ['f'] } },
      'a gate nobody saw the end of': {
        end: /"verdict":"OPEN".*never saw the gate end/u,
        say: { ended: false },
      },
      'a line excused, not its twin': {
        end: /"verdict":"OPEN".*still counted: a:9/u,
        say: {
          excused: [{ line: 'a:1:x', why: 'w' }],
          green: true,
          remaining: ['a:1:x', 'a:9:x'],
        },
      },
      'a place passed over, then taken up': {
        end: /^(?!.*does not fit).*"verdict":"CLOSED"/u,
        say: { 'b +2.left': [{ file: 'b', why: 'does not fit' }] },
      },
      'a repo with no place for it': {
        end: /"noPlace":\["survey/u,
        say: { 'survey /c.files': [] },
      },
      'more files than one run changes': {
        end: /"stopped":"1800 files/u,
        never: 'Prove',
        say: { files: Array.from({ length: LARGE }, () => 'f') },
      },
      'no place, though some cannot be counted': {
        args: { where: '/b' },
        end: /"stopped":"no place.*cannot see/u,
        never: 'Prove',
        say: { files: [] },
      },
      'red to the last': { end: /"verdict":"OPEN".*gate red/u, say: { green: false } },
    },
    good: /"verdict":"CLOSED"/u,
    // what a changer of files left is done by who closes, or the repo stays open
    harmless: /^(?:mend|[a-d])\b/u,
    say: {
      excused: [],
      faults: [],
      files: ['a', 'b', 'c', 'd'],
      green: isAgain,
      hard: ['a'],
      remaining: [],
    },
  },
  'gigarank': {
    args: { ask: 'x' },
    cases: {
      'a list that is not there': {
        end: /"stopped":"no list/u,
        never: 'Make',
        say: { problem: 'no list' },
      },
      'a must none meets': {
        end: /meets every must","next":"ease a must/u,
        never: 'Final',
        say: { fails: 'it' },
      },
      'a must none meets, and a maker dead': {
        dead: /^make 1/u,
        end: /meets every must","next":"run it again.*"lost":\["[^"]*its maker died/u,
        never: 'Final',
        say: { fails: 'it' },
      },
      'an item the framer dropped': {
        args: { items: ['first', 'second', 'third'] },
        end: /"entered":3/u,
        say: { 'frame.items': [{ face: 'f', name: 'n', number: 1 }] },
      },
      'as many as one judge can order': {
        args: { items: ['first', 'second', 'third'] },
        end: /"entered":3/u,
        fleet: RANKED,
        never: 'Compare',
        say: { 'frame.items': [] },
      },
      'every maker dead': {
        dead: /^make /u,
        end: /"stopped":"only 0 to compare","next":"run it again.*its maker died/u,
        never: 'Compare',
      },
      'more items than one run compares': {
        args: { items: Array.from({ length: LARGE }, (_item, at) => `i${at}`) },
        end: /"stopped":"900 items/u,
        never: 'Compare',
        say: { 'frame.items': [] },
      },
      'the top as asked, past one final': {
        args: { items: Array.from({ length: MANY }, (_item, at) => `i${at}`), top: TOP },
        end: /"found":20/u,
        say: { 'frame.items': [] },
      },
      'two items framed under one name': {
        args: { items: ['first', 'second'] },
        end: /"entered":2/u,
        say: { 'frame.items': [1, 2].map((number) => ({ face: 'f', name: 'n', number })) },
      },
    },
    good: /"lost":\[\],"next":"the pick/u,
    // two from each maker: more than one judge orders
    say: { 'angles': ['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'frame.items': [] },
  },
  'gigaredesign': {
    args: { target: 'x' },
    cases: {
      'a file its reader passed over': {
        end: /"next":"read the plan.*"unopened":\[[^\]]*"big\.ts"/u,
        say: {
          restructure: ({ prompt }) => /nobody read[^]*^big\.ts$/mu.test(prompt),
          unread: ['big.ts'],
        },
      },
      'a path that is not there': {
        end: /"stopped":"[^"]*no such/u,
        never: 'Design',
        say: { problem: 'no such' },
      },
      'a red gate': { end: /red baseline/u, never: 'Design', say: { green: false } },
      'a repo with no gate': {
        end: /"stopped":"the repo has no gate/u,
        never: 'Design',
        say: { gate: '', green: false },
      },
      'a structure that holds': { end: /gigarefine/u, say: { restructure: false } },
      'the trouble as an option, and a limit in words': {
        args: { goal: 'auth is everywhere' },
        end: /"next":"read the plan/u,
        say: {
          concern: 'the API stays',
          restructure: ({ prompt }) =>
            prompt.includes('concern: auth is everywhere; the API stays.'),
        },
      },
    },
    good: /"next":"read the plan/u,
    say: {},
  },
  'gigarefine': {
    args: { target: 'x' },
    cases: {
      'a fault its maker missed': { end: /undo each of `faults`/u, say: { faults: ['f'] } },
      'a lens no hunter lived to look through': {
        dead: /^hunt:(?!naming)/u,
        end: /"next":"[^"]*then run it again: no hunter lived/u,
      },
      'a name nothing has': {
        end: /"stopped":"no such/u,
        never: 'Hunt',
        say: { problem: 'no such' },
      },
      'checked though a later judge was silent': {
        end: /"stopped":"the judge.*"faults":\["f"\],"next":"mend or undo/u,
        say: {
          faults: ['f'],
          verdicts: ({ call, prompt }) =>
            call > 1
              ? []
              : Array.from(prompt.matchAll(/"id":"(?<id>[^"]+)"/gu), ([, id]) => ({
                  accept: true,
                  id,
                  novel: true,
                  reason: '',
                  revertsEarlier: false,
                })),
        },
      },
      'covered lines taken out': {
        // a lower percentage is told beside the good end, not in its place
        end: /"ended":"converged.*read the diff and land it[^"]*, then check each of `bugs`.*coverage went 2 → 1/u,
        say: { coverage: ({ prompt }) => (prompt.includes('(baseline: ') ? 1 : 2) },
      },
      'files it added, read by the checker': {
        end: /"faults":\[\].*"created":\["new\.ts"\]/u,
        say: {
          created: ['new.ts'],
          faults: ({ prompt }) => (prompt.includes('added whole (new.ts)') ? [] : ['unread']),
        },
      },
      'left red': {
        end: /"stopped":"the applier left/u,
        never: 'Check',
        say: { 'apply:pass1.green': false },
      },
      'nothing to change but the tests it wrote': {
        end: /nothing was changed but for the tests/u,
        never: 'Apply',
        say: { accept: false, wrote: ['t'] },
      },
      'one pass, in words': {
        end: /"ended":"max passes"/u,
        fleet: REFINED,
        say: { novel: true, passes: 1 },
      },
    },
    good: /"ended":"converged.*read the diff and land it \(the files as they were are in `copy`.*"copy":"/u,
    say: {
      faults: [],
      kind: 'rewrite',
      novel: ({ call }) => call === 1,
      revertsEarlier: false,
    },
  },
  'gigaresearch': {
    args: { question: 'x' },
    cases: {
      'a gap left over': {
        // a real run always leaves some: it still hands on, and a rerun is for a gap that matters
        end: /goes to \/gigadecide\. Only if what is in `gaps`/u,
        say: { gaps: [{ modes: ['web'], target: 't', why: 'w' }] },
      },
      'a kind of search whose searchers died': {
        // the critic is not told it was searched, so it can name it
        dead: /^web /u,
        end: /searchers died: [^"]*\[web\].*"gaps":\[\{/u,
        say: {
          gaps: ({ prompt }) =>
            prompt.includes('[web]') ? [] : [{ modes: ['web'], target: 't', why: 'w' }],
        },
      },
      'a known claim on a page more': {
        end: /"checked":1,"fresh":0/u,
        say: {
          'Scope.ledger': () => [
            {
              claim: 'c',
              id: 'C7',
              independent: 1,
              loadBearing: true,
              note: '',
              sources: [],
              status: 'verified',
              sub: '',
            },
          ],
          'merge round 1.claims': [{ claim: '', from: [1], id: 'C7', loadBearing: true, sub: '' }],
        },
      },
      // the ledger tells the next run which queries to pass over: a lost round's are not among them
      'a round whose merger died': {
        dead: /^merge/u,
        end: /"reportPath":"no query kept\.md"/u,
        say: {
          'Scope.ledger': () => [{ claim: 'c', id: 'C7', loadBearing: false, sources: [] }],
          'Scope.queries': [],
          'reportPath': ({ prompt }) =>
            prompt.includes('Queries run: []') ? 'no query kept.md' : 'r.md',
        },
      },
      'a standard run, in words': {
        end: /"depth":"standard"/u,
        say: { depth: 'standard' },
      },
      'a token target nearly spent after one round': {
        end: /"lost":\["the rounds after 1: the token target.*"rounds":\[\{[^{]*\}\]/u,
        say: { depth: 'standard', gaps: [{ modes: ['web'], target: 't', why: 'w' }] },
        spentBy: 'Critique',
      },
      'context that comes to bear the answer, beside a new claim': {
        end: /"claims":\{"context":0,"contradicted":0,"unverified":0,"verified":2\}.*"id":"C8"/u,
        say: {
          'Scope.ledger': () => [
            {
              claim: 'c',
              id: 'C7',
              independent: 0,
              loadBearing: false,
              note: '',
              sources: [],
              status: 'unverified',
              sub: '',
            },
          ],
          'last': 0,
          'merge round 1.claims': [
            { claim: '', from: [1], id: 'C7', loadBearing: true, sub: '' },
            { claim: 'n', from: [2], id: '', loadBearing: true, sub: '' },
          ],
          'reportPath': '',
        },
      },
      'more gaps than one round searches': {
        end: /"depth":"standard"/u,
        fleet: RESEARCHED,
        say: {
          depth: 'standard',
          gaps: Array.from({ length: MANY }, () => ({ modes: ['web'], target: 't', why: 'w' })),
        },
      },
      'more pages than one round checks': {
        end: /"lost":\["the check of C\d+[^"]*past the 40 pages/u,
        say: { 'Scope.ledger': manyClaims },
      },
      'more pages than one round checks, and a round to come': {
        // it checks those left over, and none a page was already read for
        end: /"lost":\[\].*"checked":60.*"checked":20/u,
        say: {
          'Scope.ledger': manyClaims,
          'claims': [],
          'depth': 'standard',
          'gaps': [{ modes: ['web'], target: 't', why: 'w' }],
          'status': 'unverified',
        },
      },
      'more questions than its depth takes': {
        end: /"depth":"quick"/u,
        fleet: ASKED,
        say: {
          subquestions: Array.from({ length: MANY }, () => 'q'),
        },
      },
      'no file written': { end: /"stopped":"the writer wrote no file/u, say: { reportPath: '' } },
      'nothing learned': {
        dead: /^merge/u,
        end: /"stopped":"no claim came back[^"]*","next":"run it again/u,
        never: 'Synthesize',
      },
    },
    good: /"next":"read the report; a choice/u,
    // the script adds to the ledger it is given, so each run gets its own
    say: {
      'Scope.ledger': () => [],
      'gaps': [],
      'id': '',
      'ledgerPath': 'l.md',
      'refused': false,
      'reportPath': 'r.md',
      'status': 'verified',
    },
  },
  'gigareview': {
    args: { target: 'x' },
    cases: {
      'a file its finder passed over': {
        end: /NO-GO.*"unreviewed":\["[^"]*: big\.ts was not read/u,
        say: { unread: ['big.ts'] },
      },
      'a fix that does not hold': { end: /NO-GO.*does not hold/u, say: { holds: false } },
      'a red gate': { end: /NO-GO/u, say: { passed: false } },
      'fix false': { args: { fix: false }, end: /NO-GO/u, never: 'Fix' },
      'no fix wanted, in words': { end: /NO-GO/u, never: 'Fix', say: { mayFix: false } },
      'one defect seen twice': { end: /"also":\[/u, say: { same: ({ place }) => place - 1 } },
      'one defect seen twice among many': metTwice(
        FOUND / 2,
        /"found":7[,}].*"also":\["f:1: c s"\]/u,
      ),
      'too large for two finders': {
        end: /"GO"/u,
        fleet: REVIEWED,
        say: { groups: [], lines: LARGE },
      },
      'what is not there': {
        end: /"stopped":"no such/u,
        never: 'Find',
        say: { problem: 'no such' },
      },
    },
    good: /"verdict":"GO"/u,
    say: { same: 0 },
  },
  'gigaverify': {
    args: { fix: true, target: 'x' },
    cases: {
      'a false claim, not to be fixed': {
        args: { fix: false },
        end: /FALSE CLAIMS/u,
        never: 'Fix',
      },
      'a fix that left it false': { end: /FALSE CLAIMS/u, say: { right: [] } },
      'every checker dead': {
        // one reader a file for the next run, not one a line
        dead: /^check /u,
        end: /PARTIAL.*"target":\["[^"]* 1, 2","[^"]* 1, 2"\]/u,
      },
      'fixed against the repo named, both in words': {
        args: 'x against /r, and fix it',
        end: /"verdict":"TRUE","next":"read the corrections/u,
        say: {
          against: '/r',
          fixed: ({ prompt }) => (prompt.includes('on the check: /r.') ? [1] : []),
          mayFix: true,
        },
      },
      'more than one run takes': {
        args: 'x against /r, and fix it',
        // four readers of sixty claims are enough, and no fifth is paid for; the next run is told what this one was
        end: /PARTIAL.*"rest":\{"against":"\/r","fix":true,"target":\["f 1".*"size":240,.*past what one run takes/u,
        say: {
          against: '/r',
          claims: Array.from({ length: DENSE }, () => ({ claim: 'c', line: 1, source: 's' })),
          mayFix: true,
          ranges: Array.from({ length: MANY }, () => ({ file: 'f', lines: '1' })),
          verdict: 'TRUE',
        },
      },
      'more than one run takes, some of it false': {
        args: { fix: false },
        end: /"FALSE CLAIMS","next":"run it again with `rest`.*then correct/u,
        say: {
          claims: Array.from({ length: DENSE }, () => ({ claim: 'c', line: 1, source: 's' })),
          ranges: Array.from({ length: MANY }, () => ({ file: 'f', lines: '1' })),
        },
      },
      'one of two texts not there': {
        end: /"stopped":"[^"]*no such/u,
        never: 'Check',
        say: { problem: 'no such' },
      },
      'the truth’s place as an option, and a limit in words': {
        args: { against: '/r' },
        end: /"verdict":"TRUE"/u,
        say: {
          against: 'never deploy',
          fixed: ({ prompt }) => (prompt.includes('/r; never deploy.') ? [1] : []),
        },
      },
      'what nothing settles, beside a correction': {
        end: /UNSETTLED","next":"give each[^"]*then read the corrections/u,
        say: { verdict: ({ place }) => (place === 1 ? 'FALSE' : 'UNKNOWN') },
      },
    },
    good: /"verdict":"TRUE","next":"read the corrections/u,
    say: {
      broken: [],
      stands: false,
      verdict: ({ place }) => (place === 1 ? 'FALSE' : 'TRUE'),
    },
  },
  'gigawalk': {
    args: { target: 'x' },
    cases: {
      'a folder nothing checks': {
        end: /"stopped":"nothing checks/u,
        never: 'Map',
        say: { checks: [] },
      },
      'a folder too large for one walk': {
        end: /"stopped":"25 files/u,
        never: 'Map',
        say: { files: Array.from({ length: MANY }, () => 'd/a') },
      },
      'a folder with nothing in it': {
        end: /"stopped":"no tracked/u,
        never: 'Map',
        say: { files: [] },
      },
      'a token target nearly spent after one round': {
        end: /"stopped":"the token target[^"]*","next":"read the patch[^"]*then run it again/u,
        spentBy: 'Attack',
      },
      'an edit reaches the lander letter for letter': {
        end: /"ended":"2 rounds"/u,
        say: {
          'edits': [{ new: '""', old: '  x\n' }],
          'land what won.green': ({ prompt }) =>
            prompt.includes(JSON.stringify([{ new: '""', old: '  x\n' }])),
        },
      },
      'every attacker dead': {
        dead: /^(?:part|file|folder) /u,
        end: /"stopped":"every attacker.*run it again/u,
        never: 'Hand back',
      },
      'every defender dead': {
        dead: /^defend /u,
        end: /"next":"run it again: nothing was changed, but/u,
        never: 'Hand back',
        say: { 'folder d.proposals': [] },
      },
      'every defender dead in one round, and back in the last': {
        args: { rounds: ROUNDS },
        dead: /^defend /u,
        // it is asked again within a round
        deaths: 2,
        end: /"next":"check each of `faults`.*"unruled":\[\]/u,
        never: 'Hand back',
        say: { 'folder d.proposals': [], 'ruling': 'hold' },
      },
      'every file’s attacker dead': {
        dead: /^file /u,
        end: /"next":"run it again: nothing was changed, but/u,
        never: 'Hand back',
        say: { proposals: [] },
      },
      'left red by the lander': {
        end: /"stopped":"the lander left.*half made/u,
        say: { 'land what won.green': false },
      },
      'one file’s attacker dead, and the other changed': {
        dead: /^file d\/b/u,
        end: /"next":"read the patch[^"]*then run it again: what stands/u,
      },
      'one part’s attacker dead once, and a look of it still owed': {
        args: { rounds: 1 },
        dead: /^part /u,
        deaths: 1,
        end: /^(?!.*run it again).*"next":"read the patch/u,
      },
      'one part’s second look lost, and another changed': {
        dead: /^part d\/b/u,
        end: /"next":"read the patch[^"]*then run it again: what stands.*"d\/b#p: its last look was lost/u,
        lived: 1,
      },
      'one round, in words': { end: /"ended":"1 rounds"/u, say: { rounds: 1 } },
    },
    good: /"ended":"2 rounds","next":"read the patch[^"]*then check each of `faults`.*"d: folder d\./u,
    say: {
      changed: [],
      files: ['d/a', 'd/b'],
      folder: 'd/',
      gone: [],
      // both files are small, so one mapper cuts them
      parts: ({ prompt }) =>
        ['d/a', 'd/b']
          .filter((file) => prompt.includes(file))
          .map((file) => ({ id: `${file}#p`, need: 'n', usedBy: [], uses: [] })),
      ruling: ({ place }) => (place === 1 ? 'land' : 'pass up'),
      small: ['d/a', 'd/b'],
      unit,
    },
  },
};

// what stands in no way unless a flow says otherwise
const CLEAR: Say = {
  // an empty answer as real agents have given it, now and then: a line break, or two quotes
  against: '""',
  built: false,
  concern: '\n',
  created: [],
  dependsOn: [],
  fails: '\n',
  focus: [],
  limit: '\n',
  passes: 0,
  problem: '""\n',
  rounds: 0,
  unfinished: '\n',
  unread: [],
};
const nameOf = ({ label, phase }: Options): string => label ?? phase;

/**
an agent that answers from its schema: one for each id or number it was given to rule on, else two; what `say` holds goes first
*/
const healthy = (say: Say): Agent => {
  const calls = new Map<string, number>();
  return (prompt, options) => {
    const name = nameOf(options);
    const call = (calls.get(name) ?? 0) + 1;
    calls.set(name, call);
    const ids = Array.from(prompt.matchAll(/"id":"(?<id>[^"]+)"/gu), ([, id = '']) => id);
    const numbered = prompt.match(/^\d+\. /gmu)?.length ?? 2;
    const answer = (schema: Schema, path: string, place: number): unknown => {
      const key = path.split('.').at(-1) ?? '';
      const said = say[`${name}.${key}`] ?? say[key] ?? CLEAR[key];
      if (said !== undefined) {
        return typeof said === 'function' ? said({ call, place, prompt }) : said;
      }
      const { enum: words, items, properties, type } = schema;
      if (properties) {
        return Object.fromEntries(
          Object.entries(properties).map(([each, its]) => [
            each,
            answer(its, `${path}.${each}`, place),
          ]),
        );
      }
      if (items) {
        const length = items.properties?.['id'] && ids.length > 0 ? ids.length : numbered;
        return Array.from({ length }, (_item, at) => answer(items, `${path}${at + 1}`, at + 1));
      }
      if (words) {
        return words[0];
      }
      if (type === 'string') {
        return key === 'id' ? (ids[place - 1] ?? path) : path;
      }
      return type === 'boolean' || place;
    };
    return answer(options.schema, name, 1);
  };
};

// the harness's own two: a thunk or a stage that throws gives nothing
const safely = async (work: Thunk): Promise<unknown> => {
  try {
    return await work();
  } catch {
    return undefined;
  }
};
const parallel = async (thunks: Thunk[]): Promise<unknown[]> =>
  Promise.all(thunks.map(async (thunk) => safely(thunk)));
const pipeline = async (items: unknown[], ...stages: Stage[]): Promise<unknown[]> =>
  Promise.all(
    items.map(async (item, index) => {
      // each stage takes what the one before it gave
      const from = async (value: unknown, at: number): Promise<unknown> => {
        const stage = stages[at];
        return stage ? from(await stage(value, item, index), at + 1) : value;
      };
      return safely(async () => from(item, 0));
    }),
  );

const quiet = (): void => undefined;
type Loaded = { meta: { phases: { title: string }[] }; run: (...globals: unknown[]) => Run };
const loaded = scalar(
  'flow',
  (value: unknown): value is Loaded => typeof value === 'object' && 'run' in (value ?? {}),
);
const load = async (name: string, budget = {}): Promise<{ phases: string[]; run: Run }> => {
  const source = await Bun.file(`workflows/${name}.js`).text();
  const [meta = '', ...body] = source.split('\n};\n');
  const code = `${meta}\n};\nexport const run = (parallel, pipeline, log, phase, budget) => async (args, agent) => {${body.join('\n};\n')}\n}`;
  const module: unknown = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  const { meta: about, run } = parse(module, loaded);
  const start = run(parallel, pipeline, quiet, quiet, budget);
  return {
    phases: about.phases.map(({ title }) => title),
    run: async (input, agent) =>
      start(input, async (prompt, options) => {
        await Promise.resolve();
        return agent(prompt, options);
      }),
  };
};

test('every workflow is walked here', () => {
  const glob = new Bun.Glob('*.js');
  const files = [...glob.scanSync('workflows')];
  expect(new Set(Object.keys(FLOWS).map((name) => `${name}.js`))).toEqual(new Set(files));
});

describe.each(Object.entries(FLOWS))('%s', (name, { args, cases, good, harmless, say }) => {
  test('an argument it does not know is refused, never dropped', async () => {
    const { run } = await load(name);
    await expect(run({ ...args, unheard: 'of' }, healthy(say))).rejects.toThrow('unheard');
  });

  test('with every agent dead, whichever way, it stops and says so', async () => {
    const { run } = await load(name);
    const silent = await run(args, quiet);
    expect(silent['stopped']).toBeString();
    const thrown = await run(args, () => {
      throw new Error('dead');
    });
    expect(thrown).toEqual(silent);
  });

  test('healthy, it walks every phase to its good end and hands on; any one agent dead, it says so', async () => {
    const { phases, run } = await load(name);
    const agents = new Map<string, string>();
    const agent = healthy(say);
    const whole = await run(args, (prompt, options) => {
      agents.set(nameOf(options), options.phase);
      return agent(prompt, options);
    });
    expect(JSON.stringify(whole)).toMatch(good);
    expect(JSON.stringify(whole)).not.toContain('died');
    // what `mise run runs` weighs one version against another by
    const scale = Object.entries(whole['scale'] ?? {}).map(([key, value]) => [key, typeof value]);
    expect(Object.fromEntries(scale)).toEqual({ found: 'number', size: 'number', unit: 'string' });
    expect(new Set(agents.values())).toEqual(new Set(phases));
    const handsTo = flows['map']?.edges?.filter(([from]) => from === name) ?? [];
    expect(handsTo.filter(([, to]) => !String(whole['next']).includes(`/${to}`))).toEqual([]);
    const unsaid = await Promise.all(
      Array.from(agents.keys(), async (dead) => {
        const others = healthy(say);
        const short = await run(args, (prompt, options) =>
          nameOf(options) === dead ? undefined : others(prompt, options),
        );
        return JSON.stringify(short).includes('died') || harmless?.test(dead) === true
          ? []
          : [dead];
      }),
    );
    expect(unsaid.flat()).toEqual([]);
  });

  test.each(Object.entries(cases))('%s', async (_what, each) => {
    const phases: string[] = [];
    // a target is nearly spent from the phase named on
    const isSpent = (): boolean => each.spentBy !== undefined && phases.includes(each.spentBy);
    const { run } = await load(name, {
      remaining: () => (isSpent() ? 0 : Infinity),
      total: 1,
    });
    const agent = healthy({ ...say, ...each.say });
    const calls = new Map<string, number>();
    const input = typeof each.args === 'string' ? each.args : { ...args, ...each.args };
    const result = await run(input, (prompt, options) => {
      const called = nameOf(options);
      const before = calls.get(called) ?? 0;
      const isTime = before >= (each.lived ?? 0) && before < (each.deaths ?? Infinity);
      const willDie = isTime && each.dead?.test(called) === true;
      phases.push(options.phase);
      calls.set(called, before + 1);
      return willDie ? undefined : agent(prompt, options);
    });
    expect(JSON.stringify(result)).toMatch(each.end);
    expect(phases).not.toContain(each.never);
    expect(phases).toHaveLength(each.fleet ?? phases.length);
  });
});
