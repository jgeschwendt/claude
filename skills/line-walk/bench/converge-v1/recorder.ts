// recorded: where `claude` is for the calls of a run named `name`, first on their PATH: the real one, held to a limit of its own, its envelope kept with its cost, refused once the run's caps have no room for it. Each call counts itself before it looks, and one with no envelope, in flight or killed, counts as its whole limit: at once or one by one, no walk starts past the cap, and the dollars pass theirs by no more than the turn a call was in when it met its limit.
import { wordOf } from '#shown';
import { CAPPED, type Caps, type Spent, limitOf } from './report';

const EXECUTABLE = 0o755;

type Run = {
  caps: Caps;
  directory: string;
  // the caller's PATH
  searched: string;
  spentOf: (prefix: string) => Promise<Spent>;
};

const recorded = async (name: string, run: Run): Promise<string> => {
  const { caps, directory, searched, spentOf } = run;
  const fs = process.getBuiltinModule('node:fs/promises');
  const isWalk = name.endsWith('-walk');
  const limit = limitOf(`${name}-`);
  // there once a walker was refused at these caps: several at once refuse each other just short of a cap, and what is left is then too little to go on with
  const refused = `${directory}/refused-${caps.walks}-${caps.dollars}`;
  const [{ dollars }, { calls }] = [await spentOf(''), await spentOf('*-walk-')];
  const isOut = isWalk && (calls >= caps.walks || (await fs.exists(refused)));
  if (isOut || dollars + limit > caps.dollars) {
    const spent = `${calls} of ${caps.walks} walks, $${dollars.toFixed(2)} of $${caps.dollars}`;
    throw new Error(`${spent}, and ${name} may take $${limit}`, { cause: CAPPED });
  }
  const claude = Bun.which('claude', { PATH: searched });
  if (claude === null) {
    throw new Error('no claude on PATH');
  }
  const kept = wordOf(`${directory}/calls`);
  // each call's file is read once: in flight or answered, it is counted
  const stub = `#!/bin/sh
out=$(mktemp ${kept}/${name}-XXXXXX) || exit 1
(cd ${kept} && LC_ALL=C exec awk 'BEGIN {
  for (at = 1; at < ARGC; at++) {
    walk = ARGV[at] ~ /-walk-/
    cost = walk ? ${limitOf('-walk-')} : ${limitOf('')}
    while ((getline line < ARGV[at]) > 0)
      if (match(line, /"total_cost_usd": *[0-9.eE+-]+/)) {
        cost = substr(line, RSTART, RLENGTH)
        sub(/.*:/, "", cost)
      }
    close(ARGV[at])
    walks += walk
    spent += cost
  }
  exit walks > ${caps.walks} || spent > ${caps.dollars}
}' *) || {
  rm "$out"
  ${isWalk ? `: >${wordOf(refused)}` : ':'}
  echo "the run's caps have no room for this call" >&2
  exit 75
}
${wordOf(claude)} --max-budget-usd ${limit} "$@" >"$out"
code=$?
cat "$out"
exit $code
`;
  const bin = `${directory}/bin/${name}`;
  await Bun.write(`${bin}/claude`, stub);
  await fs.chmod(`${bin}/claude`, EXECUTABLE);
  return `${bin}:`;
};

export { recorded };
