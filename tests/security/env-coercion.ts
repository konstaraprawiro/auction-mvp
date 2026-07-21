import { booleanEnvFlag } from '@/lib/env-coercion';

function assertInvariant(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function main() {
  console.log('Security unit: env boolean coercion');

  const falsySamples = ['false', 'FALSE', '0', 'no', 'off'];
  const truthySamples = ['true', 'TRUE', '1', 'yes', 'on'];

  for (const sample of falsySamples) {
    assertInvariant(booleanEnvFlag.parse(sample) === false, `Expected ${sample} to parse as false`);
  }

  for (const sample of truthySamples) {
    assertInvariant(booleanEnvFlag.parse(sample) === true, `Expected ${sample} to parse as true`);
  }

  assertInvariant(booleanEnvFlag.optional().parse(undefined) === undefined, 'Undefined values should stay undefined before defaults apply');

  console.log(
    JSON.stringify(
      {
        falseString: booleanEnvFlag.parse('false'),
        zeroString: booleanEnvFlag.parse('0'),
        trueString: booleanEnvFlag.parse('true'),
        oneString: booleanEnvFlag.parse('1'),
      },
      null,
      2,
    ),
  );
}

main();
