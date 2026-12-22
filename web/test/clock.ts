// The hive takes no date after December 22, 2026, so a test that asks the
// real clock which hives are open would have none from then on. Imported
// first, this starts the clock on the last full day and lets it run.
const Real = Date;
const shift = Real.parse("2026-12-21T20:00:00Z") - Real.now();
globalThis.Date = class extends Real {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(Real.now() + shift);
    else super(...(args as [number]));
  }
  static override now(): number { return Real.now() + shift; }
} as DateConstructor;
