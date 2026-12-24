// The small driver's units, as due.ts asks any driver for them: each tracked file of its scopes, by its content's hash.
type Asked = { repository: string; scopes: readonly string[] };
type Unit = { digest: string; unit: string };

const hashOf = (text: string): string => Bun.hash(text).toString();
const unitsOf = async ({ repository, scopes }: Asked): Promise<{ units: Unit[] }> => {
  const listed = Bun.spawnSync(['git', '-C', repository, 'ls-files', ...scopes]);
  const files = listed.stdout.toString().trim().split('\n');
  const units = await Promise.all(
    files.map(async (unit) => {
      const text = await Bun.file(`${repository}/${unit}`).text();
      return { digest: hashOf(text), unit };
    }),
  );
  return { units };
};

export { type Unit, hashOf, unitsOf };
