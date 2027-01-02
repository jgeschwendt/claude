// What the agents of one workflow run cost in dollars, from the usage of every request in their transcripts, which leave out what a web search or fetch costs on top: the run's own file has only how large each agent's context was at its end.
import { float, is, literal, parse, record, string, unknown } from 'verax';
import { loose } from '#loose';
import prices from './prices.json' with { type: 'json' };

const fs = process.getBuiltinModule('node:fs');
const MILLION = 1e6;
// dollars for a million tokens by the usage field that counts them, a cache write at its five-minute price, which is what an agent's are; every version of a tier at one price, so that two runs differ by what they used ⁅measured 2027-01-01 · the newest of each tier on platform.claude.com/docs/en/about-claude/pricing⁆
const PRICES = new Map<string, Record<string, number>>(Object.entries(prices));

const answered = loose('answered', { type: literal('assistant') });
const counts = record(unknown());
const message = loose('message', { id: string(), model: string(), usage: counts });
const line = loose('line', { message });

const priceOf = (model: string): Record<string, number> => {
  const tier = /^claude-(?<tier>[a-z]+)/u.exec(model)?.groups?.['tier'];
  // `<synthetic>` is Claude Code's own line, for which nothing was asked
  const price = tier === undefined ? {} : PRICES.get(tier);
  if (!price) {
    throw new Error(`no price for ${model}: add its tier to scripts/prices.json`);
  }
  return price;
};

const costOf = (text: string): number => {
  // a request stands on a line for each part of its answer, the last with all it used
  const requests = new Map<string, number>();
  for (const each of text.split('\n')) {
    const value: unknown = each.includes('"usage"') ? JSON.parse(each) : undefined;
    if (!is(value, answered)) {
      continue;
    }
    const { id, model, usage } = parse(value, line).message;
    const costs = Object.entries(priceOf(model)).map(
      ([field, price]) => parse(usage[field], float()) * price,
    );
    requests.set(
      id,
      costs.reduce((sum, cost) => sum + cost, 0),
    );
  }
  return requests.values().reduce((sum, cost) => sum + cost, 0) / MILLION;
};

/**
dollars by agent id, for each transcript in `folder`; none where it is gone
*/
const spentIn = async (folder: string): Promise<Map<string, number>> => {
  const names = fs.existsSync(folder) ? fs.readdirSync(folder) : [];
  const ids = names
    .map((name) => /^agent-(?<id>.+)\.jsonl$/u.exec(name)?.groups?.['id'] ?? '')
    .filter(Boolean);
  const costs = await Array.fromAsync(ids, async (id): Promise<[string, number]> => {
    const text = await Bun.file(`${folder}/agent-${id}.jsonl`).text();
    return [id, costOf(text)];
  });
  return new Map(costs);
};

export { spentIn };
