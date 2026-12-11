import fs from 'fs';
import path from 'path';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { get as blobGet } from '@vercel/blob';
import { getFileFromStoreAsync } from './file-storage';
import { SAMPLE_PDF_DATA_URL } from './sample-pdf';
import { generateWholeBreakdown, calcWholeStudentAverages } from './rubric-math';

// Require pdfmake directly to ensure compatibility across Node / Next.js serverless runtimes
const pdfmake = require('pdfmake');
const vfsFonts = require('pdfmake/build/vfs_fonts.js');

// Initialize in-memory virtual font files as true binary Buffers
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
    bolditalics: 'Roboto-MediumItalic.ttf'
  }
});

function decodeHtmlEntities(input?: string | null): string {
  if (!input) return '';
  return String(input)
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : _;
    });
}

const CHECKLIST_ITEMS = [
  { index: 1,  name: 'Institute Vision, Mission & PEO, PSO & PO' },
  { index: 2,  name: 'Time Table of the Faculty' },
  { index: 3,  name: 'Course information sheet with course objectives, course pre-requisites, course outcomes, i.e. Syllabus' },
  { index: 4,  name: 'Student Name List' },
  { index: 5,  name: 'Department Academic Calendar' },
  { index: 6,  name: 'Course delivery details (Lesson Plan of Lecture & Lab/Tutorials)' },
  { index: 7,  name: 'List of Laboratory (or Experiments)' },
  { index: 8,  name: 'Laboratory Rubrics' },
  { index: 9,  name: 'Theory Continuous Evaluation Rubrics' },
  { index: 10, name: 'Lab Manuals/Tutorials' },
  { index: 11, name: 'Internal Assessment 1' },
  { index: 12, name: 'Internal Assessment 2' },
  { index: 13, name: 'Guidelines / Documents related to Evaluation Criteria' },
  { index: 14, name: 'Attendance register (ERP)' },
  { index: 15, name: 'University exam' },
  { index: 16, name: 'CO Attainment output sheet' },
  { index: 17, name: 'PO Attainment output sheet' },
  { index: 18, name: 'Action to be taken for next year based on CO attainment' },
  { index: 19, name: 'Lecture notes' }
];

function getLogoBase64(): string {
  try {
    const logoPath = path.join(process.cwd(), 'public', 'PPSUNAACA+Logo.png');
    if (fs.existsSync(logoPath)) {
      const fileBuffer = fs.readFileSync(logoPath);
      return `data:image/png;base64,${fileBuffer.toString('base64')}`;
    }
  } catch (e) {
    console.error('Error reading logo file:', e);
  }
  return '';
}

function getSchoolLogoBase64(): string {
  try {
    const schoolLogoPath = path.join(process.cwd(), 'public', 'school-engineering-logo.png');
    if (fs.existsSync(schoolLogoPath)) {
      const fileBuffer = fs.readFileSync(schoolLogoPath);
      return `data:image/png;base64,${fileBuffer.toString('base64')}`;
    }
  } catch (e) {
    console.error('Error reading school logo file:', e);
  }
  return '';
}

function buildPageHeader(schoolName: string, hasLogo: boolean, hasSchoolLogo?: boolean) {
  return {
    table: {
      widths: ['*', 'auto'],
      body: [
        [
          hasLogo
            ? { image: 'logo', fit: [170, 32], margin: [0, 0, 0, 2] }
            : { text: 'P P SAVANI UNIVERSITY', bold: true, fontSize: 13 },
          hasSchoolLogo
            ? { image: 'schoolLogo', fit: [115, 26], alignment: 'right', margin: [0, 0, 0, 2] }
            : {
                text: `  ${schoolName}  `,
                bold: true,
                fontSize: 10,
                color: '#ffffff',
                fillColor: '#4d8e28',
                alignment: 'center',
                margin: [2, 4, 2, 4]
              }
        ]
      ]
    },
    layout: {
      hLineWidth: (i: number, node: any) => (i === node.table.body.length ? 1.5 : 0),
      vLineWidth: () => 0,
      hLineColor: () => '#000000',
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: () => 0,
      paddingBottom: () => 2
    },
    margin: [0, 0, 0, 16]
  };
}

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function generateBreakdown(totalMark: number, _seedKey: string, maxMark = 20): { a: number; b: number; c: number; d: number; total: number } {
  return generateWholeBreakdown(totalMark, maxMark);
}

function calcStudentAverages(row: any, numP: number): { avg10: number; avg20: number } {
  return calcWholeStudentAverages(row, numP);
}

