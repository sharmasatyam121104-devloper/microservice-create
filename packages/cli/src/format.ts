export function formatTable(rows: readonly (readonly string[])[]): string[] {
  if (rows.length === 0) {
    return [];
  }

  const columnCount = Math.max(...rows.map((row) => row.length));
  const widths = new Array<number>(columnCount).fill(0);

  for (const row of rows) {
    row.forEach((cell, columnIndex) => {
      widths[columnIndex] = Math.max(widths[columnIndex], cell.length);
    });
  }

  return rows.map((row) =>
    row
      .map((cell, columnIndex) => cell.padEnd(widths[columnIndex] ?? cell.length))
      .join("  ")
      .trimEnd(),
  );
}
