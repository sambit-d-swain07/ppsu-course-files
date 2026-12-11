'use client';

import { useEffect, useRef, useState, use } from 'react';
import { Spinner, Alert, Button } from 'react-bootstrap';
import { generateWholeBreakdown, calcWholeStudentAverages } from '@/lib/rubric-math';

function sanitizeDisplayFileName(name?: string, fallback = 'Document'): string {
  const cleaned = String(name || '').trim();
  if (!cleaned || /^file_\d+/i.test(cleaned)) return fallback;
  return cleaned;
}

function InlineMissingFileNotice({ name, onRetry }: { name?: string; onRetry?: () => void }) {
  const displayName = sanitizeDisplayFileName(name);
  return (
    <div style={{ width: '100%', maxWidth: '860px', margin: '10px auto', padding: '12px 16px', background: '#fff5f5', border: '1px solid #feb2b2', borderRadius: '6px', textAlign: 'center', boxSizing: 'border-box' }}>
      <span style={{ fontWeight: 'bold', fontSize: '13px', color: '#9b2c2c' }}>
        {displayName} - File not available. Please re-upload.
      </span>
      {onRetry && (
        <Button size="sm" variant="outline-primary" className="ms-3" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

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

const TH: React.CSSProperties = { border: '1px solid #000', padding: '6px 10px', background: '#f5f5f5', fontWeight: 'bold', textAlign: 'center', fontSize: '12px' };
const TD: React.CSSProperties = { border: '1px solid #000', padding: '5px 10px', verticalAlign: 'middle', fontSize: '12px' };
const TDC: React.CSSProperties = { ...TD, textAlign: 'center' };
const TBLSTYLE: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontFamily: "'Times New Roman', Times, serif" };
const PAGE: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '50px 60px', minHeight: '1050px', pageBreakAfter: 'always', borderBottom: '1px solid #ddd', fontFamily: "'Times New Roman', Times, serif", color: '#000', background: '#fff' };
const RAW_PAGE: React.CSSProperties = { width: '100%', minHeight: '1050px', pageBreakAfter: 'always', borderBottom: '1px solid #ddd', background: '#fff', lineHeight: 0, padding: 0, margin: 0, boxSizing: 'border-box' };

/**
 * Rewrites private Vercel Blob URLs to go through /api/blob-proxy
 * so the browser never hits the blob store directly (which would 403).
 * Data URLs and legacy /api/upload/* URLs are returned unchanged.
 */
function toProxiedUrl(rawUrl?: string | null, download?: boolean, filename?: string): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  if (trimmed.includes('.blob.vercel-storage.com') || trimmed.includes('.vercel-storage.com')) {
    const params = new URLSearchParams({ url: trimmed });
    if (download) params.set('download', '1');
    if (filename) params.set('filename', filename);
    return `/api/blob-proxy?${params.toString()}`;
  }
  return trimmed;
}

function hashString(str: string) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function generateBreakdown(totalMark: number, _seedKey: string, maxMark = 20) {
  return generateWholeBreakdown(totalMark, maxMark);
}

function calcStudentAverages(row: any, numP: number) {
  return calcWholeStudentAverages(row, numP);
}

function PageHeader({ cf }: { cf: any }) {
  const schoolName = cf.school || cf.faculty?.school || 'School of Engineering';
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '2px solid #000', paddingBottom: '8px', marginBottom: '24px', fontFamily: "'Times New Roman', Times, serif" }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <img src="/PPSUNAACA+Logo.png" alt="PPSU" style={{ height: '42px', maxWidth: '280px', objectFit: 'contain' }} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
        <img src="/school-engineering-logo.png" alt={schoolName} style={{ height: '32px', width: 'auto', objectFit: 'contain' }} />
      </div>
    </div>
  );
}

function getAllUploadedFiles(db: any, sb: any, itemIndex?: number, subject?: any, cf?: any): { fileUrl: string; fileName?: string; label?: string }[] {
  const files: { fileUrl: string; fileName?: string; label?: string }[] = [];
  const hasStructuredTableData = (() => {
    if (!sb || typeof sb !== 'object') return false;
    if (itemIndex === 4) {
      return Array.isArray(sb.students) && sb.students.length > 0;
    }
    if (itemIndex === 8) {
      const hasBatches = Array.isArray(sb.batches) && sb.batches.length > 0;
      const hasBatchRows = sb.batchRows && Object.values(sb.batchRows).some((r: any) => Array.isArray(r) && r.length > 0);
      const hasStudents = Array.isArray(sb.students) && sb.students.length > 0;
      return hasBatches || hasBatchRows || hasStudents;
    }
    if (itemIndex === 9 || itemIndex === 15) {
      return Array.isArray(sb.students) && sb.students.length > 0;
    }
    return false;
  })();

  const add = (fUrl?: string, fName?: string, label?: string) => {
    if (fUrl && typeof fUrl === 'string' && fUrl.trim()) {
      let targetUrl = fUrl.trim();
      const lowerName = String(fName || '').trim().toLowerCase();
      const lowerUrl = targetUrl.toLowerCase();
      if (lowerName.endsWith('structured-data.json')) return;
      if (lowerUrl.startsWith('#') || lowerUrl.startsWith('inline://')) return;
      if (hasStructuredTableData) {
        if (
          lowerName.endsWith('.csv') ||
          lowerName.endsWith('.json') ||
          lowerUrl.endsWith('.csv') ||
          lowerUrl.includes('data:text/csv') ||
          (itemIndex === 15 && /\.(xlsx?|csv)(\?.*)?$/i.test(lowerName || lowerUrl))
        ) {
          return;
        }
      }
      if (targetUrl.startsWith('file_')) {
        targetUrl = `/api/upload/${targetUrl}`;
      }
      if (!files.some(f => f.fileUrl === targetUrl)) {
        files.push({ fileUrl: targetUrl, fileName: fName || 'Document', ...(label ? { label } : {}) });
      }
    }
  };

  if (itemIndex === 2) {
    const ctName = subject?.courseTeacher?.name || cf?.facultyName || cf?.faculty?.name || 'Course Teacher';
    const ctLabel = `Course Teacher: ${ctName}`;
    add(db?.fileUrl, db?.fileName, ctLabel);
    add(db?.sharedFileUrl, db?.sharedFileName, ctLabel);
    if (sb && typeof sb === 'object') {
      add(sb.fileUrl, sb.fileName, ctLabel);
      add(sb.sharedFileUrl, sb.sharedFileName, ctLabel);
      add(sb.timetable?.fileUrl, sb.timetable?.fileName, ctLabel);
      add(sb.file?.fileUrl, sb.file?.fileName, ctLabel);
    }
    const batchSubs: any[] = Array.isArray(db?.batchSubmissions) ? db.batchSubmissions : [];
    const batchTeachers: Record<string, string | undefined> = {
      A: subject?.labTeacherA?.name,
      B: subject?.labTeacherB?.name,
      C: subject?.labTeacherC?.name,
    };
    for (const batchCode of ['A', 'B', 'C']) {
      const matches = batchSubs.filter((b: any) => String(b?.batch || '').toUpperCase() === batchCode && b?.fileUrl);
      for (const b of matches) {
        const tName = batchTeachers[batchCode] || b.facultyName || `Batch ${batchCode}`;
        add(b.fileUrl, b.fileName, `Batch ${batchCode} Lab Teacher: ${tName}`);
      }
    }
    return files;
  }
  const scanFiles = (value: any, fallbackName?: string) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((entry) => scanFiles(entry, fallbackName));
      return;
    }

    add(value.fileUrl, value.fileName || value.name || value.title || fallbackName);

    Object.entries(value).forEach(([key, nested]) => {
      if (nested && typeof nested === 'object') {
        scanFiles(nested, key);
      }
    });
  };

  if (itemIndex === 11 || itemIndex === 12) {
    if (sb && typeof sb === 'object') {
      [sb.timetable, sb.questionPaper, sb.sampleAnswerSheet, sb.marksFile, sb.file].forEach((sf) => {
        if (sf && typeof sf === 'object') add(sf.fileUrl || sf.url, sf.fileName || sf.name);
      });
      if (Array.isArray(sb.additionalDocuments)) {
        sb.additionalDocuments.forEach((d: any) => {
          if (d && typeof d === 'object') add(d.fileUrl || d.url, d.fileName || d.name);
        });
      }
    }
    return files;
  }

  add(db?.fileUrl, db?.fileName);
  add(db?.sharedFileUrl, db?.sharedFileName);

  if (sb && typeof sb === 'object') {
    add(sb.fileUrl, sb.fileName);
    add(sb.file?.fileUrl, sb.file?.fileName);
    add(sb.sharedFileUrl, sb.sharedFileName);

    const subObjKeys = [
      'questionPaper', 'gradeSheet', 'sampleAnswerSheet', 'timetable',
      'manual', 'tutorial', 'lessonPlanLecture', 'lessonPlanLab',
      'lessonPlanTutorial', 'outcomeLecture', 'outcomeLab', 'outcomeTutorial',
      'assignmentTopics', 'marksFile', 'sampleAssignment', 'register', 'file'
    ];
    subObjKeys.forEach((k) => {
      const obj = sb[k];
      if (obj && typeof obj === 'object') {
        add(obj.fileUrl, obj.fileName);
      }
    });

    const arrayKeys = ['additionalDocuments', 'documents', 'batches', 'batchSubmissions', 'sheets', 'customSections', 'sectionFiles', 'sectionFilesByBatch', 'assignments', 'ceGuidelines'];
    arrayKeys.forEach((ak) => {
      const arr = sb[ak];
      if (Array.isArray(arr)) {
        arr.forEach((item: any) => {
          if (item && typeof item === 'object') {
            add(item.fileUrl || item.url, item.fileName || item.name);
            if (item.file && typeof item.file === 'object') {
              add(item.file.fileUrl || item.file.url, item.file.fileName || item.file.name);
            }
          }
        });
      } else if (arr && typeof arr === 'object') {
        scanFiles(arr);
      }
    });

    ['vision', 'mission', 'deptVision', 'deptMission', 'peo', 'pso', 'po'].forEach((k) => {
      const sub = sb[k];
      if (sub && typeof sub === 'object') {
        add(sub.fileUrl, sub.fileName);
      }
    });

    if (sb.sectionFilesByBatch && typeof sb.sectionFilesByBatch === 'object') {
      Object.values(sb.sectionFilesByBatch).forEach((batchMap: any) => {
        if (batchMap && typeof batchMap === 'object') {
          Object.values(batchMap).forEach((sf: any) => {
            if (sf && typeof sf === 'object') {
              add(sf.fileUrl, sf.fileName || sf.name);
            }
          });
        }
      });
    }

    scanFiles(sb);
  }

  return files;
}

