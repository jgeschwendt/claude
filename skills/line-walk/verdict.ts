// verdict: one finding judged, accept or reject with its reason, rewritten whole under the unit's claim. An unknown
// unit or index is refused, as is a unit a walker holds.
import type { Io } from './context';
import { type VerdictWord, claimed, load, save } from './ledger';

type Judged = { index: number; reason: string; unit: string; verdict: VerdictWord };

/**
the verdict written, the claim held
*/
const judge = async (state: string, judged: Judged, io: Io): Promise<number> => {
  const { index, reason, unit, verdict: word } = judged;
  const stored = await load(state, unit);
  const finding = stored?.findings[index - 1];
  if (stored === undefined || finding === undefined) {
    const count = stored?.findings.length ?? 0;
    io.stderr(`${unit} has no finding #${index} (${count} findings): see --report`);
    return 1;
  }
  const findings = stored.findings.with(index - 1, { ...finding, reason, verdict: word });
  await save(state, { ...stored, findings });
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
