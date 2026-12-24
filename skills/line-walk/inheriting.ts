// inheriting: Bun's own spawns as the tests' process (scratch.ts) has them, each child given the environment it holds now.

/**
a child given no environment inherits the one bun was started with, whatever process.env holds since ⁅verified 2026-12-24 · Bun 1.5.0⁆, so each is given this one
*/
const inheriting = <T extends (...given: never[]) => unknown>(spawn: T): T =>
  new Proxy(spawn, {
    apply: (target, self, [command, options]: [unknown, object?]): unknown => {
      const child: unknown = Reflect.apply(target, self, [
        command,
        { env: process.env, ...options },
      ]);
      return child;
    },
  });

export { inheriting };
