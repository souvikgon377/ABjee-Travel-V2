export async function readXlsxRows(buffer: ArrayBuffer): Promise<string[][]> {
  const { readSheet } = await import('read-excel-file/browser');
  const rawRows = await readSheet(buffer, 1);

  return rawRows
    .map((row) =>
      row.map((cell) => {
        if (cell === null || cell === undefined) return '';
        if (cell instanceof Date) {
          return Number.isNaN(cell.getTime()) ? '' : cell.toISOString();
        }
        return String(cell).trim();
      }),
    )
    .filter((row) => row.some((cell) => cell.length > 0));
}
