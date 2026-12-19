// verdict: one finding judged, accept or reject with its reason, its (unit, focus) record rewritten whole under the
// unit's claim. The finding is numbered as --report numbers it across the unit's records. An unknown unit or index is
// refused, as is a unit a walker holds.
import type { Io } from './context';
import { type VerdictWord, all, claimed, save } from './ledger';
import { numbered } from './report';

type Judged = { index: number; reason: string; unit: string; verdict: VerdictWord };

/**
the verdict written, the claim held
*/
const judge = async (state: string, judged: Judged, io: Io): Promise<number> => {
  const { index, reason, unit, verdict: word } = judged;
  const records = await all(state);
  const findings = numbered(records.filter((record) => record.unit === unit));
  const found = findings[index - 1];
  if (found === undefined) {
    io.stderr(`${unit} has no finding #${index} (${findings.length} findings): see --report`);
    return 1;
  }
  const { at, finding, record } = found;
  const judgedFinding = { ...finding, reason, verdict: word };
  await save(state, { ...record, findings: record.findings.with(at, judgedFinding) });
  io.stdout(`${unit} #${index} ${word}\n`);
  return 0;
};

const verdict = async (state: string, judged: Judged, io: Io): Promise<number> => {
  const code = await claimed(state, judged.unit, async () => judge(state, judged, io));
  if (code === undefined) {
    io.stderr(`${judged.unit} is being walked; judge it after`);
    return 1;
  }
  return code;
};

export { verdict };
