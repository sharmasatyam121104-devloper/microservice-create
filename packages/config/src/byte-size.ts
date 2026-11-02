const BYTES_PER_UNIT = {
  b: 1,
  kb: 1024,
  mb: 1024 * 1024,
  gb: 1024 * 1024 * 1024,
};

type ByteUnit = keyof typeof BYTES_PER_UNIT;

export function parseByteSize(value: string): number {
  const match = /^(\d+)\s*(b|kb|mb|gb)?$/i.exec(value.trim());

  if (!match) {
    throw new Error(`Invalid byte size "${value}". Try a value such as 1mb or 512kb.`);
  }

  const amountText = match[1] ?? "0";
  const unitText = (match[2] ?? "b").toLowerCase() as ByteUnit;
  const amount = Number(amountText);

  return amount * BYTES_PER_UNIT[unitText];
}
