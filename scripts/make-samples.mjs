// Generates sample study files in ./samples for testing the importers.
import { writeFileSync } from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { Document, Packer, Paragraph, HeadingLevel, TextRun, PageBreak } from 'docx';
import PptxGenJS from 'pptxgenjs';

const lorem = 'Photosynthesis converts light energy into chemical energy stored in glucose. The light-dependent reactions occur in the thylakoid membranes, while the Calvin cycle takes place in the stroma. ';

// PDF: 3 pages
const pdf = await PDFDocument.create();
const font = await pdf.embedFont(StandardFonts.Helvetica);
const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
for (let i = 1; i <= 3; i++) {
  const p = pdf.addPage([595, 842]);
  p.drawText(`Handout ${i}: Cell Biology`, { x: 50, y: 780, size: 24, font: bold, color: rgb(0.2, 0.2, 0.5) });
  for (let l = 0; l < 30; l++) p.drawText(`${l + 1}. ${lorem.slice(0, 80)}`, { x: 50, y: 740 - l * 22, size: 11, font });
  p.drawRectangle({ x: 50, y: 60, width: 495, height: 4, color: rgb(0.3, 0.3, 0.8) });
}
writeFileSync('samples/cell-biology.pdf', await pdf.save());

// DOCX: long text (forces auto-pagination) + an explicit page break
const paras = [];
paras.push(new Paragraph({ text: 'Chemistry Reviewer', heading: HeadingLevel.TITLE }));
for (let i = 0; i < 60; i++) paras.push(new Paragraph({ children: [new TextRun({ text: `Point ${i + 1}. `, bold: true }), new TextRun(lorem)] }));
paras.push(new Paragraph({ children: [new PageBreak()] }));
paras.push(new Paragraph({ text: 'Appendix: Periodic Trends', heading: HeadingLevel.HEADING_1 }));
paras.push(new Paragraph('Electronegativity increases across a period and decreases down a group.'));
const docx = new Document({ sections: [{ children: paras }] });
writeFileSync('samples/chemistry-reviewer.docx', await Packer.toBuffer(docx));

// PPTX: 4 slides
const pptx = new PptxGenJS();
pptx.layout = 'LAYOUT_16x9';
const titles = ['World History', 'The Renaissance', 'The Industrial Revolution', 'Summary'];
titles.forEach((t, i) => {
  const s = pptx.addSlide();
  s.background = { color: i === 0 ? '1E3A8A' : 'FFFFFF' };
  s.addText(t, { x: 0.5, y: 0.4, w: 9, h: 1, fontSize: 36, bold: true, color: i === 0 ? 'FFFFFF' : '1E3A8A' });
  if (i > 0) {
    s.addText([{ text: 'Key idea one', options: { bullet: true } }, { text: 'Key idea two', options: { bullet: true } }, { text: 'Key idea three', options: { bullet: true } }], { x: 0.7, y: 1.6, w: 5, h: 3, fontSize: 20, color: '333333' });
    s.addShape(pptx.ShapeType.rect, { x: 6.3, y: 1.6, w: 3, h: 3, fill: { color: 'F59E0B' } });
  }
});
pptx.defineSlideMaster({
  title: 'LESSON',
  background: { color: 'F1F5F9' },
  objects: [
    { rect: { x: 0, y: 0, w: '100%', h: 0.25, fill: { color: '0F766E' } } },
    { placeholder: { options: { name: 'title', type: 'title', x: 0.5, y: 0.4, w: 9, h: 0.9, fontSize: 30, bold: true, color: '0F766E' }, text: '' } },
    { placeholder: { options: { name: 'body', type: 'body', x: 0.5, y: 1.4, w: 5.2, h: 3.6, fontSize: 18, color: '334155' }, text: '' } },
  ],
  slideNumber: { x: 9.3, y: 5.2, color: '64748B', fontSize: 10 },
});
const m1 = pptx.addSlide({ masterName: 'LESSON' });
m1.addText('Timeline (placeholder slide)', { placeholder: 'title' });
m1.addText('1450 – Printing press\n1517 – Reformation\n1760 – Industrial Revolution', { placeholder: 'body' });
m1.addTable([[{ text: 'Era', options: { bold: true, fill: { color: '0F766E' }, color: 'FFFFFF' } }, { text: 'Years', options: { bold: true, fill: { color: '0F766E' }, color: 'FFFFFF' } }], ['Renaissance', '1300–1600'], ['Enlightenment', '1685–1815']], { x: 6, y: 1.5, w: 3.5, fontSize: 14, border: { pt: 1, color: '94A3B8' } });
m1.addImage({ path: 'public/icon.svg', x: 6.6, y: 3.6, w: 1.2, h: 1.2 });
m1.addShape(pptx.ShapeType.ellipse, { x: 8.2, y: 3.6, w: 1.2, h: 1.2, fill: { color: 'F59E0B' }, line: { color: 'B45309', width: 2 } });
await pptx.writeFile({ fileName: 'samples/world-history.pptx' });
console.log('samples written');