function extractFileId(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('file_')) return url;
  const match = url.match(/\/api\/upload\/([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

const PER_FILE_TIMEOUT_MS = 12000;
const MAX_FETCH_CONCURRENCY = 5;

interface ResolvedFileResult {
  buffer: Buffer | null;
  fileName?: string;
  url?: string;
  error?: string;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out after ${ms}ms (${label})`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

class BlobAuthConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlobAuthConfigurationError';
  }
}

function isBlobAuthErrorMessage(msg: string): boolean {
  return /token|oidc|unauthorized|forbidden|access denied|not configured|401|403/i.test(msg);
}

async function resolveBufferFromUrl(
  url?: string | null,
  fileName?: string | null,
  oidcToken?: string
): Promise<ResolvedFileResult> {
  const label = fileName || url || 'unknown';
  if (!url) {
    return { buffer: null, fileName: fileName || undefined, error: 'File not available' };
  }

  // Case 1: Data URL
  if (url.startsWith('data:')) {
    const parts = url.split(',');
    if (parts.length > 1) {
      try {
        const base64Content = parts[1].trim();
        return { buffer: Buffer.from(base64Content, 'base64'), fileName: fileName || undefined, url };
      } catch (e: any) {
        console.error(`[merged-pdf] Base64 decode error for ${label}:`, e?.message || e);
        return { buffer: null, fileName: fileName || undefined, url, error: 'File not available' };
      }
    }
    return { buffer: null, fileName: fileName || undefined, url, error: 'File not available' };
  }

  // Case 2: /api/upload/[fileId]
  const fileId = extractFileId(url);
  if (fileId) {
    const stored = await withTimeout(getFileFromStoreAsync(fileId), PER_FILE_TIMEOUT_MS, label);
    if (stored?.buffer) {
      return { buffer: stored.buffer, fileName: fileName || stored.fileName, url };
    }
    console.warn(`[merged-pdf] Stored file ${fileId} not found for ${label}`);
    return { buffer: null, fileName: fileName || undefined, url, error: 'File not available' };
  }

  // Case 3b: Vercel Blob URL — use @vercel/blob get() with request/env OIDC (same auth as /api/blob-proxy)
  if (url.includes('.blob.vercel-storage.com') || url.includes('.vercel-storage.com')) {
    const effectiveOidc = oidcToken || process.env.VERCEL_OIDC_TOKEN;
    try {
      const buf = await withTimeout(
        (async () => {
          const result = await blobGet(url, {
            access: 'private',
            ...(effectiveOidc ? { oidcToken: effectiveOidc } : {}),
            ...(process.env.BLOB_STORE_ID ? { storeId: process.env.BLOB_STORE_ID } : {}),
          });
          if (!result || !result.stream) {
            throw new Error('Blob not found');
          }
          const reader = result.stream.getReader();
          const chunks: Uint8Array[] = [];
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) chunks.push(value);
          }
          const combined = Buffer.concat(chunks);
          chunks.length = 0;
          return combined;
        })(),
        PER_FILE_TIMEOUT_MS,
        label
      );
      return { buffer: buf, fileName: fileName || undefined, url };
    } catch (e: any) {
      const msg = e?.message || String(e);
      console.error(`[merged-pdf] Blob get() error for ${url}:`, msg);
      if (isBlobAuthErrorMessage(msg)) {
        throw new BlobAuthConfigurationError('Document storage access is not configured or unavailable.');
      }
      return { buffer: null, fileName: fileName || undefined, url, error: 'File not available' };
    }
  }

  // Case 3: Public disk path (scoped to public/ to avoid whole-project tracing)
  try {
    const cleanUrl = url.replace(/^\/+/, '');
    const publicPath = path.join(/*turbopackIgnore: true*/ process.cwd(), 'public', cleanUrl);
    if (fs.existsSync(publicPath) && fs.statSync(publicPath).isFile()) {
      return { buffer: fs.readFileSync(publicPath), fileName: fileName || undefined, url };
    }
  } catch (e: any) {
    console.error(`[merged-pdf] Disk read failed for ${label}:`, e?.message || e);
    return { buffer: null, fileName: fileName || undefined, url, error: 'File not available' };
  }

  console.warn(`[merged-pdf] Unsupported or missing file path for ${label}: ${url}`);
  return { buffer: null, fileName: fileName || undefined, url, error: 'File not available' };
}

function collectUniqueEntries(
  item: any,
  subsObj: any,
  itemIndex?: number,
  subject?: any,
  cf?: any
): Array<{ key: string; url?: string; fileName?: string; label?: string }> {
  const entries: Array<{ url?: string; fileName?: string; label?: string }> = [];

  const isInternalRecord = (url?: string, fileName?: string) => {
    const fn = String(fileName || '').trim().toLowerCase();
    const u = String(url || '').trim().toLowerCase();
    if (fn.endsWith('structured-data.json')) return true;
    if (u.startsWith('#') || u.startsWith('inline://')) return true;
    return false;
  };

  const hasStructuredTableData = (() => {
    if (!subsObj) return false;
    if (itemIndex === 4) {
      return Array.isArray(subsObj.students) && subsObj.students.length > 0;
    }
    if (itemIndex === 8) {
      const hasBatches = Array.isArray(subsObj.batches) && subsObj.batches.length > 0;
      const hasBatchRows = subsObj.batchRows && Object.values(subsObj.batchRows).some((r: any) => Array.isArray(r) && r.length > 0);
      const hasStudents = Array.isArray(subsObj.students) && subsObj.students.length > 0;
      return hasBatches || hasBatchRows || hasStudents;
    }
    if (itemIndex === 9 || itemIndex === 15) {
      return Array.isArray(subsObj.students) && subsObj.students.length > 0;
    }
    return false;
  })();

  const addEntry = (url?: string, fileName?: string, label?: string) => {
    if (!url || !String(url).trim()) return;
    if (isInternalRecord(url, fileName)) return;
    if (hasStructuredTableData) {
      const target = String(fileName || url || '').toLowerCase();
      if (
        target.endsWith('.csv') ||
        target.endsWith('.json') ||
        target.includes('data:text/csv') ||
        (itemIndex === 15 && /\.(xlsx?|csv)(\?.*)?$/i.test(target))
      ) {
        return;
      }
    }
    entries.push({ url, fileName, ...(label ? { label } : {}) });
  };

  if (itemIndex === 2) {
    const ctName = subject?.courseTeacher?.name || cf?.facultyName || cf?.faculty?.name || 'Course Teacher';
    const ctLabel = `Course Teacher: ${ctName}`;
    if (item?.fileUrl || item?.fileName) addEntry(item.fileUrl, item.fileName, ctLabel);
    if (item?.sharedFileUrl || item?.sharedFileName) addEntry(item.sharedFileUrl, item.sharedFileName, ctLabel);
    if (subsObj) {
      if (subsObj.fileUrl || subsObj.fileName) addEntry(subsObj.fileUrl, subsObj.fileName, ctLabel);
      if (subsObj.sharedFileUrl || subsObj.sharedFileName) addEntry(subsObj.sharedFileUrl, subsObj.sharedFileName, ctLabel);
      if (subsObj.timetable) addEntry(subsObj.timetable.fileUrl || subsObj.timetable.url, subsObj.timetable.fileName || subsObj.timetable.name, ctLabel);
      if (subsObj.file) addEntry(subsObj.file.fileUrl || subsObj.file.url, subsObj.file.fileName || subsObj.file.name, ctLabel);
    }
    const batchSubs: any[] = Array.isArray(item?.batchSubmissions) ? item.batchSubmissions : [];
    const batchTeachers: Record<string, string | undefined> = {
      A: subject?.labTeacherA?.name,
      B: subject?.labTeacherB?.name,
      C: subject?.labTeacherC?.name,
    };
    for (const batchCode of ['A', 'B', 'C']) {
      const matches = batchSubs.filter((b: any) => String(b?.batch || '').toUpperCase() === batchCode && b?.fileUrl);
      for (const b of matches) {
        const tName = batchTeachers[batchCode] || b.facultyName || `Batch ${batchCode}`;
        addEntry(b.fileUrl, b.fileName, `Batch ${batchCode} Lab Teacher: ${tName}`);
      }
    }
    const seenUrls = new Set<string>();
    const uniqueEntries: Array<{ key: string; url?: string; fileName?: string; label?: string }> = [];
    for (const e of entries) {
      const key = `${e.url || ''}__${e.fileName || ''}`;
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      uniqueEntries.push({ key, ...e });
    }
    return uniqueEntries;
  }

  if (item?.fileUrl || item?.fileName) addEntry(item.fileUrl, item.fileName);
  if (item?.sharedFileUrl || item?.sharedFileName) addEntry(item.sharedFileUrl, item.sharedFileName);

  if (subsObj) {
    if (subsObj.fileUrl || subsObj.fileName) addEntry(subsObj.fileUrl, subsObj.fileName);
    if (subsObj.sharedFileUrl || subsObj.sharedFileName) addEntry(subsObj.sharedFileUrl, subsObj.sharedFileName);

    const subFileObjects = [
      subsObj.lessonPlanLecture,
      subsObj.lessonPlanLab,
      subsObj.lessonPlanTutorial,
      subsObj.outcomeLecture,
      subsObj.outcomeLab,
      subsObj.outcomeTutorial,
      subsObj.assignmentTopics,
      subsObj.sampleAssignment,
      subsObj.marksFile,
      subsObj.timetable,
      subsObj.questionPaper,
      subsObj.sampleAnswerSheet,
      subsObj.gradeSheet,
      subsObj.resultAnalysis,
      subsObj.file
    ];

    subFileObjects.forEach((sf) => {
      if (sf) addEntry(sf.fileUrl || sf.url, sf.fileName || sf.name);
    });

    if (subsObj.ceGuidelines && typeof subsObj.ceGuidelines === 'object') {
      const cg = subsObj.ceGuidelines;
      if (cg.fileUrl || cg.url) addEntry(cg.fileUrl || cg.url, cg.fileName || cg.name);
      if (cg.file && typeof cg.file === 'object') {
        addEntry(cg.file.fileUrl || cg.file.url, cg.file.fileName || cg.file.name);
      }
      Object.values(cg).forEach((nested: any) => {
        if (nested && typeof nested === 'object') {
          if (nested.fileUrl || nested.url) addEntry(nested.fileUrl || nested.url, nested.fileName || nested.name);
          if (nested.file && typeof nested.file === 'object') {
            addEntry(nested.file.fileUrl || nested.file.url, nested.file.fileName || nested.file.name);
          }
        }
      });
    }

    if (Array.isArray(subsObj.assignments)) {
      subsObj.assignments.forEach((a: any) => {
        if (a && typeof a === 'object') {
          if (a.fileUrl || a.url) addEntry(a.fileUrl || a.url, a.fileName || a.name);
          if (a.file && typeof a.file === 'object') {
            addEntry(a.file.fileUrl || a.file.url, a.file.fileName || a.file.name);
          }
        }
      });
    }

    ['vision', 'mission', 'deptVision', 'deptMission', 'peo', 'pso', 'po'].forEach((k) => {
      const obj = subsObj[k];
      if (obj) addEntry(obj.fileUrl || obj.url, obj.fileName || obj.name);
    });

    if (subsObj.sectionFiles && typeof subsObj.sectionFiles === 'object') {
      Object.values(subsObj.sectionFiles).forEach((sf: any) => {
        if (sf) addEntry(sf.fileUrl || sf.url, sf.fileName || sf.name);
      });
    }

    if (subsObj.sectionFilesByBatch && typeof subsObj.sectionFilesByBatch === 'object') {
      Object.values(subsObj.sectionFilesByBatch).forEach((batchMap: any) => {
        if (batchMap && typeof batchMap === 'object') {
          Object.values(batchMap).forEach((sf: any) => {
            if (sf) addEntry(sf.fileUrl || sf.url, sf.fileName || sf.name);
          });
        }
      });
    }

    if (Array.isArray(subsObj.batches)) {
      subsObj.batches.forEach((b: any) => {
        if (b) addEntry(b.fileUrl || b.url, b.fileName || b.name);
      });
    }

    if (Array.isArray(subsObj.sheets)) {
      subsObj.sheets.forEach((s: any) => {
        if (s) addEntry(s.fileUrl || s.url, s.fileName || s.name);
      });
    }

    if (Array.isArray(subsObj.documents)) {
      subsObj.documents.forEach((d: any) => {
        if (d) addEntry(d.fileUrl || d.url, d.fileName || d.name);
      });
    }
  }

  const seenUrls = new Set<string>();
  const uniqueEntries: Array<{ key: string; url?: string; fileName?: string }> = [];
  for (const e of entries) {
    const key = `${e.url || ''}__${e.fileName || ''}`;
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    uniqueEntries.push({ key, ...e });
  }
  return uniqueEntries;
}

async function appendBufferToDoc(mergedDoc: PDFDocument, buf: Buffer, fileName?: string): Promise<boolean> {
  if (!buf || buf.length === 0) return false;

  // 1. PDF File Check (look for %PDF within first 1024 bytes)
  const pdfOffset = buf.indexOf('%PDF');
  const isPdf = (pdfOffset !== -1 && pdfOffset < 1024) || Boolean(fileName?.toLowerCase().endsWith('.pdf'));

  if (isPdf) {
    try {
      const cleanBuf = pdfOffset > 0 ? buf.subarray(pdfOffset) : buf;
      const uploadedDoc = await PDFDocument.load(cleanBuf, { ignoreEncryption: true });
      const count = uploadedDoc.getPageCount();
      if (count > 0) {
        const copied = await mergedDoc.copyPages(uploadedDoc, Array.from({ length: count }, (_, i) => i));
        copied.forEach((p) => mergedDoc.addPage(p));
        return true;
      }
    } catch (e) {
      console.error(`PDF load error for file "${fileName}":`, e);
    }
  }

  // 2. Image File Check (PNG or JPEG)
  try {
    const isPng = buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' || Boolean(fileName?.match(/\.png$/i));
    const isJpg = buf.subarray(0, 3).toString('hex') === 'ffd8ff' || Boolean(fileName?.match(/\.(jpg|jpeg)$/i));
    if (isPng || isJpg) {
      const image = isPng ? await mergedDoc.embedPng(buf) : await mergedDoc.embedJpg(buf);
      const page = mergedDoc.addPage([595.28, 841.89]); // A4 portrait
      const { width, height } = image.scaleToFit(595.28 - 40, 841.89 - 40);
      page.drawImage(image, {
        x: (595.28 - width) / 2,
        y: (841.89 - height) / 2,
        width,
        height
      });
      return true;
    }
  } catch (e) {
    console.error(`Image embedding error for file "${fileName}":`, e);
  }

  return false;
}

const standardTableLayout = {
  hLineWidth: () => 1,
  vLineWidth: () => 1,
  hLineColor: () => '#000000',
  vLineColor: () => '#000000',
  paddingLeft: () => 4,
  paddingRight: () => 4,
  paddingTop: () => 3,
  paddingBottom: () => 3
};

const compactTableLayout = {
  hLineWidth: () => 0.8,
  vLineWidth: () => 0.8,
  hLineColor: () => '#000000',
  vLineColor: () => '#000000',
  paddingLeft: () => 2,
  paddingRight: () => 2,
  paddingTop: () => 2.5,
  paddingBottom: () => 2.5
};

export interface MergedAttachmentReportItem {
  itemIndex: number;
  itemName: string;
  fileName: string;
  status: 'included' | 'failed';
  kind: 'pdf' | 'image' | 'csv' | 'txt' | 'unsupported' | 'missing';
  reason?: string;
}

export interface GeneratedPdfResult {
  buffer: Buffer;
  pageCount: number;
  attachments: MergedAttachmentReportItem[];
}

function parseCsvRows(text: string): string[][] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.map((line) => {
    const row: string[] = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (inQ && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQ = !inQ;
        }
      } else if (char === ',' && !inQ) {
        row.push(cur.trim());
        cur = '';
      } else {
        cur += char;
      }
    }
    row.push(cur.trim());
    return row;
  });
}

export interface GeneratePdfOptions {
  oidcToken?: string;
}

export async function generatePdfBuffer(cf: any, checklist: any[], subject?: any, options?: GeneratePdfOptions): Promise<Buffer> {
  const res = await generatePdfWithReport(cf, checklist, subject, options);
  return res.buffer;
}

export async function generatePdfWithReport(cf: any, checklist: any[], subject?: any, options?: GeneratePdfOptions): Promise<GeneratedPdfResult> {
  const logoDataUri = getLogoBase64();
  const hasLogo = Boolean(logoDataUri);
  const schoolLogoDataUri = getSchoolLogoBase64();
  const hasSchoolLogo = Boolean(schoolLogoDataUri);
  const attachmentsReport: MergedAttachmentReportItem[] = [];

  const dbi = (idx: number) => checklist.find((c) => c.itemIndex === idx);
  const subs = (idx: number): any => {
    const it = dbi(idx);
    if (!it?.subItemsJson) return null;
    try { return JSON.parse(it.subItemsJson); } catch { return null; }
  };

  // Format Department Name
  const rawDept = decodeHtmlEntities(cf.department || cf.faculty?.department || subject?.department || 'Computer Engineering');
  const deptName = rawDept.toLowerCase().startsWith('department of')
    ? rawDept
    : `Department of ${rawDept}`;

  // Format School Name
  const rawSchool = decodeHtmlEntities(cf.school || cf.faculty?.school || subject?.school || 'School of Engineering');
  const schoolName = (rawSchool.toUpperCase() === 'SOE' || rawSchool === 'School of Engineering')
    ? 'School of Engineering'
    : rawSchool;

  const faculty = decodeHtmlEntities(cf.facultyName || cf.faculty?.name || 'Faculty Member');
  const facultyName = (faculty.toLowerCase().startsWith('mr.') || faculty.toLowerCase().startsWith('dr.') || faculty.toLowerCase().startsWith('ms.') || faculty.toLowerCase().startsWith('prof.'))
    ? faculty
    : `Mr. ${faculty}`;

  const code = decodeHtmlEntities(cf.courseCode || subject?.code || 'COURSE CODE');
  const title = decodeHtmlEntities(cf.courseTitle || subject?.title || 'COURSE TITLE');

  const mergedDoc = await PDFDocument.create();

  async function appendPdfMakeDoc(
    docContent: any[],
    pageOrientation?: 'portrait' | 'landscape',
    withRunningHeader = false
  ) {
    const docDef: any = {
      pageSize: 'A4',
      ...(pageOrientation ? { pageOrientation } : {}),
      pageMargins: withRunningHeader ? [28, 72, 28, 28] : [35, 35, 35, 35],
      ...(withRunningHeader
        ? {
            header: {
              margin: [28, 16, 28, 0],
              stack: [buildPageHeader(schoolName, hasLogo, hasSchoolLogo)],
            },
          }
        : {}),
      defaultStyle: {
        font: 'Roboto',
        fontSize: 10,
        lineHeight: 1.15
      },
      images: { ...(hasLogo ? { logo: logoDataUri } : {}), ...(hasSchoolLogo ? { schoolLogo: schoolLogoDataUri } : {}) },
      content: docContent
    };
    const chunkPdf = pdfmake.createPdf(docDef);
    const chunkBuffer: Buffer = await chunkPdf.getBuffer();
    if (!chunkBuffer || chunkBuffer.length === 0) {
      throw new Error('pdfmake getBuffer returned empty buffer');
    }
    const chunkLoaded = await PDFDocument.load(chunkBuffer);
    const copiedPages = await mergedDoc.copyPages(chunkLoaded, Array.from({ length: chunkLoaded.getPageCount() }, (_, i) => i));
    copiedPages.forEach((p) => mergedDoc.addPage(p));
  }

  async function appendRawBuffers(
    itemIndex: number,
    itemName: string,
    buffers: Array<{ buffer: Buffer; fileName?: string }>
  ): Promise<boolean> {
    let successAny = false;
    for (const b of buffers) {
      const fName = b.fileName || 'Attachment';
      const lower = fName.toLowerCase();
      const ok = await appendBufferToDoc(mergedDoc, b.buffer, b.fileName);
      if (ok) {
        const isImg = /\.(png|jpg|jpeg)$/i.test(lower);
        attachmentsReport.push({
          itemIndex,
          itemName,
          fileName: fName,
          status: 'included',
          kind: isImg ? 'image' : 'pdf',
        });
        successAny = true;
        continue;
      }

      // Check if CSV or TXT -> render as pdfmake table (landscape if wide, multi-page if long)
      const isCsv = /\.csv$/i.test(lower);
      const isTxt = /\.txt$/i.test(lower);
      if (isCsv || isTxt) {
        try {
          const text = b.buffer.toString('utf8').trim();
          const allRows = isCsv ? parseCsvRows(text) : text.split(/\r?\n/).map((l) => [l]);
          if (allRows.length > 0) {
            const maxCols = Math.max(...allRows.map((r) => r.length), 1);
            const MAX_ROWS = 2000;
            const truncated = allRows.length > MAX_ROWS;
            const rowsToRender = truncated ? allRows.slice(0, MAX_ROWS) : allRows;
            const isWide = maxCols > 6;
            const fontSize = maxCols > 10 ? 6.5 : maxCols > 6 ? 7.5 : 8.5;

            const normalizedRows = rowsToRender.map((r, rIdx) => {
              const cells = Array.from({ length: maxCols }, (_, cIdx) => {
                const cellVal = decodeHtmlEntities(r[cIdx] ?? '');
                return {
                  text: cellVal,
                  bold: isCsv && rIdx === 0,
                  fillColor: isCsv && rIdx === 0 ? '#f1f5f9' : rIdx % 2 === 1 ? '#f8fafc' : undefined,
                  fontSize,
                };
              });
              return cells;
            });

            const docNodes: any[] = [
              buildPageHeader(schoolName, hasLogo, hasSchoolLogo),
              {
                text: `${itemIndex}. ${itemName.toUpperCase()} — ${decodeHtmlEntities(fName)}`,
                fontSize: 11,
                bold: true,
                margin: [0, 4, 0, 8],
              },
              {
                table: {
                  headerRows: isCsv ? 1 : 0,
                  dontBreakRows: true,
                  widths: Array(maxCols).fill('*'),
                  body: normalizedRows,
                },
                layout: {
                  hLineWidth: () => 0.5,
                  vLineWidth: () => 0.5,
                  hLineColor: () => '#cbd5e1',
                  vLineColor: () => '#cbd5e1',
                  paddingLeft: () => (isWide ? 3 : 5),
                  paddingRight: () => (isWide ? 3 : 5),
                  paddingTop: () => 3,
                  paddingBottom: () => 3,
                },
              },
            ];
            if (truncated) {
              docNodes.push({
                text: `Note: Showing first ${MAX_ROWS} of ${allRows.length} rows from ${fName}. Download the original file for full data.`,
                fontSize: 8.5,
                italics: true,
                color: '#64748b',
                margin: [0, 8, 0, 0],
              });
            }
            await appendPdfMakeDoc(docNodes, isWide ? 'landscape' : 'portrait');
            attachmentsReport.push({
              itemIndex,
              itemName,
              fileName: fName,
              status: 'included',
              kind: isCsv ? 'csv' : 'txt',
            });
            successAny = true;
            continue;
          }
        } catch (csvErr: any) {
          console.error(`CSV/TXT render error for ${fName}:`, csvErr);
        }
      }

      // Unsupported (e.g. DOCX/XLSX) or corrupt file -> render explicit notice page, never skip silently
      const reason = /\.(docx?|xlsx?)$/i.test(lower)
        ? 'Office document (.docx/.xlsx) cannot be embedded directly as PDF pages. Download the original file from the checklist.'
        : 'File format is unsupported or the file could not be parsed as a valid PDF/image.';
      await appendPdfMakeDoc([
        buildPageHeader(schoolName, hasLogo, hasSchoolLogo),
        {
          text: `${itemIndex}. ${itemName.toUpperCase()}`,
          fontSize: 12,
          bold: true,
          decoration: 'underline',
          margin: [0, 0, 0, 14],
        },
        ...buildMissingNotice(itemName, fName),
      ]);
      attachmentsReport.push({
        itemIndex,
        itemName,
        fileName: fName,
        status: 'failed',
        kind: 'unsupported',
        reason,
      });
    }
    return successAny;
  }

  function sanitizeDisplayFileName(fileName?: string, itemName?: string): string {
    const cleaned = String(fileName || '').trim();
    if (!cleaned || /^file_\d+/i.test(cleaned)) {
      return itemName || 'Document';
    }
    return cleaned;
  }

  function buildMissingNotice(itemName: string, fileName?: string) {
    const safeName = sanitizeDisplayFileName(fileName, itemName);
    const displayLabel = `${safeName} - File not available. Please re-upload.`;
    return [
      {
        margin: [0, 8, 0, 4],
        table: {
          widths: ['*'],
          body: [
            [
              {
                fillColor: '#fff5f5',
                margin: [10, 8, 10, 8],
                stack: [
                  { text: displayLabel, bold: true, fontSize: 9.5, color: '#9b2c2c', alignment: 'center' }
                ]
              }
            ]
          ]
        },
        layout: {
          hLineWidth: () => 1,
          vLineWidth: () => 1,
          hLineColor: () => '#feb2b2',
          vLineColor: () => '#feb2b2'
        }
      }
    ];
  }

  async function drawTeacherLabelOnPage(pageIndex: number, label: string) {
    if (!label || pageIndex < 0 || pageIndex >= mergedDoc.getPageCount()) return;
    const page = mergedDoc.getPage(pageIndex);
    const { width, height } = page.getSize();
    const font = await mergedDoc.embedFont(StandardFonts.HelveticaBold);
    const fontSize = 8.5;
    const textWidth = font.widthOfTextAtSize(label, fontSize);
    const boxW = Math.min(width - 40, textWidth + 16);
    const boxH = 18;
    const x = 20;
    const y = height - boxH - 12;
    page.drawRectangle({
      x,
      y,
      width: boxW,
      height: boxH,
      color: rgb(0.94, 0.96, 1),
      borderColor: rgb(0.23, 0.44, 0.78),
      borderWidth: 0.8,
    });
    page.drawText(label, {
      x: x + 8,
      y: y + 5.5,
      size: fontSize,
      font,
      color: rgb(0.08, 0.22, 0.45),
    });
  }

  async function drawMissingNoticesOnPage(pageIndex: number, labels: string[]) {
    if (pageIndex < 0 || pageIndex >= mergedDoc.getPageCount() || labels.length === 0) return;
    const page = mergedDoc.getPage(pageIndex);
    const { width } = page.getSize();
    const font = await mergedDoc.embedFont(StandardFonts.HelveticaBold);
    const boxWidth = width - 80;
    const x = 40;
    let y = 420;
    for (const label of labels) {
      const boxHeight = 32;
      if (y - boxHeight < 40) break;
      page.drawRectangle({
        x,
        y: y - boxHeight,
        width: boxWidth,
        height: boxHeight,
        color: rgb(1, 0.96, 0.96),
        borderColor: rgb(0.996, 0.698, 0.698),
        borderWidth: 1,
      });
      const fontSize = 9.5;
      const textWidth = font.widthOfTextAtSize(label, fontSize);
      const tx = Math.max(x + 10, x + (boxWidth - textWidth) / 2);
      page.drawText(label, {
        x: tx,
        y: y - boxHeight + 11,
        size: fontSize,
        font,
        color: rgb(0.608, 0.173, 0.173),
      });
      y -= boxHeight + 8;
    }
  }

  // 1. COVER PAGE & TABLE OF CONTENTS
  const headerContent: any[] = [
    { text: 'P P SAVANI UNIVERSITY', fontSize: 24, bold: true, alignment: 'center', margin: [0, 35, 0, 8] },
    { text: `(${schoolName})`, fontSize: 16, bold: true, alignment: 'center', margin: [0, 0, 0, 24] },
    hasLogo
      ? { image: 'logo', fit: [200, 80], alignment: 'center', margin: [0, 0, 0, 30] }
      : { text: '', margin: [0, 20, 0, 20] },
    { text: deptName, fontSize: 16, bold: true, alignment: 'center', margin: [0, 0, 0, 36] },
    { text: 'Faculty Name', fontSize: 13, bold: true, alignment: 'center', margin: [0, 0, 0, 4] },
    { text: facultyName, fontSize: 16, bold: true, alignment: 'center', margin: [0, 0, 0, 36] },
    { text: 'Subject', fontSize: 13, bold: true, alignment: 'center', margin: [0, 0, 0, 4] },
    { text: code, fontSize: 16, bold: true, alignment: 'center', margin: [0, 0, 0, 4] },
    { text: title, fontSize: 18, bold: true, alignment: 'center', margin: [0, 0, 0, 4] },
    { text: '(Course File)', fontSize: 14, bold: true, alignment: 'center', margin: [0, 0, 0, 0] },

    { text: '', pageBreak: 'before' },
    buildPageHeader(schoolName, hasLogo, hasSchoolLogo),
    { text: 'Table of Content', fontSize: 18, bold: true, alignment: 'center', margin: [0, 8, 0, 16] },
    {
      table: {
        headerRows: 1,
        widths: [60, '*'],
        body: [
          [
            { text: 'Sr. No.', bold: true, alignment: 'center', fillColor: '#f5f5f5' },
            { text: 'Content', bold: true, alignment: 'left', fillColor: '#f5f5f5' }
          ],
          ...CHECKLIST_ITEMS.map((item) => [
            { text: String(item.index), alignment: 'center', fontSize: 10 },
            { text: item.name, fontSize: 10 }
          ])
        ]
      },
      layout: {
        hLineWidth: () => 1,
        vLineWidth: () => 1,
        hLineColor: () => '#000000',
        vLineColor: () => '#000000',
        paddingLeft: () => 8,
        paddingRight: () => 8,
        paddingTop: () => 4,
        paddingBottom: () => 4
      }
    }
  ];

  const pendingPdfMakeContent: any[] = [...headerContent];

  const flushPendingPdfMake = async () => {
    if (pendingPdfMakeContent.length > 0) {
      await appendPdfMakeDoc(pendingPdfMakeContent);
      pendingPdfMakeContent.length = 0;
    }
  };

  // 2. PROCESS EACH CHECKLIST ITEM SEQUENTIALLY (FETCH ONE FILE AT A TIME TO MINIMIZE MEMORY)
  for (const item of CHECKLIST_ITEMS) {
    const db = dbi(item.index);
    const sb = subs(item.index);
    const entries = collectUniqueEntries(db, sb, item.index, subject, cf);
    const dbHasRealFile = Boolean(db?.fileName && !String(db.fileName).toLowerCase().endsWith('structured-data.json'));
    const isUploaded = Boolean(db?.status === 'UPLOADED' || dbHasRealFile || db?.fileUrl || db?.sharedFileUrl || entries.length > 0);

    const itemDividerContent: any[] = [
      {
        text: item.name.toUpperCase(),
        fontSize: 22,
        bold: true,
        alignment: 'center',
        margin: [0, 260, 0, 0],
        ...(pendingPdfMakeContent.length > 0 ? { pageBreak: 'before' } : {}),
      }
    ];

    const structuredContent: any[] = [];
    const wideStructuredChunks: Array<{ orientation: 'portrait' | 'landscape'; content: any[] }> = [];
    let hasStructuredContent = false;

    if (item.index === 1) {
      const item1Sub = subs(1);
      if (item1Sub) {
        const subKeys = ['vision', 'mission', 'deptVision', 'deptMission', 'peo', 'pso', 'po'] as const;
        const hasText = subKeys.some((sk) => item1Sub[sk]?.textContent?.trim());
        const customSecs: any[] = Array.isArray(item1Sub.customSections) ? item1Sub.customSections : [];
        const hasCustomText = customSecs.some((s: any) => s?.textContent?.trim());
        if (hasText || hasCustomText) {
          hasStructuredContent = true;
          subKeys.forEach((sk) => {
            const text = item1Sub[sk]?.textContent;
            if (!text?.trim()) return;
            const lines = decodeHtmlEntities(text).split('\n').map((l: string) => l.trim()).filter(Boolean);
            const isMission = sk === 'mission';
            const isDeptVision = sk === 'deptVision';
            const isDeptMission = sk === 'deptMission';
            const isPeo = sk === 'peo';
            const isPso = sk === 'pso';
            const isPo = sk === 'po';

            let col1Header = '';
            let col2Header = '';
            let prefix = '';

            if (isPeo) {
              col1Header = 'PEO No';
              col2Header = 'PROGRAMME EDUCATIONAL OBJECTIVES';
              prefix = 'PEO ';
            } else if (isPso) {
              col1Header = 'PSO No';
              col2Header = 'PROGRAMME SPECIFIC OUTCOMES (PSO)';
              prefix = 'PSO ';
            } else if (isPo) {
              col1Header = 'PO No';
              col2Header = 'PROGRAMME OUTCOMES';
              prefix = 'PO ';
            } else if (isMission) {
              col2Header = 'INSTITUTE MISSION';
            } else if (isDeptVision) {
              col2Header = 'DEPARTMENT VISION';
            } else if (isDeptMission) {
              col2Header = 'DEPARTMENT MISSION';
            } else {
              col2Header = 'INSTITUTE VISION';
            }

            if (isPeo || isPso || isPo) {
              const rows = lines.map((line: string, idx: number) => {
                const cleanText = line.replace(/^(PEO|PSO|PO|\d+)[\s\d\.\:]*/i, '').trim() || line;
                return [
                  { text: `${prefix}${idx + 1}`, bold: true, alignment: 'center', fontSize: 10 },
                  { text: cleanText, fontSize: 10, alignment: 'justify' }
                ];
              });

              structuredContent.push({
                margin: [0, 0, 0, 14],
                table: {
                  headerRows: 1,
                  dontBreakRows: true,
                  keepWithHeaderRows: 1,
                  widths: [70, '*'],
                  body: [
                    [
                      { text: col1Header, bold: true, alignment: 'center', fillColor: '#d9ead3', fontSize: 10 },
                      { text: col2Header, bold: true, alignment: 'left', fillColor: '#d9ead3', fontSize: 10 }
                    ],
                    ...rows
                  ]
                },
                layout: standardTableLayout
              });
            } else if (isMission || isDeptMission) {
              // Always numbered rows for mission sections
              const rows = lines.map((line: string, idx: number) => {
                const cleanText = line.replace(/^\d+[\.\)]\s*/, '').trim() || line;
                return [
                  { text: `${idx + 1}.`, bold: true, alignment: 'center', fontSize: 10 },
                  { text: cleanText, fontSize: 10, alignment: 'justify' }
                ];
              });
              structuredContent.push({
                margin: [0, 0, 0, 14],
                table: {
                  headerRows: 1,
                  dontBreakRows: true,
                  keepWithHeaderRows: 1,
                  widths: [40, '*'],
                  body: [
                    [
                      { text: col2Header, colSpan: 2, bold: true, alignment: 'center', fillColor: '#d9ead3', fontSize: 10 },
                      {}
                    ],
                    ...rows
                  ]
                },
                layout: standardTableLayout
              });
            } else if (lines.length > 1) {
              // Multi-line plain sections use numbered rows
              const rows = lines.map((line: string, idx: number) => {
                const cleanText = line.replace(/^\d+[\.\)]\s*/, '').trim() || line;
                return [
                  { text: `${idx + 1}.`, bold: true, alignment: 'center', fontSize: 10 },
                  { text: cleanText, fontSize: 10, alignment: 'justify' }
                ];
              });
              structuredContent.push({
                margin: [0, 0, 0, 14],
                table: {
                  headerRows: 1,
                  dontBreakRows: true,
                  keepWithHeaderRows: 1,
                  widths: [40, '*'],
                  body: [
                    [
                      { text: col2Header, colSpan: 2, bold: true, alignment: 'center', fillColor: '#d9ead3', fontSize: 10 },
                      {}
                    ],
                    ...rows
                  ]
                },
                layout: standardTableLayout
              });
            } else {
              structuredContent.push({
                margin: [0, 0, 0, 14],
                table: {
                  headerRows: 1,
                  dontBreakRows: true,
                  keepWithHeaderRows: 1,
                  widths: ['*'],
                  body: [
                    [{ text: col2Header, bold: true, alignment: 'center', fillColor: '#d9ead3', fontSize: 10 }],
                    [{ text: decodeHtmlEntities(text), fontSize: 10, alignment: 'justify', margin: [4, 4, 4, 4] }]
                  ]
                },
                layout: standardTableLayout
              });
            }
          });

          // Custom sections
          const customSections = Array.isArray(item1Sub.customSections) ? item1Sub.customSections : [];
          customSections.forEach((sec: any) => {
            if (!sec?.textContent?.trim()) return;
            const secLines = decodeHtmlEntities(sec.textContent).split('\n').map((l: string) => l.trim()).filter(Boolean);
            const secTitle = decodeHtmlEntities(sec.title || 'Custom Section').toUpperCase();
            if (secLines.length > 1) {
              const rows = secLines.map((line: string, idx: number) => {
                const cleanText = line.replace(/^\d+[\.\)]\s*/, '').trim() || line;
                return [
                  { text: `${idx + 1}.`, bold: true, alignment: 'center', fontSize: 10 },
                  { text: cleanText, fontSize: 10, alignment: 'justify' }
                ];
              });
              structuredContent.push({
                margin: [0, 0, 0, 14],
                table: {
                  headerRows: 1,
                  dontBreakRows: true,
                  keepWithHeaderRows: 1,
                  widths: [40, '*'],
                  body: [
                    [{ text: secTitle, colSpan: 2, bold: true, alignment: 'center', fillColor: '#d9ead3', fontSize: 10 }, {}],
                    ...rows
                  ]
                },
                layout: standardTableLayout
              });
            } else {
              structuredContent.push({
                margin: [0, 0, 0, 14],
                table: {
                  headerRows: 1,
                  dontBreakRows: true,
                  keepWithHeaderRows: 1,
                  widths: ['*'],
                  body: [
                    [{ text: secTitle, bold: true, alignment: 'center', fillColor: '#d9ead3', fontSize: 10 }],
                    [{ text: sec.textContent, fontSize: 10, alignment: 'justify', margin: [4, 4, 4, 4] }]
                  ]
                },
                layout: standardTableLayout
              });
            }
          });
        }
      }
    } else if (item.index === 4) {
      const item4Sub = subs(4);
      const students = item4Sub?.students;
      if (Array.isArray(students) && students.length > 0) {
        hasStructuredContent = true;
        structuredContent.push({
          margin: [0, 0, 0, 14],
          table: {
            headerRows: 1,
            dontBreakRows: true,
            keepWithHeaderRows: 1,
            widths: [30, '*', 120, 60],
            body: [
              [
                { text: 'Sr No', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 10 },
                { text: 'Student Name', bold: true, alignment: 'left', fillColor: '#f5f5f5', fontSize: 10 },
                { text: 'Enrolment Number', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 10 },
                { text: 'Batch', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 10 }
              ],
              ...students.map((st: any, i: number) => [
                { text: String(i + 1), alignment: 'center', fontSize: 9.5 },
                { text: st.name || st.studentName || '—', fontSize: 9.5 },
                { text: st.enrolmentNumber || st.rollNo || '—', alignment: 'center', fontSize: 9.5 },
                { text: st.batch || 'A', alignment: 'center', fontSize: 9.5 }
              ])
            ]
          },
          layout: standardTableLayout
        });
      }
    } else if (item.index === 8) {
      const item4Sub = subs(4);
      let item4Students: any[] = [];
      if (item4Sub) {
        item4Students = Array.isArray(item4Sub.students) ? item4Sub.students : (Array.isArray(item4Sub) ? item4Sub : []);
      }
      const item8Sub = subs(8);
      const rawStudents = item8Sub?.students || item8Sub?.rows || item8Sub?.item8Rows || [];
      const studentsMap = new Map<string, any>();
      item4Students.forEach((s: any) => {
        const id = s.id || s.studentId || s.enrolmentNumber;
        if (id) {
          studentsMap.set(id, {
            studentId: id,
            name: s.name || s.studentName || '—',
            enrolmentNumber: s.enrolmentNumber || s.rollNo || '—',
            batch: s.batch || 'A',
            practicals: {},
            termWork: 0,
            internalViva: 0,
            esePerformance: 0,
            eseExternalViva: 0
          });
        }
      });
      rawStudents.forEach((s: any) => {
        const id = s.studentId || s.id || s.enrolmentNumber;
        if (id) {
          const existing = studentsMap.get(id) || {
            studentId: id,
            name: s.name || s.studentName || '—',
            enrolmentNumber: s.enrolmentNumber || s.rollNo || '—',
            batch: s.batch || 'A'
          };
          studentsMap.set(id, {
            ...existing,
            name: s.name || existing.name,
            enrolmentNumber: s.enrolmentNumber || existing.enrolmentNumber,
            batch: s.batch || existing.batch,
            practicals: s.practicals || existing.practicals || {},
            termWork: s.termWork ?? existing.termWork ?? 0,
            internalViva: s.internalViva ?? existing.internalViva ?? 0,
            esePerformance: s.esePerformance ?? existing.esePerformance ?? 0,
            eseExternalViva: s.eseExternalViva ?? s.eseViva ?? existing.eseExternalViva ?? 0
          });
        }
      });
      const studentRows = Array.from(studentsMap.values());
      const numP = Number(item8Sub?.numPracticals) || 4;

      if (studentRows.length > 0) {
        hasStructuredContent = true;
        const is21Landscape = numP > 4;
        const pColWidth = numP >= 8 ? 22 : 25;
        const pFontSize = numP >= 8 ? 7.5 : 8;
        const sec21Widths = [26, '*', 76, ...Array.from({ length: numP }, () => pColWidth), 36, 36];

        wideStructuredChunks.push({
          orientation: is21Landscape ? 'landscape' : 'portrait',
          content: [
            { text: `${item.index}. ${item.name.toUpperCase()}`, fontSize: 12, bold: true, decoration: 'underline', margin: [0, 0, 0, 8] },
            { text: 'CE — Continuous Evaluation (Laboratory)', fontSize: 11, bold: true, color: '#1e293b', margin: [0, 2, 0, 6] },
            { text: '2.1 Practical Marks Table (Out of 10 per Practical) (Term Work)', fontSize: 9.5, bold: true, margin: [0, 2, 0, 4] },
            {
              margin: [0, 0, 0, 12],
              table: {
                headerRows: 1,
                dontBreakRows: true,
                keepWithHeaderRows: 1,
                widths: sec21Widths,
                body: [
                  [
                    { text: 'Batch', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: pFontSize },
                    { text: 'Student Name', bold: true, alignment: 'left', fillColor: '#f5f5f5', fontSize: pFontSize },
                    { text: 'Enrolment No', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: pFontSize },
                    ...Array.from({ length: numP }, (_, i) => ({ text: `P${i + 1}`, bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: pFontSize })),
                    { text: 'Avg 10', bold: true, alignment: 'center', fillColor: '#e0f2fe', fontSize: pFontSize },
                    { text: 'Avg 20', bold: true, alignment: 'center', fillColor: '#fef3c7', fontSize: pFontSize }
                  ],
                  ...studentRows.map((st: any) => {
                    const { avg10, avg20 } = calcStudentAverages(st, numP);
                    const pCols = Array.from({ length: numP }, (_, pi) => ({
                      text: String(st.practicals?.[`P${pi + 1}`] ?? 0),
                      alignment: 'center',
                      fontSize: pFontSize
                    }));
                    return [
                      { text: st.batch || 'A', alignment: 'center', fontSize: pFontSize },
                      { text: st.name || '—', alignment: 'left', fontSize: pFontSize },
                      { text: st.enrolmentNumber || '—', alignment: 'center', fontSize: pFontSize },
                      ...pCols,
                      { text: String(avg10), bold: true, color: '#0284c7', alignment: 'center', fontSize: pFontSize },
                      { text: String(avg20), bold: true, color: '#b45309', alignment: 'center', fontSize: pFontSize }
                    ];
                  })
                ]
              },
              layout: compactTableLayout
            }
          ]
        });

        wideStructuredChunks.push({
          orientation: 'portrait',
          content: [
            { text: '2.2 Practicals Auto-Generated 4-Criteria Breakdown Table', fontSize: 9.5, bold: true, margin: [0, 4, 0, 4] },
            {
              margin: [0, 0, 0, 12],
              table: {
                headerRows: 1,
                dontBreakRows: true,
                keepWithHeaderRows: 1,
                widths: [26, '*', 76, 36, 36, 36, 36, 36],
                body: [
                  [
                    { text: 'Batch', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Student Name', bold: true, alignment: 'left', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Enrolment No', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'A (Und.)', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'B (Perf.)', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'C (Rec.)', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'D (Viva)', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Total', bold: true, alignment: 'center', fillColor: '#fef3c7', fontSize: 8 }
                  ],
                  ...studentRows.map((st: any) => {
                    const { avg20 } = calcStudentAverages(st, numP);
                    const bd = generateBreakdown(avg20, `${st.studentId}-ce-prac`);
                    return [
                      { text: st.batch || 'A', alignment: 'center', fontSize: 8 },
                      { text: st.name || '—', alignment: 'left', fontSize: 8 },
                      { text: st.enrolmentNumber || '—', alignment: 'center', fontSize: 8 },
                      { text: String(bd.a), alignment: 'center', fontSize: 8 },
                      { text: String(bd.b), alignment: 'center', fontSize: 8 },
                      { text: String(bd.c), alignment: 'center', fontSize: 8 },
                      { text: String(bd.d), alignment: 'center', fontSize: 8 },
                      { text: String(bd.total), bold: true, color: '#0f766e', alignment: 'center', fontSize: 8 }
                    ];
                  })
                ]
              },
              layout: compactTableLayout
            },
            { text: '2.3 Internal Viva Evaluation & Auto-Breakdown (Score out of 20)', fontSize: 9.5, bold: true, margin: [0, 4, 0, 4] },
            {
              margin: [0, 0, 0, 12],
              table: {
                headerRows: 1,
                dontBreakRows: true,
                keepWithHeaderRows: 1,
                widths: [26, '*', 76, 46, 26, 26, 26, 26, 36],
                body: [
                  [
                    { text: 'Batch', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Student Name', bold: true, alignment: 'left', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Enrollment No.', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Int Viva (20)', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'A', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'B', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'C', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'D', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Total', bold: true, alignment: 'center', fillColor: '#fef3c7', fontSize: 8 }
                  ],
                  ...studentRows.map((st: any) => {
                    const mark = st.internalViva ?? 0;
                    const bd = generateBreakdown(mark, `${st.studentId}-ce-iv`);
                    const enrol = st.enrolmentNumber && st.enrolmentNumber !== '—' && String(st.enrolmentNumber).trim() ? st.enrolmentNumber : '-';
                    return [
                      { text: st.batch || 'A', alignment: 'center', fontSize: 8 },
                      { text: st.name || '—', alignment: 'left', fontSize: 8 },
                      { text: enrol, alignment: 'center', fontSize: 8 },
                      { text: String(mark), bold: true, alignment: 'center', fontSize: 8 },
                      { text: String(bd.a), alignment: 'center', fontSize: 8 },
                      { text: String(bd.b), alignment: 'center', fontSize: 8 },
                      { text: String(bd.c), alignment: 'center', fontSize: 8 },
                      { text: String(bd.d), alignment: 'center', fontSize: 8 },
                      { text: String(bd.total), bold: true, color: '#0f766e', alignment: 'center', fontSize: 8 }
                    ];
                  })
                ]
              },
              layout: compactTableLayout
            },
            { text: 'ESE — End Semester Exam (Laboratory)', fontSize: 11, bold: true, color: '#1e293b', margin: [0, 8, 0, 6] },
            { text: '3.1 Performance / Quiz Evaluation & Auto-Breakdown (Score out of 30)', fontSize: 9.5, bold: true, margin: [0, 2, 0, 4] },
            {
              margin: [0, 0, 0, 12],
              table: {
                headerRows: 1,
                dontBreakRows: true,
                keepWithHeaderRows: 1,
                widths: [26, '*', 76, 48, 26, 26, 26, 26, 36],
                body: [
                  [
                    { text: 'Batch', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Student Name', bold: true, alignment: 'left', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Enrollment No.', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Perf/Quiz (30)', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'A', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'B', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'C', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'D', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Total', bold: true, alignment: 'center', fillColor: '#fef3c7', fontSize: 8 }
                  ],
                  ...studentRows.map((st: any) => {
                    const mark = st.esePerformance ?? 0;
                    const bd = generateBreakdown(mark, `${st.studentId}-ese-pq`, 30);
                    const enrol = st.enrolmentNumber && st.enrolmentNumber !== '—' && String(st.enrolmentNumber).trim() ? st.enrolmentNumber : '-';
                    return [
                      { text: st.batch || 'A', alignment: 'center', fontSize: 8 },
                      { text: st.name || '—', alignment: 'left', fontSize: 8 },
                      { text: enrol, alignment: 'center', fontSize: 8 },
                      { text: String(mark), bold: true, alignment: 'center', fontSize: 8 },
                      { text: String(bd.a), alignment: 'center', fontSize: 8 },
                      { text: String(bd.b), alignment: 'center', fontSize: 8 },
                      { text: String(bd.c), alignment: 'center', fontSize: 8 },
                      { text: String(bd.d), alignment: 'center', fontSize: 8 },
                      { text: String(bd.total), bold: true, color: '#15803d', alignment: 'center', fontSize: 8 }
                    ];
                  })
                ]
              },
              layout: compactTableLayout
            },
            { text: '3.2 External Viva Evaluation & Auto-Breakdown (Score out of 30)', fontSize: 9.5, bold: true, margin: [0, 4, 0, 4] },
            {
              margin: [0, 0, 0, 12],
              table: {
                headerRows: 1,
                dontBreakRows: true,
                keepWithHeaderRows: 1,
                widths: [26, '*', 76, 48, 26, 26, 26, 26, 36],
                body: [
                  [
                    { text: 'Batch', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Student Name', bold: true, alignment: 'left', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Enrollment No.', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Ext Viva (30)', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'A', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'B', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'C', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'D', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8 },
                    { text: 'Total', bold: true, alignment: 'center', fillColor: '#fef3c7', fontSize: 8 }
                  ],
                  ...studentRows.map((st: any) => {
                    const mark = st.eseExternalViva ?? st.eseViva ?? 0;
                    const bd = generateBreakdown(mark, `${st.studentId}-ese-ev`, 30);
                    const enrol = st.enrolmentNumber && st.enrolmentNumber !== '—' && String(st.enrolmentNumber).trim() ? st.enrolmentNumber : '-';
                    return [
                      { text: st.batch || 'A', alignment: 'center', fontSize: 8 },
                      { text: st.name || '—', alignment: 'left', fontSize: 8 },
                      { text: enrol, alignment: 'center', fontSize: 8 },
                      { text: String(mark), bold: true, alignment: 'center', fontSize: 8 },
                      { text: String(bd.a), alignment: 'center', fontSize: 8 },
                      { text: String(bd.b), alignment: 'center', fontSize: 8 },
                      { text: String(bd.c), alignment: 'center', fontSize: 8 },
                      { text: String(bd.d), alignment: 'center', fontSize: 8 },
                      { text: String(bd.total), bold: true, color: '#15803d', alignment: 'center', fontSize: 8 }
                    ];
                  })
                ]
              },
              layout: compactTableLayout
            }
          ]
        });
      }
    } else if (item.index === 9) {
      const item9Sub = subs(9);
      const students = item9Sub?.students || [];
      const criteria = item9Sub?.criteria || [
        { id: 'internal-1', label: 'Internal 1' },
        { id: 'internal-2', label: 'Internal 2' }
      ];

      if (students.length > 0) {
        hasStructuredContent = true;
        const is9Landscape = criteria.length > 5;
        const crFontSize = criteria.length > 5 ? 8 : 8.5;
        const crHeaders = criteria.map((cr: any) => ({
          text: cr.label,
          bold: true,
          alignment: 'center',
          fillColor: '#f5f5f5',
          fontSize: crFontSize
        }));
        const crWidths = criteria.map(() => (criteria.length > 5 ? 46 : 50));

        wideStructuredChunks.push({
          orientation: is9Landscape ? 'landscape' : 'portrait',
          content: [
            { text: `${item.index}. ${item.name.toUpperCase()}`, fontSize: 12, bold: true, decoration: 'underline', margin: [0, 0, 0, 10] },
            {
              margin: [0, 0, 0, 14],
              table: {
                headerRows: 1,
                dontBreakRows: true,
                keepWithHeaderRows: 1,
                widths: [24, 78, '*', ...crWidths],
                body: [
                  [
                    { text: 'Sr', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: crFontSize },
                    { text: 'Enrolment No', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: crFontSize },
                    { text: 'Student Name', bold: true, alignment: 'left', fillColor: '#f5f5f5', fontSize: crFontSize },
                    ...crHeaders
                  ],
                  ...students.map((st: any, i: number) => {
                    const crCols = criteria.map((cr: any) => ({
                      text: String(st.marks?.[cr.id] ?? '—'),
                      alignment: 'center',
                      fontSize: crFontSize
                    }));
                    return [
                      { text: String(i + 1), alignment: 'center', fontSize: crFontSize },
                      { text: st.enrolmentNumber || st.studentId || '—', alignment: 'center', fontSize: crFontSize },
                      { text: st.name || st.studentName || '—', alignment: 'left', fontSize: crFontSize },
                      ...crCols
                    ];
                  })
                ]
              },
              layout: compactTableLayout
            }
          ]
        });
      }
    } else if (item.index === 11 || item.index === 12) {
      const itemSub = subs(item.index);
      const students = itemSub?.students || [];
      if (students.length > 0) {
        hasStructuredContent = true;
        const qKeys = Object.keys(students[0] || {}).filter((k) => /^q\d+$/i.test(k));
        const isWideMarks = qKeys.length > 6;
        const qFontSize = isWideMarks ? 8 : 8.5;
        const qHeaders = qKeys.map((q) => ({
          text: q.toUpperCase(),
          bold: true,
          alignment: 'center',
          fillColor: '#f5f5f5',
          fontSize: qFontSize
        }));
        const qWidths = qKeys.map(() => (isWideMarks ? 30 : 34));

        wideStructuredChunks.push({
          orientation: isWideMarks ? 'landscape' : 'portrait',
          content: [
            { text: `${item.index}. ${item.name.toUpperCase()}`, fontSize: 12, bold: true, decoration: 'underline', margin: [0, 0, 0, 10] },
            {
              margin: [0, 0, 0, 14],
              table: {
                headerRows: 1,
                dontBreakRows: true,
                keepWithHeaderRows: 1,
                widths: [24, 78, '*', ...qWidths, 38],
                body: [
                  [
                    { text: 'Sr', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: qFontSize },
                    { text: 'Enrolment No', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: qFontSize },
                    { text: 'Student Name', bold: true, alignment: 'left', fillColor: '#f5f5f5', fontSize: qFontSize },
                    ...qHeaders,
                    { text: 'Total', bold: true, alignment: 'center', fillColor: '#fef3c7', fontSize: qFontSize }
                  ],
                  ...students.map((st: any, i: number) => {
                    const qCols = qKeys.map((q) => ({
                      text: String(st[q] ?? '—'),
                      alignment: 'center',
                      fontSize: qFontSize
                    }));
                    return [
                      { text: String(i + 1), alignment: 'center', fontSize: qFontSize },
                      { text: st.enrolmentNumber || st.studentId || '—', alignment: 'center', fontSize: qFontSize },
                      { text: st.name || st.studentName || '—', alignment: 'left', fontSize: qFontSize },
                      ...qCols,
                      { text: String(st.total ?? '—'), bold: true, alignment: 'center', fontSize: qFontSize }
                    ];
                  })
                ]
              },
              layout: compactTableLayout
            }
          ]
        });
      }
    } else if (item.index === 15) {
      const item15Sub = subs(15);
      const students15 = Array.isArray(item15Sub?.students) ? item15Sub.students : [];
      if (students15.length > 0) {
        hasStructuredContent = true;
        wideStructuredChunks.push({
          orientation: 'portrait',
          content: [
            { text: `${item.index}. ${item.name.toUpperCase()} — GRADE SHEET & RESULT ANALYSIS`, fontSize: 12, bold: true, decoration: 'underline', margin: [0, 0, 0, 10] },
            {
              margin: [0, 0, 0, 14],
              table: {
                headerRows: 1,
                dontBreakRows: true,
                keepWithHeaderRows: 1,
                widths: [26, 86, '*', 38, 48],
                body: [
                  [
                    { text: 'Sr', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8.5 },
                    { text: 'Enrolment No', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8.5 },
                    { text: 'Student Name', bold: true, alignment: 'left', fillColor: '#f5f5f5', fontSize: 8.5 },
                    { text: 'Batch', bold: true, alignment: 'center', fillColor: '#f5f5f5', fontSize: 8.5 },
                    { text: 'Grade', bold: true, alignment: 'center', fillColor: '#fef3c7', fontSize: 8.5 }
                  ],
                  ...students15.map((st: any, i: number) => [
                    { text: String(i + 1), alignment: 'center', fontSize: 8.5 },
                    { text: st.enrolmentNumber || st.studentId || '—', alignment: 'center', fontSize: 8.5 },
                    { text: st.name || st.studentName || '—', alignment: 'left', fontSize: 8.5 },
                    { text: st.batch || 'A', alignment: 'center', fontSize: 8.5 },
                    { text: String(st.theoryGrade ?? st.grade ?? '—'), bold: true, alignment: 'center', fontSize: 8.5 }
                  ])
                ]
              },
              layout: compactTableLayout
            }
          ]
        });
      }
    }

    const streamAndReleaseEntries = async (targetPageIdxForFailure: number) => {
      const failedLabels: string[] = [];
      for (const e of entries) {
        let res: ResolvedFileResult | null = await resolveBufferFromUrl(e.url, e.fileName, options?.oidcToken);
        if (res?.buffer) {
          const beforePage = mergedDoc.getPageCount();
          await appendRawBuffers(item.index, item.name, [{ buffer: res.buffer, fileName: res.fileName }]);
          if (e.label && mergedDoc.getPageCount() > beforePage) {
            await drawTeacherLabelOnPage(beforePage, e.label);
          }
          res.buffer = null;
        } else {
          const fname = sanitizeDisplayFileName(e.fileName || db?.fileName || sb?.fileName, item.name);
          const reason = res?.error || 'Failed to retrieve file';
          console.warn(`[merged-pdf] Item #${item.index} (${item.name}) failed file:`, { fileName: fname, url: e.url, reason });
          attachmentsReport.push({ itemIndex: item.index, itemName: item.name, fileName: fname, status: 'failed', kind: 'missing', reason });
          failedLabels.push(`${fname} - File not available. Please re-upload.`);
        }
        res = null;
      }
      if (failedLabels.length > 0) {
        await drawMissingNoticesOnPage(targetPageIdxForFailure, failedLabels);
      }
    };

    if (hasStructuredContent) {
      if (wideStructuredChunks.length > 0) {
        pendingPdfMakeContent.push(...itemDividerContent);
        await flushPendingPdfMake();
        for (const chunk of wideStructuredChunks) {
          await appendPdfMakeDoc(chunk.content, chunk.orientation, true);
        }
      } else {
        pendingPdfMakeContent.push(
          ...itemDividerContent,
          { text: '', pageBreak: 'before' },
          buildPageHeader(schoolName, hasLogo, hasSchoolLogo),
          {
            text: `${item.index}. ${item.name.toUpperCase()}`,
            fontSize: 12,
            bold: true,
            decoration: 'underline',
            margin: [0, 0, 0, 14]
          },
          ...structuredContent
        );
        await flushPendingPdfMake();
      }
      if (entries.length > 0) {
        const lastContentPageIdx = mergedDoc.getPageCount() - 1;
        await streamAndReleaseEntries(lastContentPageIdx);
      }
    } else if (isUploaded) {
      if (entries.length > 0) {
        pendingPdfMakeContent.push(...itemDividerContent);
        await flushPendingPdfMake();
        const dividerPageIdx = mergedDoc.getPageCount() - 1;
        await streamAndReleaseEntries(dividerPageIdx);
      } else {
        const fallbackName = sanitizeDisplayFileName(db?.fileName || sb?.fileName, item.name);
        attachmentsReport.push({ itemIndex: item.index, itemName: item.name, fileName: fallbackName, status: 'failed', kind: 'missing', reason: 'File not available' });
        pendingPdfMakeContent.push(
          ...itemDividerContent,
          { text: '', pageBreak: 'before' },
          buildPageHeader(schoolName, hasLogo, hasSchoolLogo),
          {
            text: `${item.index}. ${item.name.toUpperCase()}`,
            fontSize: 12,
            bold: true,
            decoration: 'underline',
            margin: [0, 0, 0, 14]
          },
          ...buildMissingNotice(item.name, fallbackName)
        );
      }
    } else {
      pendingPdfMakeContent.push(
        ...itemDividerContent,
        { text: '', pageBreak: 'before' },
        buildPageHeader(schoolName, hasLogo, hasSchoolLogo),
        {
          text: `${item.index}. ${item.name.toUpperCase()}`,
          fontSize: 12,
          bold: true,
          decoration: 'underline',
          margin: [0, 0, 0, 14]
        },
        {
          margin: [0, 20, 0, 0],
          table: {
            widths: ['*'],
            body: [
              [
                {
                  fillColor: '#fafafa',
                  margin: [10, 20, 10, 20],
                  stack: [
                    { text: 'Document not yet uploaded', bold: true, fontSize: 11, color: '#888888', alignment: 'center', margin: [0, 0, 0, 4] },
                    { text: item.name, fontSize: 9, color: '#aaaaaa', alignment: 'center' }
                  ]
                }
              ]
            ]
          },
          layout: {
            hLineWidth: () => 1,
            vLineWidth: () => 1,
            hLineColor: () => '#e0e0e0',
            vLineColor: () => '#e0e0e0'
          }
        }
      );
    }
  }

  await flushPendingPdfMake();

  const mergedBytes = await mergedDoc.save();
  return {
    buffer: Buffer.from(mergedBytes.buffer, mergedBytes.byteOffset, mergedBytes.byteLength),
    pageCount: mergedDoc.getPageCount(),
    attachments: attachmentsReport,
  };
}

