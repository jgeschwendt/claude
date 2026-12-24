// streamsOf: an entry's two streams as its io takes them, stderr's every message one `<name>: ` line, and what the end of either means: the run in flight stops (`onGone`), its processes with it, since nobody would hear the rest. A reader gone (`| head`, a terminal closed) has read enough, so nothing is said; any other failed write is told on stderr, if it is not stderr's own, and is exit 1.
import type { Io } from './context';
import { bannerOf, thrownOf } from './shown';

/**
whether `error`, of a write to a stream that is a terminal or not, says its reader is gone: a pipe's, or a closed terminal's, which macOS tells as EIO
*/
const isReaderGone = (error: Error, isTerminal: boolean): boolean =>
  'code' in error && (error.code === 'EPIPE' || (isTerminal && error.code === 'EIO'));

const streamsOf = (
  name: string,
  onGone: () => void = (): void => undefined,
): Pick<Io, 'stderr' | 'stdout'> => {
  const { stderr, stdout } = process;
  const banner = bannerOf(name, (line) => stderr.write(line));
  const isFailure = (error: Error, isTerminal: boolean): boolean => {
    onGone();
    if (isReaderGone(error, isTerminal)) {
      return false;
    }
    // over the code the run ends with
    process.once('exit', () => {
      process.exitCode = 1;
    });
    return true;
  };
  // Bun emits a failed write's error on the stream, and ends the process with a raw stack when nobody listens ⁅verified 2026-12-24 · Bun 1.5.0⁆
  stderr.on('error', (error) => {
    isFailure(error, stderr.isTTY);
  });
  stdout.on('error', (error) => {
    if (isFailure(error, stdout.isTTY)) {
      banner(thrownOf(error));
    }
  });
  return {
    stderr: banner,
    stdout: (text): void => {
      stdout.write(text);
    },
  };
};

export { streamsOf };