let pdfjsPromise: Promise<any> | null = null;

function loadPdfJs(): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('SSR'));
  if (pdfjsPromise) return pdfjsPromise;
  pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs').then((lib: any) => {
    lib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
    return lib;
  });
  return pdfjsPromise;
}

// Limit concurrent file fetches on the preview page to 3 at a time
// so we do not overwhelm the database connection pool on large course files.
const MAX_PREVIEW_CONCURRENT_FETCHES = 3;
let activePreviewFetches = 0;
let pausePreviewFetches = false;
const previewFetchQueue: Array<() => void> = [];

function drainPreviewQueue() {
  while (!pausePreviewFetches && activePreviewFetches < MAX_PREVIEW_CONCURRENT_FETCHES) {
    const next = previewFetchQueue.shift();
    if (!next) break;
    next();
  }
}

function setPreviewFetchPaused(paused: boolean) {
  pausePreviewFetches = paused;
  if (!paused) drainPreviewQueue();
}

function runWithPreviewConcurrency<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activePreviewFetches++;
      task()
        .then(resolve, reject)
        .finally(() => {
          activePreviewFetches--;
          drainPreviewQueue();
        });
    };
    if (!pausePreviewFetches && activePreviewFetches < MAX_PREVIEW_CONCURRENT_FETCHES) {
      start();
    } else {
      previewFetchQueue.push(start);
    }
  });
}

async function fetchPreviewFileWithRetry(
  url: string,
  maxRetries = 2
): Promise<
  | { ok: true; buffer: ArrayBuffer; contentType: string }
  | { ok: false; kind: 'file-not-found' | 'access-denied' | 'temporary-error'; status?: number }
> {
  return runWithPreviewConcurrency(async () => {
    let lastStatus: number | undefined;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetch(url, { credentials: 'include' });
        lastStatus = res.status;
        if (res.ok) {
          const buffer = await res.arrayBuffer();
          return { ok: true, buffer, contentType: res.headers.get('content-type') || '' };
        }
        if (res.status === 404 || res.status === 410) {
          return { ok: false, kind: 'file-not-found', status: res.status };
        }
        if (res.status === 401 || res.status === 403) {
          return { ok: false, kind: 'access-denied', status: res.status };
        }
      } catch {
        // Transient network error -> retry
      }
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    }
    return { ok: false, kind: 'temporary-error', status: lastStatus };
  });
}

/**
 * Extracts each page of an uploaded PDF and renders each page
 * as its own clean, full-bleed standalone A4 page.
 */