/**
 * Kept for backwards compatibility if referenced elsewhere.
 */
export async function generatePdfBufferFromHtml(htmlContent: string): Promise<Buffer> {
  const docDef: any = {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 40],
    defaultStyle: { font: 'Roboto', fontSize: 11 },
    content: [{ text: 'Course File Document' }]
  };
  const doc = pdfmake.createPdf(docDef);
  return await doc.getBuffer();
}

export function renderCleanCourseFileHtml(cf: any, checklist: any[], subject?: any): string {
  const logoDataUri = getLogoBase64();
  
  const rawDept = cf.department || cf.faculty?.department || subject?.department || 'Computer Engineering';
  const deptName = rawDept.toLowerCase().startsWith('department of')
    ? rawDept
    : `Department of ${rawDept}`;

  const rawSchool = cf.school || cf.faculty?.school || subject?.school || 'School of Engineering';
  const schoolName = (rawSchool.toUpperCase() === 'SOE' || rawSchool === 'School of Engineering')
    ? 'School of Engineering'
    : rawSchool;

  const faculty = cf.facultyName || cf.faculty?.name || 'Faculty Member';
  const facultyName = (faculty.toLowerCase().startsWith('mr.') || faculty.toLowerCase().startsWith('dr.') || faculty.toLowerCase().startsWith('ms.') || faculty.toLowerCase().startsWith('prof.'))
    ? faculty
    : `Mr. ${faculty}`;

  const code = cf.courseCode || subject?.code || 'COURSE CODE';
  const title = cf.courseTitle || subject?.title || 'COURSE TITLE';

  const dbi = (idx: number) => checklist.find((c) => c.itemIndex === idx);
  const subs = (idx: number): any => {
    const it = dbi(idx);
    if (!it?.subItemsJson) return null;
    try { return JSON.parse(it.subItemsJson); } catch { return null; }
  };

  const item1Sub = subs(1);
  let item1Html = '';
  if (item1Sub) {
    const subKeys = ['vision', 'mission', 'deptVision', 'deptMission', 'peo', 'pso', 'po'] as const;
    subKeys.forEach((sk) => {
      const text = item1Sub[sk]?.textContent;
      if (!text?.trim()) return;
      const lines = text.split('\n').map((l: string) => l.trim()).filter(Boolean);
      const isMission = sk === 'mission';
            const isDeptVision = sk === 'deptVision';
            const isDeptMission = sk === 'deptMission';
            const isPeo = sk === 'peo';
            const isPso = sk === 'pso';
            const isPo = sk === 'po';

            let col1Header = '';
            let col2Header = '';
            let prefix = '';

            if (isPeo) {
              col1Header = 'PEO No';
              col2Header = 'PROGRAMME EDUCATIONAL OBJECTIVES';
              prefix = 'PEO ';
            } else if (isPso) {
              col1Header = 'PSO No';
              col2Header = 'PROGRAMME SPECIFIC OUTCOMES (PSO)';
              prefix = 'PSO ';
            } else if (isPo) {
              col1Header = 'PO No';
              col2Header = 'PROGRAMME OUTCOMES';
              prefix = 'PO ';
            } else if (isMission) {
              col2Header = 'INSTITUTE MISSION';
            } else if (isDeptVision) {
              col2Header = 'DEPARTMENT VISION';
            } else if (isDeptMission) {
              col2Header = 'DEPARTMENT MISSION';
            } else {
              col2Header = 'INSTITUTE VISION';
            }

      if (isPeo || isPso || isPo) {
        const rowsHtml = lines.map((line: string, idx: number) => {
          const cleanText = line.replace(/^(PEO|PSO|PO|\d+)[\s\d\.\:]*/i, '').trim() || line;
          return `
            <tr style="border-bottom: ${idx < lines.length - 1 ? '1px solid #000' : 'none'};">
              <td style="width: 90px; padding: 6px 10px; font-weight: bold; text-align: center; border-right: 1px solid #000; font-size: 13px; vertical-align: top;">
                ${prefix}${idx + 1}
              </td>
              <td style="padding: 6px 10px; font-size: 13px; line-height: 1.5; text-align: justify;">
                ${cleanText}
              </td>
            </tr>`;
        }).join('');

        item1Html += `
          <div style="margin-bottom: 24px;">
            <table style="width: 100%; border-collapse: collapse; border: 1px solid #000; font-family: 'Times New Roman', Times, serif;">
              <thead>
                <tr style="background-color: #d9ead3; border-bottom: 1px solid #000;">
                  <th style="width: 90px; padding: 6px 10px; font-weight: bold; font-size: 13px; text-align: center; border-right: 1px solid #000;">${col1Header}</th>
                  <th style="padding: 6px 10px; font-weight: bold; font-size: 13px; text-align: left;">${col2Header}</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>`;
      } else if (isMission || lines.length > 1) {
        const rowsHtml = lines.map((line: string, idx: number) => {
          const cleanText = line.replace(/^\d+[\.\)]\s*/, '').trim() || line;
          return `
            <tr style="border-bottom: ${idx < lines.length - 1 ? '1px solid #000' : 'none'};">
              <td style="width: 45px; padding: 6px 10px; font-weight: bold; text-align: center; border-right: 1px solid #000; font-size: 13px; vertical-align: top;">
                ${idx + 1}.
              </td>
              <td style="padding: 6px 10px; font-size: 13px; line-height: 1.5; text-align: justify;">
                ${cleanText}
              </td>
            </tr>`;
        }).join('');

        item1Html += `
          <div style="margin-bottom: 24px;">
            <table style="width: 100%; border-collapse: collapse; border: 1px solid #000; font-family: 'Times New Roman', Times, serif;">
              <thead>
                <tr style="background-color: #d9ead3; border-bottom: 1px solid #000;">
                  <th colSpan={2} style="padding: 6px 10px; font-weight: bold; font-size: 13px; text-transform: uppercase; text-align: center;">${col2Header}</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>`;
      } else {
        item1Html += `
          <div style="margin-bottom: 24px;">
            <table style="width: 100%; border-collapse: collapse; border: 1px solid #000; font-family: 'Times New Roman', Times, serif;">
              <thead>
                <tr style="background-color: #d9ead3; border-bottom: 1px solid #000;">
                  <th style="padding: 6px 10px; font-weight: bold; font-size: 13px; text-transform: uppercase; text-align: center;">${col2Header}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="padding: 10px; font-size: 13px; line-height: 1.5; white-space: pre-wrap; text-align: justify;">${text}</td>
                </tr>
              </tbody>
            </table>
          </div>`;
      }
    });
  }

  const pageHeaderHtml = `
    <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 24px; font-family: 'Times New Roman', Times, serif;">
      <div>
        ${logoDataUri ? `<img src="${logoDataUri}" alt="PPSU" style="height: 44px; max-width: 280px; object-fit: contain;" />` : `<div style="font-weight: bold; font-size: 16px;">P P SAVANI UNIVERSITY</div>`}
      </div>
      <div style="background-color: #4d8e28; color: #fff; padding: 6px 14px; border-radius: 4px 12px 4px 4px; font-weight: bold; font-size: 13px; letter-spacing: 0.5px; white-space: nowrap;">
        ${schoolName}
      </div>
    </div>`;

  const tocRowsHtml = CHECKLIST_ITEMS.map((item) => `
    <tr>
      <td style="border: 1px solid #000; padding: 6px 10px; text-align: center; font-size: 13px; width: 70px;">${item.index}</td>
      <td style="border: 1px solid #000; padding: 6px 10px; font-size: 13px;">${item.name}</td>
    </tr>
  `).join('');

  const sectionPagesHtml = CHECKLIST_ITEMS.map((item) => {
    let itemContentHtml = '';
    const db = dbi(item.index);
    if (item.index === 1) {
      itemContentHtml = db?.fileName
        ? `<div style="border: 1px solid #000; padding: 20px; text-align: center; border-radius: 4px; margin-top: 16px;">
            <div style="font-weight: bold; font-size: 14px; margin-bottom: 4px;">${db.fileName}</div>
            <div style="font-size: 12px; color: #555;">Uploaded Document Attachment</div>
           </div>`
        : (item1Html || `<div style="text-align: center; color: #777; padding: 40px 0;">— Content Pending —</div>`);
    } else {
      itemContentHtml = db?.fileName
        ? `<div style="border: 1px solid #000; padding: 20px; text-align: center; border-radius: 4px; margin-top: 16px;">
            <div style="font-weight: bold; font-size: 14px; margin-bottom: 4px;">${db.fileName}</div>
            <div style="font-size: 12px; color: #555;">Uploaded Document Attachment</div>
           </div>`
        : `<div style="text-align: center; color: #888; padding: 40px 0; border: 1px dashed #ccc; border-radius: 4px;">
            <div style="font-weight: bold;">Document not yet uploaded</div>
            <div style="font-size: 12px; margin-top: 4px;">${item.name}</div>
           </div>`;
    }

    return `
      <div class="page page-divider">
        <div style="font-weight: bold; font-size: 24px; text-transform: uppercase; letter-spacing: 0.5px; max-width: 85%; line-height: 1.5; font-family: 'Times New Roman', Times, serif;">
          ${item.name}
        </div>
      </div>

      <div class="page">
        ${pageHeaderHtml}
        <div style="font-weight: bold; font-size: 14px; text-decoration: underline; text-transform: uppercase; margin-bottom: 20px; letter-spacing: 0.3px;">
          ${item.index}. ${item.name}
        </div>
        ${itemContentHtml}
      </div>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Merged Course File</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body { margin: 0; padding: 0; background: #fff; font-family: 'Times New Roman', Times, serif; color: #000; }
    .page { width: 210mm; min-height: 297mm; padding: 20mm 20mm; margin: 0 auto; background: #fff; page-break-after: always; break-after: page; position: relative; }
    .page-divider { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
    .cover-page { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
  </style>
</head>
<body>
  <div class="page cover-page">
    <div style="font-weight: bold; font-size: 26px; letter-spacing: 1px; margin-bottom: 12px;">P P SAVANI UNIVERSITY</div>
    <div style="font-weight: bold; font-size: 18px; margin-bottom: 30px;">(${schoolName})</div>
    <div style="width: 130px; height: 130px; margin: 10px auto 35px auto; position: relative; overflow: hidden; border-radius: 50%;">
      ${logoDataUri ? `<img src="${logoDataUri}" alt="PPSU Seal" style="height: 130px; max-width: none; position: absolute; left: 0; top: 0;" />` : ''}
    </div>
    <div style="font-weight: bold; font-size: 18px; margin-bottom: 36px;">${deptName}</div>
    <div style="font-weight: bold; font-size: 16px; margin-bottom: 4px;">Faculty Name</div>
    <div style="font-weight: bold; font-size: 18px; margin-bottom: 36px;">${facultyName}</div>
    <div style="font-weight: bold; font-size: 16px; margin-bottom: 4px;">Subject</div>
    <div style="font-weight: bold; font-size: 18px; margin-bottom: 2px;">${code}</div>
    <div style="font-weight: bold; font-size: 20px; margin-bottom: 4px;">${title}</div>
    <div style="font-weight: bold; font-size: 16px;">(Course File)</div>
  </div>
  <div class="page">
    ${pageHeaderHtml}
    <div style="text-align: center; margin-bottom: 24px;">
      <div style="font-weight: bold; font-size: 20px;">Table of Content</div>
    </div>
    <table style="width: 100%; border-collapse: collapse; border: 1px solid #000; font-family: 'Times New Roman', Times, serif;">
      <thead>
        <tr style="background-color: #f5f5f5; border-bottom: 1px solid #000;">
          <th style="border: 1px solid #000; padding: 6px 10px; font-weight: bold; font-size: 13px; width: 70px; text-align: center;">Sr. No.</th>
          <th style="border: 1px solid #000; padding: 6px 10px; font-weight: bold; font-size: 13px; text-align: left;">Content</th>
        </tr>
      </thead>
      <tbody>
        ${tocRowsHtml}
      </tbody>
    </table>
  </div>
  ${sectionPagesHtml}
</body>
</html>`;
}
