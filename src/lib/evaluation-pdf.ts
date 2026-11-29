import fs from 'fs';
import path from 'path';
import {
  buildEvaluationSummary,
  EVALUATION_MAX_TOTAL,
  QUALITY_GRADE_GUIDELINES,
} from './evaluation-sheet';

const pdfmake = require('pdfmake');
const vfsFonts = require('pdfmake/build/vfs_fonts.js');

pdfmake.setUrlAccessPolicy(() => true);
pdfmake.setLocalAccessPolicy(() => true);

if (vfsFonts) {
  for (const [filename, base64Content] of Object.entries(vfsFonts)) {
    if (typeof base64Content === 'string') {
      pdfmake.virtualfs.writeFileSync(filename, Buffer.from(base64Content, 'base64'));
    }
  }
}

pdfmake.setFonts({
  Roboto: {
    normal: 'Roboto-Regular.ttf',
    bold: 'Roboto-Medium.ttf',
    italics: 'Roboto-Italic.ttf',
    bolditalics: 'Roboto-MediumItalic.ttf',
  },
});

function loadLogoDataUri(): string | null {
  try {
    const logoPath = path.join(process.cwd(), 'public', 'PPSUNAACA+Logo.png');
    if (!fs.existsSync(logoPath)) return null;
    const buf = fs.readFileSync(logoPath);
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

function formatDate(iso?: string | Date | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function isEmbeddableDataImage(url?: string | null): boolean {
  if (!url) return false;
  return /^data:image\/(png|jpe?g);base64,/i.test(url);
}

const THIN_BLACK_TABLE_LAYOUT = {
  hLineWidth: () => 0.6,
  vLineWidth: () => 0.6,
  hLineColor: () => '#000000',
  vLineColor: () => '#000000',
  paddingLeft: () => 6,
  paddingRight: () => 6,
  paddingTop: () => 4,
  paddingBottom: () => 4,
};

export async function generateEvaluationChecklistPdfBuffer(
  courseFile: any,
  checklistItems: any[]
): Promise<Buffer> {
  const summary = buildEvaluationSummary(courseFile, checklistItems);
  const logoDataUri = loadLogoDataUri();

  const schoolName = courseFile?.school || courseFile?.faculty?.school || 'School of Engineering';
  const facultyName = courseFile?.facultyName || courseFile?.faculty?.name || 'N/A';
  const department = courseFile?.department || courseFile?.faculty?.department || 'N/A';
  const semester = courseFile?.semester || 'N/A';
  const academicYear = courseFile?.academicYear || '';
  const division = courseFile?.division || courseFile?.subject?.division || 'N/A';
  const evaluatorName =
    courseFile?.subject?.evaluator?.name ||
    courseFile?.reviewerSignatureName ||
    'Assigned Evaluator';

  const labTeachersList = [
    ['A', courseFile?.subject?.labTeacherA],
    ['B', courseFile?.subject?.labTeacherB],
    ['C', courseFile?.subject?.labTeacherC],
  ]
    .filter(([, t]) => Boolean(t?.name))
    .map(([b, t]) => `Batch ${b}: ${t.name}`);

  const checklistBody: any[][] = [
    [
      { text: 'Sr. No.', bold: true, alignment: 'center', fontSize: 9, fillColor: '#F3F4F6' },
      { text: 'Particulars', bold: true, alignment: 'left', fontSize: 9, fillColor: '#F3F4F6' },
      { text: 'Max Marks', bold: true, alignment: 'center', fontSize: 9, fillColor: '#F3F4F6' },
      { text: 'Marks Obtained', bold: true, alignment: 'center', fontSize: 9, fillColor: '#F3F4F6' },
      { text: 'Remarks', bold: true, alignment: 'left', fontSize: 9, fillColor: '#F3F4F6' },
    ],
    ...summary.rows.map((row) => [
      { text: String(row.index), alignment: 'center', fontSize: 8.5 },
      { text: row.name, alignment: 'left', fontSize: 8.5 },
      { text: String(row.maxScore), alignment: 'center', fontSize: 8.5 },
      { text: row.scoreDisplay, alignment: 'center', bold: row.score !== null, fontSize: 8.5 },
      { text: row.remarks, alignment: 'left', fontSize: 8.5 },
    ]),
    [
      { text: '', fillColor: '#F9FAFB' },
      { text: 'Total Marks', bold: true, alignment: 'right', fontSize: 9, fillColor: '#F9FAFB' },
      { text: String(EVALUATION_MAX_TOTAL), bold: true, alignment: 'center', fontSize: 9, fillColor: '#F9FAFB' },
      {
        text: summary.totalDisplay,
        bold: true,
        alignment: 'center',
        fontSize: 9,
        fillColor: '#F9FAFB',
      },
      {
        text: summary.isIncomplete
          ? `Draft (${summary.scoredCount}/${summary.totalItems} items marked)`
          : 'Evaluation Complete',
        bold: true,
        alignment: 'left',
        fontSize: 8.5,
        fillColor: '#F9FAFB',
      },
    ],
  ];

  const facultySigCell: any[] = [
    { text: `Name: ${facultyName}`, fontSize: 8.5, margin: [0, 0, 0, 3] },
  ];
  if (isEmbeddableDataImage(courseFile?.facultySignatureUrl)) {
    facultySigCell.push({ image: courseFile.facultySignatureUrl, fit: [100, 30], margin: [0, 2, 0, 2] });
  }
  facultySigCell.push({
    text: `Signature: ${courseFile?.facultySignatureName || (courseFile?.facultySignedAt ? 'Signed' : 'Pending')}`,
    fontSize: 8.5,
    margin: [0, 0, 0, 2],
  });
  facultySigCell.push({
    text: `Date: ${formatDate(courseFile?.facultySignedAt)}`,
    fontSize: 8.5,
  });

  const evaluatorSigCell: any[] = [
    { text: `Name: ${evaluatorName}`, fontSize: 8.5, margin: [0, 0, 0, 3] },
  ];
  if (isEmbeddableDataImage(courseFile?.reviewerSignatureUrl)) {
    evaluatorSigCell.push({ image: courseFile.reviewerSignatureUrl, fit: [100, 30], margin: [0, 2, 0, 2] });
  }
  evaluatorSigCell.push({
    text: `Signature: ${courseFile?.reviewerSignatureName || (courseFile?.reviewerSignedAt ? 'Signed' : 'Pending')}`,
    fontSize: 8.5,
    margin: [0, 0, 0, 2],
  });
  evaluatorSigCell.push({
    text: `Date: ${formatDate(courseFile?.reviewerSignedAt)}`,
    fontSize: 8.5,
  });

  const docDefinition: any = {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    pageMargins: [32, 30, 32, 38],
    defaultStyle: {
      font: 'Roboto',
      color: '#000000',
      fontSize: 9,
      lineHeight: 1.2,
    },
    footer: (currentPage: number, pageCount: number) => ({
      columns: [
        {
          text: `${courseFile?.courseCode || ''} - Course File Evaluation Checklist`,
          fontSize: 8,
          color: '#444444',
          margin: [32, 8, 0, 0],
        },
        {
          text: `Page ${currentPage} of ${pageCount}`,
          alignment: 'right',
          fontSize: 8,
          color: '#000000',
          margin: [0, 8, 32, 0],
        },
      ],
    }),
    content: [
      // University & Form Title Box
      {
        table: {
          widths: ['*'],
          body: [
            [
              {
                stack: [
                  {
                    columns: [
                      logoDataUri
                        ? { image: logoDataUri, width: 64, margin: [0, 0, 10, 0] }
                        : { text: 'PPSU', bold: true, fontSize: 14, width: 64 },
                      {
                        width: '*',
                        stack: [
                          { text: 'P P SAVANI UNIVERSITY', bold: true, fontSize: 14 },
                          { text: schoolName, bold: true, fontSize: 10, margin: [0, 2, 0, 1] },
                          {
                            text: 'NH No.: 8, Village: Dhamdod, Ta. Mangrol, Near Kosamba, Surat - 394 125 (Gujarat)',
                            fontSize: 8,
                            color: '#333333',
                          },
                        ],
                      },
                      {
                        width: 'auto',
                        table: {
                          body: [[{ text: 'NAAC A+ GRADE', bold: true, fontSize: 8, margin: [4, 2, 4, 2] }]],
                        },
                        layout: THIN_BLACK_TABLE_LAYOUT,
                      },
                    ],
                    columnGap: 8,
                  },
                  {
                    canvas: [
                      { type: 'line', x1: 0, y1: 6, x2: 519, y2: 6, lineWidth: 0.6, lineColor: '#000000' },
                    ],
                  },
                  {
                    columns: [
                      {
                        text: 'COURSE FILE EVALUATION CHECKLIST',
                        bold: true,
                        fontSize: 11,
                        margin: [0, 6, 0, 0],
                      },
                      summary.isIncomplete
                        ? {
                            text: 'STATUS: DRAFT (INCOMPLETE EVALUATION)',
                            bold: true,
                            fontSize: 8.5,
                            alignment: 'right',
                            margin: [0, 7, 0, 0],
                          }
                        : {
                            text: 'STATUS: COMPLETED',
                            bold: true,
                            fontSize: 8.5,
                            alignment: 'right',
                            margin: [0, 7, 0, 0],
                          },
                    ],
                  },
                ],
                margin: [2, 2, 2, 2],
              },
            ],
          ],
        },
        layout: THIN_BLACK_TABLE_LAYOUT,
        margin: [0, 0, 0, 8],
      },

      // Faculty & Course Details
      {
        table: {
          widths: [95, '*', 85, '*'],
          dontBreakRows: true,
          body: [
            [
              { text: 'Faculty Name', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
              { text: facultyName, fontSize: 8.5 },
              { text: 'Department', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
              { text: department, fontSize: 8.5 },
            ],
            [
              { text: 'School', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
              { text: schoolName, fontSize: 8.5 },
              { text: 'Semester', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
              { text: academicYear ? `${semester} (${academicYear})` : semester, fontSize: 8.5 },
            ],
            [
              { text: 'Course Code', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
              { text: courseFile?.courseCode || 'N/A', bold: true, fontSize: 8.5 },
              { text: 'Division', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
              { text: division, fontSize: 8.5 },
            ],
            [
              { text: 'Course Title', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
              {
                text: courseFile?.courseTitle || 'N/A',
                bold: true,
                fontSize: 8.5,
                colSpan: labTeachersList.length > 0 ? 1 : 3,
              },
              ...(labTeachersList.length > 0
                ? [
                    { text: 'Lab Teachers', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
                    { text: labTeachersList.join('; '), fontSize: 8.5 },
                  ]
                : [{}, {}]),
            ],
          ],
        },
        layout: THIN_BLACK_TABLE_LAYOUT,
        margin: [0, 0, 0, 10],
      },

      // 19-Item Evaluation Table
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [32, '*', 48, 56, 125],
          body: checklistBody,
        },
        layout: THIN_BLACK_TABLE_LAYOUT,
        margin: [0, 0, 0, 6],
      },

      {
        text: '* Note: All related relevant documents to be attached should be fetched from ERP.',
        italics: true,
        fontSize: 8,
        margin: [0, 0, 0, 10],
      },

      // Summary & Final Rating
      {
        table: {
          widths: [165, '*', 140, '*'],
          dontBreakRows: true,
          body: [
            [
              { text: 'Total Marks Obtained', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
              {
                text: `${summary.totalDisplay} / ${EVALUATION_MAX_TOTAL}`,
                bold: true,
                fontSize: 9,
              },
              { text: 'Evaluation Status', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
              { text: summary.evaluationStatusLabel, bold: true, fontSize: 9 },
            ],
            [
              { text: 'Quality of Course File (Rating)', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
              {
                text: summary.finalRatingDisplay,
                bold: true,
                fontSize: 9,
                colSpan: 3,
              },
              {},
              {},
            ],
            ...(courseFile?.coordinatorRemarks
              ? [
                  [
                    { text: 'Overall Evaluator Remarks', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
                    { text: String(courseFile.coordinatorRemarks), fontSize: 8.5, colSpan: 3 },
                    {},
                    {},
                  ],
                ]
              : []),
          ],
        },
        layout: THIN_BLACK_TABLE_LAYOUT,
        margin: [0, 0, 0, 10],
      },

      // Quality Grade Guideline Table
      {
        text: 'Guidelines for Quality of Course File',
        bold: true,
        fontSize: 9.5,
        margin: [0, 0, 0, 4],
      },
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: ['*', '*', '*', '*'],
          body: [
            [
              { text: 'Marks Range', bold: true, alignment: 'center', fillColor: '#F3F4F6', fontSize: 8.5 },
              { text: 'Quality of Course File', bold: true, alignment: 'center', fillColor: '#F3F4F6', fontSize: 8.5 },
              { text: 'Marks Range', bold: true, alignment: 'center', fillColor: '#F3F4F6', fontSize: 8.5 },
              { text: 'Quality of Course File', bold: true, alignment: 'center', fillColor: '#F3F4F6', fontSize: 8.5 },
            ],
            [
              { text: QUALITY_GRADE_GUIDELINES[0].range, alignment: 'center', fontSize: 8.5 },
              { text: QUALITY_GRADE_GUIDELINES[0].quality, alignment: 'center', fontSize: 8.5 },
              { text: QUALITY_GRADE_GUIDELINES[1].range, alignment: 'center', fontSize: 8.5 },
              { text: QUALITY_GRADE_GUIDELINES[1].quality, alignment: 'center', fontSize: 8.5 },
            ],
            [
              { text: QUALITY_GRADE_GUIDELINES[2].range, alignment: 'center', fontSize: 8.5 },
              { text: QUALITY_GRADE_GUIDELINES[2].quality, alignment: 'center', fontSize: 8.5 },
              { text: QUALITY_GRADE_GUIDELINES[3].range, alignment: 'center', fontSize: 8.5 },
              { text: QUALITY_GRADE_GUIDELINES[3].quality, alignment: 'center', fontSize: 8.5 },
            ],
            [
              { text: QUALITY_GRADE_GUIDELINES[4].range, alignment: 'center', fontSize: 8.5, colSpan: 2 },
              {},
              { text: QUALITY_GRADE_GUIDELINES[4].quality, alignment: 'center', bold: true, fontSize: 8.5, colSpan: 2 },
              {},
            ],
          ],
        },
        layout: THIN_BLACK_TABLE_LAYOUT,
        margin: [0, 0, 0, 12],
      },

      // Signatures & Dates
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: ['*', '*'],
          body: [
            [
              { text: 'Course Faculty Verification', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
              { text: 'Evaluator / Reviewer Verification', bold: true, fillColor: '#F3F4F6', fontSize: 8.5 },
            ],
            [
              { stack: facultySigCell, margin: [2, 2, 2, 2] },
              { stack: evaluatorSigCell, margin: [2, 2, 2, 2] },
            ],
          ],
        },
        layout: THIN_BLACK_TABLE_LAYOUT,
      },
    ],
  };

  const doc = pdfmake.createPdf(docDefinition);
  const buffer: Buffer = await doc.getBuffer();
  return Buffer.from(buffer);
}
