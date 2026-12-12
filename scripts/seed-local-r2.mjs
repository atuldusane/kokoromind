/**
 * Seeds sample printable PDF files into Wrangler's local R2 bucket (`kokoromind-materials`)
 * so attachment downloads can be tested end-to-end on http://localhost:8787.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function makeSimplePdf(title, lines) {
  const escPdf = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const textCommands = [
    'BT',
    '/F1 18 Tf',
    '50 750 Td',
    `(${escPdf(title)}) Tj`,
    '/F1 12 Tf',
    '0 -28 Td',
    ...lines.flatMap((line) => [`(${escPdf(line)}) Tj`, '0 -18 Td']),
    'ET',
  ].join('\n');

  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(textCommands, 'utf8')} >> stream\n${textCommands}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${obj}\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

const sessions = ['intro', 'w01', 'w02', 'w03', 'w04', 'w05', 'w06', 'w07', 'w08', 'w09', 'w10', 'w11', 'w12'];
const types = [
  { slug: 'worksheet', label: 'Printable Activity Worksheet' },
  { slug: 'takeaway', label: "Parent's Takeaway Guide" },
  { slug: 'materials', label: 'Recommended Materials List' },
];

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kokoro-r2-'));
try {
  for (const s of sessions) {
    for (const t of types) {
      const key = `level1/${s}-${t.slug}.pdf`;
      const tmpFile = path.join(tmpDir, `${s}-${t.slug}.pdf`);
      const pdfBytes = makeSimplePdf(`Kokoromind Level 1 - ${s.toUpperCase()}`, [
        t.label,
        'Sample local R2 attachment for testing.',
        'Replace with your final Kokoromind PDF in Cloudflare R2.',
      ]);
      fs.writeFileSync(tmpFile, pdfBytes);
      execFileSync(
        'npx',
        ['wrangler', 'r2', 'object', 'put', `kokoromind-materials/${key}`, '--file', tmpFile, '--content-type', 'application/pdf', '--local'],
        { stdio: 'pipe' }
      );
    }
  }
  console.log(`Seeded ${sessions.length * types.length} sample PDFs into local R2.`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
