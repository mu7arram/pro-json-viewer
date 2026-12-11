import { describe, it, expect, vi, afterEach } from 'vitest';
import { escapeCsvCell, jsonToCsv, jsonToYaml } from '../src/engine/export-engine';
import { TableView } from '../src/ui/table-view';

describe('ExportEngine', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('converts array to RFC 4180 compliant CSV', () => {
    const data = [
      { id: 1, name: 'Alice, Jr.', quote: 'He said "Hello"' },
      { id: 2, name: 'Bob', quote: 'Simple text' }
    ];

    const csv = jsonToCsv(data);
    expect(csv).toContain('"Alice, Jr."');
    expect(csv).toContain('"He said ""Hello"""');
  });

  it('neutralises spreadsheet formula injection prefixes in CSV cells and headers', () => {
    const data = [
      {
        eq: '=1+1',
        plus: '+cmd|"/C calc"!A0',
        minus: '-1+1',
        at: '@SUM(1,1)',
        tab: '\t=1+1',
        cr: '\r=1+1',
        lf: '\n=1+1',
        hyperlink: '=HYPERLINK("https://evil.example","click")',
        safeEmail: 'a@example.com',
        negativeNum: -42
      }
    ];

    const csv = jsonToCsv(data);
    const expectedHeader = [
      '"eq"',
      '"plus"',
      '"minus"',
      '"at"',
      '"tab"',
      '"cr"',
      '"lf"',
      '"hyperlink"',
      '"safeEmail"',
      '"negativeNum"'
    ].join(',');
    const expectedRow = [
      '"\'=1+1"',
      '"\'+cmd|""/C calc""!A0"',
      '"\'-1+1"',
      '"\'@SUM(1,1)"',
      '"\'\t=1+1"',
      '"\'\r=1+1"',
      '"\'\n=1+1"',
      '"\'=HYPERLINK(""https://evil.example"",""click"")"',
      '"a@example.com"',
      '"-42"'
    ].join(',');
    expect(csv).toBe(`${expectedHeader}\n${expectedRow}`);

    expect(escapeCsvCell('=1+1')).toBe('"\'=1+1"');
    expect(escapeCsvCell('\n=1+1')).toBe('"\'\n=1+1"');
    expect(escapeCsvCell(null)).toBe('""');
    expect(escapeCsvCell(undefined)).toBe('""');
    expect(escapeCsvCell(-3.14)).toBe('"-3.14"');

    const formulaHeaderCsv = jsonToCsv([{ '=1+1': 'ok' }]);
    expect(formulaHeaderCsv).toBe('"\'=1+1"\n"ok"');

    const objectCsv = jsonToCsv({ '=key': '+val' });
    expect(objectCsv).toBe('"Key","Value"\n"\'=key","\'+val"');
  });

  it('neutralises spreadsheet formulas when exporting CSV from TableView', async () => {
    const container = document.createElement('div');
    new TableView({
      container,
      data: [{ name: '=1+1', cmd: '+2+2', negStr: '-1+1', lf: '\n=1+1', email: 'a@example.com', num: -7 }]
    });

    let capturedBlob: Blob | null = null;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob: Blob | MediaSource) => {
      capturedBlob = blob as Blob;
      return 'blob:mock-url';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const exportBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Export CSV')
    );
    expect(exportBtn).toBeTruthy();
    exportBtn!.click();

    expect(capturedBlob).not.toBeNull();
    const csvText = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(capturedBlob!);
    });
    expect(csvText).toBe(
      '"name","cmd","negStr","lf","email","num"\n"\'=1+1","\'+2+2","\'-1+1","\'\n=1+1","a@example.com","-7"'
    );
  });

  it('converts JSON to clean YAML format', () => {
    const data = { server: { port: 8080, enabled: true, tags: ['web', 'api'] } };
    const yaml = jsonToYaml(data);
    expect(yaml).toContain('server:');
    expect(yaml).toContain('  port: 8080');
    expect(yaml).toContain('  - web');
  });

  it('quotes YAML 1.1 boolean literals, empty strings, and numeric strings safely', () => {
    const data = { empty: '', flag: 'yes', mode: 'off', code: '0123' };
    const yaml = jsonToYaml(data);
    expect(yaml).toContain('empty: ""');
    expect(yaml).toContain('flag: "yes"');
    expect(yaml).toContain('mode: "off"');
    expect(yaml).toContain('code: "0123"');
  });
});