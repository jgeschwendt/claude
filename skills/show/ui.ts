// The component catalog, as a plan the page already knows how to draw: every part of example.json in the overview,
// kind by kind, each beside its JSON source (a `code` part, so it is highlighted as any other), then the states a
// question passes through, each a question of example.json's with the state fed to it. Nothing is written by hand
// but the labels, so a kind example.json lacks is a kind the catalog lacks, and the tests say so.
import { parse } from 'verax';
import {
  type Asked,
  type Item,
  type Plan,
  asking,
  choicesOf,
  leans,
  planShape,
  spoken,
} from './catalog.tsx';
import { type Entry, type Preset, type Status, type Thread, selectorOf } from './page.tsx';

/**
the catalog's place, which no plan's slug may take
*/
const UI = 'ui';
/**
what a plan's state holds besides its slug and the daemon's version
*/
type Catalog = {
  events: Entry[];
  plan: Plan;
  preset: Record<string, Preset>;
  status: Status;
};

/**
the catalog drawn from `example`, every time in it `at`
*/
const catalogOf = (example: Plan, at: string): Catalog => {
  /**
  a state of a question: the question it borrows, what it starts with, and who has spoken on its thread
  */
  type Stage = {
    from: Asked | undefined;
    id: string;
    preset?: Preset;
    spoke?: Thread['messages'][number]['author'][];
    title: string;
  };
  const asked = asking(example);
  /**
  the shortest question whose first choice picks one, or many
  */
  const shortest = (pick: 'many' | 'one'): Asked | undefined =>
    asked
      .filter((question) =>
        choicesOf(question)
          .slice(0, 1)
          .some((choice) => (choice.pick ?? 'one') === pick),
      )
      .toSorted((short, long) => short.body.length - long.body.length)[0];
  const [one, many] = [shortest('one'), shortest('many')];
  const chosen = one && leans(one);
  // the pick-one question with no ★, so it starts with nothing picked
  const plain = one && {
    ...one,
    body: one.body.map((part): Item =>
      part[0] === 'choice'
        ? [
            'choice',
            {
              ...part[1],
              options: Object.fromEntries(
                Object.entries(part[1].options).map(([value, { hint, label }]) => [
                  value,
                  { hint, label },
                ]),
              ),
            },
          ]
        : part,
    ),
  };
  const all: Stage[] = [
    { from: plain, id: 'untouched', title: 'Untouched · no ★' },
    { from: many, id: 'picked-many', title: 'Fresh · pick many, ★ picked' },
    {
      from: one,
      id: 'picked-commented',
      preset: {
        chosen,
        notes: Object.fromEntries(
          Object.entries(chosen ?? {}).map(([id, [value]]) => [`${id}:${value}`, 'after the tag']),
        ),
      },
      title: 'Picked · comment typed',
    },
    { from: one, id: 'waiting', spoke: ['user'], title: 'Waiting on the agent' },
    { from: one, id: 'working', spoke: ['user', 'agent'], title: 'Agent working' },
    { from: one, id: 'resolved', spoke: ['user', 'agent'], title: 'Resolved' },
  ];
  const stages = all.filter((stage): stage is Stage & { from: Asked } => stage.from !== undefined);
  const talked = stages.flatMap(({ from, id, spoke }) =>
    spoke ? { id, picks: leans(from), question: { ...from, id }, spoke } : [],
  );
  const parts = [...example[1], ...asked.flatMap(({ body }) => body)]
    .filter(([kind]) => kind !== 'choice')
    .toSorted(([kind], [other]) => kind.localeCompare(other));
  /**
  each talked stage's thread, a preset of its question: hud's own threads on the page are his comments
  */
  const threads = new Map<string, Thread>(
    talked.map(({ id, picks, question, spoke }) => [
      id,
      {
        context: { label: question.title, selector: selectorOf(question), tag: 'article' },
        id,
        messages: spoke.map((author, index) => ({
          at,
          author,
          id: `${id}-${index}`,
          text: author === 'user' ? spoken(question, { message: '', notes: {}, picks }) : 'On it.',
        })),
        page: `/${UI}`,
        read: false,
        status: id === 'resolved' ? 'resolved' : 'open',
        // whoever did not speak last
        turn: spoke.at(-1) === 'user' ? 'agent' : 'user',
      },
    ]),
  );
  return {
    events: talked.map(({ id, picks }) => ['answer', { at, picks, question: id }]),
    plan: parse(
      [
        'show · components',
        parts.flatMap((part) => {
          const [kind, own] = part;
          const title = [kind, own.title].filter(Boolean).join(' · ');
          return [
            [kind, { ...own, title }],
            ['code', { code: JSON.stringify(part, undefined, 2), lang: 'json', title: 'source' }],
          ];
        }),
        Object.fromEntries(stages.map(({ from, id, title }) => [id, [title, from.body]])),
      ],
      planShape,
    ),
    preset: Object.fromEntries(
      stages.map(({ id, preset }) => [id, { ...preset, thread: threads.get(id) }]),
    ),
    status: {
      at,
      lines: [
        'Every part of example.json beside its source, then the states a question passes through.',
        'The cards record nothing; a hud comment reaches the agent.',
      ],
      opened: at,
      resolved: ['resolved'],
      session: '',
      working: ['working'],
    },
  };
};

export { type Catalog, UI, catalogOf };
