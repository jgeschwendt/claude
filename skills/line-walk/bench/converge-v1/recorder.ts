// recorded: where `claude` is for the calls of a run named `name`, first on their PATH: the real one, held to a limit of its own, its envelope kept with its cost, refused once the run's caps have no room for it. Each call counts itself before it looks, and one with no envelope, in flight or killed, counts as its whole limit: at once or one by one, no walk starts past the cap, and the dollars pass theirs by no more than the turn a call was in when it met its limit.
import { wordOf } from '#shown';
import { CAPPED, type Caps, type Spent, limitOf } from './report';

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
  const terms = {
    askLimit: limitOf(''),
    calls: `${directory}/calls`,
    claude,
    dollars: caps.dollars,
    limit,
    name,
    refused: isWalk ? refused : '',
    walkLimit: limitOf('-walk-'),
    walks: caps.walks,
  };
  const bin = `${directory}/bin/${name}`;
  const words = Object.entries(terms).map(([key, value]) => `${key}=${wordOf(String(value))}\n`);
  await Bun.write(`${bin}/terms`, words.join(''));
  await fs.rm(`${bin}/claude`, { force: true });
  await fs.symlink(`${import.meta.dir}/recorder.sh`, `${bin}/claude`);
  return `${bin}:`;
};

export { recorded };