function PdfPagesViewer({ url, name }: { url: string; name?: string }) {
  const [pages, setPages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | false>(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let active = true;
    async function run() {
      try {
        setLoading(true);
        setError(false);
        const pdfjs = await loadPdfJs();

        let pdfParam: any = url;
        if (typeof url === 'string') {
          let fetchTarget = url;
          if (fetchTarget.startsWith('file_')) {
            fetchTarget = `/api/upload/${fetchTarget}`;
          }
          // Route private Vercel Blob URLs through the authenticated proxy
          fetchTarget = toProxiedUrl(fetchTarget) || fetchTarget;
          if (fetchTarget.startsWith('data:')) {
            const base64Data = fetchTarget.split(',')[1] || '';
            const binaryString = atob(base64Data);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }
            pdfParam = { data: bytes };
          } else if (!fetchTarget.startsWith('blob:')) {
            const fetched = await fetchPreviewFileWithRetry(fetchTarget);
            if (!fetched.ok) {
              if (active) { setError(fetched.kind); setLoading(false); }
              return;
            }
            pdfParam = { data: new Uint8Array(fetched.buffer) };
          }
        }

        const loadingTask = pdfjs.getDocument(
          typeof pdfParam === 'object' && !(pdfParam as any).url
            ? {
                ...pdfParam,
                cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
                cMapPacked: true,
                standardFontDataUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/standard_fonts/',
              }
            : {
                url: pdfParam,
                cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
                cMapPacked: true,
                standardFontDataUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/standard_fonts/',
              }
        );

        const pdf = await loadingTask.promise;
        if (!active) return;
        const rendered: string[] = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const vp = page.getViewport({ scale: 2.0 });
          const canvas = document.createElement('canvas');
          canvas.width = vp.width;
          canvas.height = vp.height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            // Fill opaque white background to prevent transparent rendering
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, vp.width, vp.height);
            await page.render({ canvasContext: ctx, viewport: vp }).promise;
            rendered.push(canvas.toDataURL('image/png'));
          }
        }
        if (active) { setPages(rendered); setLoading(false); }
      } catch (e) {
        console.error('PDF page extraction error:', e);
        if (active) { setError('render-failed'); setLoading(false); }
      }
    }
    run();
    return () => { active = false; };
  }, [url, retryTick]);

  if (loading) return (
    <div className="preview-page" style={{ ...PAGE, minHeight: '350px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <Spinner animation="border" size="sm" variant="secondary" className="mb-2" />
      <span style={{ fontSize: '13px', color: '#64748b' }}>Loading {name || 'document'}…</span>
    </div>
  );

  if (error || pages.length === 0) return (
    <InlineMissingFileNotice
      name={name}
      onRetry={error === 'temporary-error' ? () => setRetryTick((t) => t + 1) : undefined}
    />
  );

  return (
    <>
      {pages.map((src, i) => (
        <div key={i} className="preview-page raw-page" style={{ ...RAW_PAGE }}>
          <img
            src={src}
            alt={`${name || 'PDF'} - Page ${i + 1}`}
            style={{ width: '100%', height: 'auto', display: 'block' }}
          />
        </div>
      ))}
    </>
  );
}

function ImagePreviewPage({ url, name }: { url: string; name?: string }) {
  const [imgSrc, setImgSrc] = useState<string | null>(url.startsWith('data:') || url.startsWith('blob:') ? url : null);
  const [error, setError] = useState<string | false>(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (url.startsWith('data:') || url.startsWith('blob:')) {
      setImgSrc(url);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    const target = toProxiedUrl(url.startsWith('file_') ? `/api/upload/${url}` : url) || url;

    (async () => {
      setError(false);
      const res = await fetchPreviewFileWithRetry(target);
      if (!active) return;
      if (!res.ok) {
        setError(res.kind);
        return;
      }
      objectUrl = URL.createObjectURL(new Blob([res.buffer], { type: res.contentType || 'image/png' }));
      setImgSrc(objectUrl);
    })();

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, retryTick]);

  if (error) {
    return (
      <InlineMissingFileNotice
        name={name || 'Image'}
        onRetry={error === 'temporary-error' ? () => setRetryTick((t) => t + 1) : undefined}
      />
    );
  }
  if (!imgSrc) {
    return (
      <div className="preview-page" style={{ ...PAGE, minHeight: '350px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <Spinner animation="border" size="sm" variant="secondary" className="mb-2" />
        <span style={{ fontSize: '13px', color: '#64748b' }}>Loading {name || 'image'}…</span>
      </div>
    );
  }

  return (
    <div className="preview-page raw-page" style={{ ...RAW_PAGE, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '1050px' }}>
      <img src={imgSrc} alt={name || 'Uploaded Image'} style={{ maxWidth: '100%', maxHeight: '1000px', objectFit: 'contain', display: 'block' }} />
    </div>
  );
}

function parseCsvTextToRows(text: string): string[][] {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  return lines.map(line => {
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

function CsvPreviewPage({ url, name }: { url: string; name?: string }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (url.startsWith('data:')) {
          const b64Idx = url.indexOf(';base64,');
          let text = '';
          if (b64Idx !== -1) text = atob(url.slice(b64Idx + 8));
          else {
            const cIdx = url.indexOf(',');
            if (cIdx !== -1) text = decodeURIComponent(url.slice(cIdx + 1));
          }
          if (active) setRows(parseCsvTextToRows(text));
          return;
        }
        if (!url.startsWith('http') && !url.startsWith('/api/') && (url.includes(',') || url.includes('\n'))) {
          if (active) setRows(parseCsvTextToRows(url));
          return;
        }
        const target = toProxiedUrl(url.startsWith('file_') ? `/api/upload/${url}` : url) || url;
        const res = await fetchPreviewFileWithRetry(target);
        if (!active) return;
        if (!res.ok) {
          setFailed(true);
          return;
        }
        const decoded = new TextDecoder('utf-8').decode(res.buffer);
        setRows(parseCsvTextToRows(decoded));
      } catch {
        if (active) setFailed(true);
      }
    })();
    return () => { active = false; };
  }, [url]);

  if (failed) {
    return <InlineMissingFileNotice name={name} />;
  }

  if (rows === null) {
    return (
      <div className="preview-page" style={{ ...PAGE, minHeight: '220px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <Spinner animation="border" size="sm" variant="secondary" className="mb-2" />
        <span style={{ fontSize: '13px', color: '#64748b' }}>Loading {name || 'table'}…</span>
      </div>
    );
  }

  if (rows.length === 0) {
    return <InlineMissingFileNotice name={name} />;
  }

  return (
    <div className="preview-page" style={{ ...PAGE, display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '20px', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '6px', width: '100%' }}>
        <div style={{ fontWeight: 'bold', fontSize: '14px', marginBottom: '12px', borderBottom: '1px solid #eee', paddingBottom: '8px' }}>
          {name || 'CSV Data Table'}
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', border: '1px solid #ccc' }}>
          <thead>
            <tr style={{ background: '#f1f5f9' }}>
              {rows[0].map((h, i) => (
                <th key={i} style={{ border: '1px solid #cbd5e1', padding: '5px 7px', textTransform: 'uppercase', textAlign: 'left' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(1).map((r, rIdx) => (
              <tr key={rIdx} style={{ background: rIdx % 2 === 0 ? '#fff' : '#f8fafc' }}>
                {rows[0].map((_, cIdx) => (
                  <td key={cIdx} style={{ border: '1px solid #cbd5e1', padding: '5px 7px' }}>{r[cIdx] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FileEmbed({ url, name }: { url: string; name?: string }) {
  if (!url) return null;
  const fileNameOrUrl = (name || url).toLowerCase();
  const isImg = Boolean(
    fileNameOrUrl.match(/\.(png|jpg|jpeg|gif|webp|bmp|svg)(\?.*)?$/i) ||
    url.startsWith('data:image/')
  );
  const isCsvOrTxt = Boolean(
    fileNameOrUrl.match(/\.(csv|txt)(\?.*)?$/i) ||
    url.includes('data:text/csv') ||
    url.includes('data:text/plain')
  );
  const isDoc = Boolean(
    fileNameOrUrl.match(/\.(docx|doc|xlsx|xls)(\?.*)?$/i) ||
    url.startsWith('data:text/') ||
    url.startsWith('data:application/vnd') ||
    url.startsWith('data:application/msword')
  );

  if (isImg) {
    return <ImagePreviewPage url={url} name={name} />;
  }

  if (isCsvOrTxt) {
    return <CsvPreviewPage url={url} name={name} />;
  }

  if (isDoc) {
    return (
      <div className="preview-page" style={{ ...PAGE, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ padding: '24px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px', textAlign: 'center', maxWidth: '450px' }}>
          <div style={{ fontWeight: 'bold', fontSize: '14px', marginBottom: '4px' }}>{name || 'Document File'}</div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>Office Document</div>
        </div>
      </div>
    );
  }

  return <PdfPagesViewer url={url} name={name} />;
}

function UploadedFileEmbeds({ files }: { files: { fileUrl: string; fileName?: string; label?: string }[] }) {
  return (
    <>
      {files.map((file, i) => (
        <FileEmbed key={`${file.fileUrl}-${i}`} url={file.fileUrl} name={file.fileName} />
      ))}
    </>
  );
}

function Pending({ name }: { name: string }) {
  return (
    <div style={{ padding: '60px 20px', textAlign: 'center', border: '1px dashed #bbb', borderRadius: '6px', color: '#999' }}>
      <div style={{ fontSize: '32px', marginBottom: '8px' }}>—</div>
      <div style={{ fontWeight: 'bold' }}>Document not yet uploaded</div>
      <div style={{ fontSize: '11px', marginTop: '4px' }}>{name}</div>
    </div>
  );
}

export default function MergedCourseFilePreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: courseFileId } = use(params);
  const [cf, setCf] = useState<any>(null);
  const [checklist, setChecklist] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloadingDocx, setDownloadingDocx] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState('');
  const [downloadError, setDownloadError] = useState<'pdf' | 'docx' | null>(null);
  const [pdfWarnings, setPdfWarnings] = useState<Array<{ itemIndex: number; fileName: string; reason?: string }>>([]);
  const [mobileScale, setMobileScale] = useState(1);
  const pdfRequestInFlightRef = useRef(false);

  // Scale preview pages to fit mobile screen width
  useEffect(() => {
    const DESIGN_WIDTH = 860;
    const update = () => {
      const w = window.innerWidth;
      setMobileScale(w < DESIGN_WIDTH ? w / DESIGN_WIDTH : 1);
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useEffect(() => {
    fetch(`/api/course-files/${courseFileId}`)
      .then((r) => { if (!r.ok) throw new Error('Failed to load'); return r.json(); })
      .then((d) => { setCf(d.courseFile); setChecklist(d.checklistItems || []); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [courseFileId]);

  const handleDownloadDocx = async (codeName: string) => {
    setDownloadingDocx(true);
    setDownloadError(null);
    try {
      const res = await fetch(`/api/course-files/${courseFileId}/merged-report`);
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `Failed to generate DOCX report (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `merged-course-file-${codeName || 'report'}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err: any) {
      console.error('DOCX download error:', err);
      setDownloadError('docx');
    } finally {
      setDownloadingDocx(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (pdfRequestInFlightRef.current) return;
    pdfRequestInFlightRef.current = true;
    setGeneratingPdf(true);
    setPdfProgress('Generating & downloading merged PDF…');
    setDownloadError(null);
    setPdfWarnings([]);
    setPreviewFetchPaused(true);
    try {
      const res = await fetch(`/api/course-files/${courseFileId}/merged-pdf?download=1`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Failed to generate merged PDF (HTTP ${res.status})`);
      }

      const rawReport = res.headers.get('x-merged-pdf-report');
      if (rawReport) {
        try {
          const parsed = JSON.parse(decodeURIComponent(rawReport));
          if (Array.isArray(parsed)) {
            const failed = parsed.filter((a: any) => a?.status === 'failed');
            if (failed.length > 0) {
              setPdfWarnings(failed);
            }
          }
        } catch {}
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const safeCode = (cf?.courseCode || 'course-file').replace(/[^a-z0-9_-]/gi, '_');
      const a = document.createElement('a');
      a.href = url;
      a.download = `merged-course-file-${safeCode}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err: any) {
      console.error('PDF generation error:', err);
      setDownloadError('pdf');
    } finally {
      pdfRequestInFlightRef.current = false;
      setGeneratingPdf(false);
      setPdfProgress('');
      setPreviewFetchPaused(false);
    }
  };

  if (loading) return (
    <div className="d-flex justify-content-center align-items-center flex-column py-5" style={{ minHeight: '60vh' }}>
      <Spinner animation="border" variant="primary" className="mb-3" />
      <h6 className="fw-bold">Assembling Merged Course File Preview…</h6>
    </div>
  );
  if (error || !cf) return <Alert variant="danger" className="m-4">{error || 'Not found'}</Alert>;

  const dbi = (idx: number) => checklist.find((c) => c.itemIndex === idx);
  const subs = (idx: number): any => {
    const it = dbi(idx);
    if (!it?.subItemsJson) return null;
    try { return JSON.parse(it.subItemsJson); } catch { return null; }
  };

  const dept   = decodeHtmlEntities(cf.department || cf.faculty?.department || 'Computer Engineering');
  const school = decodeHtmlEntities(cf.school || cf.faculty?.school || 'School of Engineering');
  const faculty = decodeHtmlEntities(cf.facultyName || cf.faculty?.name || '');
  const code   = decodeHtmlEntities(cf.courseCode || '');
  const title  = decodeHtmlEntities(cf.courseTitle || '');

  return (
    <div className="preview-outer-wrapper" style={{ background: '#525659', minHeight: '100vh', paddingBottom: '40px' }}>
      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          html, body {
            background: #fff !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print {
            display: none !important;
          }
          .preview-outer-wrapper {
            background: #fff !important;
            padding: 0 !important;
            margin: 0 !important;
            min-height: auto !important;
          }
          .preview-page-container {
            max-width: none !important;
            box-shadow: none !important;
            margin: 0 !important;
            width: 100% !important;
          }
          .preview-page {
            page-break-after: always !important;
            break-after: page !important;
            min-height: 100vh !important;
            border-bottom: none !important;
            box-shadow: none !important;
            box-sizing: border-box !important;
          }
          .raw-page {
            padding: 0 !important;
            margin: 0 !important;
          }
          .raw-page img {
            width: 100% !important;
            height: auto !important;
            display: block !important;
          }
          table {
            page-break-inside: auto;
          }
          tr {
            page-break-inside: avoid;
          }
        }
      `}</style>

      {/* PDF generating overlay */}
      {generatingPdf && (
        <div
          className="no-print"
          style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'rgba(0,0,0,0.65)',
            display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center', gap: '16px'
          }}
        >
          <div style={{
            background: '#fff', borderRadius: '12px',
            padding: '32px 40px', textAlign: 'center', maxWidth: '360px'
          }}>
            <div style={{ fontSize: '36px', marginBottom: '12px' }}>📄</div>
            <div style={{ fontWeight: 700, fontSize: '16px', marginBottom: '8px' }}>Generating PDF…</div>
            <div style={{ fontSize: '13px', color: '#64748b', marginBottom: '16px' }}>{pdfProgress}</div>
            <div style={{ width: '100%', height: '6px', background: '#e2e8f0', borderRadius: '99px', overflow: 'hidden' }}>
              <div style={{ height: '100%', background: '#f59e0b', borderRadius: '99px', animation: 'pdfProgressAnim 1.5s ease-in-out infinite' }} />
            </div>
            <div style={{ marginTop: '12px', fontSize: '12px', color: '#94a3b8' }}>Please keep this tab open</div>
          </div>
          <style>{`@keyframes pdfProgressAnim { 0%{width:10%} 50%{width:80%} 100%{width:10%} }`}</style>
        </div>
      )}

      {/* Top Navbar */}
      <div className="no-print sticky-top bg-dark text-white p-3 shadow d-flex justify-content-between align-items-center flex-wrap gap-2" style={{ zIndex: 1050 }}>
        <div>
          <h6 className="fw-bold mb-0 text-white">Merged Course File Preview</h6>
          <small className="text-white-50">{code} — {title} · {faculty}</small>
        </div>
        <div className="d-flex align-items-center gap-2 flex-wrap">
          <Button variant="outline-light" size="sm" onClick={() => {
            if (window.history.length > 1) {
              window.history.back();
            } else {
              window.close();
            }
          }}>
            ← Back / Close
          </Button>
          <a href={`/report/${courseFileId}`} target="_blank" className="btn btn-outline-info btn-sm fw-semibold">
            Official Evaluation Report
          </a>
          <Button variant="warning" size="sm" className="fw-bold px-3" onClick={handleDownloadPdf} disabled={generatingPdf}>
            {generatingPdf
              ? <><Spinner animation="border" size="sm" className="me-1" />{pdfProgress || 'Generating PDF…'}</>
              : 'Download PDF Report'}
          </Button>
        </div>
      </div>

      {downloadError && (
        <div className="no-print sticky-top mx-auto mt-2 px-3" style={{ maxWidth: '860px', top: '62px', zIndex: 99 }}>
          <Alert variant="danger" dismissible onClose={() => setDownloadError(null)} className="mb-0 py-2 small shadow-sm d-flex align-items-center justify-content-between gap-2">
            <span>Download failed. Please try again.</span>
            <Button
              size="sm"
              variant="outline-danger"
              disabled={generatingPdf || downloadingDocx}
              onClick={() => (downloadError === 'docx' ? handleDownloadDocx(cf?.courseCode) : handleDownloadPdf())}
            >
              {generatingPdf ? 'Downloading…' : 'Retry'}
            </Button>
          </Alert>
        </div>
      )}

      {pdfWarnings.length > 0 && (
        <div className="no-print mx-auto mt-3 px-3" style={{ maxWidth: '860px' }}>
          <Alert variant="warning" dismissible onClose={() => setPdfWarnings([])} className="mb-0 py-2 small shadow-sm">
            {pdfWarnings.length} file(s) not available ({pdfWarnings.map((w) => w.fileName).join(', ')}). Please re-upload from the checklist.
          </Alert>
        </div>
      )}

      {/* Preview container — scales down on mobile so A4 pages fit the screen */}
      <div
        className="preview-page-container mx-auto my-4 shadow-lg"
        style={{
          maxWidth: '860px',
          transformOrigin: 'top center',
          transform: mobileScale < 1 ? `scale(${mobileScale})` : undefined,
          // Compensate for the height reduction caused by scaling
          marginBottom: mobileScale < 1 ? `calc(${(mobileScale - 1) * 100}% * 6)` : undefined,
        }}
      >

        {/* PAGE 1: COVER PAGE */}
        <div className="preview-page" style={{ ...PAGE, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', minHeight: '1050px', width: '100%', boxSizing: 'border-box', fontFamily: "'Times New Roman', Times, serif" }}>
          <div style={{ fontWeight: 'bold', fontSize: '26px', letterSpacing: '1px', marginBottom: '12px' }}>P P SAVANI UNIVERSITY</div>
          <div style={{ fontWeight: 'bold', fontSize: '18px', marginBottom: '28px' }}>({school})</div>
          
          <img src="/PPSUNAACA+Logo.png" alt="PPSU" style={{ maxWidth: '80%', maxHeight: '130px', width: 'auto', height: 'auto', objectFit: 'contain', margin: '20px 0 32px 0' }} />
          
          <div style={{ fontWeight: 'bold', fontSize: '18px', marginBottom: '32px' }}>
            Department of {dept}
          </div>
          
          <div style={{ fontWeight: 'bold', fontSize: '16px', marginBottom: '4px' }}>Faculty Name</div>
          <div style={{ fontWeight: 'bold', fontSize: '18px', marginBottom: '32px' }}>
            {faculty}
          </div>
          
          <div style={{ fontWeight: 'bold', fontSize: '16px', marginBottom: '4px' }}>Subject</div>
          <div style={{ fontWeight: 'bold', fontSize: '18px', marginBottom: '2px' }}>{code}</div>
          <div style={{ fontWeight: 'bold', fontSize: '20px', marginBottom: '4px' }}>{title}</div>
          <div style={{ fontWeight: 'bold', fontSize: '16px' }}>(Course File)</div>
        </div>

        {/* PAGE 2: TABLE OF CONTENTS */}
        <div className="preview-page" style={{ ...PAGE }}>
          <PageHeader cf={cf} />
          <div style={{ textAlign: 'center', marginBottom: '24px' }}>
            <div style={{ fontWeight: 'bold', fontSize: '20px', fontFamily: "'Times New Roman', Times, serif" }}>Table of Content</div>
          </div>
          <table style={TBLSTYLE}>
            <thead>
              <tr>
                <th style={{ ...TH, width: '80px' }}>Sr. No.</th>
                <th style={{ ...TH, textAlign: 'left' }}>Content</th>
              </tr>
            </thead>
            <tbody>
              {CHECKLIST_ITEMS.map((item) => (
                <tr key={item.index}>
                  <td style={TDC}>{item.index}</td>
                  <td style={TD}>{item.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* PAGES 3+: CHECKLIST ITEMS */}
        {CHECKLIST_ITEMS.map((item) => {
          const db = dbi(item.index);
          const sb = subs(item.index);
          const uploadedFiles = getAllUploadedFiles(db, sb, item.index, cf.subject, cf);
          const url = uploadedFiles[0]?.fileUrl || db?.fileUrl || db?.sharedFileUrl;
          const fn  = uploadedFiles[0]?.fileName || db?.fileName || db?.sharedFileName;

          const dividerPage = (
            <div key={`div-${item.index}`} className="preview-page" style={{ ...PAGE, minHeight: '1050px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', boxSizing: 'border-box' }}>
              <div style={{ fontWeight: 'bold', fontSize: '24px', textTransform: 'uppercase', letterSpacing: '0.5px', maxWidth: '85%', lineHeight: 1.5, fontFamily: "'Times New Roman', Times, serif" }}>
                {item.name}
              </div>
            </div>
          );

          if (item.index === 1) {
            // 1. Single combined document uploaded for Item 1
            if (uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            const customSecs = Array.isArray(sb?.customSections) ? sb.customSections : [];
            const subKeys = ['vision', 'mission', 'deptVision', 'deptMission', 'peo', 'pso', 'po'] as const;
            const item1Mode: string = sb?.item1Mode || 'TEXT';

            if (item1Mode === 'UPLOAD') {
              // UPLOAD MODE: collect all per-section uploaded files

              const uploadFiles: { fileName: string; fileUrl: string }[] = [];
              subKeys.forEach((k) => {
                if (sb?.[k]?.fileUrl) uploadFiles.push({ fileName: sb[k].fileName || `${k}.pdf`, fileUrl: sb[k].fileUrl });
              });
              customSecs.forEach((sec: any) => {
                if (sec?.fileUrl) uploadFiles.push({ fileName: sec.fileName || `${sec.title || 'section'}.pdf`, fileUrl: sec.fileUrl });
              });
              // Also include top-level shared files
              const allFiles = uploadFiles.length > 0 ? uploadFiles : uploadedFiles;
              if (allFiles.length > 0) {
                return (
                  <div key={item.index}>
                    {dividerPage}
                    <UploadedFileEmbeds files={allFiles} />
                  </div>
                );
              }
              return (
                <div key={item.index}>
                  {dividerPage}
                  <div className="preview-page" style={{ ...PAGE }}>
                    <PageHeader cf={cf} />
                    <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                      {item.index}. {item.name}
                    </div>
                    <Pending name={item.name} />
                  </div>
                </div>
              );
            }

            // TEXT MODE
            const hasAnyText = subKeys.some((k) => sb?.[k]?.textContent?.trim()) || customSecs.some((s: any) => s?.textContent?.trim());
            if (hasAnyText) {
              const headerBg = '#d9ead3';

              // Helper: render a section table matching the reference image
              const renderSection = (key: string, title: string, text: string, isPeo: boolean, isPso: boolean, isPo: boolean, isMission: boolean, isDeptMission: boolean) => {
                const lines = text.split('\n').map((l: string) => l.trim()).filter(Boolean);
                const prefix = isPeo ? 'PEO ' : isPso ? 'PSO ' : isPo ? 'PO ' : '';
                const col1Header = isPeo ? 'PEO No' : isPso ? 'PSO No' : isPo ? 'PO No' : '';

                if (isPeo || isPso || isPo) {
                  // Two-column numbered table (PEO / PSO / PO)
                  return (
                    <div key={key} style={{ marginBottom: '24px' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', fontFamily: "'Times New Roman', Times, serif" }}>
                        <thead>
                          <tr style={{ background: headerBg }}>
                            <th style={{ width: '90px', padding: '8px 12px', fontWeight: 'bold', fontSize: '13px', textAlign: 'center', borderRight: '1px solid #000', borderBottom: '1px solid #000', color: '#000' }}>{col1Header}</th>
                            <th style={{ padding: '8px 12px', fontWeight: 'bold', fontSize: '13px', textAlign: 'center', borderBottom: '1px solid #000', color: '#000' }}>{title}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {lines.map((line: string, idx: number) => {
                            const cleanText = line.replace(/^(PEO|PSO|PO|\d+)[\s\d\.\:]*/i, '').trim() || line;
                            return (
                              <tr key={idx} style={{ borderBottom: '1px solid #000' }}>
                                <td style={{ width: '90px', padding: '8px 12px', fontWeight: 'bold', textAlign: 'center', borderRight: '1px solid #000', fontSize: '13px', verticalAlign: 'top', color: '#000' }}>{prefix}{idx + 1}</td>
                                <td style={{ padding: '8px 12px', fontSize: '13px', lineHeight: '1.6', color: '#000', textAlign: 'justify' }}>{cleanText}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                }

                if (isMission || isDeptMission) {
                  // Always numbered rows for mission-type sections
                  return (
                    <div key={key} style={{ marginBottom: '24px' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', fontFamily: "'Times New Roman', Times, serif" }}>
                        <thead>
                          <tr style={{ background: headerBg }}>
                            <th colSpan={2} style={{ padding: '8px 12px', fontWeight: 'bold', fontSize: '13px', textTransform: 'uppercase', textAlign: 'center', borderBottom: '1px solid #000', color: '#000' }}>{title}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {lines.map((line: string, idx: number) => {
                            const cleanText = line.replace(/^\d+[\.\)]\s*/, '').trim() || line;
                            return (
                              <tr key={idx} style={{ borderBottom: '1px solid #000' }}>
                                <td style={{ width: '45px', padding: '8px 12px', fontWeight: 'bold', textAlign: 'center', borderRight: '1px solid #000', fontSize: '13px', verticalAlign: 'top', color: '#000' }}>{idx + 1}.</td>
                                <td style={{ padding: '8px 12px', fontSize: '13px', lineHeight: '1.6', color: '#000', textAlign: 'justify' }}>{cleanText}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                }

                if (lines.length > 1) {
                  // Multi-line vision/custom — numbered rows
                  return (
                    <div key={key} style={{ marginBottom: '24px' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', fontFamily: "'Times New Roman', Times, serif" }}>
                        <thead>
                          <tr style={{ background: headerBg }}>
                            <th colSpan={2} style={{ padding: '8px 12px', fontWeight: 'bold', fontSize: '13px', textTransform: 'uppercase', textAlign: 'center', borderBottom: '1px solid #000', color: '#000' }}>{title}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {lines.map((line: string, idx: number) => {
                            const cleanText = line.replace(/^\d+[\.\)]\s*/, '').trim() || line;
                            return (
                              <tr key={idx} style={{ borderBottom: '1px solid #000' }}>
                                <td style={{ width: '45px', padding: '8px 12px', fontWeight: 'bold', textAlign: 'center', borderRight: '1px solid #000', fontSize: '13px', verticalAlign: 'top', color: '#000' }}>{idx + 1}.</td>
                                <td style={{ padding: '8px 12px', fontSize: '13px', lineHeight: '1.6', color: '#000', textAlign: 'justify' }}>{cleanText}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                }

                // Single-line plain section (Institute Vision, Dept Vision)
                return (
                  <div key={key} style={{ marginBottom: '24px' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', fontFamily: "'Times New Roman', Times, serif" }}>
                      <thead>
                        <tr style={{ background: headerBg }}>
                          <th style={{ padding: '8px 12px', fontWeight: 'bold', fontSize: '13px', textTransform: 'uppercase', textAlign: 'center', borderBottom: '1px solid #000', color: '#000' }}>{title}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td style={{ padding: '12px 14px', fontSize: '13px', lineHeight: '1.7', color: '#000', textAlign: 'justify' }}>{text}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                );
              };

              return (
                <div key={item.index}>
                  {dividerPage}
                  {/* Structured Vision/Mission content matching reference image */}
                  <div className="preview-page" style={{ ...PAGE }}>
                    <PageHeader cf={cf} />
                    <div>
                      {subKeys.map((key) => {
                        const sub = sb?.[key];
                        const text = sub?.textContent;
                        if (!text?.trim()) return null;
                        const isMission = key === 'mission';
                        const isDeptVision = key === 'deptVision';
                        const isDeptMission = key === 'deptMission';
                        const isPeo = key === 'peo';
                        const isPso = key === 'pso';
                        const isPo = key === 'po';
                        const titleMap: Record<string, string> = {
                          vision: 'INSTITUTE VISION',
                          mission: 'INSTITUTE MISSION',
                          deptVision: 'DEPARTMENT VISION',
                          deptMission: 'DEPARTMENT MISSION',
                          peo: 'PROGRAMME EDUCATIONAL OBJECTIVES',
                          pso: 'PROGRAMME SPECIFIC OUTCOMES (PSO)',
                          po: 'PROGRAMME OUTCOMES',
                        };
                        return renderSection(key, titleMap[key] || key.toUpperCase(), text, isPeo, isPso, isPo, isMission, isDeptMission);
                      })}
                      {customSecs.map((sec: any) => {
                        if (!sec?.textContent?.trim()) return null;
                        return renderSection(sec.id, (sec.title || 'Custom Section').toUpperCase(), sec.textContent, false, false, false, false, false);
                      })}
                    </div>
                  </div>
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            if (uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            return (
              <div key={item.index}>
                {dividerPage}
                <div className="preview-page" style={{ ...PAGE }}>
                  <PageHeader cf={cf} />
                  <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                    {item.index}. {item.name}
                  </div>
                  <Pending name={item.name} />
                </div>
              </div>
            );
          }

          if (item.index === 4) {
            const students = sb?.students;
            if (students?.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <div className="preview-page" style={{ ...PAGE }}>
                    <PageHeader cf={cf} />
                    <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                      {item.index}. {item.name}
                    </div>
                    <table style={TBLSTYLE}>
                      <thead><tr><th style={{ ...TH, width: '50px' }}>Sr No</th><th style={TH}>Student Name</th><th style={TH}>Enrolment Number</th><th style={{ ...TH, width: '80px' }}>Batch</th></tr></thead>
                      <tbody>{students.map((st: any, i: number) => (<tr key={i}><td style={TDC}>{i + 1}</td><td style={TD}>{st.name || st.studentName || '—'}</td><td style={TDC}>{st.enrolmentNumber || st.rollNo || '—'}</td><td style={TDC}>{st.batch || 'A'}</td></tr>))}</tbody>
                    </table>
                  </div>
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            if (uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            return (
              <div key={item.index}>
                {dividerPage}
                <div className="preview-page" style={{ ...PAGE }}>
                  <PageHeader cf={cf} />
                  <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                    {item.index}. {item.name}
                  </div>
                  <Pending name={item.name} />
                </div>
              </div>
            );
          }

          if (item.index === 6) {
            const subFiles = [
              sb?.lessonPlanLecture,
              sb?.lessonPlanLab,
              sb?.lessonPlanTutorial,
              sb?.outcomeLecture,
              sb?.outcomeLab
            ].filter((f: any) => f && f.fileUrl);

            if (uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            if (url) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <FileEmbed url={url} name={fn} />
                </div>
              );
            }

            return (
              <div key={item.index}>
                {dividerPage}
                <div className="preview-page" style={{ ...PAGE }}>
                  <PageHeader cf={cf} />
                  <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                    {item.index}. {item.name}
                  </div>
                  <Pending name={item.name} />
                </div>
              </div>
            );
          }

          if (item.index === 8) {
            const item4 = checklist.find((c: any) => c.itemIndex === 4);
            let item4Students: any[] = [];
            if (item4?.subItemsJson) {
              try {
                const p4 = JSON.parse(item4.subItemsJson);
                item4Students = Array.isArray(p4.students) ? p4.students : (Array.isArray(p4) ? p4 : []);
              } catch (_) {}
            }

            const rawStudents = sb?.students || sb?.rows || sb?.item8Rows || [];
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
            const numP = Number(sb?.numPracticals) || 4;
            const secFiles = Object.values(sb?.sectionFiles || {}).filter((f: any) => f && f.fileUrl);
            const batches = sb?.batches || [];

            if (studentRows.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <div className="preview-page" style={{ ...PAGE }}>
                    <PageHeader cf={cf} />
                    <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                      {item.index}. {item.name}
                    </div>
                    <div>
                      <div style={{ fontWeight: 'bold', fontSize: '15px', marginBottom: '16px', borderBottom: '2px solid #000', paddingBottom: '6px' }}>
                        CE — Continuous Evaluation (Laboratory)
                      </div>

                      {/* 2.1 Practical Marks Table */}
                      <div style={{ marginBottom: '28px' }}>
                        <div style={{ fontWeight: 'bold', fontSize: '13px', marginBottom: '8px' }}>
                          2.1 Practical Marks Table (Out of 10 per Practical) (Term Work)
                        </div>
                        <table style={TBLSTYLE}>
                          <thead>
                            <tr>
                              <th style={{ ...TH, width: '45px' }}>Batch</th>
                              <th style={TH}>Student Name</th>
                              <th style={TH}>Enrolment Number</th>
                              {Array.from({ length: numP }).map((_, i) => (
                                <th key={i} style={{ ...TH, width: '45px' }}>P{i + 1}</th>
                              ))}
                              <th style={{ ...TH, width: '70px', background: '#e0f2fe' }}>Avg of 10</th>
                              <th style={{ ...TH, width: '70px', background: '#fef3c7' }}>Avg of 20</th>
                            </tr>
                          </thead>
                          <tbody>
                            {studentRows.map((st: any, i: number) => {
                              const { avg10, avg20 } = calcStudentAverages(st, numP);
                              return (
                                <tr key={i}>
                                  <td style={TDC}>{st.batch || 'A'}</td>
                                  <td style={TD}>{st.name || '—'}</td>
                                  <td style={TDC}>{st.enrolmentNumber || '—'}</td>
                                  {Array.from({ length: numP }).map((_, pi) => (
                                    <td key={pi} style={TDC}>{st.practicals?.[`P${pi + 1}`] ?? 0}</td>
                                  ))}
                                  <td style={{ ...TDC, fontWeight: 'bold', color: '#0284c7' }}>{avg10}</td>
                                  <td style={{ ...TDC, fontWeight: 'bold', color: '#b45309' }}>{avg20}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* 2.2 Practicals Auto-Generated 4-Criteria Breakdown Table */}
                      <div style={{ marginBottom: '28px' }}>
                        <div style={{ fontWeight: 'bold', fontSize: '13px', marginBottom: '8px' }}>
                          2.2 Practicals Auto-Generated 4-Criteria Breakdown Table
                        </div>
                        <table style={TBLSTYLE}>
                          <thead>
                            <tr>
                              <th style={{ ...TH, width: '45px' }}>Batch</th>
                              <th style={TH}>Student Name</th>
                              <th style={TH}>Enrolment Number</th>
                              <th style={{ ...TH, width: '110px' }}>A (Understanding)</th>
                              <th style={{ ...TH, width: '110px' }}>B (Performance)</th>
                              <th style={{ ...TH, width: '110px' }}>C (Record Maint.)</th>
                              <th style={{ ...TH, width: '110px' }}>D (Viva)</th>
                              <th style={{ ...TH, width: '70px', background: '#fef3c7' }}>Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {studentRows.map((st: any, i: number) => {
                              const { avg20 } = calcStudentAverages(st, numP);
                              const bd = generateBreakdown(avg20, `${st.studentId}-ce-prac`);
                              return (
                                <tr key={i}>
                                  <td style={TDC}>{st.batch || 'A'}</td>
                                  <td style={TD}>{st.name || '—'}</td>
                                  <td style={TDC}>{st.enrolmentNumber || '—'}</td>
                                  <td style={TDC}>{bd.a}</td>
                                  <td style={TDC}>{bd.b}</td>
                                  <td style={TDC}>{bd.c}</td>
                                  <td style={TDC}>{bd.d}</td>
                                  <td style={{ ...TDC, fontWeight: 'bold', color: '#0f766e' }}>{bd.total}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* 2.3 Internal Viva Evaluation & Breakdown */}
                      <div style={{ marginBottom: '28px' }}>
                        <div style={{ fontWeight: 'bold', fontSize: '13px', marginBottom: '8px' }}>
                          2.3 Internal Viva Evaluation & Auto-Breakdown (Score out of 20)
                        </div>
                        <table style={TBLSTYLE}>
                          <thead>
                            <tr>
                              <th style={{ ...TH, width: '45px' }}>Batch</th>
                              <th style={TH}>Student Name</th>
                              <th style={TH}>Enrollment No.</th>
                              <th style={{ ...TH, width: '110px' }}>Internal Viva (20)</th>
                              <th style={{ ...TH, width: '55px' }}>A</th>
                              <th style={{ ...TH, width: '55px' }}>B</th>
                              <th style={{ ...TH, width: '55px' }}>C</th>
                              <th style={{ ...TH, width: '55px' }}>D</th>
                              <th style={{ ...TH, width: '70px', background: '#fef3c7' }}>Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {studentRows.map((st: any, i: number) => {
                              const mark = st.internalViva ?? 0;
                              const bd = generateBreakdown(mark, `${st.studentId}-ce-iv`);
                              const enrol = st.enrolmentNumber && st.enrolmentNumber !== '—' && String(st.enrolmentNumber).trim() ? st.enrolmentNumber : '-';
                              return (
                                <tr key={i}>
                                  <td style={TDC}>{st.batch || 'A'}</td>
                                  <td style={TD}>{st.name || '—'}</td>
                                  <td style={TDC}>{enrol}</td>
                                  <td style={{ ...TDC, fontWeight: 'bold' }}>{mark}</td>
                                  <td style={TDC}>{bd.a}</td>
                                  <td style={TDC}>{bd.b}</td>
                                  <td style={TDC}>{bd.c}</td>
                                  <td style={TDC}>{bd.d}</td>
                                  <td style={{ ...TDC, fontWeight: 'bold', color: '#0f766e' }}>{bd.total}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div style={{ fontWeight: 'bold', fontSize: '15px', marginBottom: '16px', borderBottom: '2px solid #000', paddingBottom: '6px', marginTop: '36px' }}>
                        ESE — End Semester Exam (Laboratory)
                      </div>

                      {/* 3.1 Performance / Quiz Evaluation & Breakdown */}
                      <div style={{ marginBottom: '28px' }}>
                        <div style={{ fontWeight: 'bold', fontSize: '13px', marginBottom: '8px' }}>
                          3.1 Performance / Quiz Evaluation & Auto-Breakdown (Score out of 30)
                        </div>
                        <table style={TBLSTYLE}>
                          <thead>
                            <tr>
                              <th style={{ ...TH, width: '45px' }}>Batch</th>
                              <th style={TH}>Student Name</th>
                              <th style={TH}>Enrollment No.</th>
                              <th style={{ ...TH, width: '120px' }}>Perf / Quiz (30)</th>
                              <th style={{ ...TH, width: '55px' }}>A</th>
                              <th style={{ ...TH, width: '55px' }}>B</th>
                              <th style={{ ...TH, width: '55px' }}>C</th>
                              <th style={{ ...TH, width: '55px' }}>D</th>
                              <th style={{ ...TH, width: '70px', background: '#fef3c7' }}>Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {studentRows.map((st: any, i: number) => {
                              const mark = st.esePerformance ?? 0;
                              const bd = generateBreakdown(mark, `${st.studentId}-ese-pq`, 30);
                              const enrol = st.enrolmentNumber && st.enrolmentNumber !== '—' && String(st.enrolmentNumber).trim() ? st.enrolmentNumber : '-';
                              return (
                                <tr key={i}>
                                  <td style={TDC}>{st.batch || 'A'}</td>
                                  <td style={TD}>{st.name || '—'}</td>
                                  <td style={TDC}>{enrol}</td>
                                  <td style={{ ...TDC, fontWeight: 'bold' }}>{mark}</td>
                                  <td style={TDC}>{bd.a}</td>
                                  <td style={TDC}>{bd.b}</td>
                                  <td style={TDC}>{bd.c}</td>
                                  <td style={TDC}>{bd.d}</td>
                                  <td style={{ ...TDC, fontWeight: 'bold', color: '#15803d' }}>{bd.total}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* 3.2 External Viva Evaluation & Breakdown */}
                      <div style={{ marginBottom: '28px' }}>
                        <div style={{ fontWeight: 'bold', fontSize: '13px', marginBottom: '8px' }}>
                          3.2 External Viva Evaluation & Auto-Breakdown (Score out of 30)
                        </div>
                        <table style={TBLSTYLE}>
                          <thead>
                            <tr>
                              <th style={{ ...TH, width: '45px' }}>Batch</th>
                              <th style={TH}>Student Name</th>
                              <th style={TH}>Enrollment No.</th>
                              <th style={{ ...TH, width: '120px' }}>Ext Viva (30)</th>
                              <th style={{ ...TH, width: '55px' }}>A</th>
                              <th style={{ ...TH, width: '55px' }}>B</th>
                              <th style={{ ...TH, width: '55px' }}>C</th>
                              <th style={{ ...TH, width: '55px' }}>D</th>
                              <th style={{ ...TH, width: '70px', background: '#fef3c7' }}>Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {studentRows.map((st: any, i: number) => {
                              const mark = st.eseExternalViva ?? st.eseViva ?? 0;
                              const bd = generateBreakdown(mark, `${st.studentId}-ese-ev`, 30);
                              const enrol = st.enrolmentNumber && st.enrolmentNumber !== '—' && String(st.enrolmentNumber).trim() ? st.enrolmentNumber : '-';
                              return (
                                <tr key={i}>
                                  <td style={TDC}>{st.batch || 'A'}</td>
                                  <td style={TD}>{st.name || '—'}</td>
                                  <td style={TDC}>{enrol}</td>
                                  <td style={{ ...TDC, fontWeight: 'bold' }}>{mark}</td>
                                  <td style={TDC}>{bd.a}</td>
                                  <td style={TDC}>{bd.b}</td>
                                  <td style={TDC}>{bd.c}</td>
                                  <td style={TDC}>{bd.d}</td>
                                  <td style={{ ...TDC, fontWeight: 'bold', color: '#15803d' }}>{bd.total}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            if (batches.length > 0 || uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            if (secFiles.length > 0 || uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            if (uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            return (
              <div key={item.index}>
                {dividerPage}
                <div className="preview-page" style={{ ...PAGE }}>
                  <PageHeader cf={cf} />
                  <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                    {item.index}. {item.name}
                  </div>
                  <Pending name={item.name} />
                </div>
              </div>
            );
          }

          if (item.index === 9) {
            const students = sb?.students || [];
            const criteria = sb?.criteria || [
              { id: 'internal-1', label: 'Internal 1' },
              { id: 'internal-2', label: 'Internal 2' }
            ];
            const sheets = sb?.sheets || [];

            if (students.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <div className="preview-page" style={{ ...PAGE }}>
                    <PageHeader cf={cf} />
                    <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                      {item.index}. {item.name}
                    </div>
                    <div>
                      <div style={{ fontWeight: 'bold', fontSize: '13px', marginBottom: '12px' }}>Theory Continuous Evaluation Rubrics</div>
                      <table style={TBLSTYLE}>
                        <thead>
                          <tr>
                            <th style={{ ...TH, width: '40px' }}>Sr</th>
                            <th style={TH}>Enrolment No</th>
                            <th style={TH}>Student Name</th>
                            {criteria.map((cr: any) => <th key={cr.id} style={TH}>{cr.label}</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          {students.map((st: any, i: number) => (
                            <tr key={i}>
                              <td style={TDC}>{i + 1}</td>
                              <td style={TDC}>{st.enrolmentNumber || st.studentId || '—'}</td>
                              <td style={TD}>{st.name || st.studentName || '—'}</td>
                              {criteria.map((cr: any) => (
                                <td key={cr.id} style={TDC}>{st.marks?.[cr.id] ?? '—'}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            if (sheets.length > 0 || uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            if (uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            return (
              <div key={item.index}>
                {dividerPage}
                <div className="preview-page" style={{ ...PAGE }}>
                  <PageHeader cf={cf} />
                  <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                    {item.index}. {item.name}
                  </div>
                  <Pending name={item.name} />
                </div>
              </div>
            );
          }

          if (item.index === 11 || item.index === 12) {
            const subDocs = [
              sb?.timetable && { label: 'Timetable', ...sb.timetable },
              sb?.questionPaper && { label: 'Question Paper', ...sb.questionPaper },
              sb?.sampleAnswerSheet && { label: 'Sample Answer Sheet', ...sb.sampleAnswerSheet },
              sb?.file && { label: 'Mark Statement Document', ...sb.file }
            ].filter((f: any) => f && f.fileUrl);

            const students = sb?.students || [];

            if (students.length > 0) {
              const qKeys = Object.keys(students[0] || {}).filter((k) => /^q\d+$/i.test(k));
              return (
                <div key={item.index}>
                  {dividerPage}
                  <div className="preview-page" style={{ ...PAGE }}>
                    <PageHeader cf={cf} />
                    <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                      {item.index}. {item.name}
                    </div>
                    <table style={TBLSTYLE}>
                      <thead><tr><th style={{ ...TH, width: '40px' }}>Sr</th><th style={TH}>Enrolment No</th><th style={TH}>Student Name</th>{qKeys.map((q) => <th key={q} style={TH}>{q.toUpperCase()}</th>)}<th style={TH}>Total</th></tr></thead>
                      <tbody>{students.map((st: any, i: number) => (<tr key={i}><td style={TDC}>{i + 1}</td><td style={TDC}>{st.enrolmentNumber || st.studentId || '—'}</td><td style={TD}>{st.name || st.studentName || '—'}</td>{qKeys.map((q) => <td key={q} style={TDC}>{st[q] ?? '—'}</td>)}<td style={{ ...TDC, fontWeight: 'bold' }}>{st.total ?? '—'}</td></tr>))}</tbody>
                    </table>
                  </div>
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            if (subDocs.length > 0 || uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            if (uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            return (
              <div key={item.index}>
                {dividerPage}
                <div className="preview-page" style={{ ...PAGE }}>
                  <PageHeader cf={cf} />
                  <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                    {item.index}. {item.name}
                  </div>
                  <Pending name={item.name} />
                </div>
              </div>
            );
          }

          if (item.index === 13) {
            const subFiles = [
              sb?.sampleAssignment && { label: 'Sample Assignment', ...sb.sampleAssignment },
              sb?.marksFile && { label: 'Evaluation Marks Sheet', ...sb.marksFile }
            ].filter((f: any) => f && f.fileUrl);

            if (subFiles.length > 0 || uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            if (uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            return (
              <div key={item.index}>
                {dividerPage}
                <div className="preview-page" style={{ ...PAGE }}>
                  <PageHeader cf={cf} />
                  <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                    {item.index}. {item.name}
                  </div>
                  <Pending name={item.name} />
                </div>
              </div>
            );
          }

          if (item.index === 15) {
            const students15 = Array.isArray(sb?.students) ? sb.students : [];
            if (students15.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <div className="preview-page" style={{ ...PAGE }}>
                    <PageHeader cf={cf} />
                    <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '16px', letterSpacing: '0.3px' }}>
                      {item.index}. {item.name} — GRADE SHEET &amp; RESULT ANALYSIS
                    </div>
                    <table style={TBLSTYLE}>
                      <thead>
                        <tr>
                          <th style={{ ...TH, width: '40px' }}>Sr</th>
                          <th style={TH}>Enrolment No</th>
                          <th style={{ ...TH, textAlign: 'left' }}>Student Name</th>
                          <th style={{ ...TH, width: '55px' }}>Batch</th>
                          <th style={{ ...TH, width: '70px', backgroundColor: '#fef3c7' }}>Grade</th>
                        </tr>
                      </thead>
                      <tbody>
                        {students15.map((st: any, i: number) => (
                          <tr key={i}>
                            <td style={TDC}>{i + 1}</td>
                            <td style={TDC}>{st.enrolmentNumber || st.studentId || '—'}</td>
                            <td style={TD}>{st.name || st.studentName || '—'}</td>
                            <td style={TDC}>{st.batch || 'A'}</td>
                            <td style={{ ...TDC, fontWeight: 'bold' }}>{st.theoryGrade ?? st.grade ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }
          }

          if (item.index === 18) {
            if (uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles} />
                </div>
              );
            }

            return (
              <div key={item.index}>
                {dividerPage}
                <div className="preview-page" style={{ ...PAGE }}>
                  <PageHeader cf={cf} />
                  <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                    {item.index}. {item.name}
                  </div>
                  <Pending name={item.name} />
                </div>
              </div>
            );
          }

          if (item.index === 19) {
            let docs: any[] = [];
            if (db?.subItemsJson) {
              try { const p = JSON.parse(db.subItemsJson); if (Array.isArray(p.documents)) docs = p.documents; } catch {}
            }
            if (docs.length === 0 && url) docs = [{ id: 'leg', name: 'Lecture Notes', fileName: fn, fileUrl: url }];
            const validDocs = docs.filter((d) => d && d.fileUrl);

            if (validDocs.length > 0 || uploadedFiles.length > 0) {
              return (
                <div key={item.index}>
                  {dividerPage}
                  <UploadedFileEmbeds files={uploadedFiles.length > 0 ? uploadedFiles : validDocs.map((doc: any) => ({ fileUrl: doc.fileUrl, fileName: doc.fileName || doc.name }))} />
                </div>
              );
            }

            return (
              <div key={item.index}>
                {dividerPage}
                <div className="preview-page" style={{ ...PAGE }}>
                  <PageHeader cf={cf} />
                  <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                    {item.index}. {item.name}
                  </div>
                  <Pending name={item.name} />
                </div>
              </div>
            );
          }



          // General items fallback
          if (uploadedFiles.length > 0) {
            return (
              <div key={item.index}>
                {dividerPage}
                <UploadedFileEmbeds files={uploadedFiles} />
              </div>
            );
          }

          return (
            <div key={item.index}>
              {dividerPage}
              <div className="preview-page" style={{ ...PAGE }}>
                <PageHeader cf={cf} />
                <div style={{ fontWeight: 'bold', fontSize: '14px', textDecoration: 'underline', textTransform: 'uppercase', marginBottom: '20px', letterSpacing: '0.3px' }}>
                  {item.index}. {item.name}
                </div>
                <Pending name={item.name} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
