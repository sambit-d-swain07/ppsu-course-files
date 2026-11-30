'use client';

import { useEffect, useState, useRef, useCallback, use, memo } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { Row, Col, ProgressBar, Spinner, Alert, Button, Form, Modal, Table, Card, Tabs, Tab, Badge } from 'react-bootstrap';
import { SAMPLE_PDF_DATA_URL } from '@/lib/sample-pdf';
import { parseItem4StudentList } from '@/lib/student-parser';
import { LAB_VISIBLE_ITEMS, LAB_EDITABLE_ITEMS } from '@/lib/subject-access';
import { isChecklistItemComplete, SHARED_COORDINATOR_ITEMS } from '@/lib/course-progress';
import { uploadToBlob, validateFileSize, getDisplayFileUrl } from '@/lib/blob-upload';
import UploadLoadingOverlay from '@/components/ui/UploadLoadingOverlay';

const CHECKLIST_ITEMS = [
  { index: 1,  name: 'Institute Vision, Mission & PEO, PSO & PO',                           maxScore: 10, required: true  },
  { index: 2,  name: 'Time Table of the Faculty',                                             maxScore: 10, required: true  },
  { index: 3,  name: 'Course information sheet (objectives, pre-requisites, outcomes / Syllabus)', maxScore: 10, required: true  },
  { index: 4,  name: 'Student Name List',                                                    maxScore: 10, required: true  },
  { index: 5,  name: 'Department Academic Calendar',                                         maxScore: 10, required: true  },
  { index: 6,  name: 'Course delivery details (Lesson Plan of Lecture & Lab/Tutorials)',     maxScore: 10, required: true  },
  { index: 7,  name: 'List of Laboratory Experiments',                                       maxScore: 10, required: true  },
  { index: 8,  name: 'Laboratory Rubrics',                                                   maxScore: 10, required: true  },
  { index: 9,  name: 'Theory Continuous Evaluation Rubrics',                                 maxScore: 10, required: true  },
  { index: 10, name: 'Lab Manuals / Tutorials',                                              maxScore: 10, required: true  },
  { index: 11, name: 'Internal Assessment 1',                                                maxScore: 10, required: true  },
  { index: 12, name: 'Internal Assessment 2',                                                maxScore: 10, required: true  },
  { index: 13, name: 'Guidelines / Documents related to Evaluation Criteria',                maxScore: 10, required: true  },
  { index: 14, name: 'Attendance register (ERP)',                                            maxScore: 10, required: true  },
  { index: 15, name: 'University exam',                                                      maxScore: 10, required: true  },
  { index: 16, name: 'CO Attainment output sheet',                                           maxScore: 10, required: false },
  { index: 17, name: 'PO Attainment output sheet',                                           maxScore: 10, required: false },
  { index: 18, name: 'Action to be taken for next year based on CO attainment',              maxScore: 10, required: true  },
  { index: 19, name: 'Lecture notes',                                                        maxScore: 20, required: true  }
];

/** Indices of checklist items that are required — derived from CHECKLIST_ITEMS to keep in sync. */
const REQUIRED_ITEM_INDICES = CHECKLIST_ITEMS.filter((i) => i.required).map((i) => i.index);

const PREDEFINED_THEORY_CRITERIA = [
  { id: 'predef-project',      label: 'Project' },
  { id: 'predef-case-study',   label: 'Case Study' },
  { id: 'predef-assignment',   label: 'Assignment' },
  { id: 'predef-termwork',     label: 'Termwork' },
  { id: 'predef-gd',           label: 'Group Discussion' },
  { id: 'predef-field-visit',  label: 'Field Visit' },
  { id: 'predef-presentation', label: 'Presentation' },
  { id: 'predef-self-learning',label: 'Self Learning' },
  { id: 'predef-faculty-eval', label: 'Faculty Evaluation' },
];

const LAB_TEACHER_ITEM_INDICES     = LAB_VISIBLE_ITEMS;   // shown to lab teacher
const LAB_TEACHER_EDITABLE_ITEM_INDICES = LAB_EDITABLE_ITEMS; // actually writable [2, 4, 7, 8, 19]

// Title-case helper for criterion labels
const toTitleCase = (s: string) => s.replace(/\w\S*/g, t => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase());
const SCHOOL_LABELS: Record<string, string> = {
  SOE: 'SOE (School of Engineering)',
  IDS: 'IDS',
  ICA: 'ICA'
};

function statusBadgeClass(status: string) {
  switch (status) {
    case 'APPROVED':        return 'badge-custom-approved';
    case 'SUBMITTED':
    case 'UNDER_REVIEW':   return 'badge-custom-review';
    case 'NEEDS_REVISION': return 'badge-custom-revision';
    default:               return 'badge-custom-draft';
  }
}

function statusLabel(status: string) {
  const map: Record<string, string> = {
    DRAFT: 'Draft', SUBMITTED: 'Submitted', UNDER_REVIEW: 'Under Review',
    NEEDS_REVISION: 'Needs Revision', APPROVED: 'Approved'
  };
  return map[status] ?? status;
}


const uploadFileToServer = async (file: File, onProgress?: (pct: number) => void): Promise<string> => {
  validateFileSize(file);
  return await uploadToBlob(file, { onProgress });
};



const normalizeCriteria = (value: unknown) => (Array.isArray(value) ? value : [])
  .filter((criterion: any) => criterion && typeof criterion === 'object' && String(criterion.id || '').trim())
  .map((criterion: any) => ({
    ...criterion,
    id: String(criterion.id),
    label: String(criterion.label || 'Criterion'),
    max: Number(criterion.max) || 0
  }));

export default function FacultyCourseFileDetailClient({ courseFileId }: { courseFileId: string }) {
  const router = useRouter();
  const [courseFile, setCourseFile] = useState<any>(null);
  const [checklist, setChecklist] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [resumedItemIndex, setResumedItemIndex] = useState<number | null>(null);
  const hasAutoScrolledRef = useRef(false);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [userRole, setUserRole] = useState<string>('');
  const [headerSaving, setHeaderSaving] = useState(false);
  const [headerEdit, setHeaderEdit] = useState({
    facultyName: '', department: '', school: '', semester: '', courseCode: '', courseTitle: '', division: ''
  });
  const [facultyConfirmed, setFacultyConfirmed] = useState(false);
  const [facultySignatureName, setFacultySignatureName] = useState('');
  const [access, setAccess] = useState<{
    mode: string;
    accessLevel?: 'FULL' | 'LAB' | 'NONE';
    batch?: string;
    ownedBatches?: string[];
    facultyName?: string;
    allowedItems?: number[];
    editableItems?: number[];
    role?: string;
    isAdmin?: boolean;
    rolesSummary?: string;
    lockBannerText?: string | null;
    isSubmitted?: boolean;
    submittedBatchesMap?: Record<string, boolean>;
  }>({ mode: 'OWNER' });

  useEffect(() => {
    fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user?.role) setUserRole(data.user.role);
      })
      .catch(() => {});
  }, []);
  const saveTimeoutsRef = useRef<Record<number, NodeJS.Timeout>>({});
  const saveSeqRef = useRef<Record<number, number>>({});
  const inFlightSavesRef = useRef<Record<number, Promise<boolean> | null>>({});
  const lastFailedSaveRef = useRef<{ itemIndex: number; subs: any; status: string } | null>(null);
  const [rubricSaveStatus, setRubricSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastSavedTime, setLastSavedTime] = useState<string>('');
  const [rubricSaveError, setRubricSaveError] = useState<string>('');
  const [rubricInvalidErrors, setRubricInvalidErrors] = useState<Record<string, string>>({});
  const [ctUploadBatch, setCtUploadBatch] = useState<'A' | 'B' | 'C'>('A');
  // Refs that always hold the latest rows — needed so debounced save callbacks
  // don't capture stale closures and overwrite marks the user just typed.
  const item8RowsRef = useRef<any[]>([]);
  const item9RowsRef = useRef<any[]>([]);
  const item8CriteriaRef = useRef<any[]>([]);
  const item9CriteriaRef = useRef<any[]>([]);
  const [activeIaItem, setActiveIaItem] = useState<number | null>(null);
  const [addDocName, setAddDocName] = useState('Mark Statement & Result Analysis');
  const [addDocFile, setAddDocFile] = useState<File | null>(null);
  const [viewingDoc, setViewingDoc] = useState<{ title: string; fileName: string; fileUrl?: string } | null>(null);
  // Item 8 and Item 9 student marks state. Student identity fields are synced from Item 4.
  const [rubricsModalOpen, setRubricsModalOpen] = useState(false);
  const [activeRubricBatchId, setActiveRubricBatchId] = useState<string>('batch-a');
  const [practicalCols, setPracticalCols] = useState<string[]>([]);
  const [rubricStudents, setRubricStudents] = useState<any[]>([]);

  // Item 9 state is kept as one shared per-student table, with custom criteria.
  const [item9ModalOpen, setItem9ModalOpen] = useState(false);
  const [activeExpTab, setActiveExpTab] = useState('exp-1');
  const [experimentSheets, setExperimentSheets] = useState<any[]>([]);
  const [continuousCriteria, setContinuousCriteria] = useState<any[]>([]);
  const [hasSeparatePracticalGrade, setHasSeparatePracticalGrade] = useState(false);

  // Item 1 text-input state (Vision, Mission, PEO, PSO, PO)
  const ITEM1_CHAR_LIMITS: Record<string, number> = { vision: 2000, mission: 2000, deptVision: 2000, deptMission: 2000, peo: 6000, pso: 6000, po: 6000 };
  const [item1RowDrafts, setItem1RowDrafts] = useState<Record<string, string[]>>({});
  const [item1Drafts, setItem1Drafts] = useState<Record<string, string>>({ vision: '', mission: '', deptVision: '', deptMission: '', peo: '', pso: '', po: '' });
  const [item1Saving, setItem1Saving] = useState<Record<string, boolean>>({ vision: false, mission: false, deptVision: false, deptMission: false, peo: false, pso: false, po: false });

  // Lifted state for Items 8 & 9 — populated once in fetchData, updated surgically on mark changes
  const [numPracticals, setNumPracticals] = useState<number>(4);
  const [item8Rows, setItem8Rows] = useState<any[]>([]);
  const [item8Criteria, setItem8Criteria] = useState<any[]>([]);
  const [item9Rows, setItem9Rows] = useState<any[]>([]);
  const [item9Criteria, setItem9Criteria] = useState<any[]>([]);
  // Item 9 custom criterion add panel state
  const [item9CustomLabel, setItem9CustomLabel] = useState('');
  const [item9CustomMax, setItem9CustomMax] = useState<number>(10);
  const [labTeacherDeclared, setLabTeacherDeclared] = useState(false);
  const [uploadingItem, setUploadingItem] = useState<number | string | null>(null);
  const [removingItem, setRemovingItem] = useState<number | string | null>(null);
  const [isUploadingOverlay, setIsUploadingOverlay] = useState(false);
  const [uploadOverlayMessage, setUploadOverlayMessage] = useState('Uploading...');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [gradeSheetConvertLoading, setGradeSheetConvertLoading] = useState(false);
  const [gradeSheetExcelModal, setGradeSheetExcelModal] = useState<{ fileName: string; rows: string[][] } | null>(null);

  // Item 19 Lecture Notes Multi-document state
  const [item19ModalOpen, setItem19ModalOpen] = useState(false);
  const [item19DocName, setItem19DocName] = useState('');
  const [item19DocFile, setItem19DocFile] = useState<File | null>(null);

  const hashString = (str: string): number => {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash);
  };

  const generateBreakdown = useCallback((totalMark: number, seedKey: string, maxMark = 20) => {
    const roundedTotal = Math.max(0, Math.min(maxMark, Math.ceil(Number(totalMark) || 0)));
    
    if (roundedTotal === maxMark) {
      const q = maxMark / 4;
      return { a: q, b: q, c: q, d: q, total: maxMark };
    }
    if (roundedTotal === 0) {
      return { a: 0, b: 0, c: 0, d: 0, total: 0 };
    }

    const hash = hashString(`${seedKey}-${roundedTotal}`);
    const targetUnits = Math.round(roundedTotal * 2);
    const maxUnitsPerCol = Math.round((maxMark / 4) * 2);
    
    const baseAvg = Math.floor(targetUnits / 4);
    let units = [baseAvg, baseAvg, baseAvg, baseAvg];
    let remainder = targetUnits - (baseAvg * 4);

    const shift = hash % 4;
    const shuffledOrder = [
      (0 + shift) % 4,
      (1 + shift) % 4,
      (2 + shift) % 4,
      (3 + shift) % 4,
    ];

    for (let i = 0; i < remainder; i++) {
      const colIdx = shuffledOrder[i % 4];
      units[colIdx]++;
    }

    for (let i = 0; i < 4; i++) {
      if (units[i] > maxUnitsPerCol) {
        const overflow = units[i] - maxUnitsPerCol;
        units[i] = maxUnitsPerCol;
        for (let j = 0; j < 4; j++) {
          if (i !== j && units[j] + overflow <= maxUnitsPerCol) {
            units[j] += overflow;
            break;
          }
        }
      }
    }

    for (let pass = 0; pass < 5; pass++) {
      let changed = false;
      for (let i = 0; i < 3; i++) {
        if (units[i] === units[i + 1]) {
          const otherIdx = (i + 2) % 4;
          if (units[i] < maxUnitsPerCol && units[otherIdx] > 0) {
            units[i]++;
            units[otherIdx]--;
            changed = true;
          } else if (units[i] > 0 && units[otherIdx] < maxUnitsPerCol) {
            units[i]--;
            units[otherIdx]++;
            changed = true;
          }
        }
      }
      if (!changed) break;
    }

    const a = units[0] / 2;
    const b = units[1] / 2;
    const c = units[2] / 2;
    const d = units[3] / 2;
    const sum = Math.ceil(a + b + c + d);

    return { a, b, c, d, total: sum };
  }, []);

  const calcStudentAverages = useCallback((row: any, numP: number) => {
    const practicals = row.practicals || {};
    let sum = 0;
    for (let i = 1; i <= numP; i++) {
      sum += Number(practicals[`P${i}`]) || 0;
    }
    const rawAvg10 = numP > 0 ? sum / numP : 0;
    const avg10 = numP > 0 ? Math.ceil(rawAvg10) : 0;
    const avg20 = numP > 0 ? Math.ceil(rawAvg10 * 2) : 0;
    return { avg10, avg20 };
  }, []);

  const fetchData = async (showSpinner = false) => {
    if (!courseFileId) return;
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch(`/api/course-files/${courseFileId}`);
      if (!res.ok) {
        let errMsg = 'Failed to load course details';
        try { const errData = await res.json(); errMsg = errData.error || errMsg; } catch (_) {}
        setActionError(errMsg);
        setLoading(false);
        return;
      }
      const data = await res.json();
      if (!data || !data.courseFile) {
        setActionError('Course file not found or inaccessible.');
        setLoading(false);
        return;
      }
      setCourseFile(data.courseFile);
      const checklistItems = Array.isArray(data.checklistItems) ? data.checklistItems.filter(Boolean) : [];
      setChecklist(checklistItems);
      if (!hasAutoScrolledRef.current && checklistItems.length > 0) {
        hasAutoScrolledRef.current = true;
        const firstIncomplete = CHECKLIST_ITEMS.find((item) => {
          const dbItem = checklistItems.find((c: any) => c.itemIndex === item.index);
          if (!dbItem) return true;
          if (dbItem.isCoordinatorShared || item.index === 5) return false;
          return dbItem.status !== 'UPLOADED' && dbItem.status !== 'SUBMITTED' && !dbItem.fileName;
        });
        if (firstIncomplete && firstIncomplete.index > 1) {
          setResumedItemIndex(firstIncomplete.index);
          setTimeout(() => {
            document.getElementById(`checklist-item-${firstIncomplete.index}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 500);
        }
      }
      const loadedAccess = data.courseFile.access || { mode: 'OWNER' };
      setAccess(loadedAccess);

      setHeaderEdit({
        facultyName: data.courseFile.facultyName || data.courseFile.faculty?.name || '',
        department: data.courseFile.department || data.courseFile.faculty?.department || '',
        school: data.courseFile.school || data.courseFile.faculty?.school || 'School of Engineering',
        semester: data.courseFile.semester || '',
        courseCode: data.courseFile.courseCode || '',
        courseTitle: data.courseFile.courseTitle || '',
        division: data.courseFile.division || ''
      });

      setFacultySignatureName(data.courseFile.facultySignatureName || data.courseFile.faculty?.name || '');
      setFacultyConfirmed(!!data.courseFile.facultyConfirmed);

      // Build merged student list from Item 4 (main + all batch submissions)
      const buildStudentList = (items: any[]) => {
        const db4 = items.find((c: any) => c.itemIndex === 4);
        let raw4: any = {};
        try { if (db4?.subItemsJson) raw4 = JSON.parse(db4.subItemsJson); } catch {}
        const seenIds = new Set<string>();
        const all: any[] = [];
        const add = (student: any, idx: number) => {
          const id = student.id || student.studentId || student.enrolmentNumber || student.rollNo || `s-${idx}`;
          if (id && !seenIds.has(id)) {
            seenIds.add(id);
            all.push({ id, name: student.name || student.studentName || '', enrolmentNumber: student.enrolmentNumber || student.enrollmentNumber || student.rollNo || '', batch: student.batch });
          }
        };
        (Array.isArray(raw4?.students) ? raw4.students : []).filter(Boolean).forEach(add);
        if (Array.isArray(db4?.batchSubmissions)) {
          db4.batchSubmissions.forEach((bSub: any) => {
            let bs: any[] = Array.isArray(bSub.students) ? bSub.students : [];
            if (!bs.length && bSub.subItemsJson) { try { const p = JSON.parse(bSub.subItemsJson); if (Array.isArray(p.students)) bs = p.students; } catch {} }
            bs.filter(Boolean).forEach(add);
          });
        }
        if (loadedAccess.mode === 'LAB_BATCH' && loadedAccess.batch) {
          const targetBatch = String(loadedAccess.batch).toUpperCase().trim();
          return all.filter((student) => {
            const raw = String(student.batch || '').toUpperCase().trim();
            const normalized = raw.replace(/^BATCH[-\s]*/i, '').trim();
            return normalized === targetBatch;
          });
        }
        return all;
      };

      const buildItem8Rows = (items: any[], studentList: any[]) => {
        const dbItem = items.find((c: any) => c.itemIndex === 8);
        let rawSubs: any = {};
        try { if (dbItem?.subItemsJson) rawSubs = JSON.parse(dbItem.subItemsJson); } catch {}
        
        if (rawSubs.numPracticals) {
          setNumPracticals(Math.max(1, Math.min(20, Number(rawSubs.numPracticals))));
        }

        const storedById = new Map<string, any>(
          (Array.isArray(rawSubs.students) ? rawSubs.students : []).filter(Boolean).map((r: any) => [r.studentId || r.enrolmentNumber, r])
        );

        const labDataMap = new Map<string, any>();
        if (Array.isArray(dbItem?.batchSubmissions)) {
          dbItem.batchSubmissions.forEach((bSub: any) => {
            let bs: any[] = Array.isArray(bSub.students) ? bSub.students : [];
            if (!bs.length && bSub.subItemsJson) {
              try { const p = JSON.parse(bSub.subItemsJson); if (Array.isArray(p.students)) bs = p.students; } catch {}
            }
            bs.forEach((st: any) => {
              const id = st.studentId || st.id || st.enrolmentNumber;
              if (id) labDataMap.set(id, { ...(labDataMap.get(id) || {}), ...st });
            });
          });
        }

        const autoRows = studentList.map((s: any) => {
          const prev = storedById.get(s.id) || storedById.get(s.enrolmentNumber) || {};
          const lm = labDataMap.get(s.id) || labDataMap.get(s.enrolmentNumber) || {};

          const practicals = lm.practicals || lm.scores || prev.practicals || prev.scores || {};
          const termWork = lm.termWork ?? prev.termWork ?? prev.marks?.['term-work'] ?? 0;
          const internalViva = lm.internalViva ?? prev.internalViva ?? prev.marks?.['internal-viva'] ?? 0;
          const esePerformance = lm.esePerformance ?? prev.esePerformance ?? prev.marks?.['ese-performance'] ?? 0;
          const eseExternalViva = lm.eseExternalViva ?? prev.eseExternalViva ?? prev.marks?.['ese-external-viva'] ?? 0;

          return {
            studentId: s.id,
            name: s.name,
            enrolmentNumber: s.enrolmentNumber,
            batch: s.batch || lm.batch || prev.batch || 'A',
            practicals,
            termWork: Number(termWork) || 0,
            internalViva: Number(internalViva) || 0,
            esePerformance: Number(esePerformance) || 0,
            eseExternalViva: Number(eseExternalViva) || 0
          };
        });

        const manualRows = (Array.isArray(rawSubs.students) ? rawSubs.students : [])
          .filter((r: any) => r?.isManual)
          .map((r: any) => ({
            studentId: r.studentId,
            name: r.name,
            enrolmentNumber: r.enrolmentNumber,
            batch: r.batch || 'A',
            isManual: true,
            practicals: r.practicals || {},
            termWork: Number(r.termWork) || 0,
            internalViva: Number(r.internalViva) || 0,
            esePerformance: Number(r.esePerformance) || 0,
            eseExternalViva: Number(r.eseExternalViva) || 0
          }));

        return [...autoRows, ...manualRows];
      };

      const buildRows = (items: any[], itemIndex: number, studentList: any[]) => {
        const dbItem = items.find((c: any) => c.itemIndex === itemIndex);
        let rawSubs: any = {};
        try { if (dbItem?.subItemsJson) rawSubs = JSON.parse(dbItem.subItemsJson); } catch {}
        const defaultCriteria = [{ id: 'internal-1', label: 'Internal 1', max: 30, fixed: true }, { id: 'internal-2', label: 'Internal 2', max: 30, fixed: true }];
        const criteria = (Array.isArray(rawSubs.criteria) && rawSubs.criteria.length ? rawSubs.criteria : defaultCriteria)
          .filter((c: any) => c && String(c.id || '').trim())
          .map((c: any) => {
            const idStr = String(c.id);
            const normalizedId = idStr === 'internal-exam-1' ? 'internal-1' : idStr === 'internal-exam-2' ? 'internal-2' : idStr;
            return { ...c, id: normalizedId, label: String(c.label || 'Criterion'), max: Number(c.max) || 0 };
          });

        const storedById = new Map<string, any>(
          (Array.isArray(rawSubs.students) ? rawSubs.students : []).filter(Boolean).map((r: any) => [r.studentId || r.enrolmentNumber, r])
        );
        const labMarks = new Map<string, Record<string, number>>();
        if (Array.isArray(dbItem?.batchSubmissions)) {
          dbItem.batchSubmissions.forEach((bSub: any) => {
            let bs: any[] = Array.isArray(bSub.students) ? bSub.students : [];
            if (!bs.length && bSub.subItemsJson) { try { const p = JSON.parse(bSub.subItemsJson); if (Array.isArray(p.students)) bs = p.students; } catch {} }
            bs.forEach((st: any) => {
              const id = st.studentId || st.id || st.enrolmentNumber;
              if (id && st.marks) labMarks.set(id, { ...(labMarks.get(id) || {}), ...st.marks });
            });
          });
        }

        const currentRefRows = itemIndex === 8 ? item8RowsRef.current : item9RowsRef.current;
        const autoRows = studentList.map((s: any) => {
          const prev = storedById.get(s.id) || storedById.get(s.enrolmentNumber) || {};
          const inMem = (currentRefRows || []).find((r: any) => r.studentId === s.id || (s.enrolmentNumber && r.enrolmentNumber === s.enrolmentNumber));
          const lm = labMarks.get(s.id) || labMarks.get(s.enrolmentNumber) || {};
          const marks: Record<string, number> = {};
          criteria.forEach((c: any) => {
            const altId = c.id === 'internal-1' ? 'internal-exam-1' : c.id === 'internal-2' ? 'internal-exam-2' : c.id;
            const v = inMem?.marks?.[c.id] ?? lm[c.id] ?? lm[altId] ?? prev.marks?.[c.id] ?? prev.marks?.[altId];
            marks[c.id] = v !== undefined ? Number(v) : 0;
          });
          return { studentId: s.id, name: s.name, enrolmentNumber: s.enrolmentNumber, marks, batch: s.batch || lm.batch || prev.batch || 'A' };
        });
        const manualRows = (Array.isArray(rawSubs.students) ? rawSubs.students : [])
          .filter((r: any) => r?.isManual)
          .map((r: any) => {
            const marks = { ...(r.marks || {}) };
            criteria.forEach((c: any) => {
              const altId = c.id === 'internal-1' ? 'internal-exam-1' : c.id === 'internal-2' ? 'internal-exam-2' : c.id;
              if (marks[c.id] === undefined && marks[altId] !== undefined) {
                marks[c.id] = marks[altId];
              }
              if (marks[c.id] === undefined) marks[c.id] = 0;
            });
            return { studentId: r.studentId, name: r.name, enrolmentNumber: r.enrolmentNumber, marks, isManual: true, batch: r.batch };
          });
        return { rows: [...autoRows, ...manualRows], criteria };
      };

      const mergedStudentList = buildStudentList(checklistItems);
      const r8 = buildItem8Rows(checklistItems, mergedStudentList);
      const { rows: r9, criteria: c9 } = buildRows(checklistItems, 9, mergedStudentList);
      setItem8Rows(r8); item8RowsRef.current = r8;
      setItem9Rows(r9); item9RowsRef.current = r9;
      setItem9Criteria(c9); item9CriteriaRef.current = c9;

      const item8 = checklistItems.find((cli: any) => cli.itemIndex === 8);
      if (item8?.subItemsJson) {
        try {
          const parsed = JSON.parse(item8.subItemsJson);
          if (parsed.criteria) setPracticalCols(parsed.criteria);
          if (parsed.students) setRubricStudents(parsed.students);
        } catch (e) {}
      }

      const item9 = checklistItems.find((cli: any) => cli.itemIndex === 9);
      if (item9?.subItemsJson) {
        try {
          const parsed = JSON.parse(item9.subItemsJson);
          if (parsed.criteria) setContinuousCriteria(parsed.criteria);
          if (parsed.students) setExperimentSheets(parsed.students);
        } catch (e) {}
      }

      const item15 = checklistItems.find((cli: any) => cli.itemIndex === 15);
      if (item15?.subItemsJson) {
        try {
          const parsed = JSON.parse(item15.subItemsJson);
          setHasSeparatePracticalGrade(Boolean(parsed.hasSeparatePracticalGrade));
        } catch (e) {}
      }

      // Populate Item 1 text drafts from saved textContent
      const item1 = checklistItems.find((cli: any) => cli.itemIndex === 1);
      if (item1?.subItemsJson) {
        try {
          const p = JSON.parse(item1.subItemsJson);
          setItem1Drafts({
            vision:     p.vision?.textContent     || '',
            mission:    p.mission?.textContent    || '',
            deptVision: p.deptVision?.textContent || '',
            deptMission:p.deptMission?.textContent|| '',
            peo:        p.peo?.textContent        || '',
            pso:        p.pso?.textContent        || '',
            po:         p.po?.textContent         || '',
          });
        } catch (e) {}
      }
    } catch (err: any) {
      setActionError(err.message || 'Error loading page');
    } finally {
      setLoading(false);
    }
  };

  // Reset upload progress whenever overlay closes
  useEffect(() => {
    if (!isUploadingOverlay) setUploadProgress(null);
  }, [isUploadingOverlay]);

  const patchChecklistItemState = (itemIndex: number, serverItem?: any, fallbackPatch?: Record<string, any>) => {
    setChecklist((prev) => {
      const idx = prev.findIndex((c: any) => c.itemIndex === itemIndex);
      const existing = idx >= 0 ? prev[idx] : { itemIndex, status: 'EMPTY' };
      const merged = {
        ...existing,
        ...(fallbackPatch || {}),
        ...(serverItem && typeof serverItem === 'object' ? serverItem : {}),
        itemIndex,
      };
      const next = idx >= 0 ? prev.map((c: any) => (c.itemIndex === itemIndex ? merged : c)) : [...prev, merged];
      const completed = next.filter((cli: any) => isChecklistItemComplete(cli, courseFile)).length;
      setCourseFile((cf: any) => (cf ? { ...cf, progress: completed } : cf));
      return next;
    });
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (courseFileId) fetchData(true); }, [courseFileId]);

  // isBatchSubmitted: use server-computed flag so it's consistent with backend enforcement
  const isBatchSubmitted = access?.mode === 'LAB_BATCH' && Boolean(access?.isSubmitted);
  const isLocked = !['DRAFT', 'NEEDS_REVISION'].includes(courseFile?.status) || isBatchSubmitted;

  /**
   * isRowEditableByCurrentFaculty — determines whether a student row (identified by its batch)
   * can be edited by the currently logged-in user.
   *
   * Rules:
   *  - If the file is locked entirely → false.
   *  - LAB_BATCH mode: only rows in the user's own batch AND only if not submitted yet.
   *  - OWNER (Course Teacher) mode: editable if EITHER this user owns the batch (no separate owner
   *    submitted it yet) OR no one has submitted that batch yet (CT fallback).
   *    Once the batch owner submits, that batch becomes read-only for the CT too.
   */
  const isRowEditableByCurrentFaculty = useCallback((rowBatch?: string) => {
    if (isLocked) return false;
    const rawStr = String(rowBatch || 'A').toUpperCase().trim();
    const match = rawStr.match(/[A-C]/);
    const targetBatch = match ? match[0] : 'A';

    // Get user's explicitly assigned lab batches (e.g. ['A'] for Kamini Sharma)
    const ownedBatches = (access?.ownedBatches && access.ownedBatches.length > 0)
      ? access.ownedBatches.map((b) => String(b).toUpperCase().trim())
      : (access?.batch ? [String(access.batch).toUpperCase().trim()] : []);

    // If user is assigned as lab teacher to specific batch(es), enforce strict batch ownership
    if (ownedBatches.length > 0) {
      const isOwned = ownedBatches.includes(targetBatch);
      const isBatchSubmitted = Boolean(access?.submittedBatchesMap?.[targetBatch] || (targetBatch === access?.batch && access?.isSubmitted));
      return isOwned && !isBatchSubmitted;
    }

    // Fallback for Course Teacher without specific lab batch assignments:
    // Course Teacher can edit batches that have not been submitted by a separate lab teacher
    if (access?.accessLevel === 'FULL' || access?.mode === 'OWNER') {
      const isBatchSubmittedByOther = Boolean(access?.submittedBatchesMap?.[targetBatch]);
      return !isBatchSubmittedByOther;
    }

    return false;
  }, [isLocked, access]);

  const handleItem8StudentChange = useCallback((studentId: string, field: string, value: any, pKey?: string) => {
    if (isLocked) return;
    const targetRow = item8Rows.find(r => r.studentId === studentId || r.id === studentId);
    if (targetRow && !isRowEditableByCurrentFaculty(targetRow.batch)) return;

    const rawStr = value === null || value === undefined ? '' : String(value).trim();
    const maxCap = pKey ? 10 : ((field === 'esePerformance' || field === 'eseExternalViva') ? 30 : 20);
    const errKey = `${studentId}:${pKey || field}`;

    let isValid = true;
    let parsedVal: number | '' = '';
    if (rawStr !== '') {
      const num = Number(rawStr);
      if (Number.isNaN(num) || num < 0 || num > maxCap) {
        isValid = false;
        parsedVal = value;
      } else {
        parsedVal = num;
      }
    }

    setRubricInvalidErrors((prev) => {
      const next = { ...prev };
      if (!isValid) next[errKey] = `Enter 0-${maxCap}`;
      else delete next[errKey];
      return next;
    });

    setItem8Rows(prev => {
      const updated = prev.map(row => {
        if (row.studentId !== studentId && row.id !== studentId) return row;
        if (!isRowEditableByCurrentFaculty(row.batch)) return row;
        if (pKey) {
          const practicals = { ...(row.practicals || {}) };
          practicals[pKey] = parsedVal;
          return { ...row, practicals };
        } else {
          return { ...row, [field]: parsedVal };
        }
      });
      item8RowsRef.current = updated;
      if (!isValid) {
        if (saveTimeoutsRef.current[8]) {
          clearTimeout(saveTimeoutsRef.current[8]);
          delete saveTimeoutsRef.current[8];
        }
        return updated;
      }
      if (saveTimeoutsRef.current[8]) clearTimeout(saveTimeoutsRef.current[8]);
      setRubricSaveStatus('saving');
      setRubricSaveError('');
      saveTimeoutsRef.current[8] = setTimeout(() => {
        delete saveTimeoutsRef.current[8];
        const subs = getSubItems(8) || {};
        subs.numPracticals = numPracticals;
        subs.students = item8RowsRef.current;
        saveStructuredItem(8, subs, 'UPLOADED');
      }, 1000);
      return updated;
    });
  }, [isLocked, numPracticals, item8Rows, isRowEditableByCurrentFaculty]);

  const handleItem8StudentBlur = useCallback(() => {
    if (isLocked) return;
    if (Object.keys(rubricInvalidErrors).length > 0) return;
    if (saveTimeoutsRef.current[8]) {
      clearTimeout(saveTimeoutsRef.current[8]);
      delete saveTimeoutsRef.current[8];
      const subs = getSubItems(8) || {};
      subs.numPracticals = numPracticals;
      subs.students = item8RowsRef.current;
      saveStructuredItem(8, subs, 'UPLOADED');
    }
  }, [isLocked, numPracticals, rubricInvalidErrors]);

  const handleNumPracticalsChange = useCallback((val: number) => {
    if (isLocked || access.mode === 'LAB_BATCH') return;
    const clamped = Math.max(1, Math.min(20, val || 1));
    setNumPracticals(clamped);
    const subs = getSubItems(8) || {};
    subs.numPracticals = clamped;
    subs.students = item8Rows;
    debouncedSaveStructuredItem(8, subs, 'UPLOADED');
  }, [isLocked, access.mode, item8Rows]);

  // Item 9 — toggle a predefined criterion on/off
  const handleToggleTheoryCriterion = useCallback((predefId: string, label: string, checked: boolean, maxMarks: number) => {
    if (isLocked) return;
    const subs = getSubItems(9) || {};
    const existing: any[] = Array.isArray(subs.criteria) ? subs.criteria : [];

    if (checked) {
      // Add criterion if not already present
      if (!existing.find((c: any) => c.id === predefId)) {
        subs.criteria = [...existing, { id: predefId, label, max: maxMarks, fixed: false, predefined: true }];
      } else {
        return; // already there
      }
    } else {
      // Check if any student has marks for this criterion
      const students: any[] = Array.isArray(subs.students) ? subs.students : [];
      const hasMarks = students.some((s: any) => (s.marks?.[predefId] || 0) > 0);
      if (hasMarks) {
        const confirmed = window.confirm(
          `Some students have marks entered for "${label}". Removing this criterion will delete those marks. Continue?`
        );
        if (!confirmed) return;
        // Clear marks for this criterion
        subs.students = students.map((s: any) => {
          const m = { ...(s.marks || {}) };
          delete m[predefId];
          return { ...s, marks: m };
        });
      }
      subs.criteria = existing.filter((c: any) => c.id !== predefId);
    }

    subs.students = syncStudentRows(9, subs.students || [], subs.criteria);
    const newCriteria = normalizeCriteria(subs.criteria);
    setItem9Criteria(newCriteria); item9CriteriaRef.current = newCriteria;
    setItem9Rows(prev => {
      const next = prev.map(r => {
        const m = { ...r.marks };
        newCriteria.forEach((c: any) => { if (m[c.id] === undefined) m[c.id] = 0; });
        return { ...r, marks: m };
      });
      item9RowsRef.current = next;
      return next;
    });
    debouncedSaveStructuredItem(9, subs, 'UPLOADED');
  }, [isLocked, checklist, item9Criteria]);

  // Item 9 — add a fully custom criterion
  const handleAddCustomTheoryCriterion = useCallback((label: string, maxMarks: number) => {
    if (isLocked || !label.trim() || maxMarks <= 0) return;
    const subs = getSubItems(9) || {};
    const existing: any[] = Array.isArray(subs.criteria) ? subs.criteria : [];
    const newId = `custom-${Date.now()}`;
    subs.criteria = [...existing, { id: newId, label: toTitleCase(label.trim()), max: maxMarks, fixed: false, predefined: false }];
    subs.students = syncStudentRows(9, subs.students || [], subs.criteria);
    const newCriteria = normalizeCriteria(subs.criteria);
    setItem9Criteria(newCriteria); item9CriteriaRef.current = newCriteria;
    setItem9Rows(prev => {
      const next = prev.map(r => {
        const m = { ...r.marks };
        newCriteria.forEach((c: any) => { if (m[c.id] === undefined) m[c.id] = 0; });
        return { ...r, marks: m };
      });
      item9RowsRef.current = next;
      return next;
    });
    debouncedSaveStructuredItem(9, subs, 'UPLOADED');
  }, [isLocked, checklist]);

  // Item 9 — remove any (non-fixed) criterion with optional confirmation
  const handleRemoveTheoryCriterion = useCallback((criterionId: string, label: string) => {
    if (isLocked) return;
    const subs = getSubItems(9) || {};
    const students: any[] = Array.isArray(subs.students) ? subs.students : [];
    const hasMarks = students.some((s: any) => (s.marks?.[criterionId] || 0) > 0);
    if (hasMarks) {
      const confirmed = window.confirm(
        `Some students have marks entered for "${label}". Removing this criterion will delete those marks. Continue?`
      );
      if (!confirmed) return;
      subs.students = students.map((s: any) => {
        const m = { ...(s.marks || {}) };
        delete m[criterionId];
        return { ...s, marks: m };
      });
    }
    subs.criteria = (Array.isArray(subs.criteria) ? subs.criteria : []).filter((c: any) => c.id !== criterionId);
    subs.students = syncStudentRows(9, subs.students || [], subs.criteria);
    const newCriteria = normalizeCriteria(subs.criteria);
    setItem9Criteria(newCriteria); item9CriteriaRef.current = newCriteria;
    setItem9Rows(prev => {
      const next = prev.map(r => {
        const m = { ...r.marks };
        newCriteria.forEach((c: any) => { if (m[c.id] === undefined) m[c.id] = 0; });
        return { ...r, marks: m };
      });
      item9RowsRef.current = next;
      return next;
    });
    debouncedSaveStructuredItem(9, subs, 'UPLOADED');
  }, [isLocked, checklist]);

  // Item 9 — update max marks on a predefined criterion inline
  const handleUpdateTheoryCriterionMax = useCallback((criterionId: string, newMax: number) => {
    if (isLocked || newMax <= 0) return;
    const subs = getSubItems(9) || {};
    subs.criteria = (Array.isArray(subs.criteria) ? subs.criteria : []).map((c: any) =>
      c.id === criterionId ? { ...c, max: newMax } : c
    );
    const newCriteria = normalizeCriteria(subs.criteria);
    setItem9Criteria(newCriteria); item9CriteriaRef.current = newCriteria;
    debouncedSaveStructuredItem(9, subs, 'UPLOADED');
  }, [isLocked, checklist]);

  const handleMarkChange = useCallback((itemIndex: number, studentId: string, criterionId: string, value: number) => {
    if (isLocked) return;
    if (itemIndex === 8) {
      const targetRow = item8RowsRef.current.find(r => r.studentId === studentId || r.id === studentId);
      if (targetRow && !isRowEditableByCurrentFaculty(targetRow.batch)) return;
    }
    const clamped = Math.max(0, value || 0);
    if (itemIndex === 8) {
      setItem8Rows(prev => {
        const next = prev.map(r => (r.studentId === studentId || r.id === studentId) ? (isRowEditableByCurrentFaculty(r.batch) ? { ...r, marks: { ...r.marks, [criterionId]: clamped } } : r) : r);
        item8RowsRef.current = next;
        return next;
      });
    } else if (itemIndex === 9) {
      setItem9Rows(prev => {
        const next = prev.map(r => (r.studentId === studentId || r.id === studentId) ? { ...r, marks: { ...r.marks, [criterionId]: clamped } } : r);
        item9RowsRef.current = next;
        return next;
      });
    }
    if (saveTimeoutsRef.current[itemIndex]) clearTimeout(saveTimeoutsRef.current[itemIndex]);
    saveTimeoutsRef.current[itemIndex] = setTimeout(() => {
      // Read from ref — always contains the latest rows, not stale closure state.
      const latestRows = itemIndex === 8 ? item8RowsRef.current : item9RowsRef.current;
      const latestCriteria = itemIndex === 8 ? item8CriteriaRef.current : item9CriteriaRef.current;
      const subs = getSubItems(itemIndex) || {};
      subs.students = latestRows;
      if (latestCriteria && latestCriteria.length) {
        subs.criteria = latestCriteria;
      }
      saveStructuredItem(itemIndex, subs, 'UPLOADED');
    }, 500);
  }, [isLocked, checklist, isRowEditableByCurrentFaculty]);



  const parseCsvLine = (line: string): string[] => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if ((char === ',' || char === '\t' || char === ';') && !inQuotes) {
        result.push(current.trim().replace(/^["']|["']$/g, ''));
        current = '';
      } else {
        current += char;
      }
    }
    result.push(current.trim().replace(/^["']|["']$/g, ''));
    return result;
  };

  const handleItem8SectionFileUpload = async (
    sectionKey: 'sec21' | 'sec22' | 'sec23' | 'sec31' | 'sec32' | 'main',
    file?: File,
    targetBatch?: 'A' | 'B' | 'C'
  ) => {
    if (isLocked) return;
    const subs = getSubItems(8) || {};
    const resolvedBatch: 'A' | 'B' | 'C' =
      access?.mode === 'LAB_BATCH'
        ? ((String(access?.batch || 'A').toUpperCase().trim() as 'A' | 'B' | 'C') || 'A')
        : (targetBatch || ctUploadBatch || 'A');

    if (!file) {
      if (access?.mode === 'LAB_BATCH') {
        const sectionFiles = { ...(subs.sectionFiles || {}) };
        delete sectionFiles[sectionKey];
        if (sectionKey === 'main') subs.file = null;
        await saveStructuredItem(8, { ...subs, sectionFiles, numPracticals, students: item8RowsRef.current }, 'UPLOADED');
      } else {
        const sectionFilesByBatch = { ...(subs.sectionFilesByBatch || {}) };
        sectionFilesByBatch[resolvedBatch] = {
          ...(sectionFilesByBatch[resolvedBatch] || {}),
          [sectionKey]: null,
        };
        await saveStructuredItem(8, { ...subs, sectionFilesByBatch, numPracticals, students: item8RowsRef.current }, 'UPLOADED');
      }
      return;
    }

    try {
      validateFileSize(file);
    } catch (err: any) {
      setActionError(err.message || 'File too large — maximum size is 50MB');
      return;
    }

    // Parse & validate CSV BEFORE uploading or saving so cross-batch CSVs are rejected cleanly
    let parsedNewRows: any[] | null = null;
    const isCsvFile = file.name.toLowerCase().endsWith('.csv') || file.type.includes('csv') || file.type.includes('text/plain');
    if (isCsvFile && sectionKey !== 'main') {
      const text = await file.text();
      const rawLines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (rawLines.length > 1) {
        const header = parseCsvLine(rawLines[0]).map(c => c.toLowerCase());
        const enrolIdx = header.findIndex(h => h.includes('enrol') || h.includes('roll') || h.includes('id'));
        const nameIdx = header.findIndex(h => h.includes('name'));
        const batchIdx = header.findIndex(h => h === 'batch' || h.includes('batch'));

        if (enrolIdx === -1 && nameIdx === -1) {
          setActionError('Invalid CSV: header must include an "Enrollment No" or "Name" column.');
          return;
        }

        // Validate CSV columns match the target section (e.g., prevent uploading 2.1 Practicals CSV into 3.1 Perf/Quiz)
        const hasPracticalCols = header.some((h) => /^p\d+$/i.test(h));
        const hasIntVivaCol = header.some((h) => h.includes('viva') && !h.includes('ext'));
        const hasPerfQuizCol = header.some((h) => h.includes('perf') || h.includes('quiz'));
        const hasExtVivaCol = header.some((h) => h.includes('ext') && h.includes('viva'));

        if (sectionKey === 'sec21' && !hasPracticalCols) {
          setActionError('Invalid CSV for 2.1 Practical Marks: expected practical columns (e.g. P1, P2, P3, P4).');
          return;
        }
        if (sectionKey === 'sec23' && !hasIntVivaCol) {
          setActionError('Invalid CSV for 2.3 Internal Viva: expected an "Internal Viva (20)" column.');
          return;
        }
        if (sectionKey === 'sec31' && !hasPerfQuizCol) {
          setActionError('Invalid CSV for 3.1 Performance / Quiz: expected a "Perf / Quiz (30)" column (not a 2.1 Practicals or Viva CSV).');
          return;
        }
        if (sectionKey === 'sec32' && !hasExtVivaCol) {
          setActionError('Invalid CSV for 3.2 External Viva: expected an "Ext Viva (30)" column.');
          return;
        }

        {
          const rejectedRows: string[] = [];
          const matchedEntries = new Map<string, string[]>();

          rawLines.slice(1).forEach((l, lineOffset) => {
            const cols = parseCsvLine(l);
            const csvEnrol = enrolIdx !== -1 ? String(cols[enrolIdx] || '').trim() : '';
            const csvName = nameIdx !== -1 ? String(cols[nameIdx] || '').trim() : '';
            const csvBatchRaw = batchIdx !== -1 ? String(cols[batchIdx] || '').toUpperCase().trim().replace(/^BATCH[-\s]*/i, '') : '';

            const normCsvEnrol = csvEnrol.toLowerCase().replace(/[^a-z0-9]/gi, '');
            const normCsvName = csvName.toLowerCase();

            const matchedStudent = item8Rows.find((row) => {
              const rowEnrol = String(row.enrolmentNumber || '').toLowerCase().trim().replace(/[^a-z0-9]/gi, '');
              if (normCsvEnrol && rowEnrol && normCsvEnrol === rowEnrol) return true;
              const rowName = String(row.name || '').toLowerCase().trim();
              if (normCsvName && rowName && normCsvName === rowName) return true;
              return false;
            });

            const effectiveBatch = matchedStudent
              ? String(matchedStudent.batch || 'A').toUpperCase().trim()
              : (csvBatchRaw || '');

            if (effectiveBatch && (effectiveBatch !== resolvedBatch || !isRowEditableByCurrentFaculty(effectiveBatch))) {
              rejectedRows.push(
                `Row ${lineOffset + 2}: ${csvEnrol || csvName || 'Unknown'} (Batch ${effectiveBatch})`
              );
            } else if (matchedStudent) {
              matchedEntries.set(matchedStudent.studentId, cols);
            }
          });

          if (rejectedRows.length > 0) {
            const previewList = rejectedRows.slice(0, 8).join('; ');
            const extra = rejectedRows.length > 8 ? ` (+${rejectedRows.length - 8} more)` : '';
            setActionError(
              `CSV rejected: contains ${rejectedRows.length} row(s) from other batches. Only Batch ${resolvedBatch} rows are allowed. Offending rows: ${previewList}${extra}`
            );
            return;
          }

          if (matchedEntries.size > 0) {
            parsedNewRows = item8Rows.map((row) => {
              const cols = matchedEntries.get(row.studentId);
              if (!cols || !isRowEditableByCurrentFaculty(row.batch)) return row;
              const updatedRow = { ...row };
              header.forEach((h, idx) => {
                const rawVal = cols[idx];
                if (rawVal === undefined || rawVal === '') return;
                const val = Number(rawVal);
                if (Number.isNaN(val)) return;

                if (sectionKey === 'sec21' && /^p\d+$/i.test(h)) {
                  const pNum = h.toUpperCase();
                  updatedRow.practicals = { ...(updatedRow.practicals || {}), [pNum]: Math.min(10, Math.max(0, val)) };
                } else if (sectionKey === 'sec23' && h.includes('viva') && !h.includes('ext')) {
                  updatedRow.internalViva = Math.min(20, Math.max(0, val));
                } else if (sectionKey === 'sec31' && (h.includes('perf') || h.includes('quiz'))) {
                  updatedRow.esePerformance = Math.min(30, Math.max(0, val));
                } else if (sectionKey === 'sec32' && h.includes('ext') && h.includes('viva')) {
                  updatedRow.eseExternalViva = Math.min(30, Math.max(0, val));
                }
              });
              return updatedRow;
            });
          }
        }
      }
    }

    setIsUploadingOverlay(true);
    setUploadOverlayMessage(`Uploading ${file.name}...`);
    try {
      const fileUrl = await uploadToBlob(file);
      const uploadedMeta = {
        fileName: file.name,
        fileUrl,
        uploadDate: new Date().toISOString().split('T')[0],
        batch: resolvedBatch,
      };

      if (parsedNewRows) {
        setItem8Rows(parsedNewRows);
        item8RowsRef.current = parsedNewRows;
        subs.students = parsedNewRows;
        setActionSuccess(`Batch ${resolvedBatch} CSV parsed successfully! Rubric marks populated into table.`);
      }

      if (access?.mode === 'LAB_BATCH') {
        const sectionFiles = { ...(subs.sectionFiles || {}), [sectionKey]: uploadedMeta };
        if (sectionKey === 'main') subs.file = { fileName: file.name, fileUrl };
        await saveStructuredItem(8, { ...subs, sectionFiles, numPracticals, students: item8RowsRef.current }, 'UPLOADED');
      } else {
        const sectionFilesByBatch = { ...(subs.sectionFilesByBatch || {}) };
        sectionFilesByBatch[resolvedBatch] = {
          ...(sectionFilesByBatch[resolvedBatch] || {}),
          [sectionKey]: uploadedMeta,
        };
        if (sectionKey === 'main') subs.file = { fileName: file.name, fileUrl };
        await saveStructuredItem(8, { ...subs, sectionFilesByBatch, numPracticals, students: item8RowsRef.current }, 'UPLOADED');
      }
    } catch (err: any) {
      setActionError(err.message || 'Upload failed');
    } finally {
      setIsUploadingOverlay(false);
    }
  };

  const handleDownloadTheoryCsvTemplate = () => {
    const students = item9Rows.length > 0 ? item9Rows : getStudentList();
    const FIXED_CRITERIA = [
      { id: 'internal-1', label: 'Internal 1', max: 30 },
      { id: 'internal-2', label: 'Internal 2', max: 30 },
    ];
    const selectedCriteria = item9Criteria.filter((c: any) => !c.fixed);
    const allCriteria = [...FIXED_CRITERIA, ...selectedCriteria];

    const criteriaHeaders = allCriteria.map((c: any) => `${c.label} (${c.max})`);
    const headers = ['Enrollment No', 'Name', 'Batch', ...criteriaHeaders];

    const dataRows = students.map((s: any) => {
      const enrol = `"${(s.enrolmentNumber || '').replace(/"/g, '""')}"`;
      const name  = `"${(s.name || '').replace(/"/g, '""')}"`;
      const batch = `"${(s.batch || '').replace(/"/g, '""')}"`;
      const criterionValues = allCriteria.map((c: any) => {
        const val = s.marks?.[c.id];
        return val !== undefined && val !== null ? val : '';
      });
      return [enrol, name, batch, ...criterionValues].join(',');
    });

    const csvContent = [headers.join(','), ...dataRows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'Theory_Continuous_Evaluation_Rubrics_Template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleItem9FileUpload = async (file?: File) => {
    if (isLocked) return;
    const subs = getSubItems(9) || {};

    if (!file) {
      subs.file = null;
      setRemovingItem(9);
      try {
        await saveStructuredItem(9, { ...subs, criteria: item9Criteria, students: item9RowsRef.current }, 'UPLOADED');
        setActionSuccess('Theory Rubrics file removed.');
      } catch (err: any) {
        setActionError(err.message || 'Failed to remove file');
      } finally {
        setRemovingItem(null);
      }
      return;
    }

    try {
      validateFileSize(file);
    } catch (err: any) {
      setActionError(err.message || 'File too large — maximum size is 50MB');
      return;
    }

    setIsUploadingOverlay(true);
    setUploadOverlayMessage(`Uploading ${file.name}...`);
    try {
      const fileUrl = await uploadToBlob(file);
      subs.file = {
        fileName: file.name,
        fileUrl,
        uploadDate: new Date().toISOString().split('T')[0]
      };

      // Auto-parse if CSV
      if (file.name.toLowerCase().endsWith('.csv') || file.type.includes('csv') || file.type.includes('text/plain')) {
        try {
          const text = await file.text();
          const rawLines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          if (rawLines.length > 1) {
            const header = parseCsvLine(rawLines[0]).map(c => c.toLowerCase());
            const enrolIdx = header.findIndex(h => h.includes('enrol') || h.includes('roll') || h.includes('id'));
            const nameIdx = header.findIndex(h => h.includes('name'));

            if (enrolIdx !== -1 || nameIdx !== -1) {
              let updated = false;
              const selectedCriteria = item9Criteria.filter((c: any) => !c.fixed);

              const newRows = item9Rows.map(row => {
                const matchLine = rawLines.slice(1).find(l => {
                  const cols = parseCsvLine(l);
                  if (enrolIdx !== -1 && cols[enrolIdx]) {
                    const csvEnrol = cols[enrolIdx].toLowerCase().trim().replace(/[^a-z0-9]/gi, '');
                    const rowEnrol = String(row.enrolmentNumber || '').toLowerCase().trim().replace(/[^a-z0-9]/gi, '');
                    if (csvEnrol && rowEnrol && csvEnrol === rowEnrol) return true;
                  }
                  if (nameIdx !== -1 && cols[nameIdx]) {
                    const csvName = cols[nameIdx].toLowerCase().trim();
                    const rowName = String(row.name || '').toLowerCase().trim();
                    if (csvName && rowName && csvName === rowName) return true;
                  }
                  return false;
                });

                if (!matchLine) return row;
                const cols = parseCsvLine(matchLine);
                const updatedRow = { ...row, marks: { ...(row.marks || {}) } };

                header.forEach((h, idx) => {
                  const rawVal = cols[idx];
                  if (rawVal === undefined || rawVal === '') return;
                  const val = Number(rawVal);
                  if (isNaN(val)) return;

                  if (h.includes('internal 1') || h.includes('internal1') || h.includes('int 1')) {
                    updatedRow.marks['internal-1'] = Math.min(30, Math.max(0, val));
                    updated = true;
                  } else if (h.includes('internal 2') || h.includes('internal2') || h.includes('int 2')) {
                    updatedRow.marks['internal-2'] = Math.min(30, Math.max(0, val));
                    updated = true;
                  } else {
                    selectedCriteria.forEach((c: any) => {
                      const labelNorm = String(c.label || '').toLowerCase().trim();
                      const idNorm = String(c.id || '').toLowerCase().trim();
                      if (labelNorm && (h.includes(labelNorm) || h === idNorm)) {
                        updatedRow.marks[c.id] = Math.min(c.max, Math.max(0, val));
                        updated = true;
                      }
                    });
                  }
                });

                return updatedRow;
              });

              if (updated) {
                setItem9Rows(newRows);
                item9RowsRef.current = newRows;
                subs.students = newRows;
                setActionSuccess(`CSV parsed successfully! Theory Rubrics marks populated into table.`);
              }
            }
          }
        } catch (err: any) {
          console.error('Error parsing Item 9 CSV:', err);
        }
      }

      await saveStructuredItem(9, { ...subs, criteria: item9Criteria, students: item9RowsRef.current }, 'UPLOADED');
    } catch (err: any) {
      setActionError(err.message || 'Upload failed');
    } finally {
      setIsUploadingOverlay(false);
    }
  };

  const handleDownloadCsvTemplate = () => {
    const csvContent = 'Enrollment No,Name,Batch\n21SOECE11001,Aarav Patel,Batch A\n21SOECE11002,Bhavya Shah,Batch A\n21SOECE11003,Chirag Desai,Batch B\n21SOECE11004,Drashti Mehta,Batch B\n';
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'StudentList_Template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadLabCsvTemplate = () => {
    const students = getStudentList();
    const practicalHeaders = Array.from({ length: numPracticals }, (_, i) => `P${i + 1}`);
    const headers = ['Enrollment No', 'Name', ...practicalHeaders];
    const dataRows = students.map((s: any) => {
      const enrol = `"${(s.enrolmentNumber || '').replace(/"/g, '""')}"`;
      const name  = `"${(s.name || '').replace(/"/g, '""')}"`;
      const emptyPracticals = practicalHeaders.map(() => '');
      return [enrol, name, ...emptyPracticals].join(',');
    });
    const csvContent = [headers.join(','), ...dataRows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const batchSuffix = access.mode === 'LAB_BATCH' ? `_Batch${access.batch}` : '';
    link.setAttribute('download', `Lab_PracticalMarks_Template${batchSuffix}_P1-P${numPracticals}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadVivaTemplate = () => {
    const students = getStudentList();
    const headers = ['Enrollment No', 'Name', 'Internal Viva (20)'];
    const dataRows = students.map((s: any) => {
      const enrol = `"${(s.enrolmentNumber || '').replace(/"/g, '""')}"`;
      const name  = `"${(s.name || '').replace(/"/g, '""')}"`;
      return [enrol, name, ''].join(',');
    });
    const csvContent = [headers.join(','), ...dataRows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const batchSuffix = access.mode === 'LAB_BATCH' ? `_Batch${access.batch}` : '';
    link.setAttribute('download', `InternalViva_Template${batchSuffix}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadPerfQuizTemplate = () => {
    const students = getStudentList();
    const headers = ['Enrollment No', 'Name', 'Perf / Quiz (30)'];
    const dataRows = students.map((s: any) => {
      const enrol = `"${(s.enrolmentNumber || '').replace(/"/g, '""')}"`;
      const name  = `"${(s.name || '').replace(/"/g, '""')}"`;
      return [enrol, name, ''].join(',');
    });
    const csvContent = [headers.join(','), ...dataRows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const batchSuffix = access.mode === 'LAB_BATCH' ? `_Batch${access.batch}` : '';
    link.setAttribute('download', `PerfQuiz_Template${batchSuffix}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadExtVivaTemplate = () => {
    const students = getStudentList();
    const headers = ['Enrollment No', 'Name', 'Ext Viva (30)'];
    const dataRows = students.map((s: any) => {
      const enrol = `"${(s.enrolmentNumber || '').replace(/"/g, '""')}"`;
      const name  = `"${(s.name || '').replace(/"/g, '""')}"`;
      return [enrol, name, ''].join(',');
    });
    const csvContent = [headers.join(','), ...dataRows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const batchSuffix = access.mode === 'LAB_BATCH' ? `_Batch${access.batch}` : '';
    link.setAttribute('download', `ExtViva_Template${batchSuffix}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadStudentCsv = (students: any[], batchName?: string) => {
    if (!students || students.length === 0) return;
    const headers = ['Sr No', 'Student Name', 'Enrolment Number', 'Batch'];
    const rows = students.map((s, idx) => [
      idx + 1,
      `"${(s.name || '').replace(/"/g, '""')}"`,
      `"${(s.enrolmentNumber || '').replace(/"/g, '""')}"`,
      `"${(s.batch || 'Unassigned').replace(/"/g, '""')}"`
    ]);
    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `student_list_${batchName ? `batch_${batchName}` : 'all'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCeGuidelineUpload = async (criterionId: string, file?: File) => {
    if (isLocked) return;
    const subs = getSubItems(13) || {};
    const currentGuidelines = subs.ceGuidelines || {};
    let updatedGuidelines = { ...currentGuidelines };

    if (!file) {
      delete updatedGuidelines[criterionId];
      await saveStructuredItem(13, { ...subs, ceGuidelines: updatedGuidelines }, 'UPLOADED');
      return;
    }

    try {
      validateFileSize(file);
    } catch (err: any) {
      setActionError(err.message || 'File too large — maximum size is 50MB');
      return;
    }

    setIsUploadingOverlay(true);
    setUploadOverlayMessage(`Uploading ${file.name}...`);
    try {
      const fileUrl = await uploadToBlob(file);
      updatedGuidelines[criterionId] = { fileName: file.name, fileUrl };
      await saveStructuredItem(13, { ...subs, ceGuidelines: updatedGuidelines }, 'UPLOADED');
    } catch (err: any) {
      setActionError(err.message || 'Upload failed');
    } finally {
      setIsUploadingOverlay(false);
    }
  };

  const handleGradeChange = (studentId: string, field: 'theoryGrade' | 'practicalGrade', value: string) => {
    if (isLocked) return;
    const subs = getSubItems(15) || { questionPaper: null, gradeSheet: null, hasSeparatePracticalGrade: false, students: [] };
    const currentStudents = Array.isArray(subs.students) ? [...subs.students] : [];

    const existingIdx = currentStudents.findIndex((s: any) => s && (s.studentId === studentId || s.id === studentId));
    if (existingIdx >= 0) {
      currentStudents[existingIdx] = { ...currentStudents[existingIdx], studentId, id: studentId, [field]: value };
    } else {
      currentStudents.push({ studentId, id: studentId, [field]: value });
    }

    subs.students = currentStudents;
    setChecklist((prev) => prev.map((item) => item.itemIndex === 15 ? { ...item, status: 'UPLOADED', subItemsJson: JSON.stringify(subs) } : item));
    debouncedSaveStructuredItem(15, subs, 'UPLOADED');
  };





  const getSubItems = (itemIndex: number) => {
    const dbItem = checklist.find((c) => c.itemIndex === itemIndex);
    if (!dbItem?.subItemsJson) {
      if (itemIndex === 1) {
        return { vision: null, mission: null, deptVision: null, deptMission: null, peo: null, pso: null, po: null };
      }
      if (itemIndex === 8) {
        return {
          file: null,
          criteria: [
            { id: 'term-work', label: 'Term Work', max: 20, fixed: true },
            { id: 'internal-viva', label: 'Internal Viva', max: 10, fixed: true }
          ],
          students: []
        };
      }
      if (itemIndex === 9) {
        return {
          file: null,
          criteria: [
            { id: 'internal-1', label: 'Internal 1', max: 30, fixed: true },
            { id: 'internal-2', label: 'Internal 2', max: 30, fixed: true }
          ],
          students: []
        };
      }
      if (itemIndex === 11 || itemIndex === 12) {
        return {
          file: null
        };
      }
      if (itemIndex === 13) {
        return {
          assignmentTopics: [],
          sampleAssignment: null,
          marks: [],
          marksFile: null
        };
      }
      if (itemIndex === 15) {
        return { questionPaper: null, gradeSheet: null, hasSeparatePracticalGrade: false, students: [] };
      }
      return null;
    }
    try {
      return JSON.parse(dbItem.subItemsJson);
    } catch (e) {
      return null;
    }
  };

  const normalizeCriteria = (value: unknown) => (Array.isArray(value) ? value : [])
    .filter((criterion: any) => criterion && typeof criterion === 'object' && String(criterion.id || '').trim())
    .map((criterion: any) => ({
      ...criterion,
      id: String(criterion.id),
      label: String(criterion.label || 'Criterion'),
      max: Number(criterion.max) || 0
    }));

  const getMergedSubItems = (itemIndex: number) => {
    const item = checklist.find((entry) => entry.itemIndex === itemIndex);
    if (!item?.batchSubmissions) return getSubItems(itemIndex);
    const submissions = (Array.isArray(item.batchSubmissions) ? item.batchSubmissions : []).filter(Boolean).map((entry: any) => {
      try { return { batch: entry.batch, fileName: entry.fileName, fileUrl: entry.fileUrl, ...(entry.subItemsJson ? JSON.parse(entry.subItemsJson) : {}) }; } catch (e) { return { batch: entry.batch, fileName: entry.fileName, fileUrl: entry.fileUrl }; }
    });
    const base = submissions[0] || {};
    if (itemIndex === 4) return { ...base, students: submissions.flatMap((entry: any) => (Array.isArray(entry.students) ? entry.students : []).filter(Boolean).map((student: any) => ({ ...student, batch: entry.batch }))), batches: submissions };
    if (itemIndex === 8) {
      const criterionPairs = submissions.flatMap((entry: any) => (Array.isArray(entry.criteria) ? entry.criteria : []).filter(Boolean).filter((criterion: any) => String(criterion.id || '').trim()).map((criterion: any) => [String(criterion.id), criterion] as [string, any]));
      const criteria = normalizeCriteria(Array.from(new Map(criterionPairs).values()));
      return { ...base, criteria, students: submissions.flatMap((entry: any) => (Array.isArray(entry.students) ? entry.students : []).filter(Boolean).map((student: any) => ({ ...student, batch: entry.batch }))), batches: submissions };
    }
    return base;
  };

  const isItemComplete = (itemIndex: number) => {
    const dbItem = checklist.find((c) => c.itemIndex === itemIndex);
    return isChecklistItemComplete(dbItem, courseFile);
  };

  const getStudentList = useCallback(() => {
    const raw = getSubItems(4);
    const seenKeys = new Set<string>();
    const resultList: any[] = [];

    const addStudent = (student: any, index: number) => {
      if (!student) return;
      const enrolment = String(student.enrolmentNumber || student.enrollmentNumber || student.rollNo || '').trim();
      const name = String(student.name || student.studentName || '').trim();
      const id = student.id || student.studentId || enrolment || `student-${index}`;

      const dedupKey = enrolment ? enrolment.toLowerCase() : (name ? name.toLowerCase() : String(id).toLowerCase());
      if (dedupKey && !seenKeys.has(dedupKey)) {
        seenKeys.add(dedupKey);
        resultList.push({
          id,
          studentId: id,
          name: name || 'Student',
          enrolmentNumber: enrolment,
          batch: student.batch || 'A',
          theoryGrade: student.theoryGrade,
          practicalGrade: student.practicalGrade
        });
      }
    };

    // 1. Load from Item 4 master list first
    const mainStudents = (Array.isArray(raw?.students) ? raw.students : []).filter(Boolean);
    mainStudents.forEach(addStudent);

    const item4Db = checklist.find((c: any) => c.itemIndex === 4);
    if (Array.isArray(item4Db?.batchSubmissions)) {
      item4Db.batchSubmissions.forEach((bSub: any) => {
        let bStudents: any[] = [];
        if (Array.isArray(bSub.students)) {
          bStudents = bSub.students;
        } else if (bSub.subItemsJson) {
          try {
            const parsed = JSON.parse(bSub.subItemsJson);
            if (Array.isArray(parsed.students)) bStudents = parsed.students;
          } catch (e) {}
        }
        bStudents.filter(Boolean).forEach(addStudent);
      });
    }

    // 2. If Item 4 is empty, fallback to item8Rows or item9Rows
    if (resultList.length === 0) {
      const fallbackSource = item8Rows.length > 0 ? item8Rows : (item9Rows.length > 0 ? item9Rows : []);
      fallbackSource.forEach(addStudent);
    }

    if (access?.mode === 'LAB_BATCH' && access?.batch) {
      const targetBatch = String(access.batch).toUpperCase().trim();
      return resultList.filter((student) => {
        const rawBatch = String(student.batch || 'A').toUpperCase().trim();
        const normalized = rawBatch.replace(/^BATCH[-\s]*/i, '').trim();
        return normalized === targetBatch;
      });
    }

    return resultList;
  }, [checklist, item8Rows, item9Rows, access]);

  const syncStudentRows = (arg1: any, arg2: any[] = [], arg3: any[] = []) => {
    let itemIndex = 8;
    let rows: any[] = [];
    let criteria: any[] = [];

    if (typeof arg1 === 'number') {
      itemIndex = arg1;
      rows = arg2;
      criteria = arg3;
    } else {
      rows = arg1;
      criteria = arg2;
    }

    const studentList = getStudentList();
    const safeRows = (Array.isArray(rows) ? rows : []).filter(Boolean);
    const safeCriteria = normalizeCriteria(criteria);
    const storedById = new Map(safeRows.map((row: any) => [row.studentId || row.enrolmentNumber, row]));

    // Build lookup map of marks submitted by Lab Teachers across batches for Item 8 and Item 9
    const labMarksByStudentId = new Map<string, Record<string, number>>();
    const itemDb = checklist.find((c: any) => c.itemIndex === itemIndex);
    if (itemDb?.batchSubmissions && Array.isArray(itemDb.batchSubmissions)) {
      itemDb.batchSubmissions.forEach((bSub: any) => {
        let bStudents: any[] = [];
        if (Array.isArray(bSub.students)) {
          bStudents = bSub.students;
        } else if (bSub.subItemsJson) {
          try {
            const parsed = JSON.parse(bSub.subItemsJson);
            if (Array.isArray(parsed.students)) bStudents = parsed.students;
          } catch (e) {}
        }
        bStudents.forEach((st: any) => {
          const id = st.studentId || st.id || st.enrolmentNumber;
          if (id && st.marks) {
            const current = labMarksByStudentId.get(id) || {};
            labMarksByStudentId.set(id, { ...current, ...st.marks });
          }
        });
      });
    }

    // 1. Map auto-populated students from Item 4 merged list
    const autoRows = studentList.map((student: any) => {
      const previous = storedById.get(student.id) || storedById.get(student.enrolmentNumber) || {};
      const labMarks = labMarksByStudentId.get(student.id) || labMarksByStudentId.get(student.enrolmentNumber) || {};

      const marks: Record<string, number> = {};
      safeCriteria.forEach((criterion: any) => {
        const val = previous.marks?.[criterion.id] ?? labMarks[criterion.id];
        marks[criterion.id] = val !== undefined ? Number(val) : 0;
      });

      return {
        studentId: student.id,
        name: student.name,
        enrolmentNumber: student.enrolmentNumber,
        marks,
        batch: student.batch
      };
    });

    // 2. Map manually added students
    const manualRows = safeRows
      .filter((row: any) => row.isManual)
      .map((row: any) => {
        const marks = { ...(row.marks || {}) };
        safeCriteria.forEach((criterion: any) => { if (marks[criterion.id] === undefined) marks[criterion.id] = 0; });
        return {
          studentId: row.studentId,
          name: row.name,
          enrolmentNumber: row.enrolmentNumber,
          marks,
          isManual: true,
          batch: row.batch
        };
      });

    return [...autoRows, ...manualRows];
  };

  const handleManualAddStudent = async (itemIndex: number) => {
    if (isLocked) return;
    const subs = getSubItems(itemIndex) || {};
    if (!subs.students) subs.students = [];
    
    if (itemIndex === 8) {
      const newStudentId = `manual-${Date.now()}`;
      const newStudent: any = {
        studentId: newStudentId,
        name: '',
        enrolmentNumber: '',
        batch: access.batch || 'A',
        isManual: true,
        practicals: {},
        termWork: 0,
        internalViva: 0,
        esePerformance: 0,
        eseExternalViva: 0
      };
      subs.numPracticals = numPracticals;
      subs.students.push(newStudent);
      await saveStructuredItem(8, subs, 'UPLOADED');
      setItem8Rows(prev => [...prev, newStudent]);
      return;
    }

    const defaultCriteria = [{ id: 'internal-1', label: 'Internal 1', max: 30, fixed: true }, { id: 'internal-2', label: 'Internal 2', max: 30, fixed: true }];
    if (!Array.isArray(subs.criteria) || subs.criteria.length === 0) subs.criteria = defaultCriteria;
    const newStudentId = `manual-${Date.now()}`;
    const newStudent: any = { studentId: newStudentId, name: '', enrolmentNumber: '', marks: {}, isManual: true, batch: access.batch || 'A' };
    normalizeCriteria(subs.criteria).forEach((criterion: any) => { newStudent.marks[criterion.id] = 0; });
    subs.students.push(newStudent);
    await saveStructuredItem(itemIndex, subs, 'UPLOADED');
    setItem9Rows(prev => {
      const next = [...prev, newStudent];
      item9RowsRef.current = next;
      return next;
    });
  };

  const debouncedSaveStructuredItem = (itemIndex: number, subs: any, status = 'UPLOADED') => {
    if (saveTimeoutsRef.current[itemIndex]) {
      clearTimeout(saveTimeoutsRef.current[itemIndex]);
    }
    saveTimeoutsRef.current[itemIndex] = setTimeout(() => {
      delete saveTimeoutsRef.current[itemIndex];
      saveStructuredItem(itemIndex, subs, status);
    }, 1000);
  };

  const handleManualStudentFieldChange = (itemIndex: number, studentId: string, field: 'name' | 'enrolmentNumber', value: string) => {
    if (isLocked) return;
    if (itemIndex === 8) {
      const targetRow = item8Rows.find(r => r.studentId === studentId || r.id === studentId);
      if (targetRow && !isRowEditableByCurrentFaculty(targetRow.batch)) return;
      setItem8Rows(prev => prev.map(r => (r.studentId === studentId || r.id === studentId) ? { ...r, [field]: value } : r));
    }
    const subs = getSubItems(itemIndex) || {};
    if (!subs.students) subs.students = [];
    const student = subs.students.find((st: any) => st.studentId === studentId);
    if (student) {
      student[field] = value;
      setChecklist((prev) => prev.map((item) => item.itemIndex === itemIndex ? { ...item, subItemsJson: JSON.stringify(subs) } : item));
      debouncedSaveStructuredItem(itemIndex, subs, 'UPLOADED');
    }
  };

  const handleRemoveManualStudent = async (itemIndex: number, studentId: string) => {
    if (isLocked) return;
    const subs = getSubItems(itemIndex) || {};
    if (subs.students) {
      subs.students = subs.students.filter((st: any) => st.studentId !== studentId);
      await saveStructuredItem(itemIndex, subs, 'UPLOADED');
      fetchData();
    }
  };

  const saveStructuredItem = async (itemIndex: number, subs: any, status = 'UPLOADED'): Promise<boolean> => {
    if (access?.mode === 'LAB_BATCH' && !LAB_TEACHER_EDITABLE_ITEM_INDICES.includes(itemIndex)) {
      return false;
    }
    const seq = (saveSeqRef.current[itemIndex] || 0) + 1;
    saveSeqRef.current[itemIndex] = seq;
    if (itemIndex === 8) {
      setRubricSaveStatus('saving');
      setRubricSaveError('');
      lastFailedSaveRef.current = null;
    }

    const runSave = async (): Promise<boolean> => {
      try {
        const res = await fetch(`/api/checklist/${courseFileId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemIndex,
            status,
            fileName: subs.file?.fileName || `${itemIndex}-structured-data.json`,
            subItemsJson: JSON.stringify(subs),
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `Server responded with ${res.status}`);
        }
        // Only apply response state if no newer edit/save has been queued
        if (saveSeqRef.current[itemIndex] === seq) {
          setChecklist((prev) =>
            prev.map((item) =>
              item.itemIndex === itemIndex
                ? { ...item, status, subItemsJson: JSON.stringify(subs), fileName: subs.file?.fileName }
                : item
            )
          );
          if (itemIndex === 8 && !saveTimeoutsRef.current[8]) {
            const nowStr = new Date().toLocaleTimeString('en-US', {
              hour: 'numeric',
              minute: '2-digit',
            });
            setLastSavedTime(nowStr);
            setRubricSaveStatus('saved');
            setRubricSaveError('');
          }
        }
        return true;
      } catch (err: any) {
        console.error(`Save error for item ${itemIndex}:`, err);
        if (itemIndex === 8) {
          lastFailedSaveRef.current = { itemIndex, subs, status };
          setRubricSaveStatus('error');
          setRubricSaveError(err.message || 'Save error');
        } else {
          setActionError(`Failed to save marks for Item #${itemIndex}: ${err.message || 'Save error'}`);
        }
        return false;
      } finally {
        if (inFlightSavesRef.current[itemIndex] === promise) {
          inFlightSavesRef.current[itemIndex] = null;
        }
      }
    };

    const promise = runSave();
    inFlightSavesRef.current[itemIndex] = promise;
    return promise;
  };

  const flushSaveItem = useCallback(async (itemIndex: number): Promise<boolean> => {
    if (saveTimeoutsRef.current[itemIndex]) {
      clearTimeout(saveTimeoutsRef.current[itemIndex]);
      delete saveTimeoutsRef.current[itemIndex];
      const latestRows = itemIndex === 8 ? item8RowsRef.current : item9RowsRef.current;
      const latestCriteria = itemIndex === 8 ? item8CriteriaRef.current : item9CriteriaRef.current;
      const subs = getSubItems(itemIndex) || {};
      if (latestRows && latestRows.length) subs.students = latestRows;
      if (latestCriteria && latestCriteria.length) subs.criteria = latestCriteria;
      return await saveStructuredItem(itemIndex, subs, 'UPLOADED');
    }
    if (inFlightSavesRef.current[itemIndex]) {
      return await inFlightSavesRef.current[itemIndex]!;
    }
    return true;
  }, []);

  const flushAllPendingSaves = useCallback(async (): Promise<boolean> => {
    const keys = Array.from(
      new Set([
        ...Object.keys(saveTimeoutsRef.current),
        ...Object.keys(inFlightSavesRef.current).filter((k) => Boolean(inFlightSavesRef.current[Number(k)])),
      ])
    );
    const results = await Promise.all(keys.map((k) => flushSaveItem(Number(k))));
    return results.every(Boolean);
  }, [flushSaveItem]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const hasPending =
        rubricSaveStatus === 'saving' ||
        rubricSaveStatus === 'error' ||
        Object.keys(saveTimeoutsRef.current).length > 0 ||
        Object.keys(rubricInvalidErrors).length > 0;
      if (hasPending) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [rubricSaveStatus, rubricInvalidErrors]);

  const handleStructuredFileUpload = async (itemIndex: number, file?: File) => {
    if (isLocked) return;
    const subs = getSubItems(itemIndex) || {};
    if (!file) {
      subs.file = null;
      setRemovingItem(`ia-structured-${itemIndex}`);
      try {
        await saveStructuredItem(itemIndex, subs, subs.students?.length || subs.criteria?.length ? 'UPLOADED' : 'EMPTY');
        setActionSuccess(`File removed from Item #${itemIndex}.`);
      } catch (err: any) {
        setActionError(err.message || 'Failed to remove file');
      } finally {
        setRemovingItem(null);
      }
      return;
    }
    try {
      validateFileSize(file);
    } catch (err: any) {
      setActionError(err.message || 'File too large — maximum size is 50MB');
      return;
    }
    setIsUploadingOverlay(true);
    setUploadOverlayMessage(`Uploading ${file.name}...`);
    try {
      const fileUrl = await uploadFileToServer(file);
      subs.file = { fileName: file.name, fileUrl, uploadDate: new Date().toISOString().split('T')[0] };
      await saveStructuredItem(itemIndex, subs, 'UPLOADED');
      setActionSuccess(`File uploaded for Item #${itemIndex}.`);
    } catch (err: any) {
      setActionError(err.message || 'Upload failed');
    } finally {
      setIsUploadingOverlay(false);
    }
  };

  const handleSubFileUpload = async (itemIndex: number, key: string, file?: File) => {
    if (isLocked) return;
    const subs = getSubItems(itemIndex) || {};
    if (!file) {
      subs[key] = null;
      await saveStructuredItem(itemIndex, subs, subs.students?.length || subs.assignmentTopics?.length ? 'UPLOADED' : 'EMPTY');
      return;
    }
    try {
      validateFileSize(file);
    } catch (err: any) {
      setActionError(err.message || 'File too large — maximum size is 50MB');
      return;
    }
    setIsUploadingOverlay(true);
    setUploadOverlayMessage(`Uploading ${file.name}...`);
    try {
      const fileUrl = await uploadFileToServer(file);
      subs[key] = { fileName: file.name, fileUrl, uploadDate: new Date().toISOString().split('T')[0] };
      await saveStructuredItem(itemIndex, subs, 'UPLOADED');
    } catch (err: any) {
      setActionError(err.message || 'Upload failed');
    } finally {
      setIsUploadingOverlay(false);
    }
  };

  const handleAssignmentMarkChange = async (studentId: string, value: number) => {
    if (isLocked) return;
    const subs = getSubItems(13) || {};
    subs.marks = syncStudentRows(13, subs.marks, [{ id: 'assignment-marks', label: 'Marks', max: 100, fixed: true }]);
    const row = subs.marks.find((entry: any) => entry.studentId === studentId);
    if (row) {
      row.marks = row.marks && typeof row.marks === 'object' ? row.marks : {};
      row.marks['assignment-marks'] = Math.max(0, value || 0);
    }
    await saveStructuredItem(13, subs, 'UPLOADED');
    setChecklist((prev) => prev.map((item) => item.itemIndex === 13 ? { ...item, subItemsJson: JSON.stringify(subs) } : item));
  };

  const handleCriterion = async (itemIndex: number, criterion: any, remove = false) => {
    if (isLocked) return;
    const subs = getSubItems(itemIndex) || {};
    subs.criteria = remove ? (subs.criteria || []).filter((entry: any) => entry.id !== criterion.id) : [...(subs.criteria || []), criterion];
    subs.students = syncStudentRows(itemIndex, subs.students, subs.criteria);
    await saveStructuredItem(itemIndex, subs, 'UPLOADED');
    // Refresh lifted row state after criterion change
    const newCriteria = normalizeCriteria(subs.criteria);
    if (itemIndex === 8) {
      setItem8Criteria(newCriteria);
      setItem8Rows(prev => { const next = prev.map(r => { const m = { ...r.marks }; newCriteria.forEach((c: any) => { if (m[c.id] === undefined) m[c.id] = 0; }); return { ...r, marks: m }; }); item8RowsRef.current = next; return next; });
    } else {
      setItem9Criteria(newCriteria);
      setItem9Rows(prev => { const next = prev.map(r => { const m = { ...r.marks }; newCriteria.forEach((c: any) => { if (m[c.id] === undefined) m[c.id] = 0; }); return { ...r, marks: m }; }); item9RowsRef.current = next; return next; });
    }
    fetchData();
  };


  const handleLabTeacherSubmit = async () => {
    if (isLocked || submitLoading) return;
    if (Object.keys(rubricInvalidErrors).length > 0) {
      setActionError('Please fix all invalid marks before submitting.');
      return;
    }
    if (rubricSaveStatus === 'error') {
      setActionError('Some marks failed to save. Please retry saving before submitting.');
      return;
    }
    if (!labTeacherDeclared) {
      setActionError('Please confirm the mandatory checklist declaration checkbox.');
      return;
    }
    setSubmitLoading(true);
    setActionError(''); setActionSuccess('');
    try {
      const flushed = await flushAllPendingSaves();
      if (!flushed) {
        setActionError('Failed to save pending rubric changes. Please retry before submitting.');
        setSubmitLoading(false);
        return;
      }
      const allowedItems = LAB_TEACHER_EDITABLE_ITEM_INDICES;
      for (const idx of allowedItems) {
        const subs = getSubItems(idx) || {};
        if (idx === 8 && item8RowsRef.current.length > 0) {
          subs.numPracticals = numPracticals;
          subs.students = item8RowsRef.current;
        }
        const ok = await saveStructuredItem(idx, subs, 'SUBMITTED');
        if (!ok) {
          throw new Error(`Failed to submit Item #${idx}`);
        }
      }
      setActionSuccess(`Batch ${access.batch} lab data submitted successfully to Course Teacher!`);
      fetchData();
    } catch (err: any) {
      setActionError(err.message || 'Failed to submit lab data.');
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleAssignmentTopic = async (topic: any, remove = false) => {
    if (isLocked) return;
    const subs = getSubItems(13) || { assignmentTopics: [], sampleAssignment: null, marks: [], marksFile: null };
    subs.assignmentTopics = remove ? subs.assignmentTopics.filter((entry: any) => entry.id !== topic.id) : [...(subs.assignmentTopics || []), topic];
    await saveStructuredItem(13, subs, 'UPLOADED');
    fetchData();
  };

  const handleUpdateAssignmentTopic = async (topic: any) => {
    if (isLocked) return;
    const subs = getSubItems(13) || { assignmentTopics: [], sampleAssignment: null, marks: [], marksFile: null };
    subs.assignmentTopics = (subs.assignmentTopics || []).map((entry: any) => entry.id === topic.id ? topic : entry);
    await saveStructuredItem(13, subs, 'UPLOADED');
  };

  const handleTogglePracticalGrade = async (enabled: boolean) => {
    if (isLocked) return;
    const subs = getSubItems(15) || { questionPaper: null, gradeSheet: null, students: [] };
    subs.hasSeparatePracticalGrade = enabled;
    await saveStructuredItem(15, subs, subs.gradeSheet?.fileName || subs.students?.length ? 'UPLOADED' : 'EMPTY');
    setHasSeparatePracticalGrade(enabled);
  };



  const isLabTeacher = access.mode === 'LAB_BATCH';
  const scopedChecklistItems = isLabTeacher
    ? CHECKLIST_ITEMS.filter((item) => LAB_TEACHER_ITEM_INDICES.includes(item.index))
    : CHECKLIST_ITEMS;
  const checklistTotal = scopedChecklistItems.length;
  const completedCount = scopedChecklistItems.filter((item) => isItemComplete(item.index)).length;
  const percent = Math.round((completedCount / checklistTotal) * 100);

  const isAdmin = userRole === 'ADMIN' || access.mode === 'ADMIN' || access.role === 'ADMIN' || access.isAdmin === true;

  const handleSaveHeader = async () => {
    if (isLocked) return;
    if (!isAdmin) {
      setActionError('Only administrators can edit Faculty & Course Details.');
      return;
    }
    setHeaderSaving(true); setActionError(''); setActionSuccess('');
    try {
      const res = await fetch(`/api/course-files/${courseFileId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(headerEdit)
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to update header details');
      }
      setActionSuccess('Faculty & Course details updated.');
      fetchData();
    } catch (err: any) { setActionError(err.message); } finally { setHeaderSaving(false); }
  };

  // Standard upload handler (converts file to real Data URL)
  const handleUpload = async (itemIndex: number, itemName: string, selectedFile?: File) => {
    if (isLocked) return;
    if (access.mode === 'LAB_BATCH' && !LAB_TEACHER_EDITABLE_ITEM_INDICES.includes(itemIndex)) return;
    setActionError(''); setActionSuccess('');
    if (!selectedFile) return;

    try {
      validateFileSize(selectedFile);
    } catch (err: any) {
      setActionError(err.message || 'File too large — maximum size is 50MB');
      return;
    }

    setUploadingItem(itemIndex);
    setIsUploadingOverlay(true);
    setUploadOverlayMessage(`Uploading Item #${itemIndex} (${selectedFile.name})...`);
    try {
      const dataUrl = await uploadFileToServer(selectedFile, setUploadProgress);
      let studentListJson: string | undefined;
      if (itemIndex === 4 && (/\.(csv|txt)$/i.test(selectedFile.name) || selectedFile.type === 'text/csv' || selectedFile.type === 'text/plain')) {
        const text = await selectedFile.text();
        const defaultBatch = access.mode === 'LAB_BATCH' ? access.batch : undefined;
        const parsedResult = parseItem4StudentList(text, defaultBatch);
        studentListJson = JSON.stringify(parsedResult);
      } else if (itemIndex === 19) {
        const subs = getSubItems(19) || {};
        let docs = Array.isArray(subs.documents) ? [...subs.documents] : [];
        const dbItem19 = checklist.find(c => c.itemIndex === 19);
        if (docs.length === 0 && dbItem19?.fileName && dbItem19?.fileUrl) {
          docs.push({
            id: 'doc-legacy',
            name: dbItem19.fileName,
            fileName: dbItem19.fileName,
            fileUrl: dbItem19.fileUrl,
            fileType: dbItem19.fileName.split('.').pop()?.toUpperCase() || 'PDF',
            uploadDate: new Date().toISOString().split('T')[0]
          });
        }
        const newDoc = {
          id: `doc-${Date.now()}`,
          name: selectedFile.name.replace(/\.[^/.]+$/, ''),
          fileName: selectedFile.name,
          fileUrl: dataUrl,
          fileType: selectedFile.name.split('.').pop()?.toUpperCase() || 'PDF',
          uploadDate: new Date().toISOString().split('T')[0]
        };
        docs.push(newDoc);
        subs.documents = docs;
        studentListJson = JSON.stringify(subs);
      }

      setChecklist((prev) => prev.map((item) => item.itemIndex === itemIndex ? {
        ...item,
        status: 'UPLOADED',
        fileName: selectedFile.name,
        fileUrl: dataUrl,
        ...(studentListJson ? { subItemsJson: studentListJson } : {})
      } : item));

      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex,
          status: 'UPLOADED',
          fileName: selectedFile.name,
          fileUrl: dataUrl,
          ...(studentListJson ? { subItemsJson: studentListJson } : {})
        })
      });
      if (!res.ok) {
        throw new Error('Upload failed');
      }
      const json = await res.json().catch(() => ({}));
      patchChecklistItemState(itemIndex, json.checklistItem, {
        status: 'UPLOADED',
        fileName: selectedFile.name,
        fileUrl: dataUrl,
        ...(studentListJson ? { subItemsJson: studentListJson } : {}),
      });

      setActionSuccess(`Item #${itemIndex} (${selectedFile.name}) uploaded successfully.`);
    } catch (err: any) {
      setActionError(err.message);
    } finally {
      setUploadingItem(null);
      setIsUploadingOverlay(false);
    }
  };

  const handleRemove = async (itemIndex: number) => {
    if (isLocked) return;
    if (access.mode === 'LAB_BATCH' && !LAB_TEACHER_EDITABLE_ITEM_INDICES.includes(itemIndex)) return;
    setActionError(''); setActionSuccess('');
    setRemovingItem(itemIndex);
    try {
      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemIndex, status: 'EMPTY', fileName: null, fileUrl: null, subItemsJson: null })
      });
      if (!res.ok) throw new Error('Removal failed');
      const json = await res.json().catch(() => ({}));
      patchChecklistItemState(itemIndex, json.checklistItem, {
        status: 'EMPTY',
        fileName: null,
        fileUrl: null,
        subItemsJson: null,
      });
      setActionSuccess(`Item #${itemIndex} cleared.`);
    } catch (err: any) {
      setActionError(err.message);
    } finally {
      setRemovingItem(null);
    }
  };
  const handleStudentBatchChange = async (studentId: string, newBatch: string) => {
    if (isLocked || access.mode === 'LAB_BATCH') return;
    const item4Db = checklist.find((c: any) => c.itemIndex === 4);
    let subs: any = {};
    try { if (item4Db?.subItemsJson) subs = JSON.parse(item4Db.subItemsJson); } catch (e) {}
    const students: any[] = Array.isArray(subs.students) ? subs.students : [];

    let found = false;
    const updatedStudents = students.map((st: any) => {
      const id = st.id || st.studentId || st.enrolmentNumber;
      if (id === studentId || st.enrolmentNumber === studentId) {
        found = true;
        return { ...st, batch: newBatch };
      }
      return st;
    });

    if (!found) {
      const student = getStudentList().find((s: any) => s.id === studentId || s.enrolmentNumber === studentId);
      if (student) {
        updatedStudents.push({ ...student, batch: newBatch });
      }
    }

    const updatedSubJson = JSON.stringify({ ...subs, students: updatedStudents });

    try {
      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 4,
          subItemsJson: updatedSubJson
        })
      });
      if (!res.ok) throw new Error('Failed to update student batch');
      fetchData();
    } catch (err: any) {
      setActionError(err.message);
    }
  };

  // Item 1 Sub-upload handler with real Data URL
  const handleItem1TextSave = async (subKey: 'vision' | 'mission' | 'deptVision' | 'deptMission' | 'peo' | 'pso' | 'po') => {
    if (isLocked) return;
    const text = (item1Drafts[subKey] || '').trim();
    if (!text || text.length > ITEM1_CHAR_LIMITS[subKey]) return;

    setItem1Saving(prev => ({ ...prev, [subKey]: true }));
    const subs: any = getSubItems(1) || { vision: null, mission: null, deptVision: null, deptMission: null, peo: null, pso: null, po: null };
    const now = new Date();
    // Sanitize: strip any HTML/script tags before storing
    const sanitized = text.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    subs[subKey] = {
      ...(subs[subKey] || {}),
      textContent: sanitized,
      savedBy: headerEdit.facultyName || 'Coordinator',
      savedAt: now.toISOString(),
    };

    const isAll7Done = ['vision', 'mission', 'deptVision', 'deptMission', 'peo', 'pso', 'po'].every(k => subs[k]?.textContent?.trim());
    const newStatus = isAll7Done ? 'UPLOADED' : 'EMPTY';

    setChecklist(prev => prev.map(item =>
      item.itemIndex === 1
        ? { ...item, status: newStatus, subItemsJson: JSON.stringify(subs) }
        : item
    ));

    try {
      await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemIndex: 1, status: newStatus, subItemsJson: JSON.stringify(subs) }),
      });
      setActionSuccess('Saved successfully.');
      setTimeout(() => setActionSuccess(''), 2500);
    } catch {
      setActionError('Failed to save. Please try again.');
    } finally {
      setItem1Saving(prev => ({ ...prev, [subKey]: false }));
    }
  };

  // IA Fixed Sub-upload handler with real Data URL
  const handleIaFixedUpload = async (itemIndex: number, subKey: 'timetable' | 'questionPaper' | 'sampleAnswerSheet', file?: File) => {
    if (isLocked) return;
    const subs = getSubItems(itemIndex) || { timetable: null, questionPaper: null, sampleAnswerSheet: null, additionalDocuments: [] };
    
    if (!file) {
      subs[subKey] = null;
      setRemovingItem(`ia-${itemIndex}-${subKey}`);
    } else {
      try {
        validateFileSize(file);
      } catch (err: any) {
        setActionError(err.message || 'File too large — maximum size is 50MB');
        return;
      }
      setIsUploadingOverlay(true);
      setUploadOverlayMessage(`Uploading ${file.name}...`);
      try {
        const dataUrl = await uploadFileToServer(file, setUploadProgress);
        subs[subKey] = {
          fileName: file.name,
          fileUrl: dataUrl,
          uploadDate: new Date().toISOString().split('T')[0]
        };
      } catch (err: any) {
        setActionError(err.message || 'Upload failed');
        setIsUploadingOverlay(false);
        return;
      }
    }

    const isCompComplete = !!(subs.timetable?.fileName && subs.questionPaper?.fileName && subs.sampleAnswerSheet?.fileName && subs.markStatement?.fileName);
    const parentFileName = `ia${itemIndex === 11 ? 1 : 2}_package.pdf`;
    const newStatus = isCompComplete ? 'UPLOADED' : 'EMPTY';

    setChecklist((prev) => prev.map((item) => item.itemIndex === itemIndex ? { ...item, status: newStatus, subItemsJson: JSON.stringify(subs) } : item));

    try {
      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex,
          status: newStatus,
          fileName: parentFileName,
          subItemsJson: JSON.stringify(subs)
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to save sub-item');
      }
      setActionSuccess(`Sub-item updated for Item #${itemIndex}.`);
    } catch (err: any) { setActionError(err.message); }
    finally {
      setIsUploadingOverlay(false);
      setRemovingItem(null);
    }
  };

  // Item 6 Sub-upload Handler (coordinator-only; 6 sub-items: lecture/lab/tutorial plans + outcomes)
  const handleItem6SubUpload = async (subKey: 'lessonPlanLecture' | 'lessonPlanLab' | 'lessonPlanTutorial' | 'outcomeLecture' | 'outcomeLab' | 'outcomeTutorial', file?: File) => {
    if (isLocked) return;
    const subs = getSubItems(6) || {
      lessonPlanLecture: null, lessonPlanLab: null, lessonPlanTutorial: null,
      outcomeLecture: null, outcomeLab: null, outcomeTutorial: null
    };

    if (!file) {
      subs[subKey] = null;
      setRemovingItem(`item6-${subKey}`);
    } else {
      try {
        validateFileSize(file);
      } catch (err: any) {
        setActionError(err.message || 'File too large — maximum size is 50MB');
        return;
      }
      setIsUploadingOverlay(true);
      setUploadOverlayMessage(`Uploading ${file.name}...`);
      try {
        const dataUrl = await uploadFileToServer(file, setUploadProgress);
        subs[subKey] = {
          fileName: file.name,
          fileUrl: dataUrl,
          uploadDate: new Date().toISOString().split('T')[0]
        };
      } catch (err: any) {
        setActionError(err.message || 'Upload failed');
        setIsUploadingOverlay(false);
        return;
      }
    }

    // Required: lessonPlanLecture + outcomeLecture; optional: lab + tutorial slots
    const isComplete = !!(subs.lessonPlanLecture?.fileName && subs.outcomeLecture?.fileName);
    const newStatus = isComplete ? 'UPLOADED' : 'EMPTY';

    setChecklist((prev) => prev.map((item) => item.itemIndex === 6 ? { ...item, status: newStatus, subItemsJson: JSON.stringify(subs) } : item));

    try {
      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 6,
          status: newStatus,
          fileName: 'course_delivery_details_package.pdf',
          subItemsJson: JSON.stringify(subs)
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to save Item 6');
      }
      setActionSuccess('Item 6 (Course Delivery Details) updated.');
    } catch (err: any) { setActionError(err.message); }
    finally {
      setIsUploadingOverlay(false);
      setRemovingItem(null);
    }
  };

  // Item 13 Fixed Sub-upload Handler
  const handleItem13FixedUpload = async (subKey: 'assignmentTopics' | 'sampleAssignment', file?: File) => {
    if (isLocked) return;
    const subs = getSubItems(13) || { assignmentTopics: null, sampleAssignment: null, assignments: [], additionalDocuments: [] };
    
    if (!file) {
      subs[subKey] = null;
    } else {
      try {
        validateFileSize(file);
      } catch (err: any) {
        setActionError(err.message || 'File too large — maximum size is 50MB');
        return;
      }
      setIsUploadingOverlay(true);
      setUploadOverlayMessage(`Uploading ${file.name}...`);
      try {
        const dataUrl = await uploadFileToServer(file, setUploadProgress);
        subs[subKey] = {
          fileName: file.name,
          fileUrl: dataUrl,
          uploadDate: new Date().toISOString().split('T')[0]
        };
      } catch (err: any) {
        setActionError(err.message || 'Upload failed');
        setIsUploadingOverlay(false);
        return;
      }
    }

    const isComplete = !!(subs.assignmentTopics?.fileName && subs.sampleAssignment?.fileName);

    try {
      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 13,
          status: isComplete ? 'UPLOADED' : 'EMPTY',
          fileName: 'assignment_package.pdf',
          subItemsJson: JSON.stringify(subs)
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to save Item 13');
      }
      setActionSuccess('Item 13 sub-document updated.');
      fetchData();
    } catch (err: any) { setActionError(err.message); }
    finally {
      setIsUploadingOverlay(false);
    }
  };

  // Item 13 Dynamic Assignment Handlers (+ Add Assignment)
  const handleAddAssignmentRow = async () => {
    if (isLocked) return;
    const subs = getSubItems(13) || { assignmentTopics: null, sampleAssignment: null, assignments: [], additionalDocuments: [] };
    const list = subs.assignments || [];
    const newCount = list.length + 1;
    list.push({
      id: `asgn-${Date.now()}`,
      name: `Assignment ${newCount} — Marks Statement`,
      fileName: null,
      fileUrl: null
    });
    subs.assignments = list;
    const isComplete = !!(subs.assignmentTopics?.fileName && subs.sampleAssignment?.fileName);

    try {
      await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 13,
          status: isComplete ? 'UPLOADED' : 'EMPTY',
          fileName: 'assignment_package.pdf',
          subItemsJson: JSON.stringify(subs)
        })
      });
      fetchData();
    } catch (err: any) { setActionError(err.message); }
  };

  const handleUpdateAssignmentName = async (id: string, name: string) => {
    if (isLocked) return;
    const subs = getSubItems(13) || { assignmentTopics: null, sampleAssignment: null, assignments: [], additionalDocuments: [] };
    const list = subs.assignments || [];
    const target = list.find((a: any) => a.id === id);
    if (target) {
      target.name = name;
      subs.assignments = list;
      const isComplete = !!(subs.assignmentTopics?.fileName && subs.sampleAssignment?.fileName);
      await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 13,
          status: isComplete ? 'UPLOADED' : 'EMPTY',
          subItemsJson: JSON.stringify(subs)
        })
      });
      setChecklist((prev) => prev.map((c) => c.itemIndex === 13 ? { ...c, subItemsJson: JSON.stringify(subs) } : c));
    }
  };

  const handleUploadAssignmentFile = async (id: string, file: File) => {
    if (isLocked || !file) return;
    try {
      validateFileSize(file);
    } catch (err: any) {
      setActionError(err.message || 'File too large — maximum size is 50MB');
      return;
    }
    const subs = getSubItems(13) || { assignmentTopics: null, sampleAssignment: null, assignments: [], additionalDocuments: [] };
    const list = subs.assignments || [];
    const target = list.find((a: any) => a.id === id);
    if (!target) return;

    setIsUploadingOverlay(true);
    setUploadOverlayMessage(`Uploading ${file.name}...`);
    try {
      const dataUrl = await uploadFileToServer(file, setUploadProgress);
      target.fileName = file.name;
      target.fileUrl = dataUrl;
      subs.assignments = list;
      const isComplete = !!(subs.assignmentTopics?.fileName && subs.sampleAssignment?.fileName);

      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 13,
          status: isComplete ? 'UPLOADED' : 'EMPTY',
          subItemsJson: JSON.stringify(subs)
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to save assignment');
      }
      setActionSuccess(`File uploaded for ${target.name}.`);
      fetchData();
    } catch (err: any) {
      setActionError(err.message || 'Upload failed');
    } finally {
      setIsUploadingOverlay(false);
    }
  };

  const handleRemoveAssignmentRow = async (id: string) => {
    if (isLocked) return;
    const subs = getSubItems(13) || { assignmentTopics: null, sampleAssignment: null, assignments: [], additionalDocuments: [] };
    subs.assignments = (subs.assignments || []).filter((a: any) => a.id !== id);
    const isComplete = !!(subs.assignmentTopics?.fileName && subs.sampleAssignment?.fileName);

    try {
      await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 13,
          status: isComplete ? 'UPLOADED' : 'EMPTY',
          subItemsJson: JSON.stringify(subs)
        })
      });
      setActionSuccess('Assignment row removed.');
      fetchData();
    } catch (err: any) { setActionError(err.message); }
  };

  // IA Additional document handler with real Data URL
  const handleAddIaCustomDoc = async () => {
    if (!activeIaItem || isLocked) return;
    if (!addDocName.trim()) { setActionError('Document name is required'); return; }
    
    if (addDocFile) {
      try {
        validateFileSize(addDocFile);
      } catch (err: any) {
        setActionError(err.message || 'File too large — maximum size is 50MB');
        return;
      }
      setIsUploadingOverlay(true);
      setUploadOverlayMessage(`Uploading ${addDocFile.name}...`);
    }

    try {
      const subs = getSubItems(activeIaItem) || { timetable: null, questionPaper: null, sampleAnswerSheet: null, additionalDocuments: [] };
      const docs = subs.additionalDocuments || [];
      let dataUrl = SAMPLE_PDF_DATA_URL;

      if (addDocFile) {
        dataUrl = await uploadFileToServer(addDocFile);
      }

      const newDoc = {
        id: `doc-${Date.now()}`,
        name: addDocName.trim(),
        fileName: addDocFile ? addDocFile.name : `${addDocName.toLowerCase().replace(/[^a-z0-9]/g, '_')}.pdf`,
        fileUrl: dataUrl,
        fileType: addDocFile ? (addDocFile.name.split('.').pop()?.toUpperCase() || 'PDF') : 'PDF',
        uploadDate: new Date().toISOString().split('T')[0]
      };

      docs.push(newDoc);
      subs.additionalDocuments = docs;
      const isCompComplete = !!(subs.timetable?.fileName && subs.questionPaper?.fileName && subs.sampleAnswerSheet?.fileName);

      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: activeIaItem,
          status: isCompComplete ? 'UPLOADED' : 'EMPTY',
          fileName: `ia${activeIaItem === 11 ? 1 : 2}_package.pdf`,
          subItemsJson: JSON.stringify(subs)
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to add document');
      }
      setActionSuccess(`Additional document added to Item #${activeIaItem}.`);
      setActiveIaItem(null);
      setAddDocName('Mark Statement & Result Analysis');
      setAddDocFile(null);
      fetchData();
    } catch (err: any) {
      setActionError(err.message || 'Failed to add document');
    } finally {
      setIsUploadingOverlay(false);
    }
  };

  const handleRemoveIaCustomDoc = async (itemIndex: number, docId: string) => {
    if (isLocked) return;
    const subs = getSubItems(itemIndex);
    if (!subs) return;
    subs.additionalDocuments = (subs.additionalDocuments || []).filter((d: any) => d.id !== docId);
    const isCompComplete = !!(subs.timetable?.fileName && subs.questionPaper?.fileName && subs.sampleAnswerSheet?.fileName);

    try {
      await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex,
          status: isCompComplete ? 'UPLOADED' : 'EMPTY',
          subItemsJson: JSON.stringify(subs)
        })
      });
      setActionSuccess('Additional document removed.');
      fetchData();
    } catch (err: any) { setActionError(err.message); }
  };

  // Item 19 Lecture Notes Multi-document handlers
  const handleAddItem19Doc = async () => {
    if (isLocked) return;
    if (!item19DocName.trim()) { setActionError('Document name is required'); return; }
    if (!item19DocFile) { setActionError('Please select a file to upload'); return; }
    try {
      validateFileSize(item19DocFile);
    } catch (err: any) {
      setActionError(err.message || 'File too large — maximum size is 50MB');
      return;
    }
    setActionError(''); setActionSuccess('');
    setUploadingItem(19);
    setIsUploadingOverlay(true);
    setUploadOverlayMessage(`Uploading ${item19DocFile.name}...`);

    try {
      const subs = getSubItems(19) || {};
      let docs = Array.isArray(subs.documents) ? [...subs.documents] : [];
      
      const dbItem19 = checklist.find(c => c.itemIndex === 19);
      if (docs.length === 0 && dbItem19?.fileName && dbItem19?.fileUrl) {
        docs.push({
          id: 'doc-legacy',
          name: 'Combined Lecture Notes',
          fileName: dbItem19.fileName,
          fileUrl: dbItem19.fileUrl,
          fileType: dbItem19.fileName.split('.').pop()?.toUpperCase() || 'PDF',
          uploadDate: new Date().toISOString().split('T')[0]
        });
      }

      const dataUrl = await uploadFileToServer(item19DocFile, setUploadProgress);
      const newDoc = {
        id: `doc-${Date.now()}`,
        name: item19DocName.trim(),
        fileName: item19DocFile.name,
        fileUrl: dataUrl,
        fileType: item19DocFile.name.split('.').pop()?.toUpperCase() || 'PDF',
        uploadDate: new Date().toISOString().split('T')[0]
      };

      docs.push(newDoc);
      subs.documents = docs;

      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 19,
          status: 'UPLOADED',
          fileName: docs[0].fileName,
          fileUrl: docs[0].fileUrl,
          subItemsJson: JSON.stringify(subs)
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to save document');
      }
      const json = await res.json().catch(() => ({}));
      patchChecklistItemState(19, json.checklistItem, {
        status: 'UPLOADED',
        fileName: docs[0].fileName,
        fileUrl: docs[0].fileUrl,
        subItemsJson: JSON.stringify(subs),
      });
      setActionSuccess(`Document "${newDoc.name}" added to Lecture Notes.`);
      setItem19ModalOpen(false);
      setItem19DocName('');
      setItem19DocFile(null);
    } catch (err: any) {
      setActionError(err.message || 'Failed to add document');
    } finally {
      setUploadingItem(null);
      setIsUploadingOverlay(false);
    }
  };

  const handleRemoveItem19Doc = async (docId: string) => {
    if (isLocked) return;
    setActionError(''); setActionSuccess('');
    setRemovingItem(`item19-${docId}`);

    try {
      const subs = getSubItems(19) || {};
      let docs = Array.isArray(subs.documents) ? subs.documents : [];
      
      const dbItem19 = checklist.find(c => c.itemIndex === 19);
      if (docs.length === 0 && dbItem19?.fileName && dbItem19?.fileUrl) {
        docs = [{
          id: 'doc-legacy',
          name: 'Combined Lecture Notes',
          fileName: dbItem19.fileName,
          fileUrl: dbItem19.fileUrl,
          fileType: dbItem19.fileName.split('.').pop()?.toUpperCase() || 'PDF',
          uploadDate: new Date().toISOString().split('T')[0]
        }];
      }

      const updatedDocs = docs.filter((d: any) => d.id !== docId);
      subs.documents = updatedDocs;

      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 19,
          status: updatedDocs.length > 0 ? 'UPLOADED' : 'EMPTY',
          fileName: updatedDocs.length > 0 ? updatedDocs[0].fileName : null,
          fileUrl: updatedDocs.length > 0 ? updatedDocs[0].fileUrl : null,
          subItemsJson: JSON.stringify(subs)
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to remove document');
      }
      const json = await res.json().catch(() => ({}));
      patchChecklistItemState(19, json.checklistItem, {
        status: updatedDocs.length > 0 ? 'UPLOADED' : 'EMPTY',
        fileName: updatedDocs.length > 0 ? updatedDocs[0].fileName : null,
        fileUrl: updatedDocs.length > 0 ? updatedDocs[0].fileUrl : null,
        subItemsJson: JSON.stringify(subs),
      });
      setActionSuccess('Document removed from Lecture Notes.');
    } catch (err: any) {
      setActionError(err.message || 'Failed to remove document');
    } finally {
      setRemovingItem(null);
    }
  };

  const handleReplaceItem19Doc = async (docId: string, file: File) => {
    if (isLocked || !file) return;
    try {
      validateFileSize(file);
    } catch (err: any) {
      setActionError(err.message || 'File too large — maximum size is 50MB');
      return;
    }
    const subs = getSubItems(19) || {};
    let docs = Array.isArray(subs.documents) ? [...subs.documents] : [];
    
    const dbItem19 = checklist.find(c => c.itemIndex === 19);
    if (docs.length === 0 && dbItem19?.fileName && dbItem19?.fileUrl) {
      docs = [{
        id: 'doc-legacy',
        name: 'Combined Lecture Notes',
        fileName: dbItem19.fileName,
        fileUrl: dbItem19.fileUrl,
        fileType: dbItem19.fileName.split('.').pop()?.toUpperCase() || 'PDF',
        uploadDate: new Date().toISOString().split('T')[0]
      }];
    }

    setUploadingItem(19);
    setIsUploadingOverlay(true);
    setUploadOverlayMessage(`Uploading ${file.name}...`);
    try {
      const dataUrl = await uploadFileToServer(file, setUploadProgress);
      const updatedDocs = docs.map((d: any) => {
        if (d.id === docId) {
          return {
            ...d,
            fileName: file.name,
            fileUrl: dataUrl,
            fileType: file.name.split('.').pop()?.toUpperCase() || 'PDF',
            uploadDate: new Date().toISOString().split('T')[0]
          };
        }
        return d;
      });

      subs.documents = updatedDocs;

      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 19,
          status: 'UPLOADED',
          fileName: updatedDocs[0].fileName,
          fileUrl: updatedDocs[0].fileUrl,
          subItemsJson: JSON.stringify(subs)
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to replace document');
      }
      const json = await res.json().catch(() => ({}));
      patchChecklistItemState(19, json.checklistItem, {
        status: 'UPLOADED',
        fileName: updatedDocs[0].fileName,
        fileUrl: updatedDocs[0].fileUrl,
        subItemsJson: JSON.stringify(subs),
      });
      setActionSuccess('Document replaced successfully.');
    } catch (err: any) {
      setActionError(err.message || 'Replace failed');
    } finally {
      setUploadingItem(null);
      setIsUploadingOverlay(false);
    }
  };

  // University Exam Sub-upload handler with Blob upload
  const handleUnivSubUpload = async (subKey: 'questionPaper' | 'gradeSheet' | 'resultAnalysis', file?: File) => {
    if (isLocked) return;
    const subs: any = { ...(getSubItems(15) || { questionPaper: null, gradeSheet: null, resultAnalysis: null }) };

    if (file) {
      try {
        validateFileSize(file);
      } catch (sizeErr: any) {
        setActionError(sizeErr.message);
        return;
      }
      setIsUploadingOverlay(true);
      setUploadOverlayMessage(`Uploading ${file.name}...`);
    } else {
      setRemovingItem(`univ-${subKey}`);
    }

    try {
      if (!file) {
        subs[subKey] = null;
      } else {
        const fileUrl = await uploadToBlob(file);
        subs[subKey] = {
          fileName: file.name,
          fileUrl,
          uploadDate: new Date().toISOString().split('T')[0]
        };
      }

      const isAllThreeUploaded = !!(subs.questionPaper?.fileName && subs.gradeSheet?.fileName && subs.resultAnalysis?.fileName);
      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 15,
          status: isAllThreeUploaded ? 'UPLOADED' : 'EMPTY',
          fileName: 'university_exam_package.pdf',
          subItemsJson: JSON.stringify(subs)
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to save Item 15');
      }
      const json = await res.json().catch(() => ({}));
      patchChecklistItemState(15, json.checklistItem, {
        status: isAllThreeUploaded ? 'UPLOADED' : 'EMPTY',
        subItemsJson: JSON.stringify(subs),
      });
      setActionSuccess('University Exam sub-document updated.');
    } catch (err: any) {
      setActionError(err.message || 'Save failed');
    } finally {
      if (file) setIsUploadingOverlay(false);
      else setRemovingItem(null);
    }
  };

  const handleDownloadUnivGradeSheetTemplate = () => {
    const students = getStudentList();
    const headers = hasSeparatePracticalGrade
      ? ['Enrollment No', 'Name', 'Batch', 'Theory Grade', 'Practical Grade']
      : ['Enrollment No', 'Name', 'Batch', 'Theory Grade'];

    const dataRows = students.map((s: any) => {
      const enrol = `"${(s.enrolmentNumber || '').replace(/"/g, '""')}"`;
      const name  = `"${(s.name || '').replace(/"/g, '""')}"`;
      const batch = `"${(s.batch || '').replace(/"/g, '""')}"`;
      const theory = `"${(s.theoryGrade || '').replace(/"/g, '""')}"`;
      if (hasSeparatePracticalGrade) {
        const practical = `"${(s.practicalGrade || '').replace(/"/g, '""')}"`;
        return [enrol, name, batch, theory, practical].join(',');
      }
      return [enrol, name, batch, theory].join(',');
    });

    const csvContent = [headers.join(','), ...dataRows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const typeSuffix = hasSeparatePracticalGrade ? '_Theory_and_Practical' : '_Theory';
    link.setAttribute('download', `University_Exam_Grade_Sheet_Template${typeSuffix}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // ─── Grade Sheet: Upload & Convert to Excel (Item 15b) ─────────────────────
  const handleGradeSheetConvertToExcel = async (file: File) => {
    if (isLocked) return;
    try {
      validateFileSize(file);
    } catch (sizeErr: any) {
      setActionError(sizeErr.message);
      return;
    }
    setGradeSheetConvertLoading(true);
    setIsUploadingOverlay(true);
    setUploadOverlayMessage(`Uploading and processing ${file.name}...`);
    try {
      const subs: any = { ...(getSubItems(15) || { questionPaper: null, gradeSheet: null, resultAnalysis: null }) };

      // 1. Store the original file as gradeSheet (existing upload slot)
      const originalFileUrl = await uploadToBlob(file, { onProgress: setUploadProgress });
      subs.gradeSheet = { fileName: file.name, fileUrl: originalFileUrl, uploadDate: new Date().toISOString().split('T')[0] };

      // 2. Convert to Excel using SheetJS (dynamically loaded on demand)
      const XLSX = await import('xlsx');
      let workbook: any;
      const isCsv = /\.(csv|txt)$/i.test(file.name) || file.type === 'text/csv' || file.type === 'text/plain';

      if (isCsv) {
        // Read CSV text and parse into a workbook
        const text = await new Promise<string>((res, rej) => {
          const reader = new FileReader();
          reader.onload = (e) => res(e.target?.result as string);
          reader.onerror = rej;
          reader.readAsText(file);
        });
        workbook = XLSX.read(text, { type: 'string' });

        // Auto-parse grades into students list
        const rawLines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        if (rawLines.length > 1) {
          const header = parseCsvLine(rawLines[0]).map(c => c.toLowerCase());
          const enrolIdx = header.findIndex(h => h.includes('enrol') || h.includes('roll') || h.includes('id'));
          const nameIdx = header.findIndex(h => h.includes('name'));
          const theoryIdx = header.findIndex(h => h.includes('theory') || (h.includes('grade') && !h.includes('prac')));
          const practicalIdx = header.findIndex(h => h.includes('practical') || h.includes('prac'));

          const currentList = getStudentList();
          const storedStudents = Array.isArray(subs.students) ? [...subs.students] : [];

          let updatedCount = 0;
          let foundPracticalGrades = false;

          const updatedStudents = currentList.map(student => {
            const matchLine = rawLines.slice(1).find(l => {
              const cols = parseCsvLine(l);
              if (enrolIdx !== -1 && cols[enrolIdx]) {
                const csvEnrol = cols[enrolIdx].toLowerCase().trim().replace(/[^a-z0-9]/gi, '');
                const rowEnrol = String(student.enrolmentNumber || '').toLowerCase().trim().replace(/[^a-z0-9]/gi, '');
                if (csvEnrol && rowEnrol && csvEnrol === rowEnrol) return true;
              }
              if (nameIdx !== -1 && cols[nameIdx]) {
                const csvName = cols[nameIdx].toLowerCase().trim();
                const rowName = String(student.name || '').toLowerCase().trim();
                if (csvName && rowName && csvName === rowName) return true;
              }
              return false;
            });

            const existingEntry = storedStudents.find((e: any) => e && (e.studentId === student.id || e.id === student.id || (e.enrolmentNumber && e.enrolmentNumber === student.enrolmentNumber)));
            const updatedEntry = { ...student, ...(existingEntry || {}) };

            if (matchLine) {
              const cols = parseCsvLine(matchLine);

              if (theoryIdx !== -1 && cols[theoryIdx] !== undefined && cols[theoryIdx].trim() !== '') {
                updatedEntry.theoryGrade = cols[theoryIdx].trim().toUpperCase();
                updatedCount++;
              }

              if (practicalIdx !== -1 && cols[practicalIdx] !== undefined && cols[practicalIdx].trim() !== '') {
                updatedEntry.practicalGrade = cols[practicalIdx].trim().toUpperCase();
                foundPracticalGrades = true;
                updatedCount++;
              }
            }

            return updatedEntry;
          });

          if (updatedCount > 0) {
            subs.students = updatedStudents;
            if (foundPracticalGrades && !hasSeparatePracticalGrade) {
              setHasSeparatePracticalGrade(true);
              subs.hasSeparatePracticalGrade = true;
            }
          }
        }
      } else {
        // PDF or other: generate a structured template with expected grade sheet columns
        const templateHeaders = hasSeparatePracticalGrade
          ? ['Sr No', 'Enrolment Number', 'Student Name', 'Batch', 'Theory Grade', 'Practical Grade']
          : ['Sr No', 'Enrolment Number', 'Student Name', 'Batch', 'Theory Grade'];
        const ws = XLSX.utils.aoa_to_sheet([templateHeaders]);
        ws['!cols'] = templateHeaders.map((h) => ({ wch: Math.max(h.length + 4, 16) }));
        workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, ws, 'Grade Sheet');
      }

      // 3. Write workbook to base64 and create data URL
      const xlsxBase64 = XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' });
      const xlsxDataUrl = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${xlsxBase64}`;
      const excelFileName = file.name.replace(/\.[^.]+$/, '') + '_converted.xlsx';

      subs.gradeSheetExcel = {
        fileName: excelFileName,
        fileUrl: xlsxDataUrl,
        sourceFileName: file.name,
        convertedAt: new Date().toISOString(),
        isPdfTemplate: !isCsv,
      };

      const isAllThreeUploaded = !!(subs.questionPaper?.fileName && subs.gradeSheet?.fileName && subs.resultAnalysis?.fileName);
      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 15,
          status: isAllThreeUploaded ? 'UPLOADED' : 'EMPTY',
          fileName: 'university_exam_package.pdf',
          subItemsJson: JSON.stringify(subs),
        }),
      });
      if (!res.ok) throw new Error(`Save failed: ${res.status}`);
      const json = await res.json().catch(() => ({}));
      patchChecklistItemState(15, json.checklistItem, { status: isAllThreeUploaded ? 'UPLOADED' : 'EMPTY', subItemsJson: JSON.stringify(subs) });
      setActionSuccess(isCsv ? `Grade sheet converted to Excel: ${excelFileName}` : `Excel template generated: ${excelFileName} — please fill in the grade data.`);
    } catch (err: any) {
      setActionError(err.message || 'Conversion failed');
    } finally {
      setGradeSheetConvertLoading(false);
      setIsUploadingOverlay(false);
    }
  };

  const handleRemoveGradeSheetExcel = async () => {
    if (isLocked) return;
    const subs: any = { ...(getSubItems(15) || { questionPaper: null, gradeSheet: null, resultAnalysis: null }) };
    delete subs.gradeSheetExcel;
    const isAllThreeUploaded = !!(subs.questionPaper?.fileName && subs.gradeSheet?.fileName && subs.resultAnalysis?.fileName);
    setRemovingItem('univ-gradeSheetExcel');
    try {
      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemIndex: 15, status: isAllThreeUploaded ? 'UPLOADED' : 'EMPTY', fileName: 'university_exam_package.pdf', subItemsJson: JSON.stringify(subs) }),
      });
      if (!res.ok) throw new Error(`Save failed: ${res.status}`);
      const json = await res.json().catch(() => ({}));
      patchChecklistItemState(15, json.checklistItem, { status: isAllThreeUploaded ? 'UPLOADED' : 'EMPTY', subItemsJson: JSON.stringify(subs) });
    } catch (err: any) { setActionError(err.message); }
    finally { setRemovingItem(null); }
  };

  const openExcelPreviewModal = async (excelData: { fileName: string; fileUrl: string }) => {
    try {
      const XLSX = await import('xlsx');
      let wb: any;
      if (excelData.fileUrl.startsWith('data:')) {
        const b64 = excelData.fileUrl.split(';base64,')[1];
        wb = XLSX.read(b64, { type: 'base64' });
      } else {
        const res = await fetch(getDisplayFileUrl(excelData.fileUrl));
        if (!res.ok) throw new Error('Failed to fetch Excel file');
        const buf = await res.arrayBuffer();
        wb = XLSX.read(buf, { type: 'array' });
      }
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows: string[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }) as string[][];
      setGradeSheetExcelModal({ fileName: excelData.fileName, rows });
    } catch (e) {
      setActionError('Could not parse Excel file for preview.');
    }
  };
  // ─────────────────────────────────────────────────────────────────────────────

  const openRubricsModalForBatch = (batchId: string) => {
    const subs = getSubItems(8) || {
      batches: [
        { id: 'batch-a', name: 'Batch A' },
        { id: 'batch-b', name: 'Batch B' }
      ]
    };
    const batch = (subs.batches || []).find((b: any) => b.id === batchId);
    setActiveRubricBatchId(batchId);
    if (batch?.practicalCols) setPracticalCols(batch.practicalCols);
    if (batch?.students) setRubricStudents(batch.students);
    setRubricsModalOpen(true);
  };

  const handleSaveItem8Rubrics = async () => {
    if (isLocked) return;
    const subs = getSubItems(8) || {
      batches: [
        { id: 'batch-a', name: 'Batch A' },
        { id: 'batch-b', name: 'Batch B' }
      ]
    };
    const list = subs.batches || [];
    let batch = list.find((b: any) => b.id === activeRubricBatchId);
    if (!batch) {
      batch = { id: activeRubricBatchId, name: activeRubricBatchId };
      list.push(batch);
    }
    batch.fileName = `${batch.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_rubrics.tbl`;
    batch.fileUrl = SAMPLE_PDF_DATA_URL;
    batch.practicalCols = practicalCols;
    batch.students = rubricStudents;

    subs.batches = list;
    const batchA = list.find((b: any) => b.id === 'batch-a');
    const batchB = list.find((b: any) => b.id === 'batch-b');
    const hasAnyBatchData = !!(batchA?.fileName || batchA?.fileUrl || (batchA?.students?.length && batchA?.practicalCols?.length) || batchB?.fileName || batchB?.fileUrl || (batchB?.students?.length && batchB?.practicalCols?.length));

    try {
      await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 8,
          status: hasAnyBatchData ? 'UPLOADED' : 'EMPTY',
          fileName: 'laboratory_rubrics_package.pdf',
          subItemsJson: JSON.stringify(subs)
        })
      });
      setActionSuccess(`Laboratory Rubrics for ${batch.name} saved.`);
      setRubricsModalOpen(false);
      fetchData();
    } catch (err: any) { setActionError(err.message); }
  };

  const handleBatchFileUpload = async (batchId: string, file?: File) => {
    if (isLocked) return;
    const subs = getSubItems(8) || {
      batches: [
        { id: 'batch-a', name: 'Batch A' },
        { id: 'batch-b', name: 'Batch B' }
      ]
    };
    const list = subs.batches || [];
    const batch = list.find((b: any) => b.id === batchId);
    if (!batch) return;

    if (file) {
      try {
        validateFileSize(file);
      } catch (sizeErr: any) {
        setActionError(sizeErr.message);
        return;
      }
      setIsUploadingOverlay(true);
      setUploadOverlayMessage(`Uploading ${file.name}...`);
    } else {
      setRemovingItem(`batch-${batchId}`);
    }

    try {
      if (!file) {
        batch.fileName = null;
        batch.fileUrl = null;
      } else {
        const fileUrl = await uploadToBlob(file);
        batch.fileName = file.name;
        batch.fileUrl = fileUrl;
      }

      subs.batches = list;
      const batchA = list.find((b: any) => b.id === 'batch-a');
      const batchB = list.find((b: any) => b.id === 'batch-b');
      const hasAnyBatchData = !!(batchA?.fileName || batchA?.fileUrl || (batchA?.students?.length && batchA?.practicalCols?.length) || batchB?.fileName || batchB?.fileUrl || (batchB?.students?.length && batchB?.practicalCols?.length));

      const res = await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 8,
          status: hasAnyBatchData ? 'UPLOADED' : 'EMPTY',
          fileName: 'laboratory_rubrics_package.pdf',
          subItemsJson: JSON.stringify(subs)
        })
      });
      if (!res.ok) throw new Error(`Save failed: ${res.status}`);
      const json = await res.json().catch(() => ({}));
      patchChecklistItemState(8, json.checklistItem, {
        status: hasAnyBatchData ? 'UPLOADED' : 'EMPTY',
        subItemsJson: JSON.stringify(subs),
      });
      setActionSuccess(`File updated for ${batch.name}.`);
    } catch (err: any) {
      setActionError(err.message);
    } finally {
      if (file) setIsUploadingOverlay(false);
      else setRemovingItem(null);
    }
  };

  const handleAddBatch = async () => {
    if (isLocked) return;
    const subs = getSubItems(8) || {
      batches: [
        { id: 'batch-a', name: 'Batch A' },
        { id: 'batch-b', name: 'Batch B' }
      ]
    };
    const list = subs.batches || [];
    const nextChar = String.fromCharCode(65 + list.length);
    list.push({
      id: `batch-${Date.now()}`,
      name: `Batch ${nextChar}`,
      fileName: null,
      fileUrl: null,
      practicalCols: ['P-1', 'P-2', 'P-3', 'P-4', 'P-5'],
      students: rubricStudents
    });
    subs.batches = list;

    const batchA = list.find((b: any) => b.id === 'batch-a');
    const batchB = list.find((b: any) => b.id === 'batch-b');
    const hasAnyBatchData = !!(batchA?.fileName || batchA?.fileUrl || (batchA?.students?.length && batchA?.practicalCols?.length) || batchB?.fileName || batchB?.fileUrl || (batchB?.students?.length && batchB?.practicalCols?.length));

    try {
      await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 8,
          status: hasAnyBatchData ? 'UPLOADED' : 'EMPTY',
          subItemsJson: JSON.stringify(subs)
        })
      });
      fetchData();
    } catch (err: any) { setActionError(err.message); }
  };

  const handleUpdateBatchName = async (batchId: string, name: string) => {
    if (isLocked) return;
    const subs = getSubItems(8);
    if (!subs) return;
    const target = (subs.batches || []).find((b: any) => b.id === batchId);
    if (target) {
      target.name = name;
      await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 8,
          subItemsJson: JSON.stringify(subs)
        })
      });
      setChecklist((prev) => prev.map((c) => c.itemIndex === 8 ? { ...c, subItemsJson: JSON.stringify(subs) } : c));
    }
  };

  const handleRemoveBatch = async (batchId: string) => {
    if (isLocked || batchId === 'batch-a' || batchId === 'batch-b') return;
    const subs = getSubItems(8);
    if (!subs) return;
    subs.batches = (subs.batches || []).filter((b: any) => b.id !== batchId);

    const batchA = subs.batches.find((b: any) => b.id === 'batch-a');
    const batchB = subs.batches.find((b: any) => b.id === 'batch-b');
    const hasAnyBatchData = !!(batchA?.fileName || batchA?.fileUrl || (batchA?.students?.length && batchA?.practicalCols?.length) || batchB?.fileName || batchB?.fileUrl || (batchB?.students?.length && batchB?.practicalCols?.length));

    try {
      await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 8,
          status: hasAnyBatchData ? 'UPLOADED' : 'EMPTY',
          subItemsJson: JSON.stringify(subs)
        })
      });
      setActionSuccess('Batch removed.');
      fetchData();
    } catch (err: any) { setActionError(err.message); }
  };

  const handleSaveItem9Sheets = async () => {
    if (isLocked) return;
    try {
      await fetch(`/api/checklist/${courseFileId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndex: 9,
          status: 'UPLOADED',
          fileName: `continuous_eval_${experimentSheets.length}_experiments.tbl`,
          fileUrl: SAMPLE_PDF_DATA_URL,
          subItemsJson: JSON.stringify({ sheets: experimentSheets })
        })
      });
      setActionSuccess('Continuous Evaluation experiment sheets saved.');
      setItem9ModalOpen(false);
      fetchData();
    } catch (err: any) { setActionError(err.message); }
  };



  const getIncompleteItem8Batches = (): string[] => {
    const item8Db = checklist.find((c: any) => c.itemIndex === 8);
    if (!item8Db) return [];
    const subs = getSubItems(8) || {};
    const batches: any[] = Array.isArray(subs.batches) ? subs.batches : [
      { id: 'batch-a', name: 'Batch A' },
      { id: 'batch-b', name: 'Batch B' }
    ];

    const incomplete: string[] = [];
    const allStudents = getStudentList();
    const hasBatchBStudents = allStudents.some((s: any) => String(s.batch || '').toUpperCase().includes('B'));

    const batchA = batches.find((b: any) => b.id === 'batch-a' || String(b.name || '').toUpperCase().includes('BATCH A'));
    const isBatchADone = Boolean(batchA?.fileName || batchA?.fileUrl || (batchA?.students?.length > 0 && batchA?.practicalCols?.length > 0));
    if (!isBatchADone && !item8Db.fileName && (!item8Db.status || item8Db.status === 'EMPTY')) {
      incomplete.push('Batch A');
    }

    const batchB = batches.find((b: any) => b.id === 'batch-b' || String(b.name || '').toUpperCase().includes('BATCH B'));
    if (batchB || hasBatchBStudents) {
      const isBatchBDone = Boolean(batchB?.fileName || batchB?.fileUrl || (batchB?.students?.length > 0 && batchB?.practicalCols?.length > 0));
      if (!isBatchBDone && !item8Db.fileName) {
        incomplete.push('Batch B');
      }
    }

    return incomplete;
  };

  const handleSubmit = async () => {
    const missingRequired = REQUIRED_ITEM_INDICES.filter((idx) => {
      if (SHARED_COORDINATOR_ITEMS.includes(idx) || idx === 5) return false;
      return !isItemComplete(idx);
    });
    const incompleteBatches = getIncompleteItem8Batches();

    if (missingRequired.length > 0 || incompleteBatches.length > 0) {
      let errorParts = [];
      if (incompleteBatches.length > 0) {
        errorParts.push(`Item 8 (Laboratory Rubrics) is incomplete for ${incompleteBatches.join(' & ')}.`);
      }
      if (missingRequired.length > 0) {
        const missingNames = missingRequired
          .map((idx) => `Item ${idx}: ${CHECKLIST_ITEMS.find((i) => i.index === idx)?.name ?? ''}`)
          .join('; ');
        errorParts.push(`Missing required item(s): ${missingNames}.`);
      }

      setActionError(`Cannot submit course file. ${errorParts.join(' ')} Please complete all required sections/batches before final submission.`);
      return;
    }

    if (Object.keys(rubricInvalidErrors).length > 0) {
      setActionError('Please fix all invalid marks before submitting.');
      return;
    }
    if (rubricSaveStatus === 'error') {
      setActionError('Some marks failed to save. Please retry saving before submitting.');
      return;
    }

    if (!facultyConfirmed) {
      setActionError('Please confirm the mandatory checklist declaration checkbox.');
      return;
    }

    setSubmitLoading(true); setActionError(''); setActionSuccess('');
    try {
      const flushed = await flushAllPendingSaves();
      if (!flushed) {
        setActionError('Failed to save pending rubric changes. Please retry before submitting.');
        setSubmitLoading(false);
        return;
      }
      const res = await fetch(`/api/course-files/${courseFileId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'SUBMITTED',
          facultySignatureName: facultySignatureName.trim() || courseFile.faculty?.name,
          facultySignedAt: new Date().toISOString(),
          facultyConfirmed: true
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to submit course file');
      setActionSuccess('Course file submitted to Coordinator for review!');
      fetchData();
    } catch (err: any) { setActionError(err.message); } finally { setSubmitLoading(false); }
  };

  const studentListUploaded = access.mode === 'OWNER' ? true : isItemComplete(4);
  // Use the pre-scoped list: lab teachers only see their allowed items; CT and others see all
  const visibleChecklistItems = scopedChecklistItems;

  const renderItem8SectionFileControls = (
    subs: any,
    sectionKey: 'sec21' | 'sec22' | 'sec23' | 'sec31' | 'sec32',
    titleLabel: string,
    templateButton?: React.ReactNode
  ) => {
    const isLabOnly = access?.mode === 'LAB_BATCH';
    const targetBatch: 'A' | 'B' | 'C' = isLabOnly
      ? ((String(access?.batch || 'A').toUpperCase().trim() as 'A' | 'B' | 'C') || 'A')
      : ctUploadBatch;
    const rawSecFile = isLabOnly
      ? subs.sectionFiles?.[sectionKey]
      : subs.sectionFilesByBatch?.[targetBatch]?.[sectionKey];
    const secFile =
      rawSecFile && (!rawSecFile.batch || String(rawSecFile.batch).toUpperCase().trim() === targetBatch)
        ? rawSecFile
        : null;
    const legacyFlatFile = !isLabOnly ? subs.sectionFiles?.[sectionKey] : null;
    const canEditTargetBatch = !isLocked && isRowEditableByCurrentFaculty(targetBatch);

    // 2.2 is auto-calculated from 2.1 — never show an Upload button; keep existing uploaded file viewable only
    if (sectionKey === 'sec22') {
      const existing22 = secFile || legacyFlatFile;
      if (!existing22?.fileName) return null;
      return (
        <div className="d-flex align-items-center gap-1 small">
          <span className="text-success fw-semibold font-mono-ppsu" style={{ fontSize: 10 }}>
            ✓ {existing22.fileName}
          </span>
          <Button
            size="sm"
            variant="outline-info"
            style={{ fontSize: 9, padding: '1px 5px' }}
            onClick={() => setViewingDoc({ title: titleLabel, fileName: existing22.fileName, fileUrl: existing22.fileUrl })}
          >
            View
          </Button>
        </div>
      );
    }

    return (
      <div className="d-flex align-items-center gap-2 flex-wrap">
        {!isLabOnly && (
          <div className="btn-group btn-group-sm" role="group" aria-label="Select batch for CSV upload">
            {(['A', 'B', 'C'] as const).map((b) => (
              <button
                key={b}
                type="button"
                className={`btn btn-sm py-0 px-1 ${ctUploadBatch === b ? 'btn-primary' : 'btn-outline-secondary'}`}
                style={{ fontSize: 10 }}
                onClick={() => setCtUploadBatch(b)}
              >
                B{b}
              </button>
            ))}
          </div>
        )}
        {secFile?.fileName ? (
          <div className="d-flex align-items-center gap-1 small">
            <span className="text-success fw-semibold font-mono-ppsu" style={{ fontSize: 10 }}>
              ✓ {!isLabOnly ? `[B${targetBatch}] ` : ''}{secFile.fileName}
            </span>
            <Button
              size="sm"
              variant="outline-info"
              style={{ fontSize: 9, padding: '1px 5px' }}
              onClick={() => setViewingDoc({ title: `${titleLabel} (Batch ${targetBatch})`, fileName: secFile.fileName, fileUrl: secFile.fileUrl })}
            >
              View
            </Button>
            {canEditTargetBatch && (
              <>
                <label className="btn btn-outline-secondary btn-sm p-0 px-1 m-0" style={{ fontSize: 9 }}>
                  Replace
                  <input
                    type="file"
                    className="d-none"
                    accept=".csv,.pdf"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleItem8SectionFileUpload(sectionKey, f, targetBatch);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
                <Button
                  size="sm"
                  variant="outline-danger"
                  style={{ fontSize: 9, padding: '1px 5px' }}
                  onClick={() => handleItem8SectionFileUpload(sectionKey, undefined, targetBatch)}
                >
                  Remove
                </Button>
              </>
            )}
          </div>
        ) : (
          <div className="d-flex align-items-center gap-1">
            {templateButton}
            {canEditTargetBatch && (
              <label className="btn btn-outline-secondary btn-sm p-0 px-2 m-0" style={{ fontSize: 10 }}>
                Upload CSV {!isLabOnly ? `(Batch ${targetBatch})` : ''}
                <input
                  type="file"
                  className="d-none"
                  accept=".csv"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleItem8SectionFileUpload(sectionKey, f, targetBatch);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            )}
          </div>
        )}
        {legacyFlatFile?.fileName && (
          <Button
            size="sm"
            variant="outline-secondary"
            style={{ fontSize: 9, padding: '1px 5px' }}
            onClick={() => setViewingDoc({ title: `${titleLabel} (Legacy/Shared)`, fileName: legacyFlatFile.fileName, fileUrl: legacyFlatFile.fileUrl })}
            title={`Existing shared upload: ${legacyFlatFile.fileName}`}
          >
            Legacy: {legacyFlatFile.fileName}
          </Button>
        )}
      </div>
    );
  };

  if (loading) return (
    <div className="d-flex justify-content-center py-5">
      <Spinner animation="border" style={{ color: 'var(--ppsu-primary)' }} />
    </div>
  );

  if (!courseFile) return <Alert variant="danger">Course file not found.</Alert>;

  return (
    <div>
      <UploadLoadingOverlay isUploading={isUploadingOverlay} message={uploadOverlayMessage} progress={uploadProgress} />
      {rubricSaveStatus !== 'idle' && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            bottom: '16px',
            right: '20px',
            zIndex: 1030,
            backgroundColor: '#ffffff',
            border: `1px solid ${rubricSaveStatus === 'error' ? 'var(--ppsu-danger-text)' : 'var(--ppsu-border)'}`,
            borderRadius: '6px',
            padding: '6px 12px',
            fontSize: '13px',
            fontWeight: 600,
            color:
              rubricSaveStatus === 'error'
                ? 'var(--ppsu-danger-text)'
                : rubricSaveStatus === 'saved'
                ? 'var(--ppsu-success-text)'
                : 'var(--ppsu-primary)',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          {rubricSaveStatus === 'saving' && (
            <>
              <Spinner animation="border" size="sm" style={{ width: '13px', height: '13px' }} />
              <span>Saving...</span>
            </>
          )}
          {rubricSaveStatus === 'saved' && (
            <>
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              <span>All changes saved{lastSavedTime ? ` at ${lastSavedTime}` : ''}</span>
            </>
          )}
          {rubricSaveStatus === 'error' && (
            <>
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              </svg>
              <span>Not saved.</span>
              <button
                type="button"
                className="btn btn-link p-0"
                style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ppsu-primary)' }}
                onClick={() => {
                  const failed = lastFailedSaveRef.current;
                  if (failed) {
                    saveStructuredItem(failed.itemIndex, failed.subs, failed.status);
                  } else {
                    flushAllPendingSaves();
                  }
                }}
                title={rubricSaveError}
              >
                Retry
              </button>
            </>
          )}
        </div>
      )}
      {/* Top Header Bar */}
      <div className="d-flex align-items-center justify-content-between mb-4 flex-wrap gap-2">
        <button
          className="btn btn-link p-0 text-secondary text-decoration-none d-flex align-items-center gap-1"
          onClick={() => router.back()}
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
            <path fillRule="evenodd" d="M15 8a.5.5 0 0 0-.5-.5H2.707l3.147-3.146a.5.5 0 1 0-.708-.708l-4 4a.5.5 0 0 0 0 .708l4 4a.5.5 0 0 0 .708-.708L2.707 8.5H14.5A.5.5 0 0 0 15 8z"/>
          </svg>
          Back
        </button>

        <div className="d-flex align-items-center gap-2">
          <Link href={`/faculty/course-files/${courseFileId}/preview`} target="_blank" className="btn btn-warning btn-sm fw-bold d-flex align-items-center gap-1 shadow-sm">
            👁️ Preview Merged Course File
          </Link>
          {courseFile.status !== 'DRAFT' && (
            <Link
              href={`/coordinator/review/${courseFileId}`}
              className="btn btn-primary btn-sm fw-bold d-flex align-items-center gap-1 shadow-sm"
            >
              📝 Evaluation & Scoring Sheet
            </Link>
          )}
          <span className={`badge-custom ${statusBadgeClass(courseFile.status)}`}>
            {statusLabel(courseFile.status)}
          </span>
        </div>
      </div>

      {actionError && (
        <Alert variant="danger" dismissible onClose={() => setActionError('')} className="d-flex align-items-center justify-content-between flex-wrap gap-2">
          <div>{actionError}</div>
          {actionError.toLowerCase().includes('not found') && (
            <Link href="/faculty/my-courses" className="btn btn-outline-danger btn-sm fw-bold">
              ← Return to My Courses
            </Link>
          )}
        </Alert>
      )}
      {actionSuccess && <Alert variant="success" dismissible onClose={() => setActionSuccess('')}>{actionSuccess}</Alert>}

      {resumedItemIndex && (
        <div className="alert alert-info py-2.5 px-3 mb-4 d-flex align-items-center justify-content-between flex-wrap gap-2 rounded-3 shadow-sm border-0" style={{ background: '#EFF6FF', borderLeft: '4px solid #2563EB', color: '#1E40AF' }}>
          <div className="d-flex align-items-center gap-2">
            <span className="fs-5">📍</span>
            <div>
              <strong className="d-block" style={{ fontSize: 13 }}>Resumed from where you left off</strong>
              <span className="small opacity-90">Auto-scrolled to your first incomplete item: <strong>Item #{resumedItemIndex}</strong></span>
            </div>
          </div>
          <Button
            size="sm"
            variant="primary"
            className="fw-semibold shadow-sm"
            style={{ fontSize: 12 }}
            onClick={() => {
              document.getElementById(`checklist-item-${resumedItemIndex}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
          >
            Jump to Item #{resumedItemIndex} ↓
          </Button>
        </div>
      )}

      {access.mode === 'LAB_BATCH' && (
        <Card className="mb-4 border-0 shadow-sm" style={{ background: isBatchSubmitted ? '#fef9c3' : '#f0fdf4', borderLeft: `4px solid ${isBatchSubmitted ? '#ca8a04' : '#16a34a'}` }}>
          <Card.Body className="py-3">
            <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
              <div>
                <h6 className={`fw-bold mb-1 d-flex align-items-center gap-2 ${isBatchSubmitted ? 'text-warning-emphasis' : 'text-success'}`}>
                  <span>Batch {access.batch} Lab Teacher Submission Portal</span>
                  {isBatchSubmitted && <Badge bg="warning" text="dark" className="px-2 py-1">🔒 SUBMITTED &amp; LOCKED</Badge>}
                </h6>
                {/* Roles summary line — helps verify per-subject access rules */}
                {access.rolesSummary && (
                  <p className="small text-secondary mb-1" style={{ fontStyle: 'italic' }}>
                    {access.rolesSummary}
                  </p>
                )}
                <p className="small text-secondary mb-0">
                  {isBatchSubmitted
                    ? (access.lockBannerText || `Your Batch ${access.batch} lab data (Items ${LAB_EDITABLE_ITEMS.join(', ')}) has been submitted to the Course Teacher and is locked.`)
                    : `Manage your assigned lab items (Items ${LAB_EDITABLE_ITEMS.join(', ')}). Submitting will send your data directly to the Course Teacher.`}
                </p>
              </div>
              <Button
                variant={isBatchSubmitted ? 'outline-secondary' : 'success'}
                size="sm"
                className="fw-bold px-3 py-2"
                disabled={isLocked || submitLoading || (!isBatchSubmitted && !labTeacherDeclared)}
                onClick={handleLabTeacherSubmit}
              >
                {submitLoading ? <Spinner animation="border" size="sm" /> : isBatchSubmitted ? '🔒 Submitted' : `✓ Submit Batch ${access.batch} Data`}
              </Button>
            </div>
          </Card.Body>
        </Card>
      )}

      {/* Roles summary for Course Teacher and other full-access users (non-lab-teacher mode) */}
      {access.mode !== 'LAB_BATCH' && access.rolesSummary && access.rolesSummary !== 'Your roles on this subject: None' && (
        <div className="alert alert-light border d-flex align-items-center gap-2 py-2 px-3 mb-3" style={{ fontSize: 13 }}>
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
            <path d="M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm2-3a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm4 8c0 1-1 1-1 1H3s-1 0-1-1 1-4 6-4 6 3 6 4zm-1-.004c-.001-.246-.154-.986-.832-1.664C11.516 10.68 10.289 10 8 10c-2.29 0-3.516.68-4.168 1.332-.678.678-.83 1.418-.832 1.664h10z"/>
          </svg>
          <span className="text-secondary">{access.rolesSummary}</span>
        </div>
      )}

      {/* SECTION 0: Faculty & Course Details Header Block */}
      <Card className="card-custom mb-4 border-0 shadow-sm">
        <Card.Header className="bg-white py-3 border-bottom d-flex justify-content-between align-items-center">
          <div className="d-flex align-items-center gap-2">
            <h5 className="fw-bold text-navy-900 mb-0">Faculty & Course Details</h5>
            {!isAdmin && (
              <Badge bg="light" text="dark" className="border px-2 py-1" style={{ fontSize: 11, fontWeight: 500 }}>
                🔒 Read Only (Admin Managed)
              </Badge>
            )}
          </div>
          {isAdmin && !isLocked && (
            <Button size="sm" variant="outline-primary" onClick={handleSaveHeader} disabled={headerSaving}>
              {headerSaving ? <Spinner animation="border" size="sm" /> : 'Save Header Info'}
            </Button>
          )}
        </Card.Header>
        <Card.Body>
          <Row className="g-3 align-items-end">
            <Col xs={12} md={4}>
              <Form.Label className="small fw-semibold text-secondary mb-1">
                {access.mode === 'LAB_BATCH' ? 'Faculty Name' : 'Course Faculty'}
              </Form.Label>
              <Form.Control
                type="text"
                value={access.mode === 'LAB_BATCH' ? (access.facultyName || headerEdit.facultyName) : headerEdit.facultyName}
                disabled={!isAdmin || isLocked || access.mode === 'LAB_BATCH'}
                onChange={(e) => setHeaderEdit({ ...headerEdit, facultyName: e.target.value })}
                className="py-1"
              />
            </Col>
            <Col xs={12} md={4}>
              <Form.Label className="small fw-semibold text-secondary mb-1">Department</Form.Label>
              <Form.Control
                type="text"
                value={headerEdit.department}
                disabled={!isAdmin || isLocked}
                onChange={(e) => setHeaderEdit({ ...headerEdit, department: e.target.value })}
                className="py-1"
              />
            </Col>
            <Col xs={12} md={4}>
              <Form.Label className="small fw-semibold text-secondary mb-1">School</Form.Label>
              <Form.Control
                type="text"
                value={headerEdit.school}
                disabled={!isAdmin || isLocked}
                onChange={(e) => setHeaderEdit({ ...headerEdit, school: e.target.value })}
                className="py-1"
              />
            </Col>
            <Col xs={12} md={4}>
              <Form.Label className="small fw-semibold text-secondary mb-1">Semester</Form.Label>
              <Form.Control
                type="text"
                value={headerEdit.semester}
                disabled={!isAdmin || isLocked}
                onChange={(e) => setHeaderEdit({ ...headerEdit, semester: e.target.value })}
                className="py-1"
              />
            </Col>
            <Col xs={12} md={4}>
              <Form.Label className="small fw-semibold text-secondary mb-1">Course Code</Form.Label>
              <Form.Control
                type="text"
                value={headerEdit.courseCode}
                disabled={!isAdmin || isLocked}
                onChange={(e) => setHeaderEdit({ ...headerEdit, courseCode: e.target.value })}
                className="py-1 font-mono-ppsu fw-bold"
              />
            </Col>
            <Col xs={12} md={4}>
              <Form.Label className="small fw-semibold text-secondary mb-1">Course Title</Form.Label>
              <Form.Control
                type="text"
                value={headerEdit.courseTitle}
                disabled={!isAdmin || isLocked}
                onChange={(e) => setHeaderEdit({ ...headerEdit, courseTitle: e.target.value })}
                className="py-1"
              />
            </Col>
            <Col xs={12} md={access.mode === 'LAB_BATCH' ? 2 : 4} className="d-flex flex-column justify-content-end">
              <Form.Label className="small fw-semibold text-secondary mb-1" style={{ minHeight: 38, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
                <div>
                  Division
                  <span className="ms-1 text-muted" style={{ fontSize: 11, fontWeight: 400 }}>(from subject allocation)</span>
                </div>
              </Form.Label>
              <Form.Control
                type="text"
                value={headerEdit.division}
                readOnly
                disabled
                className="py-1 bg-light text-secondary font-mono-ppsu fw-bold"
                placeholder="—"
                title="Division is set by Admin in Subject Allocation"
              />
            </Col>
            {access.mode === 'LAB_BATCH' && (
              <Col xs={12} md={2} className="d-flex flex-column justify-content-end">
                <Form.Label className="small fw-semibold text-secondary mb-1" style={{ minHeight: 38, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
                  <div>
                    Batch
                    <span className="ms-1 text-muted" style={{ fontSize: 11, fontWeight: 400 }}>(assigned)</span>
                  </div>
                </Form.Label>
                <Form.Control
                  type="text"
                  value={access.batch || 'B'}
                  readOnly
                  disabled
                  className="py-1 bg-light text-secondary font-mono-ppsu fw-bold"
                  title="Batch is assigned by the Course Faculty"
                />
              </Col>
            )}
          </Row>

          <div className="mt-4">
            <div className="d-flex justify-content-between small text-secondary mb-1">
              <span>Overall Completion Progress</span>
              <span className="fw-bold font-mono-ppsu">{completedCount}/{checklistTotal} Completed ({percent}%)</span>
            </div>
            <ProgressBar now={percent} className="progress-custom" style={{ height: 8 }} />
          </div>
        </Card.Body>
      </Card>

      {/* Lock banner */}
      {isLocked && courseFile.status !== 'NEEDS_REVISION' && (
        <Alert variant="info" className="d-flex align-items-center gap-2 py-2 mb-4 small">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
            <path d="M8 1a2 2 0 0 1 2 2v4H6V3a2 2 0 0 1 2-2zm3 6V3a3 3 0 0 0-6 0v4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z"/>
          </svg>
          This course file is <strong className="mx-1">{statusLabel(courseFile.status)}</strong> — editing is locked.
        </Alert>
      )}

      {/* Course File Checklist Table */}
      <div className="card-custom p-0 overflow-hidden mb-4">
        <div className="px-4 py-3 d-flex justify-content-between align-items-center" style={{ background: 'var(--ppsu-primary)', color: '#fff' }}>
          <span className="fw-bold">Course File Checklist — {checklistTotal} Particulars</span>
          <span style={{ fontSize: 12, opacity: 0.7 }}>Matched to Official PPSU Form</span>
        </div>
        <div className="px-4 py-2 small text-secondary bg-light border-bottom">* indicates a required item</div>

        <div className="p-0">
          {visibleChecklistItems.map((item, idx) => {
            const dbItem = checklist.find((c) => c.itemIndex === item.index) ?? { status: 'EMPTY' };
            const complete = isItemComplete(item.index);
            const isItem1 = item.index === 1;
            const isItem6 = item.index === 6;
            const isItem8 = item.index === 8;
            const isIA = item.index === 11 || item.index === 12;
            const isUniv = item.index === 15;
            const isRestricted = access.mode === 'LAB_BATCH' && !LAB_TEACHER_ITEM_INDICES.includes(item.index);
            const isLockedByStudentList = false;
            const isResumed = item.index === resumedItemIndex;

            return (
              <div
                key={item.index}
                id={`checklist-item-${item.index}`}
                className={`px-4 py-3 ${idx < CHECKLIST_ITEMS.length - 1 ? 'border-bottom' : ''} ${isResumed ? 'border border-2 border-primary rounded-3 shadow-sm my-2' : ''}`}
                style={{
                  background: isResumed ? '#F0F9FF' : (isRestricted ? '#f8fafc' : (complete ? 'rgba(22,163,74,0.03)' : 'transparent')),
                  opacity: isRestricted ? 0.6 : 1
                }}
              >
                {/* Header Row for Item */}
                <div className="d-flex align-items-start justify-content-between gap-3 flex-wrap">
                  <div className="d-flex align-items-start gap-3 flex-grow-1" style={{ minWidth: 0, overflow: 'hidden' }}>
                    <span
                      className="fw-bold font-mono-ppsu"
                      style={{
                        minWidth: 28, height: 28, borderRadius: 6,
                        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12,
                        background: complete ? 'rgba(22,163,74,0.12)' : '#f1f5fd',
                        color: complete ? 'var(--ppsu-success-text)' : 'var(--ppsu-primary)',
                        flexShrink: 0
                      }}
                    >
                      {item.index}
                    </span>
                    <div className="flex-grow-1" style={{ minWidth: 0, overflow: 'hidden', wordBreak: 'break-word' }}>
                      <div className="fw-semibold d-flex align-items-center gap-2 flex-wrap" style={{ fontSize: 14, color: 'var(--ppsu-navy-900)' }}>
                        <span>{item.name}{item.required && <span className="text-danger ms-1" title="Required">*</span>}</span>
                        {isResumed && (
                          <Badge bg="primary" className="fw-semibold px-2 py-1" style={{ fontSize: 11 }}>
                            📍 Next to Complete
                          </Badge>
                        )}
                      </div>

                      {/* Locked banner for restricted items for Lab Teachers */}
                      {isRestricted && (
                        <div className="text-danger small mt-1 d-flex align-items-center gap-1">
                          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                            <path d="M8 1a2 2 0 0 1 2 2v4H6V3a2 2 0 0 1 2-2zm3 6V3a3 3 0 0 0-6 0v4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z"/>
                          </svg>
                          <span>Locked — Course Teacher access only</span>
                        </div>
                      )}

                      {/* Course Coordinator Centrally Uploaded & Locked Banner */}
                      {dbItem.isCoordinatorShared && !isRestricted && (
                        <div className="mt-1.5 d-flex align-items-center gap-2 flex-wrap">
                          {(dbItem.coordinatorUploaded || dbItem.status === 'UPLOADED' || dbItem.fileName || dbItem.sharedFileName || dbItem.fileUrl || dbItem.sharedFileUrl) ? (
                            <div className="d-flex align-items-center gap-2">
                              <span className="badge bg-success-subtle text-success border border-success-subtle px-2.5 py-1 rounded-pill small fw-semibold">
                                ✓ Uploaded by Course Coordinator — view only
                              </span>
                              {(dbItem.fileUrl || dbItem.sharedFileUrl) && (
                                <Button
                                  size="sm"
                                  variant="outline-success"
                                  className="py-0 px-2 font-mono-ppsu"
                                  style={{ fontSize: 11 }}
                                  onClick={() => setViewingDoc({
                                    title: `${item.name} (Coordinator Shared Document)`,
                                    fileName: dbItem.fileName || dbItem.sharedFileName || 'Coordinator Document.pdf',
                                    fileUrl: dbItem.fileUrl || dbItem.sharedFileUrl
                                  })}
                                >
                                  👁️ View Shared Document
                                </Button>
                              )}
                            </div>
                          ) : (
                            <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle px-2.5 py-1 rounded-pill small fw-semibold">
                              ⏳ Not uploaded yet — pending Course Coordinator (Locked)
                            </span>
                          )}
                        </div>
                      )}

                      {/* Single upload complete indicator for non-shared items */}
                      {!isItem1 && !isItem6 && !isItem8 && !isIA && !isUniv && item.index !== 18 && (dbItem.fileName || dbItem.sharedFileName) && !isRestricted && !dbItem.isCoordinatorShared && (
                        <div className="d-flex align-items-center gap-2 mt-1" style={{ fontSize: 12, color: 'var(--ppsu-success-text)', overflow: 'hidden' }}>
                          <span>✓ <strong className="font-mono-ppsu text-truncate d-inline-block" style={{ maxWidth: '360px', verticalAlign: 'bottom' }}>{dbItem.fileName || dbItem.sharedFileName}</strong></span>
                        </div>
                      )}

                      {/* Per-item reviewer remarks display */}
                      {dbItem.score !== undefined && !isRestricted && (
                        <div className="mt-2 px-2 py-1 rounded small bg-light text-dark border">
                          Reviewer Score: <strong>{dbItem.score}/{item.maxScore}</strong>
                          {dbItem.remarks && <> — {dbItem.remarks}</>}
                        </div>
                      )}
                    </div>
                  </div>


                  {/* SECTION 33: Item 8 Laboratory Rubrics Batch-wise Sub-sections */}
                  {false && isItem8 && !isLockedByStudentList && (
                    <div className="mt-3 ps-4 border-start border-2 border-primary ms-2 w-100">
                      <div className="d-flex justify-content-between align-items-center mb-2">
                        <span className="small text-secondary fw-semibold">Batch-wise Laboratory Rubrics (Batch A & Batch B Compulsory):</span>
                        {!isLocked && (
                          <Button variant="outline-primary" size="sm" style={{ fontSize: 11 }} onClick={handleAddBatch}>
                            + Add Batch
                          </Button>
                        )}
                      </div>

                      <Row className="g-2 small">
                        {(getSubItems(8)?.batches || []).map((batch: any, bIdx: number) => {
                          const isComp = batch.id === 'batch-a' || batch.id === 'batch-b';
                          return (
                            <Col xs={12} md={6} key={batch.id}>
                              <div className="p-2 bg-light rounded border h-100 d-flex flex-column justify-content-between">
                                <div>
                                  <div className="d-flex align-items-center justify-content-between mb-1">
                                    {isComp ? (
                                      <span className="fw-bold">
                                        ({String.fromCharCode(97 + bIdx)}) {batch.name} <span className="text-danger">*</span>
                                      </span>
                                    ) : (
                                      <Form.Control
                                        type="text"
                                        size="sm"
                                        value={batch.name}
                                        disabled={isLocked}
                                        onChange={(e) => handleUpdateBatchName(batch.id, e.target.value)}
                                        className="fw-bold py-0"
                                        style={{ fontSize: 12, maxWidth: 200 }}
                                      />
                                    )}

                                    {!isComp && !isLocked && (
                                      <Button variant="link" className="text-danger p-0 text-decoration-none" style={{ fontSize: 14 }} onClick={() => handleRemoveBatch(batch.id)} title="Remove Batch">
                                        ×
                                      </Button>
                                    )}
                                  </div>

                                  {batch.fileName ? (
                                    <div className="text-success fw-bold font-mono-ppsu mb-1 text-truncate">✓ {batch.fileName}</div>
                                  ) : (
                                    <div className="text-muted mb-1" style={{ fontSize: 11 }}>✗ Not filled / uploaded</div>
                                  )}
                                </div>

                                <div className="d-flex gap-1 mt-2 flex-wrap">
                                  {!isLocked && (
                                    <Button variant="outline-primary" size="sm" style={{ fontSize: 10, padding: '1px 6px' }} onClick={() => openRubricsModalForBatch(batch.id)}>
                                      ✏️ Enter Marks
                                    </Button>
                                  )}

                                  {batch.fileName && (
                                    <Button size="sm" variant="outline-info" style={{ fontSize: 10, padding: '1px 6px' }} onClick={() => setViewingDoc({ title: `Laboratory Rubrics — ${batch.name}`, fileName: batch.fileName, fileUrl: batch.fileUrl })}>
                                      👁️ View
                                    </Button>
                                  )}

                                  {!isLocked && (
                                    <>
                                      <label className="btn btn-outline-secondary btn-sm p-0 px-2 m-0" style={{ fontSize: 10 }}>
                                        {batch.fileName ? 'Replace' : 'Choose File'}
                                        <input type="file" className="d-none" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleBatchFileUpload(batch.id, f); }} />
                                      </label>
                                      {batch.fileName && (
                                        <Button size="sm" variant="outline-danger" style={{ fontSize: 10, padding: '1px 6px' }}
                                          disabled={removingItem === `batch-${batch.id}`}
                                          onClick={() => handleBatchFileUpload(batch.id, undefined)}>
                                          {removingItem === `batch-${batch.id}` ? (
                                            <Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} />
                                          ) : 'Remove'}
                                        </Button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
                            </Col>
                          );
                        })}
                      </Row>
                    </div>
                  )}

                  {/* Item 8: per-student Laboratory Rubrics */}
                  {isItem8 && (() => {
                    const subs = getMergedSubItems(8) || {};
                    const rows = item8Rows;
                    const isCoordinatorUser = access.mode !== 'LAB_BATCH';

                    return (
                      <div className="mt-3 ps-3 border-start border-3 border-primary ms-2 w-100">
                        {/* 1. COURSE COORDINATOR SETUP BOX */}
                        <div className="p-3 bg-light rounded border mb-4">
                          <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
                            <div>
                              <h6 className="fw-bold text-primary mb-1">
                                ⚙️ Course Coordinator Setup — Practical Evaluation Configuration
                              </h6>
                              <p className="text-muted small mb-0">
                                Set the number of practicals for this subject. This automatically generates P1...Pn columns for all lab teachers and course faculty.
                              </p>
                            </div>

                            <div className="d-flex align-items-center gap-2">
                              <Form.Label className="mb-0 fw-semibold small text-nowrap">Number of Practicals:</Form.Label>
                              {isCoordinatorUser && !isLocked ? (
                                <Form.Control
                                  type="number"
                                  min={1}
                                  max={20}
                                  size="sm"
                                  className="text-center font-mono-ppsu fw-bold"
                                  style={{ width: '80px' }}
                                  value={numPracticals}
                                  onChange={(e) => handleNumPracticalsChange(Number(e.target.value))}
                                />
                              ) : (
                                <span className="badge bg-primary fs-6 px-3 py-2">
                                  {numPracticals} (P1–P{numPracticals})
                                </span>
                              )}

                              {!isLocked && isCoordinatorUser && (
                                <Button
                                  variant="outline-primary"
                                  size="sm"
                                  className="ms-2 text-nowrap"
                                  onClick={() => handleManualAddStudent(8)}
                                >
                                  + Add Student
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="alert alert-info small py-2 mb-3">
                          {access.mode === 'LAB_BATCH'
                            ? `Student rows are automatically filtered to Batch ${access.batch} from Item 4. Unassigned students are hidden.`
                            : "Student rows appear automatically from Item 4's Student List. Use '+ Add Student' to add someone not on that list."}
                        </div>

                        {access.mode !== 'LAB_BATCH' && courseFile?.subject && (
                          <div className="d-flex flex-wrap gap-2 mb-3 align-items-center bg-light p-2.5 rounded border">
                            <span className="small text-secondary fw-semibold">Lab Batch Teachers & Submissions:</span>
                            {['A', 'B', 'C'].map((bKey) => {
                              const teacherName = bKey === 'A' ? courseFile.subject.labTeacherA?.name : bKey === 'B' ? courseFile.subject.labTeacherB?.name : courseFile.subject.labTeacherC?.name;
                              if (!teacherName) return null;
                              const isSubmitted = Boolean(access?.submittedBatchesMap?.[bKey]);
                              return (
                                <span key={bKey} className={`badge border ${isSubmitted ? 'bg-warning-subtle text-dark border-warning' : 'bg-white text-dark border-secondary-subtle'}`} style={{ fontSize: 11 }}>
                                  Entered by <strong>{teacherName}</strong> (Batch {bKey}) {isSubmitted ? '🔒 Submitted' : ''}
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {/* 2. CONTINUOUS EVALUATION (CE) SECTION */}
<div className="mb-4 border rounded p-3 bg-white shadow-sm">
                          <div className="d-flex align-items-center justify-content-between mb-3 border-bottom pb-2">
                            <h5 className="fw-bold text-primary mb-0 d-flex align-items-center gap-2">
                              <span className="badge bg-primary">CE</span> Continuous Evaluation (Laboratory)
                            </h5>
                            <span className="text-muted small">Practicals + Term Work + Internal Viva</span>
                          </div>

                          {/* 2.1 Practical Marks Table */}
                          <div className="mb-4">
                            <div className="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                              <h6 className="fw-bold text-secondary small mb-0">
                                2.1 Practical Marks Table (Out of 10 per Practical) (Term Work)
                              </h6>
                              {renderItem8SectionFileControls(
                                subs,
                                'sec21',
                                '2.1 Practical Marks',
                                <Button
                                  size="sm"
                                  variant="outline-success"
                                  style={{ fontSize: 9, padding: '1px 5px' }}
                                  onClick={handleDownloadLabCsvTemplate}
                                  title={`Download Lab Marks Template CSV (P1-P${numPracticals})`}
                                >
                                  ⬇ Lab Template.csv
                                </Button>
                              )}
                            </div>
                            <div className="table-responsive border rounded">
                              <Table bordered hover size="sm" className="small align-middle text-center mb-0">
                                <thead className="bg-light">
                                  <tr>
                                    <th style={{ width: '60px' }}>Batch</th>
                                    <th>Student Name</th>
                                    <th>Enrolment Number</th>
                                    {Array.from({ length: numPracticals }).map((_, i) => (
                                      <th key={i} style={{ width: '70px' }} className="bg-primary-subtle text-primary">
                                        P{i + 1}
                                      </th>
                                    ))}
                                    <th className="bg-info-subtle" style={{ width: '90px' }}>Avg of 10</th>
                                    <th className="bg-warning-subtle" style={{ width: '90px' }}>Avg of 20</th>
                                    {!isLocked && <th style={{ width: '70px' }}>Actions</th>}
                                  </tr>
                                </thead>
                                <tbody>
                                  {rows.length === 0 ? (
                                    <tr>
                                      <td colSpan={numPracticals + 5} className="text-muted py-3">
                                        No students found.
                                      </td>
                                    </tr>
                                  ) : (
                                    rows.map((row: any) => {
                                      const { avg10, avg20 } = calcStudentAverages(row, numPracticals);
                                      const isRowEditable = isRowEditableByCurrentFaculty(row.batch);
                                      return (
                                        <tr key={`prac-${row.studentId}`}>
                                          <td className="fw-semibold">{row.batch || 'A'}</td>
                                          <td className="text-start fw-semibold">
                                            {row.isManual ? (
                                              <Form.Control
                                                type="text"
                                                size="sm"
                                                value={row.name}
                                                disabled={!isRowEditable}
                                                onChange={(e) => handleManualStudentFieldChange(8, row.studentId, 'name', e.target.value)}
                                                placeholder="Student Name"
                                              />
                                            ) : (
                                              row.name
                                            )}
                                          </td>
                                          <td className="font-mono-ppsu">
                                            {row.isManual ? (
                                              <Form.Control
                                                type="text"
                                                size="sm"
                                                className="font-mono-ppsu"
                                                value={row.enrolmentNumber}
                                                disabled={!isRowEditable}
                                                onChange={(e) => handleManualStudentFieldChange(8, row.studentId, 'enrolmentNumber', e.target.value)}
                                                placeholder="Enrolment Number"
                                              />
                                            ) : (
                                              row.enrolmentNumber
                                            )}
                                          </td>

                                          {Array.from({ length: numPracticals }).map((_, i) => {
                                            const pKey = `P${i + 1}`;
                                            const errKey = `${row.studentId}:${pKey}`;
                                            const errMsg = rubricInvalidErrors[errKey];
                                            return (
                                              <td key={pKey}>
                                                <Form.Control
                                                  type="number"
                                                  min={0}
                                                  max={10}
                                                  step={0.5}
                                                  size="sm"
                                                  className={`text-center font-mono-ppsu px-1 ${errMsg ? 'is-invalid' : ''}`}
                                                  value={row.practicals?.[pKey] ?? ''}
                                                  disabled={!isRowEditable}
                                                  onBlur={handleItem8StudentBlur}
                                                  onChange={(e) => handleItem8StudentChange(row.studentId, '', e.target.value, pKey)}
                                                />
                                                {errMsg && <div className="text-danger" style={{ fontSize: 10 }}>{errMsg}</div>}
                                              </td>
                                            );
                                          })}

                                          <td className="fw-bold text-info font-mono-ppsu">{avg10}</td>
                                          <td className="fw-bold text-primary font-mono-ppsu">{avg20}</td>

                                          {!isLocked && (
                                            <td>
                                              {row.isManual && isRowEditable ? (
                                                <Button variant="link" className="text-danger p-0 border-0" onClick={() => handleRemoveManualStudent(8, row.studentId)}>
                                                  Remove
                                                </Button>
                                              ) : (
                                                <span className="text-muted small">—</span>
                                              )}
                                            </td>
                                          )}
                                        </tr>
                                      );
                                    })
                                  )}
                                </tbody>
                              </Table>
                            </div>
                          </div>

                          {/* 2.2 CE — Practicals 4-Criteria Breakdown Table */}
                          <div className="mb-4 p-3 bg-light rounded border">
                            <div className="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                              <h6 className="fw-bold text-dark small mb-0">
                                2.2 Practicals Auto-Generated 4-Criteria Breakdown Table
                              </h6>
                              <div className="d-flex align-items-center gap-2">
                                <span className="badge bg-secondary">Auto-Calculated from Avg of 20 (Max 5 per criterion)</span>
                                {renderItem8SectionFileControls(subs, 'sec22', '2.2 Practicals Breakdown')}
                              </div>
                            </div>
                            <div className="table-responsive border rounded bg-white">
                              <Table bordered size="sm" className="small align-middle text-center mb-0">
                                <thead className="bg-light text-muted">
                                  <tr>
                                    <th style={{ width: '60px' }}>Batch</th>
                                    <th>Student Name</th>
                                    <th>Enrolment Number</th>
                                    <th style={{ width: '130px' }}>A (Understanding)</th>
                                    <th style={{ width: '130px' }}>B (Performance)</th>
                                    <th style={{ width: '130px' }}>C (Record Maint.)</th>
                                    <th style={{ width: '130px' }}>D (Viva)</th>
                                    <th className="bg-warning-subtle" style={{ width: '90px' }}>Total</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {rows.map((row: any) => {
                                    const { avg20 } = calcStudentAverages(row, numPracticals);
                                    const bd = generateBreakdown(avg20, `${row.studentId}-ce-prac`);
                                    return (
                                      <tr key={`prac-bd-${row.studentId}`}>
                                        <td className="fw-semibold">{row.batch || 'A'}</td>
                                        <td className="text-start">{row.name}</td>
                                        <td className="font-mono-ppsu">{row.enrolmentNumber}</td>
                                        <td className="font-mono-ppsu">{bd.a}</td>
                                        <td className="font-mono-ppsu">{bd.b}</td>
                                        <td className="font-mono-ppsu">{bd.c}</td>
                                        <td className="font-mono-ppsu">{bd.d}</td>
                                        <td className="fw-bold text-primary font-mono-ppsu">{bd.total}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </Table>
                            </div>
                          </div>

                          {/* 2.3 Internal Viva Evaluation & Breakdown */}
                          <div className="p-3 bg-light rounded border">
                            <div className="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                              <h6 className="fw-bold text-dark small mb-0">
                                2.3 Internal Viva Evaluation & Auto-Breakdown (Score out of 20)
                              </h6>
                              {renderItem8SectionFileControls(
                                subs,
                                'sec23',
                                '2.3 Internal Viva',
                                <Button
                                  size="sm"
                                  variant="outline-success"
                                  style={{ fontSize: 9, padding: '1px 5px' }}
                                  onClick={handleDownloadVivaTemplate}
                                  title="Download Internal Viva Template CSV"
                                >
                                  ⬇ Viva Template.csv
                                </Button>
                              )}
                            </div>
                            <div className="table-responsive border rounded bg-white shadow-sm">
                              <Table bordered size="sm" className="small align-middle text-center mb-0">
                                <thead className="bg-light">
                                  <tr>
                                    <th colSpan={3} className="text-secondary fw-semibold border-end border-2" style={{ background: '#f8fafc', padding: '7px 10px' }}>
                                      Direct Mark Entry (Max 20)
                                    </th>
                                    <th colSpan={5} className="text-secondary fw-semibold" style={{ background: '#f1f5f9', padding: '7px 10px' }}>
                                      Auto-Generated 4-Criteria Breakdown
                                    </th>
                                  </tr>
                                  <tr className="bg-light text-muted">
                                    <th className="text-start" style={{ minWidth: '180px', padding: '6px 10px' }}>Student</th>
                                    <th className="text-start" style={{ minWidth: '130px', padding: '6px 10px' }}>Enrollment No.</th>
                                    <th className="border-end border-2" style={{ width: '130px', padding: '6px 10px' }}>Internal Viva (20)</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>A</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>B</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>C</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>D</th>
                                    <th className="bg-warning-subtle fw-bold" style={{ width: '80px', padding: '6px 8px' }}>Total</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {rows.map((row: any) => {
                                    const isRowEditable = isRowEditableByCurrentFaculty(row.batch);
                                    const currentVal = row.internalViva ?? 0;
                                    const bd = generateBreakdown(currentVal, `${row.studentId}-ce-iv`, 20);
                                    return (
                                      <tr key={`iv-${row.studentId}`}>
                                        <td className="text-start text-truncate fw-semibold" style={{ maxWidth: '240px' }} title={row.name}>
                                          {row.name}
                                        </td>
                                        <td className="text-start font-mono-ppsu text-secondary">
                                          {row.enrolmentNumber && String(row.enrolmentNumber).trim() ? row.enrolmentNumber : '-'}
                                        </td>
                                        <td className="border-end border-2">
                                          <Form.Control
                                            type="number"
                                            min={0}
                                            max={20}
                                            step={0.5}
                                            size="sm"
                                            className={`text-center font-mono-ppsu px-1 ${rubricInvalidErrors[`${row.studentId}:internalViva`] ? 'is-invalid' : ''}`}
                                            value={row.internalViva ?? ''}
                                            disabled={!isRowEditable}
                                            onBlur={handleItem8StudentBlur}
                                            onChange={(e) => handleItem8StudentChange(row.studentId, 'internalViva', e.target.value)}
                                          />
                                          {rubricInvalidErrors[`${row.studentId}:internalViva`] && (
                                            <div className="text-danger" style={{ fontSize: 10 }}>
                                              {rubricInvalidErrors[`${row.studentId}:internalViva`]}
                                            </div>
                                          )}
                                        </td>
                                        <td className="font-mono-ppsu">{bd.a}</td>
                                        <td className="font-mono-ppsu">{bd.b}</td>
                                        <td className="font-mono-ppsu">{bd.c}</td>
                                        <td className="font-mono-ppsu">{bd.d}</td>
                                        <td className="fw-bold text-primary font-mono-ppsu bg-warning-subtle bg-opacity-25">{bd.total}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </Table>
                            </div>
                          </div>
                        </div>

                        {/* 3. END SEMESTER EXAM (ESE) SECTION */}
                        <div className="mb-4 border rounded p-3 bg-white shadow-sm">
                          <div className="d-flex align-items-center justify-content-between mb-3 border-bottom pb-2">
                            <h5 className="fw-bold text-success mb-0 d-flex align-items-center gap-2">
                              <span className="badge bg-success">ESE</span> End Semester Exam (Laboratory)
                            </h5>
                            <span className="text-muted small">Performance / Quiz + External Viva</span>
                          </div>

                          {/* 3.1 Performance / Quiz Evaluation & Breakdown */}
                          <div className="mb-4 p-3 bg-light rounded border">
                            <div className="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                              <h6 className="fw-bold text-dark small mb-0">
                                3.1 Performance / Quiz Evaluation & Auto-Breakdown (Score out of 30)
                              </h6>
                              {renderItem8SectionFileControls(
                                subs,
                                'sec31',
                                '3.1 Performance / Quiz',
                                <Button
                                  size="sm"
                                  variant="outline-success"
                                  style={{ fontSize: 9, padding: '1px 5px' }}
                                  onClick={handleDownloadPerfQuizTemplate}
                                  title="Download Perf/Quiz Template CSV"
                                >
                                  ⬇ PerfQuiz Template.csv
                                </Button>
                              )}
                            </div>
                            <div className="table-responsive border rounded bg-white shadow-sm">
                              <Table bordered size="sm" className="small align-middle text-center mb-0">
                                <thead className="bg-light">
                                  <tr>
                                    <th colSpan={3} className="text-secondary fw-semibold border-end border-2" style={{ background: '#f8fafc', padding: '7px 10px' }}>
                                      Direct Mark Entry (Max 30)
                                    </th>
                                    <th colSpan={5} className="text-secondary fw-semibold" style={{ background: '#f1f5f9', padding: '7px 10px' }}>
                                      Auto-Generated 4-Criteria Breakdown
                                    </th>
                                  </tr>
                                  <tr className="bg-light text-muted">
                                    <th className="text-start" style={{ minWidth: '180px', padding: '6px 10px' }}>Student</th>
                                    <th className="text-start" style={{ minWidth: '130px', padding: '6px 10px' }}>Enrollment No.</th>
                                    <th className="border-end border-2" style={{ width: '130px', padding: '6px 10px' }}>Perf / Quiz (30)</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>A</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>B</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>C</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>D</th>
                                    <th className="bg-warning-subtle fw-bold" style={{ width: '80px', padding: '6px 8px' }}>Total</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {rows.map((row: any) => {
                                    const isRowEditable = isRowEditableByCurrentFaculty(row.batch);
                                    const currentVal = row.esePerformance ?? 0;
                                    const bd = generateBreakdown(currentVal, `${row.studentId}-ese-pq`, 30);
                                    return (
                                      <tr key={`pq-${row.studentId}`}>
                                        <td className="text-start text-truncate fw-semibold" style={{ maxWidth: '240px' }} title={row.name}>
                                          {row.name}
                                        </td>
                                        <td className="text-start font-mono-ppsu text-secondary">
                                          {row.enrolmentNumber && String(row.enrolmentNumber).trim() ? row.enrolmentNumber : '-'}
                                        </td>
                                        <td className="border-end border-2">
                                          <Form.Control
                                            type="number"
                                            min={0}
                                            max={30}
                                            step={0.5}
                                            size="sm"
                                            className={`text-center font-mono-ppsu px-1 ${rubricInvalidErrors[`${row.studentId}:esePerformance`] ? 'is-invalid' : ''}`}
                                            value={row.esePerformance ?? ''}
                                            disabled={!isRowEditable}
                                            onBlur={handleItem8StudentBlur}
                                            onChange={(e) => handleItem8StudentChange(row.studentId, 'esePerformance', e.target.value)}
                                          />
                                          {rubricInvalidErrors[`${row.studentId}:esePerformance`] && (
                                            <div className="text-danger" style={{ fontSize: 10 }}>
                                              {rubricInvalidErrors[`${row.studentId}:esePerformance`]}
                                            </div>
                                          )}
                                        </td>
                                        <td className="font-mono-ppsu">{bd.a}</td>
                                        <td className="font-mono-ppsu">{bd.b}</td>
                                        <td className="font-mono-ppsu">{bd.c}</td>
                                        <td className="font-mono-ppsu">{bd.d}</td>
                                        <td className="fw-bold text-success font-mono-ppsu bg-warning-subtle bg-opacity-25">{bd.total}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </Table>
                            </div>
                          </div>

                          {/* 3.2 External Viva Evaluation & Breakdown */}
                          <div className="p-3 bg-light rounded border">
                            <div className="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                              <h6 className="fw-bold text-dark small mb-0">
                                3.2 External Viva Evaluation & Auto-Breakdown (Score out of 30)
                              </h6>
                              {renderItem8SectionFileControls(
                                subs,
                                'sec32',
                                '3.2 External Viva',
                                <Button
                                  size="sm"
                                  variant="outline-success"
                                  style={{ fontSize: 9, padding: '1px 5px' }}
                                  onClick={handleDownloadExtVivaTemplate}
                                  title="Download External Viva Template CSV"
                                >
                                  ⬇ ExtViva Template.csv
                                </Button>
                              )}
                            </div>
                            <div className="table-responsive border rounded bg-white shadow-sm">
                              <Table bordered size="sm" className="small align-middle text-center mb-0">
                                <thead className="bg-light">
                                  <tr>
                                    <th colSpan={3} className="text-secondary fw-semibold border-end border-2" style={{ background: '#f8fafc', padding: '7px 10px' }}>
                                      Direct Mark Entry (Max 30)
                                    </th>
                                    <th colSpan={5} className="text-secondary fw-semibold" style={{ background: '#f1f5f9', padding: '7px 10px' }}>
                                      Auto-Generated 4-Criteria Breakdown
                                    </th>
                                  </tr>
                                  <tr className="bg-light text-muted">
                                    <th className="text-start" style={{ minWidth: '180px', padding: '6px 10px' }}>Student</th>
                                    <th className="text-start" style={{ minWidth: '130px', padding: '6px 10px' }}>Enrollment No.</th>
                                    <th className="border-end border-2" style={{ width: '130px', padding: '6px 10px' }}>Ext Viva (30)</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>A</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>B</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>C</th>
                                    <th style={{ width: '65px', padding: '6px 8px' }}>D</th>
                                    <th className="bg-warning-subtle fw-bold" style={{ width: '80px', padding: '6px 8px' }}>Total</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {rows.map((row: any) => {
                                    const isRowEditable = isRowEditableByCurrentFaculty(row.batch);
                                    const currentVal = row.eseExternalViva ?? 0;
                                    const bd = generateBreakdown(currentVal, `${row.studentId}-ese-ev`, 30);
                                    return (
                                      <tr key={`ev-${row.studentId}`}>
                                        <td className="text-start text-truncate fw-semibold" style={{ maxWidth: '240px' }} title={row.name}>
                                          {row.name}
                                        </td>
                                        <td className="text-start font-mono-ppsu text-secondary">
                                          {row.enrolmentNumber && String(row.enrolmentNumber).trim() ? row.enrolmentNumber : '-'}
                                        </td>
                                        <td className="border-end border-2">
                                          <Form.Control
                                            type="number"
                                            min={0}
                                            max={30}
                                            step={0.5}
                                            size="sm"
                                            className={`text-center font-mono-ppsu px-1 ${rubricInvalidErrors[`${row.studentId}:eseExternalViva`] ? 'is-invalid' : ''}`}
                                            value={row.eseExternalViva ?? ''}
                                            disabled={!isRowEditable}
                                            onBlur={handleItem8StudentBlur}
                                            onChange={(e) => handleItem8StudentChange(row.studentId, 'eseExternalViva', e.target.value)}
                                          />
                                          {rubricInvalidErrors[`${row.studentId}:eseExternalViva`] && (
                                            <div className="text-danger" style={{ fontSize: 10 }}>
                                              {rubricInvalidErrors[`${row.studentId}:eseExternalViva`]}
                                            </div>
                                          )}
                                        </td>
                                        <td className="font-mono-ppsu">{bd.a}</td>
                                        <td className="font-mono-ppsu">{bd.b}</td>
                                        <td className="font-mono-ppsu">{bd.c}</td>
                                        <td className="font-mono-ppsu">{bd.d}</td>
                                        <td className="fw-bold text-success font-mono-ppsu bg-warning-subtle bg-opacity-25">{bd.total}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </Table>
                            </div>
                          </div>
                        </div>

                        {/* Single Attached Document upload slot for Item 8 (CSV or PDF) */}
                        <div className="d-flex align-items-center gap-2 mt-3 p-3 bg-light rounded border">
                          <span className="small text-secondary fw-semibold">
                            Item 8 Attached Document (CSV or PDF):
                          </span>
                          {subs.file?.fileName ? (
                            <div className="d-flex align-items-center gap-2 small ms-auto">
                              <span className="text-success fw-bold font-mono-ppsu">✓ {subs.file.fileName}</span>
                              <Button size="sm" variant="outline-info" style={{ fontSize: 10, padding: '2px 8px' }} onClick={() => setViewingDoc({ title: 'Laboratory Rubrics', fileName: subs.file.fileName, fileUrl: subs.file.fileUrl })}>View</Button>
                              {!isLocked && (
                                <>
                                  <label className="btn btn-outline-secondary btn-sm p-0 px-2 m-0" style={{ fontSize: 10 }}>
                                    Replace
                                    <input type="file" className="d-none" accept=".csv,.pdf" onChange={(e) => { const file = e.target.files?.[0]; if (file) handleItem8SectionFileUpload('main', file); e.currentTarget.value = ''; }} />
                                  </label>
                                  <Button size="sm" variant="outline-danger" style={{ fontSize: 10, padding: '2px 8px' }} onClick={() => handleItem8SectionFileUpload('main', undefined)}>Remove</Button>
                                </>
                              )}
                            </div>
                          ) : (
                            !isLocked && (
                              <label className="btn btn-outline-secondary btn-sm ms-auto m-0" style={{ fontSize: 11 }}>
                                Upload Laboratory Rubrics File (CSV / PDF)
                                <input type="file" className="d-none" accept=".csv,.pdf" onChange={(e) => { const file = e.target.files?.[0]; if (file) handleItem8SectionFileUpload('main', file); e.currentTarget.value = ''; }} />
                              </label>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Item 9: Theory Continuous Evaluation Rubrics */}
                  {item.index === 9 && (() => {
                    if (access.mode === 'LAB_BATCH') {
                      return (
                        <div className="mt-3 ps-4 border-start border-2 border-secondary ms-2 w-100">
                          <div className="alert alert-secondary small mb-0 d-flex align-items-center gap-2">
                            <span>🔒 <strong>Item 9 (Theory Continuous Evaluation Rubrics)</strong> is managed exclusively by the Course Teacher (Theory Faculty) and is locked/read-only for Lab Teachers.</span>
                          </div>
                        </div>
                      );
                    }
                    const subs = getSubItems(9) || {};

                    // Fixed base criteria (always present)
                    const FIXED_CRITERIA = [
                      { id: 'internal-1', label: 'Internal 1', max: 30, fixed: true },
                      { id: 'internal-2', label: 'Internal 2', max: 30, fixed: true },
                    ];

                    // Dynamic selected criteria (predefined + custom, non-fixed)
                    const selectedCriteria = item9Criteria.filter((c: any) => !c.fixed);

                    // All criteria combined for table columns
                    const allCriteria = [...FIXED_CRITERIA, ...selectedCriteria];

                    const rows = item9Rows;

                    // Compute avg of internals and total for a row
                    const computeRow = (row: any) => {
                      const i1 = Number(row.marks?.['internal-1'] || 0);
                      const i2 = Number(row.marks?.['internal-2'] || 0);
                      const avgInternals = Math.ceil((i1 + i2) / 2); // ceiling to whole number
                      const criteriaSum = selectedCriteria.reduce((sum: number, c: any) => sum + (Number(row.marks?.[c.id]) || 0), 0);
                      const total = Math.ceil(avgInternals + criteriaSum); // ceiling to whole number
                      return { avgInternals, total };
                    };

                    return (
                      <div className="mt-3 ps-4 border-start border-2 border-success ms-2 w-100">

                        {/* Header row */}
                        <div className="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                          <span className="small text-secondary fw-semibold">Theory Continuous Evaluation Rubrics — per-student marks</span>
                          {!isLocked && access.mode !== 'LAB_BATCH' && (
                            <div className="d-flex align-items-center gap-2">
                              <Button variant="outline-success" size="sm" style={{ fontSize: 11 }} onClick={handleDownloadTheoryCsvTemplate}>
                                ⬇ Theory Rubrics Template.csv
                              </Button>
                              <label className="btn btn-outline-primary btn-sm m-0" style={{ fontSize: 11, cursor: 'pointer' }}>
                                📤 Upload Marks CSV
                                <input type="file" className="d-none" accept=".csv,.txt" onChange={(e) => { const file = e.target.files?.[0]; if (file) handleItem9FileUpload(file); e.currentTarget.value = ''; }} />
                              </label>
                              <Button variant="outline-primary" size="sm" style={{ fontSize: 11 }} onClick={() => handleManualAddStudent(9)}>
                                + Add Student
                              </Button>
                            </div>
                          )}
                        </div>

                        {/* Info banner */}
                        <div className="alert alert-info small py-2 mb-3">
                          {access.mode === 'LAB_BATCH'
                            ? `Student rows are automatically filtered to Batch ${access.batch} from Item 4. Unassigned students are hidden.`
                            : "Student rows appear automatically from Item 4's Student List. Use '+ Add Student' to add someone not on that list."}
                        </div>

                        {/* ── Criteria Selection Panel ── */}
                        {!isLocked && (
                          <div className="border rounded p-3 mb-3" style={{ background: '#f8f9fa' }}>
                            <div className="fw-semibold small mb-2" style={{ color: '#0d6efd' }}>
                              📋 Select Evaluation Criteria
                            </div>
                            <div className="row g-2 mb-3">
                              {PREDEFINED_THEORY_CRITERIA.map((predef) => {
                                const active = item9Criteria.find((c: any) => c.id === predef.id);
                                const isChecked = Boolean(active);
                                return (
                                  <div key={predef.id} className="col-6 col-md-4 col-lg-3">
                                    <div className={`d-flex align-items-center gap-2 p-2 rounded border ${isChecked ? 'border-primary bg-white' : 'border-light bg-white'}`}
                                      style={{ cursor: 'pointer', transition: 'border-color 0.15s' }}>
                                      <Form.Check
                                        type="checkbox"
                                        id={`theory-crit-${predef.id}`}
                                        checked={isChecked}
                                        onChange={(e) => handleToggleTheoryCriterion(predef.id, predef.label, e.target.checked, active?.max || 10)}
                                        style={{ cursor: 'pointer' }}
                                      />
                                      <label htmlFor={`theory-crit-${predef.id}`} className="small fw-semibold mb-0 flex-grow-1" style={{ cursor: 'pointer' }}>
                                        {predef.label}
                                      </label>
                                      {isChecked && (
                                        <div className="d-flex align-items-center gap-1">
                                          <span className="text-muted small">Max:</span>
                                          <Form.Control
                                            type="number"
                                            min={1}
                                            size="sm"
                                            value={active?.max || 10}
                                            style={{ width: 55, fontSize: 12 }}
                                            onChange={(e) => handleUpdateTheoryCriterionMax(predef.id, Number(e.target.value) || 10)}
                                            onClick={(e) => e.stopPropagation()}
                                          />
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {/* Custom criterion add row */}
                            <div className="d-flex align-items-center gap-2 pt-2 border-top">
                              <span className="small text-muted fw-semibold">+ Add Custom:</span>
                              <Form.Control
                                type="text"
                                size="sm"
                                placeholder="Criterion name"
                                value={item9CustomLabel}
                                onChange={(e) => setItem9CustomLabel(e.target.value)}
                                style={{ maxWidth: 200, fontSize: 12 }}
                              />
                              <span className="small text-muted">out of</span>
                              <Form.Control
                                type="number"
                                min={1}
                                size="sm"
                                value={item9CustomMax}
                                onChange={(e) => setItem9CustomMax(Number(e.target.value) || 10)}
                                style={{ width: 70, fontSize: 12 }}
                              />
                              <Button
                                variant="outline-success"
                                size="sm"
                                style={{ fontSize: 11 }}
                                disabled={!item9CustomLabel.trim() || item9CustomMax <= 0}
                                onClick={() => {
                                  handleAddCustomTheoryCriterion(item9CustomLabel, item9CustomMax);
                                  setItem9CustomLabel('');
                                  setItem9CustomMax(10);
                                }}
                              >
                                Add
                              </Button>
                            </div>

                            {/* Currently selected non-fixed criteria badges */}
                            {selectedCriteria.length > 0 && (
                              <div className="d-flex flex-wrap gap-1 mt-2">
                                {selectedCriteria.map((c: any) => (
                                  <span key={c.id} className="badge" style={{ background: '#e8f0fe', color: '#1a73e8', fontSize: 11, fontWeight: 500 }}>
                                    {toTitleCase(c.label)} ({c.max})
                                    {!isLocked && (
                                      <button
                                        className="btn btn-link p-0 ms-1 text-danger"
                                        style={{ fontSize: 11, lineHeight: 1, verticalAlign: 'middle' }}
                                        title={`Remove ${c.label}`}
                                        onClick={() => handleRemoveTheoryCriterion(c.id, c.label)}
                                      >×</button>
                                    )}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* ── Per-Student Marks Table ── */}
                        <div className="table-responsive border rounded">
                          <Table bordered hover size="sm" className="small align-middle text-center mb-0"
                            style={{ minWidth: 700 + selectedCriteria.length * 120 }}>
                            <thead className="bg-light">
                              <tr>
                                <th className="text-start" style={{ minWidth: 140 }}>Student Name</th>
                                <th style={{ minWidth: 130 }}>Enrolment Number</th>
                                <th style={{ minWidth: 60 }}>Batch</th>
                                <th style={{ minWidth: 90 }}>Internal 1 <span className="text-muted">(30)</span></th>
                                <th style={{ minWidth: 90 }}>Internal 2 <span className="text-muted">(30)</span></th>
                                <th className="bg-info bg-opacity-10" style={{ minWidth: 110 }}>Avg of Internals <span className="text-muted">(30)</span></th>
                                {selectedCriteria.map((c: any) => (
                                  <th key={c.id} style={{ minWidth: 100 }}>
                                    {toTitleCase(c.label)} <span className="text-muted">({c.max})</span>
                                  </th>
                                ))}
                                <th className="bg-warning-subtle fw-bold" style={{ minWidth: 90 }}>Total</th>
                                {!isLocked && <th style={{ width: 70 }}>Actions</th>}
                              </tr>
                            </thead>
                            <tbody>
                              {rows.length === 0 ? (
                                <tr>
                                  <td colSpan={6 + selectedCriteria.length + (isLocked ? 0 : 1)} className="text-muted py-3">
                                    No students found. Use &apos;+ Add Student&apos; to add someone.
                                  </td>
                                </tr>
                              ) : (
                                rows.map((row: any) => {
                                  const { avgInternals, total } = computeRow(row);
                                  return (
                                    <tr key={row.studentId}>
                                      <td className="text-start fw-semibold">
                                        {row.isManual ? (
                                          <Form.Control
                                            type="text"
                                            size="sm"
                                            value={row.name}
                                            disabled={isLocked}
                                            onChange={(e) => handleManualStudentFieldChange(9, row.studentId, 'name', e.target.value)}
                                            placeholder="Student Name"
                                          />
                                        ) : row.name}
                                      </td>
                                      <td className="font-mono-ppsu">
                                        {row.isManual ? (
                                          <Form.Control
                                            type="text"
                                            size="sm"
                                            className="font-mono-ppsu"
                                            value={row.enrolmentNumber}
                                            disabled={isLocked}
                                            onChange={(e) => handleManualStudentFieldChange(9, row.studentId, 'enrolmentNumber', e.target.value)}
                                            placeholder="Enrolment No."
                                          />
                                        ) : row.enrolmentNumber}
                                      </td>
                                      <td>{row.batch || '—'}</td>
                                      {/* Internal 1 */}
                                      <td>
                                        <Form.Control
                                          type="number" min={0} max={30} size="sm" className="text-center"
                                          value={row.marks?.['internal-1'] ?? 0}
                                          disabled={isLocked}
                                          onChange={(e) => handleMarkChange(9, row.studentId, 'internal-1', Math.min(30, Number(e.target.value) || 0))}
                                          onBlur={() => flushSaveItem(9)}
                                        />
                                      </td>
                                      {/* Internal 2 */}
                                      <td>
                                        <Form.Control
                                          type="number" min={0} max={30} size="sm" className="text-center"
                                          value={row.marks?.['internal-2'] ?? 0}
                                          disabled={isLocked}
                                          onChange={(e) => handleMarkChange(9, row.studentId, 'internal-2', Math.min(30, Number(e.target.value) || 0))}
                                          onBlur={() => flushSaveItem(9)}
                                        />
                                      </td>
                                      {/* Average of Internals — auto-calculated, read-only */}
                                      <td className="fw-semibold text-info-emphasis bg-info bg-opacity-10">{avgInternals}</td>
                                      {/* Dynamic selected criteria */}
                                      {selectedCriteria.map((c: any) => (
                                        <td key={c.id}>
                                          <Form.Control
                                            type="number" min={0} max={c.max} size="sm" className="text-center"
                                            value={row.marks?.[c.id] ?? 0}
                                            disabled={isLocked}
                                            onChange={(e) => handleMarkChange(9, row.studentId, c.id, Math.min(c.max, Number(e.target.value) || 0))}
                                            onBlur={() => flushSaveItem(9)}
                                          />
                                        </td>
                                      ))}
                                      {/* Total — auto-calculated */}
                                      <td className="fw-bold text-primary">{total}</td>
                                      {!isLocked && (
                                        <td>
                                          {row.isManual ? (
                                            <Button variant="link" className="text-danger p-0 border-0" onClick={() => handleRemoveManualStudent(9, row.studentId)}>
                                              Remove
                                            </Button>
                                          ) : (
                                            <span className="text-muted small">—</span>
                                          )}
                                        </td>
                                      )}
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </Table>
                        </div>

                        {/* Attached document slot for Item 9 (CSV or PDF) */}
                        <div className="d-flex align-items-center gap-2 mt-3 p-3 bg-light rounded border">
                          <span className="small text-secondary fw-semibold">
                            Item 9 Attached Document (CSV or PDF):
                          </span>
                          {subs.file?.fileName ? (
                            <div className="d-flex align-items-center gap-2 small ms-auto">
                              <span className="text-success fw-bold font-mono-ppsu">✓ {subs.file.fileName}</span>
                              <Button size="sm" variant="outline-info" style={{ fontSize: 10, padding: '2px 8px' }} onClick={() => setViewingDoc({ title: 'Theory Continuous Evaluation Rubrics', fileName: subs.file.fileName, fileUrl: subs.file.fileUrl })}>View</Button>
                              {!isLocked && (
                                <>
                                  <label className="btn btn-outline-secondary btn-sm p-0 px-2 m-0" style={{ fontSize: 10, cursor: 'pointer' }}>
                                    Replace
                                    <input type="file" className="d-none" accept=".csv,.pdf" onChange={(e) => { const file = e.target.files?.[0]; if (file) handleItem9FileUpload(file); e.currentTarget.value = ''; }} />
                                  </label>
                                  <Button size="sm" variant="outline-danger" style={{ fontSize: 10, padding: '2px 8px' }}
                                    disabled={removingItem === 9}
                                    onClick={() => handleItem9FileUpload(undefined)}>
                                    {removingItem === 9 ? (
                                      <Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} />
                                    ) : 'Remove'}
                                  </Button>
                                </>
                              )}
                            </div>
                          ) : (
                            !isLocked && (
                              <div className="d-flex align-items-center gap-2 ms-auto">
                                <Button size="sm" variant="outline-success" style={{ fontSize: 11 }} onClick={handleDownloadTheoryCsvTemplate}>
                                  ⬇ Theory Rubrics Template.csv
                                </Button>
                                <label className="btn btn-outline-secondary btn-sm m-0" style={{ fontSize: 11, cursor: 'pointer' }}>
                                  Upload Theory Rubrics File (CSV / PDF)
                                  <input type="file" className="d-none" accept=".csv,.pdf" onChange={(e) => { const file = e.target.files?.[0]; if (file) handleItem9FileUpload(file); e.currentTarget.value = ''; }} />
                                </label>
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Item 4: Merged / unified student list for Course Teacher & Coordinator; filtered read-only for Lab Teachers */}
                  {item.index === 4 && !isRestricted && (() => {
                    const mergedStudents = getStudentList();
                    const item4Db = checklist.find((c: any) => c.itemIndex === 4);
                    const uploadedFile = item4Db?.fileName;
                    const uploadedFileUrl = item4Db?.fileUrl;
                    const isLabBatchView = access.mode === 'LAB_BATCH';
                    return (
                      <div className="mt-3 ps-4 border-start border-2 border-warning ms-2 w-100">
                        <div className="d-flex justify-content-between align-items-center mb-2">
                          <span className="small text-secondary fw-semibold">
                            {isLabBatchView ? `Batch ${access.batch} Student List` : 'Combined Class List'}
                            {mergedStudents.length > 0 && (
                              <span className="ms-2 badge bg-primary text-white" style={{ fontSize: 11 }}>
                                {mergedStudents.length} students
                              </span>
                            )}
                          </span>
                          <div className="d-flex align-items-center gap-2">
                            <Button
                              variant="outline-success"
                              size="sm"
                              style={{ fontSize: 11 }}
                              onClick={handleDownloadCsvTemplate}
                              title="Download StudentList Template CSV"
                            >
                              ⬇ StudentList Template.csv
                            </Button>
                            {!isLocked && !isLabBatchView && (
                              <label className="btn btn-outline-secondary btn-sm m-0" style={{ fontSize: 11 }}>
                                {uploadedFile ? 'Replace CSV' : '↑ Upload CSV / PDF'}
                                <input type="file" className="d-none" accept=".csv,.txt,.pdf" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(4, 'Student Name List', f); e.currentTarget.value = ''; }} />
                              </label>
                            )}
                          </div>
                        </div>

                        {uploadedFile && (
                          <div className="d-flex align-items-center gap-2 small mb-2">
                            <span className="text-success fw-semibold">✓ {uploadedFile}</span>
                            <Button size="sm" variant="outline-info" style={{ fontSize: 10, padding: '1px 6px' }}
                              onClick={() => setViewingDoc({ title: 'Student Name List', fileName: uploadedFile, fileUrl: uploadedFileUrl })}>
                              View
                            </Button>
                            {!isLocked && !isLabBatchView && (
                              <Button size="sm" variant="outline-danger" style={{ fontSize: 10, padding: '1px 6px' }}
                                disabled={removingItem === 4}
                                onClick={() => handleRemove(4)}>
                                {removingItem === 4 ? (
                                  <Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} />
                                ) : 'Remove'}
                              </Button>
                            )}
                          </div>
                        )}

                        {!isLabBatchView && courseFile?.subject && (
                          <div className="d-flex flex-wrap gap-2 mb-2 align-items-center">
                            {['A', 'B', 'C'].map((bKey) => {
                              const teacherName = bKey === 'A' ? courseFile.subject.labTeacherA?.name : bKey === 'B' ? courseFile.subject.labTeacherB?.name : courseFile.subject.labTeacherC?.name;
                              if (!teacherName) return null;
                              const isSubmitted = Boolean(access?.submittedBatchesMap?.[bKey]);
                              return (
                                <span key={bKey} className={`badge border ${isSubmitted ? 'bg-success-subtle text-success border-success-subtle' : 'bg-light text-dark border-secondary-subtle'}`} style={{ fontSize: 11 }}>
                                  Batch {bKey}: Entered by <strong>{teacherName}</strong> {isSubmitted ? '✓ Submitted' : ''}
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {isLabBatchView && (
                          <div className="alert alert-info small py-1.5 px-3 mb-2 d-flex align-items-center justify-content-between">
                            <span>🔍 <strong>Auto-filtered for Batch {access.batch}:</strong> Showing only students assigned to Batch {access.batch}.</span>
                            <span className="badge bg-primary">{mergedStudents.length} Students</span>
                          </div>
                        )}

                        {mergedStudents.length > 0 ? (
                          <div className="table-responsive border rounded">
                            <Table bordered size="sm" className="small align-middle mb-0" style={{ minWidth: 520 }}>
                              <thead className="bg-light">
                                <tr>
                                  <th style={{ width: 36 }}>#</th>
                                  <th>Student Name</th>
                                  <th>Enrolment Number</th>
                                  <th style={{ width: 110 }}>Batch</th>
                                </tr>
                              </thead>
                              <tbody>
                                {mergedStudents.map((student: any, idx: number) => {
                                  const canEditStudentBatch = !isLocked && !isLabBatchView;
                                  return (
                                    <tr key={student.id}>
                                      <td className="text-muted font-mono-ppsu">{idx + 1}</td>
                                      <td className="fw-semibold">{student.name}</td>
                                      <td className="font-mono-ppsu">{student.enrolmentNumber}</td>
                                      <td>
                                        {canEditStudentBatch ? (
                                          <Form.Select
                                            size="sm"
                                            style={{ fontSize: 11, padding: '2px 4px', width: 100 }}
                                            value={student.batch ? (['A','B','C'].includes(String(student.batch).toUpperCase()) ? String(student.batch).toUpperCase() : (/B/i.test(student.batch) ? 'B' : /C/i.test(student.batch) ? 'C' : 'A')) : ''}
                                            onChange={(e) => handleStudentBatchChange(student.id, e.target.value)}
                                          >
                                            <option value="">Unassigned</option>
                                            <option value="A">Batch A</option>
                                            <option value="B">Batch B</option>
                                            <option value="C">Batch C</option>
                                          </Form.Select>
                                        ) : (
                                          <span className={`badge ${student.batch ? 'bg-primary text-white' : 'bg-secondary text-white'}`} style={{ fontSize: 11 }}>
                                            {student.batch ? `Batch ${student.batch}` : 'Unassigned'}
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </Table>
                          </div>
                        ) : (
                          <div className="alert alert-light small py-2 mb-0">
                            {isLabBatchView
                              ? `No Batch ${access.batch} students available. Students without a Batch value are hidden until the Course Teacher assigns A, B, or C.`
                              : 'No students yet. Upload a CSV file above with Student Name, Enrolment Number, and Batch.'}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Item 5: Centrally Managed Admin Academic Calendar */}
                  {item.index === 5 && !isRestricted && (
                    <div className="d-flex align-items-center gap-2 flex-shrink-0">
                      {dbItem.fileName ? (
                        <>
                          <span className="badge bg-success-subtle text-success border" style={{ fontSize: 11 }}>
                            ✓ Published by Admin — view only
                          </span>
                          <Button
                            variant="outline-info"
                            size="sm"
                            style={{ fontSize: 12 }}
                            onClick={() => setViewingDoc({ title: item.name, fileName: dbItem.fileName || 'Academic_Calendar.pdf', fileUrl: dbItem.fileUrl })}
                          >
                            👁️ View
                          </Button>
                        </>
                      ) : (
                        <span className="badge bg-secondary-subtle text-secondary border" style={{ fontSize: 11 }}>
                          ⏳ Not uploaded yet — pending Admin
                        </span>
                      )}
                    </div>
                  )}

                  {/* SECTION 16: Right-side controls for Standard Items (View, Replace, Remove) */}
                  {!isItem1 && !isItem6 && !isItem8 && !isIA && !isUniv && !isLockedByStudentList && !isRestricted && item.index !== 4 && item.index !== 5 && item.index !== 9 && item.index !== 14 && item.index !== 18 && item.index !== 19 && (
                    <div className="d-flex align-items-center gap-2 flex-wrap flex-shrink-0 ms-auto">
                      {dbItem.isCoordinatorShared ? (
                        (dbItem.fileName || dbItem.sharedFileName || dbItem.coordinatorUploaded) ? (
                          <Button
                            variant="outline-info"
                            size="sm"
                            style={{ fontSize: 12 }}
                            onClick={() => setViewingDoc({ title: item.name, fileName: dbItem.fileName || dbItem.sharedFileName || 'document.pdf', fileUrl: dbItem.fileUrl || dbItem.sharedFileUrl })}
                          >
                            👁️ View
                          </Button>
                        ) : null
                      ) : complete ? (
                          <>
                            <Button
                              variant="outline-info"
                              size="sm"
                              style={{ fontSize: 12 }}
                              onClick={() => setViewingDoc({ title: item.name, fileName: dbItem.fileName || 'document.pdf', fileUrl: dbItem.fileUrl })}
                            >
                              👁️ View
                            </Button>
                            {!isLocked && (
                              <>
                                <label
                                  className="btn btn-outline-secondary btn-sm m-0"
                                  style={{ fontSize: 12, cursor: 'pointer' }}
                                >
                                  Replace
                                  <input type="file" className="d-none" accept=".pdf" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(item.index, item.name, f); e.currentTarget.value = ''; }} />
                                </label>
                                <button
                                  className="btn btn-outline-danger btn-sm d-inline-flex align-items-center gap-1"
                                  style={{ fontSize: 12 }}
                                  onClick={() => handleRemove(item.index)}
                                  disabled={removingItem === item.index}
                                >
                                  {removingItem === item.index ? (
                                    <>
                                      <Spinner animation="border" size="sm" />
                                      <span>Removing...</span>
                                    </>
                                  ) : (
                                    <span>Remove</span>
                                  )}
                                </button>
                              </>
                            )}
                          </>
                        ) : uploadingItem === item.index ? (
                          <Button variant="secondary" size="sm" disabled style={{ fontSize: 12 }}>
                            <Spinner animation="border" size="sm" className="me-1" /> Uploading…
                          </Button>
                        ) : (
                          <label
                            className="btn btn-sm"
                            style={{
                              background: isLocked ? '#e9ecef' : 'var(--ppsu-accent)',
                              color: isLocked ? '#6c757d' : '#fff',
                              fontSize: 12, border: 'none', cursor: isLocked ? 'not-allowed' : 'pointer'
                            }}
                          >
                            Upload File
                            <input type="file" className="d-none" accept=".pdf" disabled={isLocked} onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(item.index, item.name, f); e.currentTarget.value = ''; }} />
                          </label>
                        )
                      }
                    </div>
                  )}
                </div>

                {/* SECTION 1: Item 1 Read-Only Formatted Display for Faculty Course File */}
                {isItem1 && !isRestricted && (() => {
                  const singleFileName = dbItem.fileName || dbItem.sharedFileName;
                  const singleFileUrl = dbItem.fileUrl || dbItem.sharedFileUrl;
                  const subs: any = getSubItems(1) || {};
                  const subKeys = ['vision', 'mission', 'deptVision', 'deptMission', 'peo', 'pso', 'po'] as const;
                  const hasSubFiles = subKeys.some((sk) => subs[sk]?.fileUrl || subs[sk]?.fileName);
                  const hasLegacyText = subKeys.some((sk) => subs[sk]?.textContent?.trim());
                  const hasAnyContent = Boolean(singleFileName || hasSubFiles || hasLegacyText);

                  return (
                    <div className="mt-3 ps-3 border-start border-2 border-info ms-1">
                      <div className="alert alert-info py-2 px-3 small mb-3 d-flex align-items-center justify-content-between flex-wrap gap-2">
                        <span>ℹ️ <strong>Item 1 (Vision, Mission, PEO, PSO & PO)</strong> is managed centrally by the Course Coordinator as a combined document.</span>
                        <a href="/faculty/course-coordinator" className="btn btn-sm btn-outline-info py-0 px-2 style-11" style={{ fontSize: 11 }}>
                          Open Course Coordinator Hub ↗
                        </a>
                      </div>

                      {!hasAnyContent ? (
                        <div className="p-4 bg-light rounded border text-center text-muted small">
                          — No Vision, Mission, PEO, PSO, or PO document uploaded by Course Coordinator yet —
                        </div>
                      ) : singleFileName ? (
                        <div className="p-3 bg-white border rounded shadow-sm d-flex align-items-center justify-content-between flex-wrap gap-3">
                          <div className="d-flex align-items-center gap-2">
                            <span className="fs-4">📄</span>
                            <div>
                              <div className="fw-bold font-mono-ppsu text-navy-900 small">{singleFileName}</div>
                              <small className="text-muted">Combined Institute &amp; Dept Vision, Mission &amp; PEO, PSO, PO</small>
                            </div>
                          </div>
                          {singleFileUrl && (
                            <Button
                              size="sm"
                              variant="outline-primary"
                              onClick={() => setViewingDoc({
                                title: 'Item 1 — Institute & Dept Vision, Mission & PEO, PSO & PO',
                                fileName: singleFileName,
                                fileUrl: singleFileUrl
                              })}
                            >
                              👁️ View Document
                            </Button>
                          )}
                        </div>
                      ) : hasSubFiles ? (
                        <div className="p-3 bg-white border rounded shadow-sm">
                          {subKeys.map((sk) => {
                            const fileUrl = subs[sk]?.fileUrl;
                            const fileName = subs[sk]?.fileName;
                            if (!fileUrl && !fileName) return null;
                            const labelMap: Record<string, string> = {
                              vision: 'Institute Vision', mission: 'Institute Mission',
                              deptVision: 'Department Vision', deptMission: 'Department Mission',
                              peo: 'PEO', pso: 'PSO', po: 'PO'
                            };
                            return (
                              <div key={sk} className="mb-3 d-flex align-items-center justify-content-between p-2 bg-light rounded border">
                                <span className="fw-semibold small">{labelMap[sk] || sk}</span>
                                <div className="d-flex align-items-center gap-2">
                                  <span className="badge bg-success-subtle text-success border border-success-subtle font-mono-ppsu" style={{ fontSize: 10 }}>
                                    ✓ {fileName || 'Uploaded'}
                                  </span>
                                  {fileUrl && (
                                    <Button size="sm" variant="outline-info" style={{ fontSize: 11, padding: '2px 8px' }}
                                      onClick={() => setViewingDoc({ title: `Item 1 — ${labelMap[sk] || sk}`, fileName: fileName || 'Document.pdf', fileUrl })}>
                                      👁️ View
                                    </Button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                          {Array.isArray(subs.customSections) && subs.customSections.map((sec: any) => (
                            !sec?.fileUrl && !sec?.fileName ? null : (
                              <div key={sec.id} className="mb-3 d-flex align-items-center justify-content-between p-2 bg-light rounded border">
                                <span className="fw-semibold small">{sec.title || 'Custom Section'}</span>
                                <div className="d-flex align-items-center gap-2">
                                  <span className="badge bg-success-subtle text-success border border-success-subtle font-mono-ppsu" style={{ fontSize: 10 }}>
                                    ✓ {sec.fileName || 'Uploaded'}
                                  </span>
                                  {sec.fileUrl && (
                                    <Button size="sm" variant="outline-info" style={{ fontSize: 11, padding: '2px 8px' }}
                                      onClick={() => setViewingDoc({ title: `Item 1 — ${sec.title || 'Section'}`, fileName: sec.fileName || 'Document.pdf', fileUrl: sec.fileUrl })}>
                                      👁️ View
                                    </Button>
                                  )}
                                </div>
                              </div>
                            )
                          ))}
                        </div>
                      ) : (
                        <div className="p-3 bg-white border rounded shadow-sm">
                          {(() => {
                            const headerBg = '#d9ead3';
                            const renderSection = (key: string, title: string, text: string, isPeo: boolean, isPso: boolean, isPo: boolean, isMission: boolean, isDeptMission: boolean) => {
                              const lines = text.split('\n').map((l: string) => l.trim()).filter(Boolean);
                              const prefix = isPeo ? 'PEO ' : isPso ? 'PSO ' : isPo ? 'PO ' : '';
                              const col1Header = isPeo ? 'PEO No' : isPso ? 'PSO No' : isPo ? 'PO No' : '';
                              if (isPeo || isPso || isPo) {
                                return (
                                  <div key={key} className="mb-4">
                                    <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', fontFamily: "'Times New Roman', Times, serif" }}>
                                      <thead>
                                        <tr style={{ background: headerBg }}>
                                          <th style={{ width: '90px', padding: '6px 10px', fontWeight: 'bold', fontSize: '13px', textAlign: 'center', borderRight: '1px solid #000', borderBottom: '1px solid #000', color: '#000' }}>{col1Header}</th>
                                          <th style={{ padding: '6px 10px', fontWeight: 'bold', fontSize: '13px', textAlign: 'center', borderBottom: '1px solid #000', color: '#000' }}>{title}</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {lines.map((line: string, idx: number) => {
                                          const cleanText = line.replace(/^(PEO|PSO|PO|\d+)[\s\d\.\:]*/i, '').trim() || line;
                                          return (
                                            <tr key={idx} style={{ borderBottom: '1px solid #000' }}>
                                              <td style={{ width: '90px', padding: '6px 10px', fontWeight: 'bold', textAlign: 'center', borderRight: '1px solid #000', fontSize: '13px', verticalAlign: 'top', color: '#000' }}>{prefix}{idx + 1}</td>
                                              <td style={{ padding: '6px 10px', fontSize: '13px', lineHeight: '1.5', color: '#000', textAlign: 'justify' }}>{cleanText}</td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                );
                              }
                              if (isMission || isDeptMission || lines.length > 1) {
                                return (
                                  <div key={key} className="mb-4">
                                    <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', fontFamily: "'Times New Roman', Times, serif" }}>
                                      <thead>
                                        <tr style={{ background: headerBg }}>
                                          <th colSpan={2} style={{ padding: '6px 10px', fontWeight: 'bold', fontSize: '13px', textTransform: 'uppercase', textAlign: 'center', borderBottom: '1px solid #000', color: '#000' }}>{title}</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {lines.map((line: string, idx: number) => {
                                          const cleanText = line.replace(/^\d+[\.\)]\s*/, '').trim() || line;
                                          return (
                                            <tr key={idx} style={{ borderBottom: '1px solid #000' }}>
                                              <td style={{ width: '45px', padding: '6px 10px', fontWeight: 'bold', textAlign: 'center', borderRight: '1px solid #000', fontSize: '13px', verticalAlign: 'top', color: '#000' }}>{idx + 1}.</td>
                                              <td style={{ padding: '6px 10px', fontSize: '13px', lineHeight: '1.5', color: '#000', textAlign: 'justify' }}>{cleanText}</td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                );
                              }
                              return (
                                <div key={key} className="mb-4">
                                  <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', fontFamily: "'Times New Roman', Times, serif" }}>
                                    <thead>
                                      <tr style={{ background: headerBg }}>
                                        <th style={{ padding: '6px 10px', fontWeight: 'bold', fontSize: '13px', textTransform: 'uppercase', textAlign: 'center', borderBottom: '1px solid #000', color: '#000' }}>{title}</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      <tr>
                                        <td style={{ padding: '10px 12px', fontSize: '13px', lineHeight: '1.6', color: '#000', textAlign: 'justify' }}>{text}</td>
                                      </tr>
                                    </tbody>
                                  </table>
                                </div>
                              );
                            };
                            const titleMap: Record<string, string> = {
                              vision: 'INSTITUTE VISION',
                              mission: 'INSTITUTE MISSION',
                              deptVision: 'DEPARTMENT VISION',
                              deptMission: 'DEPARTMENT MISSION',
                              peo: 'PROGRAMME EDUCATIONAL OBJECTIVES',
                              pso: 'PROGRAMME SPECIFIC OUTCOMES (PSO)',
                              po: 'PROGRAMME OUTCOMES',
                            };
                            return (
                              <>
                                {subKeys.map((sk) => {
                                  const text = subs[sk]?.textContent;
                                  if (!text?.trim()) return null;
                                  return renderSection(sk, titleMap[sk] || sk.toUpperCase(), text,
                                    sk === 'peo', sk === 'pso', sk === 'po', sk === 'mission', sk === 'deptMission');
                                })}
                                {Array.isArray(subs.customSections) && subs.customSections.map((sec: any) => {
                                  if (!sec?.textContent?.trim()) return null;
                                  return renderSection(sec.id, (sec.title || 'Custom Section').toUpperCase(), sec.textContent, false, false, false, false, false);
                                })}
                              </>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* SECTION 6: Item 6 — Course Delivery Details (Planning: Coordinator · Outcomes: Faculty) */}
                {isItem6 && !isRestricted && (() => {
                  const subs = getSubItems(6) || {};
                  const isCoordShared = Boolean(dbItem.isCoordinatorShared);
                  const subDefs = [
                    { key: 'lessonPlanLecture',   label: '(a) Lesson Plan — Lecture',         required: true,  section: 'planning' },
                    { key: 'lessonPlanLab',       label: '(b) Lesson Plan — Lab',             required: false, section: 'planning' },
                    { key: 'lessonPlanTutorial',  label: '(c) Lesson Plan — Tutorial',        required: false, section: 'planning' },
                    { key: 'outcomeLecture',      label: '(d) Outcome of Lesson (Lecture)',   required: true,  section: 'outcomes' },
                    { key: 'outcomeLab',          label: '(e) Outcome of Lab',                required: false, section: 'outcomes' },
                    { key: 'outcomeTutorial',     label: '(f) Outcome of Tutorial',           required: false, section: 'outcomes' },
                  ];
                  return (
                    <div className="mt-3 ps-4 border-start border-2 border-primary ms-2">
                      <div className="small text-secondary mb-2 fw-semibold d-flex align-items-center gap-2 flex-wrap">
                        6 Sub-uploads
                        <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle" style={{ fontSize: 9 }}>Planning: Course Coordinator</span>
                        <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle" style={{ fontSize: 9 }}>Outcomes: Course Faculty</span>
                      </div>
                      {['planning', 'outcomes'].map((section) => (
                        <div key={section} className="mb-3">
                          <div className="small fw-bold text-uppercase text-secondary mb-2" style={{ letterSpacing: 1 }}>
                            {section === 'planning' ? '📋 Planning (Coordinator Managed)' : '📊 Outcomes (Faculty Managed)'}
                          </div>
                          <Row className="g-2 small">
                            {subDefs.filter(s => s.section === section).map((sub) => {
                              const subData = subs[sub.key as keyof typeof subs];
                              const isSubCoordShared = isCoordShared && sub.section === 'planning';
                              return (
                                <Col xs={12} md={6} lg={4} key={sub.key}>
                                  <div className="p-2 bg-light rounded border h-100 d-flex flex-column justify-content-between">
                                    <div>
                                      <div className="fw-bold mb-1 d-flex align-items-center gap-1 flex-wrap">
                                        <span>{sub.label}</span>
                                        {sub.required
                                          ? <span className="text-danger">*</span>
                                          : <span className="text-muted" style={{ fontSize: 9 }}>(optional)</span>
                                        }
                                        {isSubCoordShared && <span className="ms-1 badge bg-secondary" style={{ fontSize: 9 }}>Coordinator Upload</span>}
                                      </div>
                                      {subData?.fileName ? (
                                        <div className="text-success fw-bold font-mono-ppsu mb-1 text-truncate">✓ {subData.fileName}</div>
                                      ) : (
                                        <div className="text-muted mb-1" style={{ fontSize: 11 }}>
                                          {isSubCoordShared
                                            ? (dbItem.coordinatorUploaded || dbItem.fileName || dbItem.sharedFileName)
                                              ? <span className="text-success fw-semibold" style={{ fontSize: 11 }}>✓ Shared by Coordinator (combined document)</span>
                                              : 'Not uploaded yet — pending Course Coordinator'
                                            : '✗ Not uploaded'
                                          }
                                        </div>
                                      )}
                                    </div>
                                    <div className="d-flex gap-1 mt-2 flex-wrap">
                                      {subData?.fileName && (
                                        <Button size="sm" variant="outline-info" style={{ fontSize: 10, padding: '1px 6px' }}
                                          onClick={() => setViewingDoc({ title: `Item 6 — ${sub.label}`, fileName: subData.fileName, fileUrl: subData.fileUrl })}>
                                          👁️ View
                                        </Button>
                                      )}
                                      {!isLocked && !isSubCoordShared && (
                                        <>
                                          <label className="btn btn-outline-secondary btn-sm p-0 px-2 m-0" style={{ fontSize: 10 }}>
                                            {subData?.fileName ? 'Replace' : 'Choose File'}
                                            <input type="file" className="d-none" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleItem6SubUpload(sub.key as any, f); }} />
                                          </label>
                                          {subData?.fileName && (
                                            <Button size="sm" variant="outline-danger" style={{ fontSize: 10, padding: '1px 6px' }}
                                              disabled={removingItem === `item6-${sub.key}`}
                                              onClick={() => handleItem6SubUpload(sub.key as any, undefined)}>
                                              {removingItem === `item6-${sub.key}` ? (
                                                <Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} />
                                              ) : 'Remove'}
                                            </Button>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  </div>
                                </Col>
                              );
                            })}
                          </Row>
                        </div>
                      ))}
                    </div>
                  );
                })()}

                {/* SECTION 26: IA 1 & 2 */}
                {isIA && !isRestricted && (
                  <div className="mt-3 ps-4 border-start border-2 border-primary ms-2">
                    <Row className="g-2 small">
                      {[
                        { key: 'timetable', label: '(a) Timetable *' },
                        { key: 'questionPaper', label: '(b) Question Paper *' },
                        { key: 'sampleAnswerSheet', label: '(c) Sample Answer Sheet *' },
                      ].map((sub) => {
                        const subData = getSubItems(item.index)?.[sub.key];
                        const isSubLockedByCoord = dbItem.isCoordinatorShared && ['timetable', 'questionPaper'].includes(sub.key);
                        return (
                          <Col xs={12} md={6} key={sub.key}>
                            <div className="p-2 bg-light rounded border h-100 d-flex flex-column justify-content-between">
                              <div>
                                <div className="fw-bold mb-1">
                                  {sub.label}
                                  {isSubLockedByCoord && (
                                    <span className="ms-2 badge bg-secondary" style={{ fontSize: 9 }}>Coordinator Upload</span>
                                  )}
                                </div>
                                {subData?.fileName ? (
                                  <div>
                                    <div className="text-success fw-bold font-mono-ppsu mb-1 text-truncate">✓ {subData.fileName}</div>
                                  </div>
                                ) : (
                                  <div className="text-muted mb-1" style={{ fontSize: 11 }}>
                                    {isSubLockedByCoord
                                      ? (dbItem.coordinatorUploaded || dbItem.fileName || dbItem.sharedFileName)
                                        ? <span className="text-success fw-semibold" style={{ fontSize: 11 }}>✓ Shared by Coordinator (combined document)</span>
                                        : 'Not uploaded yet — pending Course Coordinator'
                                      : '✗ Not uploaded'
                                    }
                                  </div>
                                )}
                              </div>
                              <div className="d-flex gap-1 mt-2">
                                {subData?.fileName && (
                                  <Button size="sm" variant="outline-info" style={{ fontSize: 10, padding: '1px 6px' }} onClick={() => setViewingDoc({ title: `Item ${item.index} — ${sub.label}`, fileName: subData.fileName, fileUrl: subData.fileUrl })}>
                                    View
                                  </Button>
                                )}
                                {!isLocked && !isSubLockedByCoord && (
                                  <>
                                    <label className="btn btn-outline-secondary btn-sm p-0 px-2 m-0" style={{ fontSize: 10 }}>
                                      {subData?.fileName ? 'Replace' : 'Choose File'}
                                      <input type="file" className="d-none" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleIaFixedUpload(item.index, sub.key as any, f); }} />
                                    </label>
                                    {subData?.fileName && (
                                      <Button size="sm" variant="outline-danger" style={{ fontSize: 10, padding: '1px 6px' }}
                                        disabled={removingItem === `ia-${item.index}-${sub.key}`}
                                        onClick={() => handleIaFixedUpload(item.index, sub.key as any, undefined)}>
                                        {removingItem === `ia-${item.index}-${sub.key}` ? (
                                          <Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} />
                                        ) : 'Remove'}
                                      </Button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          </Col>
                        );
                      })}
                    </Row>
                  </div>
                )}

                {/* Items 11 & 12: (d) live Mark Statement and Result Analysis from Item 9 */}
                {isIA && !isRestricted && (() => {
                  const targetExamId = item.index === 11 ? 'internal-exam-1' : 'internal-exam-2';
                  const examTitle = item.index === 11 ? 'Internal Exam 1' : 'Internal Exam 2';

                  // 1. Gather student rows for Item 9
                  let sourceStudents: any[] = [];
                  if (item9Rows && item9Rows.length > 0) {
                    sourceStudents = item9Rows;
                  } else {
                    const item9Db = checklist.find((c: any) => c.itemIndex === 9);
                    if (item9Db?.subItemsJson) {
                      try {
                        const parsed = JSON.parse(item9Db.subItemsJson);
                        if (Array.isArray(parsed.students)) sourceStudents = parsed.students;
                      } catch (e) {}
                    }
                  }

                  if (!sourceStudents || sourceStudents.length === 0) {
                    sourceStudents = getStudentList();
                  }

                  const studentRecords = sourceStudents.map((s: any) => {
                    const studentId = s.studentId || s.id || s.enrolmentNumber;
                    const name = s.name || s.studentName || 'Student';
                    const enrolmentNumber = s.enrolmentNumber || s.enrollmentNumber || s.rollNo || '';
                    const mark = Number(
                      s.marks?.[targetExamId] ??
                      s.marks?.[targetExamId.replace('-exam', '')] ??
                      s.marks?.[targetExamId.replace('internal-exam-', 'internal-')] ??
                      s[targetExamId] ??
                      0
                    ) || 0;
                    return { studentId, name, enrolmentNumber, mark: Math.min(30, Math.max(0, mark)) };
                  });

                  const hasStudentsWithMarks = studentRecords.some((r: any) => r.mark > 0);
                  const markBands = ['below 12', '13–15', '16–18', '19–21', '22–24', '25–27', '28–30'];
                  const markCounts = markBands.map((band) =>
                    studentRecords.filter((r: any) => {
                      const m = r.mark;
                      if (band === 'below 12') return m < 12;
                      if (band === '13–15') return m >= 12 && m <= 15;
                      if (band === '16–18') return m >= 16 && m <= 18;
                      if (band === '19–21') return m >= 19 && m <= 21;
                      if (band === '22–24') return m >= 22 && m <= 24;
                      if (band === '25–27') return m >= 25 && m <= 27;
                      return m >= 28;
                    }).length
                  );

                  const percentageBands = ['<40%', '41–50%', '51–60%', '61–70%', '71–80%', '81–90%', '>90%'];
                  const percentageCounts = percentageBands.map((band) =>
                    studentRecords.filter((r: any) => {
                      const pct = (r.mark / 30) * 100;
                      if (band === '<40%') return pct < 40;
                      if (band === '41–50%') return pct >= 40 && pct <= 50;
                      if (band === '51–60%') return pct > 50 && pct <= 60;
                      if (band === '61–70%') return pct > 60 && pct <= 70;
                      if (band === '71–80%') return pct > 70 && pct <= 80;
                      if (band === '81–90%') return pct > 80 && pct <= 90;
                      return pct > 90;
                    }).length
                  );

                  const subs = getSubItems(item.index) || {};

                  const renderChart = (title: string, labels: string[], counts: number[]) => {
                    const maxVal = Math.max(...counts, 1);
                    return (
                      <Card className="border shadow-sm h-100">
                        <Card.Header className="bg-light py-2 border-bottom d-flex align-items-center justify-content-between">
                          <span className="fw-bold text-navy-900 small">📊 {title}</span>
                          <span className="badge bg-secondary font-mono-ppsu" style={{ fontSize: 10 }}>Total: {studentRecords.length}</span>
                        </Card.Header>
                        <Card.Body className="p-3 d-flex flex-column justify-content-between">
                          <div className="d-flex align-items-end gap-2 pt-4 pb-2 px-1 border-bottom" style={{ height: 130 }}>
                            {labels.map((label, i) => {
                              const cnt = counts[i];
                              const barPct = Math.max(8, Math.round((cnt / maxVal) * 75));
                              return (
                                <div key={label} className="d-flex flex-column align-items-center flex-fill h-100 justify-content-end">
                                  <div className="fw-bold font-mono-ppsu text-primary mb-1" style={{ fontSize: 11 }}>
                                    {cnt}
                                  </div>
                                  <div
                                    className="rounded-top shadow-sm"
                                    style={{
                                      height: `${barPct}%`,
                                      width: '70%',
                                      backgroundColor: cnt > 0 ? '#1E3A8A' : '#CBD5E1',
                                      minHeight: '4px'
                                    }}
                                    title={`${label}: ${cnt} students`}
                                  />
                                </div>
                              );
                            })}
                          </div>
                          <div className="d-flex gap-1 pt-2 px-1">
                            {labels.map((label) => (
                              <div key={label} className="flex-fill text-center text-muted fw-semibold" style={{ fontSize: 9, lineHeight: 1.1 }}>
                                {label}
                              </div>
                            ))}
                          </div>
                        </Card.Body>
                      </Card>
                    );
                  };

                  return (
                    <div className="mt-3 ps-4 border-start border-2 border-primary ms-2 w-100">
                      <div className="d-flex align-items-center justify-content-between mb-2">
                        <span className="small fw-bold text-primary">
                          (d) Mark Statement & Result Analysis — linked live to Item 9 ({examTitle})
                        </span>
                        <span className="badge bg-info text-dark" style={{ fontSize: 10 }}>
                          Auto-Fetched Live
                        </span>
                      </div>

                      {studentRecords.length === 0 || !hasStudentsWithMarks ? (
                        <div className="alert alert-info small py-2 mb-3">
                          ℹ️ Enter marks for <strong>{examTitle}</strong> in Item 9 (Theory Continuous Evaluation Rubrics) to populate this Mark Statement and Result Analysis automatically.
                        </div>
                      ) : (
                        <>
                          {/* Mark Statement Table */}
                          <div className="table-responsive border rounded mb-3 shadow-sm" style={{ maxHeight: 280 }}>
                            <Table bordered hover size="sm" className="small align-middle mb-0">
                              <thead className="bg-light sticky-top">
                                <tr>
                                  <th style={{ width: 40 }}>#</th>
                                  <th>Student Name</th>
                                  <th>Enrolment Number</th>
                                  <th className="text-center bg-primary-subtle text-primary" style={{ width: 160 }}>
                                    {examTitle} Marks (/ 30)
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {studentRecords.map((row: any, idx: number) => (
                                  <tr key={row.studentId || idx}>
                                    <td className="text-muted font-mono-ppsu">{idx + 1}</td>
                                    <td className="fw-semibold">{row.name}</td>
                                    <td className="font-mono-ppsu">{row.enrolmentNumber}</td>
                                    <td className="text-center fw-bold font-mono-ppsu text-primary">
                                      {row.mark} / 30
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </Table>
                          </div>

                          {/* Result Analysis Column Charts */}
                          <Row className="g-3 mb-3">
                            <Col md={6}>
                              {renderChart('Marks-Band Distribution', markBands, markCounts)}
                            </Col>
                            <Col md={6}>
                              {renderChart('Percentage Distribution', percentageBands, percentageCounts)}
                            </Col>
                          </Row>
                        </>
                      )}

                      {/* Optional File Upload alongside Analysis */}
                      <div className="p-2 bg-light rounded border d-flex align-items-center justify-content-between flex-wrap gap-2">
                        <span className="small text-secondary fw-semibold">
                          Optional Document Upload for (d) Mark Statement / Result Analysis:
                        </span>
                        {subs.file?.fileName ? (
                          <div className="d-flex align-items-center gap-2 small">
                            <span className="text-success fw-semibold">✓ {subs.file.fileName}</span>
                            <Button
                              size="sm"
                              variant="outline-info"
                              style={{ fontSize: 11, padding: '2px 8px' }}
                              onClick={() => setViewingDoc({ title: `Internal Assessment ${item.index === 11 ? 1 : 2} Mark Statement Document`, fileName: subs.file.fileName, fileUrl: subs.file.fileUrl })}
                            >
                              👁️ View
                            </Button>
                            {!isLocked && (
                              <Button
                                size="sm"
                                variant="outline-danger"
                                style={{ fontSize: 11, padding: '2px 8px' }}
                                disabled={removingItem === `ia-structured-${item.index}`}
                                onClick={() => handleStructuredFileUpload(item.index)}
                              >
                                {removingItem === `ia-structured-${item.index}` ? (
                                  <><Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} className="me-1" /><span>Removing...</span></>
                                ) : 'Remove'}
                              </Button>
                            )}
                          </div>
                        ) : (
                          !isLocked && (
                            <label className="btn btn-outline-secondary btn-sm m-0" style={{ fontSize: 11 }}>
                              ↑ Upload Document File
                              <input
                                type="file"
                                className="d-none"
                                onChange={(e) => { const file = e.target.files?.[0]; if (file) handleStructuredFileUpload(item.index, file); }}
                              />
                            </label>
                          )
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Item 13: Continuous Evaluation Parameters (Guidelines, Marks Statements, and Result Analysis per Item 9 Criterion) */}
                {item.index === 13 && !isRestricted && (() => {
                  const subs = getSubItems(13) || {};
                  const ceGuidelines = subs.ceGuidelines || {};

                  // Extract Item 9 criteria
                  const item9Db = checklist.find((c: any) => c.itemIndex === 9);
                  let item9CriteriaList: any[] = [];
                  if (item9Db?.subItemsJson) {
                    try {
                      const parsed = JSON.parse(item9Db.subItemsJson);
                      if (Array.isArray(parsed.criteria)) item9CriteriaList = parsed.criteria;
                    } catch (e) {}
                  }
                  if (!item9CriteriaList.length && item9Criteria) {
                    item9CriteriaList = item9Criteria;
                  }
                  // Selected non-fixed criteria from Item 9
                  const selectedCeCriteria = item9CriteriaList.filter((c: any) =>
                    c && c.id && !['internal-exam-1', 'internal-exam-2', 'internal-1', 'internal-2'].includes(String(c.id).toLowerCase())
                  );

                  // Student rows from Item 9
                  let studentRows: any[] = [];
                  if (item9Rows && item9Rows.length > 0) {
                    studentRows = item9Rows;
                  } else if (item9Db?.subItemsJson) {
                    try {
                      const parsed = JSON.parse(item9Db.subItemsJson);
                      if (Array.isArray(parsed.students)) studentRows = parsed.students;
                    } catch (e) {}
                  }
                  if (!studentRows.length) {
                    studentRows = getStudentList();
                  }

                  return (
                    <div className="mt-3 ps-4 border-start border-2 border-info ms-2 w-100">
                      {selectedCeCriteria.length === 0 ? (
                        <div className="alert alert-info small py-3 mb-0 d-flex align-items-center gap-2">
                          <span>ℹ️ <strong>No Continuous Evaluation criteria selected in Item 9 yet.</strong> Select evaluation criteria in <strong>Item 9 (Theory Continuous Evaluation Rubrics)</strong> — such as Project, Assignment, Case Study, Field Visit, etc. — to automatically generate marks statements and result analysis sections here.</span>
                        </div>
                      ) : (
                        <div className="d-flex flex-column gap-4">
                          {selectedCeCriteria.map((crit: any, idx: number) => {
                            const critLabel = toTitleCase(crit.label || 'Criterion');
                            const maxMarks = crit.max || 10;

                            // Student marks for this criterion
                            const critMarks = studentRows.map((r: any) => ({
                              studentId: r.studentId || r.id,
                              name: r.name || r.studentName || '',
                              enrolmentNumber: r.enrolmentNumber || r.enrollmentNumber || '',
                              batch: r.batch || '—',
                              mark: Number(r.marks?.[crit.id] ?? 0)
                            }));

                            // Distribution for analysis chart
                            const markValues = critMarks.map(r => r.mark);
                            const mBands = ['<40%', '41–50%', '51–60%', '61–70%', '71–80%', '81–90%', '>90%'];
                            const mCounts = [
                              markValues.filter(m => (m / maxMarks) * 100 <= 40).length,
                              markValues.filter(m => (m / maxMarks) * 100 > 40 && (m / maxMarks) * 100 <= 50).length,
                              markValues.filter(m => (m / maxMarks) * 100 > 50 && (m / maxMarks) * 100 <= 60).length,
                              markValues.filter(m => (m / maxMarks) * 100 > 60 && (m / maxMarks) * 100 <= 70).length,
                              markValues.filter(m => (m / maxMarks) * 100 > 70 && (m / maxMarks) * 100 <= 80).length,
                              markValues.filter(m => (m / maxMarks) * 100 > 80 && (m / maxMarks) * 100 <= 90).length,
                              markValues.filter(m => (m / maxMarks) * 100 > 90).length,
                            ];
                            const maxValM = Math.max(...mCounts, 1);

                            return (
                              <Card key={crit.id} className="border shadow-sm">
                                <Card.Header className="bg-light py-2 border-bottom d-flex align-items-center justify-content-between">
                                  <div className="fw-bold text-navy-900 small d-flex align-items-center gap-2">
                                    <span className="badge bg-primary">#{idx + 1}</span>
                                    <span>{critLabel}</span>
                                    <span className="badge bg-secondary font-mono-ppsu" style={{ fontSize: 10 }}>Max Marks: {maxMarks}</span>
                                  </div>
                                  <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle" style={{ fontSize: 10 }}>Auto-driven from Item 9</span>
                                </Card.Header>
                                <Card.Body className="p-3">
                                  {/* 1. Marks Statement (Read-only pull from Item 9) */}
                                  <div className="mb-3">
                                    <div className="fw-bold text-dark small mb-2 d-flex align-items-center justify-content-between">
                                      <span>📝 Marks Statement ({critLabel})</span>
                                      <span className="text-muted" style={{ fontSize: 11 }}>Read-only (auto-populated from Item 9 rubrics table)</span>
                                    </div>
                                    {critMarks.length === 0 ? (
                                      <div className="alert alert-light border small py-2 mb-0">No student marks recorded in Item 9.</div>
                                    ) : (
                                      <div className="table-responsive border rounded" style={{ maxHeight: 220, overflowY: 'auto' }}>
                                        <Table bordered hover size="sm" className="small mb-0 align-middle text-center">
                                          <thead className="bg-light sticky-top">
                                            <tr>
                                              <th style={{ width: 40 }}>#</th>
                                              <th className="text-start">Student Name</th>
                                              <th>Enrolment Number</th>
                                              <th style={{ width: 70 }}>Batch</th>
                                              <th style={{ width: 110 }} className="bg-primary-subtle text-primary fw-bold">Marks (/ {maxMarks})</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {critMarks.map((row, sIdx) => (
                                              <tr key={row.studentId || sIdx}>
                                                <td className="text-muted font-mono-ppsu">{sIdx + 1}</td>
                                                <td className="text-start fw-semibold">{row.name}</td>
                                                <td className="font-mono-ppsu">{row.enrolmentNumber}</td>
                                                <td>{row.batch}</td>
                                                <td className="fw-bold font-mono-ppsu text-primary">{row.mark}</td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </Table>
                                      </div>
                                    )}
                                  </div>

                                  {/* 3. Analysis (Result Distribution Chart) */}
                                  <div>
                                    <div className="fw-bold text-dark small mb-2">📊 Result Analysis ({critLabel})</div>
                                    <Card className="border shadow-sm">
                                      <Card.Header className="bg-light py-1.5 px-3 border-bottom d-flex align-items-center justify-content-between">
                                        <span className="fw-semibold text-secondary small">Percentage Band Distribution</span>
                                        <span className="badge bg-secondary font-mono-ppsu" style={{ fontSize: 10 }}>Total Students: {critMarks.length}</span>
                                      </Card.Header>
                                      <Card.Body className="p-3">
                                        <div className="d-flex align-items-end gap-2 pt-3 pb-2 px-1 border-bottom" style={{ height: 120 }}>
                                          {mBands.map((bLabel, bIdx) => {
                                            const cnt = mCounts[bIdx];
                                            const barPct = Math.max(8, Math.round((cnt / maxValM) * 75));
                                            return (
                                              <div key={bLabel} className="d-flex flex-column align-items-center flex-fill h-100 justify-content-end">
                                                <div className="fw-bold font-mono-ppsu text-primary mb-1" style={{ fontSize: 11 }}>{cnt}</div>
                                                <div className="rounded-top shadow-sm" style={{ height: `${barPct}%`, width: '70%', backgroundColor: cnt > 0 ? '#1E3A8A' : '#CBD5E1', minHeight: '4px' }} title={`${bLabel}: ${cnt} students`} />
                                              </div>
                                            );
                                          })}
                                        </div>
                                        <div className="d-flex gap-1 pt-2 px-1">
                                          {mBands.map((bLabel) => (
                                            <div key={bLabel} className="flex-fill text-center text-muted fw-semibold" style={{ fontSize: 9, lineHeight: 1.1 }}>{bLabel}</div>
                                          ))}
                                        </div>
                                      </Card.Body>
                                    </Card>
                                  </div>
                                </Card.Body>
                              </Card>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Item 14: Attendance Register (Course Teacher + Batch A, B, C Split) */}
                {item.index === 14 && !isRestricted && (() => {
                  const batchSubs = dbItem.batchSubmissions || [];
                  const teacherSub = dbItem.fileName ? { fileName: dbItem.fileName, fileUrl: dbItem.fileUrl } : null;

                  return (
                    <div className="mt-3 ps-4 border-start border-2 border-info ms-2 w-100">
                      <div className="small fw-bold text-navy-900 mb-2">
                        Attendance Registers — Role & Batch Split
                      </div>

                      <Row className="g-2 small">
                        {/* Course Teacher Theory Attendance Register Slot */}
                        {!isLabTeacher && (
                          <Col xs={12} md={6}>
                            <div className="p-3 bg-light rounded border h-100 d-flex flex-column justify-content-between">
                              <div>
                                <div className="fw-bold mb-1 text-primary">Attendance Register — Course Teacher (Theory / Class)</div>
                                {teacherSub?.fileName ? (
                                  <div className="text-success fw-bold font-mono-ppsu mb-1 text-truncate">✓ {teacherSub.fileName}</div>
                                ) : (
                                  <div className="text-muted mb-1" style={{ fontSize: 11 }}>✗ Not uploaded</div>
                                )}
                              </div>
                              <div className="d-flex gap-1 mt-2">
                                {teacherSub?.fileName ? (
                                  <>
                                    <Button size="sm" variant="outline-info" style={{ fontSize: 11, padding: '2px 8px' }} onClick={() => setViewingDoc({ title: 'Attendance Register — Course Teacher', fileName: teacherSub.fileName, fileUrl: teacherSub.fileUrl })}>
                                      👁️ View
                                    </Button>
                                    {!isLocked && (
                                      <Button size="sm" variant="outline-danger" style={{ fontSize: 11, padding: '2px 8px' }}
                                        disabled={removingItem === 14}
                                        onClick={() => handleRemove(14)}>
                                        {removingItem === 14 ? (
                                          <Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} />
                                        ) : 'Remove'}
                                      </Button>
                                    )}
                                  </>
                                ) : (
                                  !isLocked && (
                                    <label className="btn btn-outline-secondary btn-sm m-0" style={{ fontSize: 11, padding: '2px 8px', cursor: 'pointer' }}>
                                      Upload Register
                                      <input type="file" className="d-none" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(14, item.name, f); e.currentTarget.value = ''; }} />
                                    </label>
                                  )
                                )}
                              </div>
                            </div>
                          </Col>
                        )}

                        {/* Lab Batch Attendance Register Slots */}
                        {['A', 'B', 'C'].map((batchKey) => {
                          if (isLabTeacher && access?.batch !== batchKey) return null;
                          const batchData = batchSubs.find((s: any) => s.batch === batchKey);
                          const isBatchLocked = !isLabTeacher && batchData?.status === 'SUBMITTED';
                          const batchOwnerName = batchData?.facultyName
                            || (batchKey === 'A' ? courseFile?.subject?.labTeacherA?.name : batchKey === 'B' ? courseFile?.subject?.labTeacherB?.name : courseFile?.subject?.labTeacherC?.name)
                            || null;

                          return (
                            <Col xs={12} md={6} key={batchKey}>
                              <div className={`p-3 rounded border h-100 d-flex flex-column justify-content-between ${isBatchLocked ? 'bg-warning-subtle border-warning' : 'bg-light'}`}>
                                <div>
                                  <div className="fw-bold mb-1 text-dark d-flex align-items-center flex-wrap gap-1">
                                    <span>Attendance Register — Batch {batchKey}</span>
                                    <span className="badge bg-primary" style={{ fontSize: 9 }}>Lab Batch {batchKey}</span>
                                    {!isLabTeacher && batchData?.status === 'SUBMITTED' && (
                                      <span className="badge bg-success" style={{ fontSize: 9 }}>✓ Submitted</span>
                                    )}
                                  </div>
                                  {/* "Entered by" attribution — visible to Course Teacher and Evaluator */}
                                  {!isLabTeacher && batchOwnerName && (
                                    <div className="text-secondary small mb-1" style={{ fontSize: 11, fontStyle: 'italic' }}>
                                      Entered by <strong>{batchOwnerName}</strong> (Batch {batchKey})
                                      {isBatchLocked && <span className="ms-1 badge bg-warning text-dark" style={{ fontSize: 9 }}>🔒 Read-only</span>}
                                    </div>
                                  )}
                                  {batchData?.fileName ? (
                                    <div className="text-success fw-bold font-mono-ppsu mb-1 text-truncate">✓ {batchData.fileName}</div>
                                  ) : (
                                    <div className="text-muted mb-1" style={{ fontSize: 11 }}>✗ Not uploaded yet</div>
                                  )}
                                </div>
                                <div className="d-flex gap-1 mt-2">
                                  {batchData?.fileName ? (
                                    <>
                                      <Button size="sm" variant="outline-info" style={{ fontSize: 11, padding: '2px 8px' }} onClick={() => setViewingDoc({ title: `Attendance Register — Batch ${batchKey}`, fileName: batchData.fileName, fileUrl: batchData.fileUrl })}>
                                        👁️ View
                                      </Button>
                                      {!isLocked && !isBatchLocked && ((isLabTeacher && access?.batch === batchKey) || (!isLabTeacher && access?.mode === 'OWNER')) && (
                                        <Button size="sm" variant="outline-danger" style={{ fontSize: 11, padding: '2px 8px' }}
                                          disabled={removingItem === 14}
                                          onClick={() => handleRemove(14)}>
                                          {removingItem === 14 ? (
                                            <Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} />
                                          ) : 'Remove'}
                                        </Button>
                                      )}
                                    </>
                                  ) : (
                                    !isLocked && !isBatchLocked && (isLabTeacher ? access?.batch === batchKey : true) && (
                                      <label className="btn btn-outline-secondary btn-sm m-0" style={{ fontSize: 11, padding: '2px 8px', cursor: 'pointer' }}>
                                        Upload Register
                                        <input type="file" className="d-none" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(14, 'Attendance Register', f); e.currentTarget.value = ''; }} />
                                      </label>
                                    )
                                  )}
                                </div>
                              </div>
                            </Col>
                          );
                        })}
                      </Row>
                    </div>
                  );
                })()}

                {/* Item 15: University Exam Sub-uploads & Grade Sheet Result Analysis */}
                {isUniv && !isRestricted && (
                  <div className="mt-3 ps-4 border-start border-2 border-warning ms-2 w-100">
                    <div className="small text-secondary mb-2 fw-semibold">3 Compulsory Sub-uploads Required:</div>
                    <Row className="g-2 small mb-3">
                      {/* (a) Question Paper — unchanged generic card */}
                      {(() => {
                        const sub = { key: 'questionPaper', label: '(a) Question Paper' };
                        const subData = getSubItems(15)?.[sub.key];
                        const isSubLockedByCoord = dbItem.isCoordinatorShared;
                        return (
                          <Col xs={12} md={6} key={sub.key}>
                            <div className="p-2 bg-light rounded border h-100 d-flex flex-column justify-content-between">
                              <div>
                                <div className="fw-bold mb-1">
                                  {sub.label}
                                  {isSubLockedByCoord && (
                                    <span className="ms-2 badge bg-secondary" style={{ fontSize: 9 }}>Coordinator Upload</span>
                                  )}
                                </div>
                                {subData?.fileName ? (
                                  <div className="text-success fw-bold font-mono-ppsu mb-1 text-truncate">✓ {subData.fileName}</div>
                                ) : (
                                  <div className="text-muted mb-1" style={{ fontSize: 11 }}>
                                    {isSubLockedByCoord ? 'Not uploaded yet — pending Course Coordinator' : '✗ Not uploaded'}
                                  </div>
                                )}
                              </div>
                              <div className="d-flex gap-1 mt-2">
                                {subData?.fileName && (
                                  <Button size="sm" variant="outline-info" style={{ fontSize: 10, padding: '1px 6px' }} onClick={() => setViewingDoc({ title: `University Exam — ${sub.label}`, fileName: subData.fileName, fileUrl: subData.fileUrl })}>
                                    👁️ View
                                  </Button>
                                )}
                                {!isLocked && !isSubLockedByCoord && (
                                  <>
                                    <label className="btn btn-outline-secondary btn-sm p-0 px-1 m-0" style={{ fontSize: 10 }}>
                                      {subData?.fileName ? 'Replace' : 'Upload Document'}
                                      <input type="file" className="d-none" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUnivSubUpload('questionPaper', f); }} />
                                    </label>
                                    {subData?.fileName && (
                                      <Button size="sm" variant="outline-danger" style={{ fontSize: 10, padding: '1px 6px' }}
                                        disabled={removingItem === 'univ-questionPaper'}
                                        onClick={() => handleUnivSubUpload('questionPaper', undefined)}>
                                        {removingItem === 'univ-questionPaper' ? (
                                          <Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} />
                                        ) : 'Remove'}
                                      </Button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          </Col>
                        );
                      })()}

                      {/* (b) Grade Sheet — bespoke card with Convert to Excel */}
                      {(() => {
                        const subs15 = getSubItems(15) || {};
                        const gradeSheetData = subs15.gradeSheet;
                        const excelData = subs15.gradeSheetExcel;
                        return (
                          <Col xs={12} md={6}>
                            <div className="p-2 bg-light rounded border h-100 d-flex flex-column">
                              <div className="fw-bold mb-1">(b) Grade Sheet</div>
                              <Form.Check type="switch" className="small mb-2" label="This course has a separate practical grade" checked={hasSeparatePracticalGrade} disabled={isLocked} onChange={(e) => handleTogglePracticalGrade(e.target.checked)} />

                              {!isLocked && (
                                <div className="mb-2">
                                  <Button size="sm" variant="outline-success" className="w-100" style={{ fontSize: 11 }} onClick={handleDownloadUnivGradeSheetTemplate}>
                                    ⬇ Download Grade Sheet Template.csv
                                  </Button>
                                </div>
                              )}

                              {/* Original Upload section */}
                              <div className="mb-2">
                                <div className="small text-muted fw-semibold mb-1" style={{ fontSize: 10 }}>📎 Original Upload</div>
                                {gradeSheetData?.fileName ? (
                                  <div className="text-success fw-bold font-mono-ppsu mb-1 text-truncate" style={{ fontSize: 11 }}>✓ {gradeSheetData.fileName}</div>
                                ) : (
                                  <div className="text-muted" style={{ fontSize: 11 }}>✗ Not uploaded</div>
                                )}
                                <div className="d-flex gap-1 mt-1 flex-wrap">
                                  {gradeSheetData?.fileName && (
                                    <Button size="sm" variant="outline-info" style={{ fontSize: 10, padding: '1px 6px' }} onClick={() => setViewingDoc({ title: 'University Exam — (b) Grade Sheet', fileName: gradeSheetData.fileName, fileUrl: gradeSheetData.fileUrl })}>
                                      👁️ View
                                    </Button>
                                  )}
                                  {!isLocked && (
                                    <label className="btn btn-outline-secondary btn-sm p-0 px-1 m-0" style={{ fontSize: 10 }}>
                                      {gradeSheetData?.fileName ? 'Replace' : 'Upload Document'}
                                      <input type="file" className="d-none" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUnivSubUpload('gradeSheet', f); }} />
                                    </label>
                                  )}
                                  {!isLocked && gradeSheetData?.fileName && (
                                    <Button size="sm" variant="outline-danger" style={{ fontSize: 10, padding: '1px 6px' }}
                                      disabled={removingItem === 'univ-gradeSheet'}
                                      onClick={() => handleUnivSubUpload('gradeSheet', undefined)}>
                                      {removingItem === 'univ-gradeSheet' ? (
                                        <Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} />
                                      ) : 'Remove'}
                                    </Button>
                                  )}
                                </div>
                              </div>

                              {/* Excel Version section */}
                              <div className="border-top pt-2 mt-auto">
                                <div className="small text-muted fw-semibold mb-1" style={{ fontSize: 10 }}>📊 Excel Version (.xlsx)</div>
                                {excelData?.fileName ? (
                                  <>
                                    <div className="text-success fw-bold font-mono-ppsu mb-1 text-truncate" style={{ fontSize: 11 }}>✓ {excelData.fileName}</div>
                                    {excelData.isPdfTemplate && (
                                      <div className="text-warning small mb-1" style={{ fontSize: 10 }}>⚠️ Template generated from PDF — please fill in grade data.</div>
                                    )}
                                    <div className="d-flex gap-1 flex-wrap">
                                      <Button size="sm" variant="outline-success" style={{ fontSize: 10, padding: '1px 6px' }} onClick={() => openExcelPreviewModal(excelData)}>
                                        📋 Preview Excel
                                      </Button>
                                      <a href={excelData.fileUrl} download={excelData.fileName} className="btn btn-outline-primary btn-sm p-0 px-1" style={{ fontSize: 10 }}>
                                        ⬇ Download .xlsx
                                      </a>
                                      {!isLocked && (
                                        <Button size="sm" variant="outline-danger" style={{ fontSize: 10, padding: '1px 6px' }}
                                          disabled={removingItem === 'univ-gradeSheetExcel'}
                                          onClick={handleRemoveGradeSheetExcel}>
                                          {removingItem === 'univ-gradeSheetExcel' ? (
                                            <Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} />
                                          ) : 'Remove'}
                                        </Button>
                                      )}
                                    </div>
                                  </>
                                ) : (
                                  <div className="d-flex flex-column gap-1">
                                    <div className="text-muted" style={{ fontSize: 10 }}>No Excel version yet.</div>
                                    {!isLocked && (
                                      <label className="btn btn-outline-success btn-sm p-0 px-2 m-0 align-self-start" style={{ fontSize: 10 }}>
                                        {gradeSheetConvertLoading ? (
                                          <><Spinner animation="border" size="sm" className="me-1" style={{ width: 10, height: 10, borderWidth: 2 }} />Converting…</>
                                        ) : '📊 Upload & Convert to Excel'}
                                        <input type="file" accept=".csv,.txt,.pdf,application/pdf,text/csv,text/plain" className="d-none" disabled={gradeSheetConvertLoading} onChange={(e) => { const f = e.target.files?.[0]; if (f) handleGradeSheetConvertToExcel(f); }} />
                                      </label>
                                    )}
                                    <div className="text-muted" style={{ fontSize: 9 }}>Accepts CSV (auto-converts) or PDF (generates template)</div>
                                  </div>
                                )}
                              </div>
                            </div>
                          </Col>
                        );
                      })()}
                    </Row>
                  </div>
                )}

                {/* Item 15(c): University Exam Result Analysis */}
                {isUniv && !isRestricted && (() => {
                  const subs = getSubItems(15) || { gradeSheet: null, students: [], hasSeparatePracticalGrade: false };
                  const storedStudents = Array.isArray(subs.students) ? subs.students.filter(Boolean) : [];
                  const rows = getStudentList().map((student: any) => {
                    const found = storedStudents.find((entry: any) => entry && (entry.studentId === student.id || entry.id === student.id || (entry.enrolmentNumber && entry.enrolmentNumber === student.enrolmentNumber)));
                    return { ...student, ...(found || {}) };
                  });
                  const grades = ['F', 'P', 'C', 'B', 'B+', 'A', 'A+', 'O'];
                  const theoryCounts = grades.map((g) => rows.filter((r: any) => r.theoryGrade === g).length);
                  const practicalCounts = grades.map((g) => rows.filter((r: any) => r.practicalGrade === g).length);

                  const renderGradeDistributionChart = (title: string, counts: number[], barColor: string) => {
                    const maxVal = Math.max(...counts, 1);
                    const total = counts.reduce((a, b) => a + b, 0);
                    return (
                      <Card className="border shadow-sm h-100">
                        <Card.Header className="bg-light py-2 border-bottom d-flex align-items-center justify-content-between">
                          <span className="fw-bold text-navy-900 small">📊 {title}</span>
                          <span className="badge bg-secondary font-mono-ppsu" style={{ fontSize: 10 }}>Total: {total}</span>
                        </Card.Header>
                        <Card.Body className="p-3 d-flex flex-column justify-content-between">
                          <div className="d-flex align-items-end gap-2 pt-4 pb-2 px-2 border-bottom" style={{ height: 130 }}>
                            {grades.map((g, idx) => {
                              const cnt = counts[idx];
                              const barPct = Math.max(8, Math.round((cnt / maxVal) * 75));
                              return (
                                <div key={g} className="d-flex flex-column align-items-center flex-fill h-100 justify-content-end">
                                  <div className="fw-bold font-mono-ppsu text-primary mb-1" style={{ fontSize: 11 }}>
                                    {cnt}
                                  </div>
                                  <div
                                    className="rounded-top shadow-sm"
                                    style={{
                                      height: `${barPct}%`,
                                      width: '70%',
                                      backgroundColor: cnt > 0 ? barColor : '#cbd5e1',
                                      minHeight: '4px'
                                    }}
                                    title={`${g}: ${cnt} students`}
                                  />
                                </div>
                              );
                            })}
                          </div>
                          <div className="d-flex gap-2 pt-2 px-2">
                            {grades.map((g) => (
                              <div key={g} className="flex-fill text-center fw-bold text-dark" style={{ fontSize: 10 }}>
                                {g}
                              </div>
                            ))}
                          </div>
                        </Card.Body>
                      </Card>
                    );
                  };

                  return (
                    <div className="mt-3 ps-4 border-start border-2 border-warning ms-2 w-100">
                      <div className="d-flex align-items-center justify-content-between mb-2 flex-wrap gap-2">
                        <span className="small fw-bold text-secondary">(c) Grade Sheet & Result Analysis</span>
                        {!isLocked && (
                          <div className="d-flex align-items-center gap-2">
                            <Button size="sm" variant="outline-success" style={{ fontSize: 11 }} onClick={handleDownloadUnivGradeSheetTemplate}>
                              ⬇ Download Grade Sheet Template.csv
                            </Button>
                            <label className="btn btn-outline-primary btn-sm m-0" style={{ fontSize: 11, cursor: 'pointer' }}>
                              📤 Upload Grade Sheet CSV
                              <input type="file" accept=".csv,.txt" className="d-none" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleGradeSheetConvertToExcel(f); e.currentTarget.value = ''; }} />
                            </label>
                          </div>
                        )}
                      </div>
                      {!rows.length ? (
                        <div className="alert alert-info small">Student rows will appear automatically from Item 4.</div>
                      ) : (
                        <div className="table-responsive border rounded mb-3 shadow-sm">
                          <Table bordered hover size="sm" className="small mb-0 align-middle">
                            <thead className="bg-light">
                              <tr>
                                <th style={{ width: 40 }}>#</th>
                                <th>Enrolment Number</th>
                                <th>Student Name</th>
                                <th>Theory Grade</th>
                                {hasSeparatePracticalGrade && <th>Practical Grade</th>}
                              </tr>
                            </thead>
                            <tbody>
                              {rows.map((row: any, idx: number) => (
                                <tr key={row.id}>
                                  <td className="text-muted font-mono-ppsu">{idx + 1}</td>
                                  <td className="font-mono-ppsu">{row.enrolmentNumber}</td>
                                  <td className="fw-semibold">{row.name}</td>
                                  <td>
                                    <Form.Select size="sm" value={row.theoryGrade || ''} disabled={isLocked} onChange={(e) => handleGradeChange(row.id, 'theoryGrade', e.target.value)}>
                                      <option value="">Select Grade</option>
                                      {grades.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
                                    </Form.Select>
                                  </td>
                                  {hasSeparatePracticalGrade && (
                                    <td>
                                      <Form.Select size="sm" value={row.practicalGrade || ''} disabled={isLocked} onChange={(e) => handleGradeChange(row.id, 'practicalGrade', e.target.value)}>
                                        <option value="">Select Grade</option>
                                        {grades.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
                                      </Form.Select>
                                    </td>
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </Table>
                        </div>
                      )}
                      <Row className="g-3 mt-1 small">
                        <Col md={hasSeparatePracticalGrade ? 6 : 12}>
                          {renderGradeDistributionChart('Theory Grade Distribution', theoryCounts, '#1E3A8A')}
                        </Col>
                        {hasSeparatePracticalGrade && (
                          <Col md={6}>
                            {renderGradeDistributionChart('Practical Grade Distribution', practicalCounts, '#0D9488')}
                          </Col>
                        )}
                      </Row>
                    </div>
                  );
                })()}

                {/* Item 18: Action to be taken for next year based on CO Attainment (School Dropdown & Coordinator Upload) */}
                {item.index === 18 && !isRestricted && (() => {
                  const selectedSchoolCode = getSubItems(18)?.school || courseFile.school || 'SOE';
                  const schoolLabel = SCHOOL_LABELS[selectedSchoolCode] || selectedSchoolCode;

                  return (
                    <div className="mt-3 ps-4 border-start border-2 border-secondary ms-2 w-100">
                      <div className="p-3 bg-light rounded border">
                        <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
                          <div className="fw-bold small text-navy-900">
                            Select School for CO Attainment Action Plan
                          </div>
                          <span className="badge bg-secondary" style={{ fontSize: 9 }}>Coordinator Upload</span>
                        </div>

                        <Form.Group className="mb-3" style={{ maxWidth: 320 }}>
                          <Form.Label className="small text-secondary fw-semibold">School Scope</Form.Label>
                          <Form.Select
                            size="sm"
                            value={selectedSchoolCode}
                            disabled={true}
                          >
                            <option value="SOE">SOE (School of Engineering)</option>
                            <option value="IDS">IDS</option>
                            <option value="ICA">ICA</option>
                          </Form.Select>
                        </Form.Group>

                        <div className="p-2 bg-white rounded border d-flex align-items-center justify-content-between flex-wrap gap-2">
                          <div>
                            <div className="fw-bold small text-dark">
                              Action Plan Document — {schoolLabel}
                            </div>
                            {dbItem.fileName || dbItem.sharedFileName ? (
                              <div className="text-success fw-bold font-mono-ppsu small">
                                ✓ {dbItem.fileName || dbItem.sharedFileName}
                              </div>
                            ) : (
                              <div className="text-muted small">
                                ⏳ Not uploaded yet — pending Course Coordinator (Locked)
                              </div>
                            )}
                          </div>

                          {(dbItem.fileName || dbItem.sharedFileName) && (
                            <Button
                              size="sm"
                              variant="outline-info"
                              style={{ fontSize: 11, padding: '2px 8px' }}
                              onClick={() => setViewingDoc({ title: `Item 18 Action Plan — ${schoolLabel}`, fileName: dbItem.fileName || dbItem.sharedFileName || 'Action_Plan.pdf', fileUrl: dbItem.fileUrl || dbItem.sharedFileUrl })}
                            >
                              👁️ View Document
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}
                {/* Item 19: Lecture Notes Multi-document Upload */}
                {item.index === 19 && !isRestricted && (() => {
                  const subs = getSubItems(19) || {};
                  let docs = Array.isArray(subs.documents) ? subs.documents : [];
                  if (docs.length === 0 && dbItem.fileName && dbItem.fileUrl) {
                    docs = [{
                      id: 'doc-legacy',
                      name: 'Lecture Notes Document',
                      fileName: dbItem.fileName,
                      fileUrl: dbItem.fileUrl,
                      fileType: dbItem.fileName.split('.').pop()?.toUpperCase() || 'PDF',
                      uploadDate: dbItem.updatedAt ? new Date(dbItem.updatedAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]
                    }];
                  }

                  return (
                    <div className="mt-3 ps-4 border-start border-2 border-primary ms-2 w-100">
                      <div className="d-flex align-items-center justify-content-between mb-3 flex-wrap gap-2">
                        <div>
                          <h6 className="fw-bold text-navy-900 mb-1">
                            📚 Lecture Notes (Multiple Modules / Topics)
                          </h6>
                          <p className="text-muted small mb-0">
                            Upload lecture notes broken down by module or topic (e.g., Module 1, Unit 3 - Recursion, Chapter 4 Notes, etc.).
                          </p>
                        </div>
                        {!isLocked && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setItem19DocName('');
                              setItem19DocFile(null);
                              setItem19ModalOpen(true);
                            }}
                          >
                            + Add Document
                          </Button>
                        )}
                      </div>

                      {docs.length === 0 ? (
                        <div className="alert alert-info small py-3 mb-0">
                          ℹ️ No lecture notes added yet. Click <strong>"+ Add Document"</strong> to upload notes for your course.
                        </div>
                      ) : (
                        <Row className="g-3">
                          {docs.map((doc: any) => (
                            <Col xs={12} md={6} lg={4} key={doc.id}>
                              <Card className="h-100 border shadow-sm">
                                <Card.Header className="bg-light py-2 d-flex align-items-center justify-content-between">
                                  <span className="fw-bold text-navy-900 text-truncate small" title={doc.name}>
                                    📄 {doc.name}
                                  </span>
                                  <Badge bg="secondary" style={{ fontSize: 9 }}>
                                    {doc.fileType || 'PDF'}
                                  </Badge>
                                </Card.Header>
                                <Card.Body className="p-3 d-flex flex-column justify-content-between">
                                  <div>
                                    <div className="text-success fw-bold font-mono-ppsu small text-truncate mb-1" title={doc.fileName}>
                                      ✓ {doc.fileName}
                                    </div>
                                    <div className="text-muted" style={{ fontSize: 10 }}>
                                      Uploaded: {doc.uploadDate || '—'}
                                    </div>
                                  </div>
                                  <div className="d-flex gap-1 mt-3">
                                    <Button
                                      variant="outline-info"
                                      size="sm"
                                      style={{ fontSize: 11, padding: '2px 8px' }}
                                      onClick={() => setViewingDoc({ title: doc.name, fileName: doc.fileName, fileUrl: doc.fileUrl })}
                                    >
                                      👁️ View
                                    </Button>
                                    {!isLocked && (
                                      <>
                                        <label className="btn btn-outline-secondary btn-sm m-0" style={{ fontSize: 11, padding: '2px 8px', cursor: 'pointer' }}>
                                          Replace
                                          <input
                                            type="file"
                                            className="d-none"
                                            onChange={(e) => {
                                              const f = e.target.files?.[0];
                                              if (f) handleReplaceItem19Doc(doc.id, f);
                                              e.currentTarget.value = '';
                                            }}
                                          />
                                        </label>
                                        <Button
                                          variant="outline-danger"
                                          size="sm"
                                          style={{ fontSize: 11, padding: '2px 8px' }}
                                          disabled={removingItem === `item19-${doc.id}`}
                                          onClick={() => handleRemoveItem19Doc(doc.id)}
                                        >
                                          {removingItem === `item19-${doc.id}` ? (
                                            <><Spinner animation="border" size="sm" style={{ width: 10, height: 10, borderWidth: 2 }} className="me-1" /><span>Removing...</span></>
                                          ) : 'Remove'}
                                        </Button>
                                      </>
                                    )}
                                  </div>
                                </Card.Body>
                              </Card>
                            </Col>
                          ))}
                        </Row>
                      )}
                    </div>
                  );
                })()}

              </div>
            );
          })}
        </div>

        {/* SECTION 5: ERP Note */}
        <div className="p-3 bg-light border-top text-center text-muted small fw-bold">
          **Note: All related relevant documents to be attached should be fetched from ERP.
        </div>
      </div>

      {/* SECTION 7: Faculty Submission Gate & Declaration */}
      {!isLocked && !isLabTeacher && (() => {
        const item1Doc = checklist.find((c) => c.itemIndex === 1);
        let parsedItem1: any = {};
        try { if (item1Doc?.subItemsJson) parsedItem1 = JSON.parse(item1Doc.subItemsJson); } catch (e) {}
        // Item 1 is complete if the coordinator uploaded it as a whole (coordinatorUploaded flag)
        // OR if all five sub-documents (vision/mission/peo/pso/po) are individually uploaded.
        const item1Done = Boolean(
          item1Doc?.coordinatorUploaded ||
          item1Doc?.sharedStatus === 'UPLOADED' ||
          item1Doc?.fileName ||
          (['vision', 'mission', 'deptVision', 'deptMission', 'peo', 'pso', 'po'].every(k => parsedItem1[k]?.textContent?.trim())) ||
          (parsedItem1.vision?.fileName && parsedItem1.mission?.fileName && parsedItem1.deptVision?.fileName && parsedItem1.deptMission?.fileName && parsedItem1.peo?.fileName && parsedItem1.pso?.fileName && parsedItem1.po?.fileName)
        );
        const item18Doc = checklist.find((c) => c.itemIndex === 18);
        // Item 18 is complete if coordinator uploaded it (coordinatorUploaded flag, sharedStatus, or fileName)
        const item18Done = Boolean(
          item18Doc?.coordinatorUploaded ||
          item18Doc?.sharedStatus === 'UPLOADED' ||
          item18Doc?.status === 'UPLOADED' ||
          item18Doc?.fileName
        );
        const isCoordinatorReady = item1Done && item18Done;
        const missingRequiredItems = REQUIRED_ITEM_INDICES.filter((idx) => {
          if (SHARED_COORDINATOR_ITEMS.includes(idx) || idx === 5) return false;
          return !isItemComplete(idx);
        });
        // Faculty items being complete is sufficient to enable the Submit button.
        // The API will validate coordinator shared docs server-side and return a clear error.
        const isAllReady = missingRequiredItems.length === 0;

        return (
          <Card className="card-custom border-0 shadow-sm mb-4">
            <Card.Header className="bg-white py-3 border-bottom">
              <h5 className="fw-bold text-navy-900 mb-0">Faculty Declaration &amp; Multi-Role Submission Gate</h5>
            </Card.Header>
            <Card.Body>
              {/* Multi-Role Readiness Breakdown */}
              <div className="p-3 bg-light rounded border mb-3">
                <h6 className="fw-bold text-navy-900 mb-2" style={{ fontSize: 13 }}>Multi-Role Contribution Completion Status:</h6>
                <div className="d-flex flex-wrap gap-3 small">
                  <div className="d-flex align-items-center gap-1.5">
                    <span>👨‍🏫 Required Items:</span>
                    <Badge bg={missingRequiredItems.length === 0 ? 'success' : 'warning'} text={missingRequiredItems.length === 0 ? 'white' : 'dark'}>
                      {missingRequiredItems.length === 0
                        ? `✓ All required items complete (${REQUIRED_ITEM_INDICES.length}/${REQUIRED_ITEM_INDICES.length})`
                        : `${REQUIRED_ITEM_INDICES.length - missingRequiredItems.length}/${REQUIRED_ITEM_INDICES.length} complete — ${missingRequiredItems.length} remaining`}
                    </Badge>
                  </div>
                  <div className="d-flex align-items-center gap-1.5">
                    <span>📋 Course Coordinator Shared Docs:</span>
                    <Badge bg={isCoordinatorReady ? 'success' : 'warning'} text={isCoordinatorReady ? 'white' : 'dark'}>
                      {isCoordinatorReady ? '✓ Complete (Items 1 & 18 Uploaded)' : '⏳ Pending Coordinator (Items 1 & 18)'}
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="mb-3 p-3 rounded" style={{ background: '#fff8e6', borderLeft: '4px solid #f59e0b', boxShadow: '0 2px 6px rgba(245,158,11,0.1)' }}>
                <Form.Check
                  type="checkbox"
                  id="chk-faculty-declaration"
                  label={
                    <span className="fw-bold text-dark" style={{ fontSize: '0.95rem' }}>
                      I confirm all the documents uploaded are correct and relevant as required. <span className="text-danger fw-bold">*</span>
                    </span>
                  }
                  checked={facultyConfirmed}
                  onChange={(e) => setFacultyConfirmed(e.target.checked)}
                  style={{ transform: 'scale(1.1)', transformOrigin: 'left center' }}
                />
              </div>

              <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 pt-2 border-top">
                <div className="small text-secondary">
                  {missingRequiredItems.length > 0
                    ? `⚠️ ${missingRequiredItems.length} required item(s) still incomplete: ${missingRequiredItems.map((idx) => `Item ${idx}`).join(', ')}.`
                    : !isCoordinatorReady
                    ? '✓ Your required items are complete. Note: Coordinator shared docs (Items 1 & 18) are pending — you can submit now and the coordinator can upload them separately.'
                    : '✓ All required items complete. Ready to submit.'}
                </div>

                <div className="d-flex align-items-center gap-2 flex-wrap">
                  <Link
                    href={`/faculty/course-files/${courseFileId}/preview`}
                    target="_blank"
                    className="btn btn-warning px-3 py-2 fw-bold d-inline-flex align-items-center gap-1 shadow-sm"
                  >
                    👁️ Preview Merged Course File
                  </Link>
                  {courseFile?.status !== 'DRAFT' && (
                    <Link
                      href={`/coordinator/review/${courseFileId}`}
                      className="btn btn-outline-primary px-3 py-2 fw-bold d-inline-flex align-items-center gap-1 shadow-sm"
                    >
                      📝 Evaluation & Scoring Sheet
                    </Link>
                  )}
                  <Button
                    id="btn-submit-checklist"
                    className="btn-ppsu-accent px-4 py-2"
                    disabled={!isAllReady || !facultyConfirmed || submitLoading || courseFile?.status === 'SUBMITTED' || courseFile?.status === 'APPROVED' || courseFile?.status === 'UNDER_REVIEW'}
                    onClick={handleSubmit}
                  >
                    {submitLoading
                      ? <><Spinner animation="border" size="sm" className="me-2" />Submitting…</>
                      : courseFile.status === 'NEEDS_REVISION' ? 'Resubmit for Review' : 'Submit for Review'}
                  </Button>
                </div>
              </div>
            </Card.Body>
          </Card>
        );
      })()}

      {/* Lab Teacher Submission Gate */}
      {isLabTeacher && (
        <Card className="card-custom border-0 shadow-sm mb-4" style={{ background: '#f0fdf4', borderLeft: '4px solid #16a34a' }}>
          <Card.Header className="bg-transparent py-3 border-bottom d-flex align-items-center justify-content-between flex-wrap gap-2">
            <h5 className="fw-bold text-success mb-0">
              {isBatchSubmitted ? `✓ Batch ${access.batch} Lab Teacher Submission Gate — SUBMITTED` : `Batch ${access.batch} Lab Teacher Submission Gate`}
            </h5>
            {isBatchSubmitted && <Badge bg="success" className="px-3 py-2">✓ Submitted to Course Teacher</Badge>}
          </Card.Header>
          <Card.Body>
            {isBatchSubmitted ? (
              <div className="p-3 bg-white rounded border d-flex align-items-center justify-content-between flex-wrap gap-2">
                <div className="small text-secondary">
                  All assigned lab items (Items 2, 4, 7, 8, 19) are complete and locked for Batch {access.batch}. Your lab data has been submitted to the Course Teacher.
                </div>
                <Button variant="success" disabled size="sm" className="fw-bold px-3 py-2">
                  ✓ Submitted
                </Button>
              </div>
            ) : (
              <>
                <div className="mb-3 p-3 rounded" style={{ background: '#fff8e6', borderLeft: '4px solid #f59e0b', boxShadow: '0 2px 6px rgba(245,158,11,0.1)' }}>
                  <Form.Check
                    type="checkbox"
                    id="chk-lab-teacher-declaration"
                    label={
                      <span className="fw-bold text-dark" style={{ fontSize: '0.95rem' }}>
                        I confirm all required documents are uploaded correctly <span className="text-danger fw-bold">*</span>
                      </span>
                    }
                    checked={labTeacherDeclared}
                    onChange={(e) => setLabTeacherDeclared(e.target.checked)}
                    style={{ transform: 'scale(1.1)', transformOrigin: 'left center' }}
                  />
                </div>
                <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 pt-2 border-top">
                  <div className="small text-secondary">
                    <span className="fw-bold text-dark font-mono-ppsu">{completedCount}/{checklistTotal}</span> assigned lab items completed.
                  </div>
                  <Button
                    id="btn-submit-lab-batch-bottom"
                    variant="success"
                    className="px-4 py-2 fw-bold"
                    disabled={isLocked || submitLoading || !labTeacherDeclared}
                    onClick={handleLabTeacherSubmit}
                  >
                    {submitLoading
                      ? <><Spinner animation="border" size="sm" className="me-2" />Submitting…</>
                      : `✓ Submit Batch ${access.batch} Data`}
                  </Button>
                </div>
              </>
            )}
          </Card.Body>
        </Card>
      )}

      {/* REAL DOCUMENT PREVIEW MODAL (Section 19 Real View Action) */}
      <Modal show={viewingDoc !== null} onHide={() => setViewingDoc(null)} size="xl" centered>
        <Modal.Header closeButton className="bg-navy-900 text-white py-2">
          <Modal.Title className="h6 fw-bold mb-0">Document Inspection Viewer — {viewingDoc?.title}</Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3 bg-light">
          <div className="d-flex justify-content-between align-items-center mb-2 px-1">
            <div>
              <strong className="font-mono-ppsu text-primary">{viewingDoc?.fileName}</strong>
              <span className="text-muted small ms-2">· Verified Document Inspection</span>
            </div>
            <a
              href={getDisplayFileUrl(viewingDoc?.fileUrl, true, viewingDoc?.fileName) || SAMPLE_PDF_DATA_URL}
              download={viewingDoc?.fileName || 'document.pdf'}
              className="btn btn-outline-primary btn-sm"
            >
              ⬇ Download Original File
            </a>
          </div>

          {(() => {
            let rawUrl = (viewingDoc?.fileUrl && viewingDoc.fileUrl.trim()) ? viewingDoc.fileUrl.trim() : SAMPLE_PDF_DATA_URL;
            if (rawUrl.startsWith('pdf;base64,')) rawUrl = 'data:application/' + rawUrl;
            else if (rawUrl.startsWith('base64,')) rawUrl = 'data:application/pdf;' + rawUrl;
            const url = getDisplayFileUrl(rawUrl, false, viewingDoc?.fileName);
            const isImage = viewingDoc?.fileName?.match(/\.(png|jpg|jpeg|gif|webp)$/i) || url.startsWith('data:image/');
            const isCsv = viewingDoc?.fileName?.match(/\.(csv|txt)$/i) || (url.includes('data:text/csv') || url.includes('data:text/plain') || url.includes('data:application/vnd.ms-excel'));

            if (isImage) {
              return (
                <div className="text-center p-3 bg-white rounded border shadow-sm" style={{ minHeight: '480px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <img
                    src={url}
                    alt={viewingDoc?.fileName}
                    style={{ maxWidth: '100%', maxHeight: '520px', objectFit: 'contain', borderRadius: '6px' }}
                  />
                </div>
              );
            }

            if (isCsv) {
              const parseCsvContent = (rawUrl?: string): string[][] => {
                if (!rawUrl) return [];
                try {
                  let text = '';
                  if (rawUrl.startsWith('data:')) {
                    const b64Idx = rawUrl.indexOf(';base64,');
                    if (b64Idx !== -1) {
                      text = atob(rawUrl.slice(b64Idx + 8));
                    } else {
                      const cIdx = rawUrl.indexOf(',');
                      if (cIdx !== -1) text = decodeURIComponent(rawUrl.slice(cIdx + 1));
                    }
                  } else if (rawUrl.includes(',') || rawUrl.includes('\n')) {
                    text = rawUrl;
                  }

                  if (text) {
                    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
                    return lines.map(line => {
                      const row: string[] = [];
                      let cur = '';
                      let inQ = false;
                      for (let i = 0; i < line.length; i++) {
                        const char = line[i];
                        if (char === '"') inQ = !inQ;
                        else if (char === ',' && !inQ) { row.push(cur.trim()); cur = ''; }
                        else cur += char;
                      }
                      row.push(cur.trim());
                      return row;
                    });
                  }
                } catch (e) {
                  console.error('CSV Parse Error:', e);
                }
                return [];
              };

              const parsedRows = parseCsvContent(viewingDoc?.fileUrl);
              const studentFallback = (parsedRows.length === 0 && (viewingDoc?.title?.includes('Student') || viewingDoc?.fileName?.includes('student')))
                ? getStudentList()
                : null;

              return (
                <div className="bg-white rounded border p-3 shadow-sm" style={{ minHeight: '480px' }}>
                  <div className="d-flex align-items-center justify-content-between mb-3 border-bottom pb-2">
                    <h6 className="fw-bold text-primary mb-0 d-flex align-items-center gap-2">
                      <span>📊 CSV Table Data Preview</span>
                      {parsedRows.length > 0 && <span className="badge bg-primary font-mono-ppsu">{parsedRows.length - 1} Rows</span>}
                    </h6>
                    <span className="small text-muted font-mono-ppsu">{viewingDoc?.fileName}</span>
                  </div>

                  {parsedRows.length > 0 ? (
                    <div className="table-responsive" style={{ maxHeight: '420px', overflowY: 'auto' }}>
                      <Table bordered hover striped size="sm" className="small align-middle text-center mb-0">
                        <thead className="bg-light sticky-top">
                          <tr>
                            {parsedRows[0].map((headerCol, hIdx) => (
                              <th key={hIdx} className="bg-light fw-bold text-navy-900 border-bottom border-2">{headerCol}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {parsedRows.slice(1).map((rowItems, rIdx) => (
                            <tr key={rIdx}>
                              {rowItems.map((cellVal, cIdx) => (
                                <td key={cIdx} className={cIdx === 0 ? 'fw-semibold text-start' : 'font-mono-ppsu'}>{cellVal}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>
                  ) : studentFallback && studentFallback.length > 0 ? (
                    <div className="table-responsive" style={{ maxHeight: '420px', overflowY: 'auto' }}>
                      <Table bordered hover striped size="sm" className="small align-middle text-center mb-0">
                        <thead className="bg-light sticky-top">
                          <tr>
                            <th style={{ width: '60px' }}>Sr No</th>
                            <th className="text-start">Student Name</th>
                            <th>Enrolment Number</th>
                            <th>Batch</th>
                          </tr>
                        </thead>
                        <tbody>
                          {studentFallback.map((s, idx) => (
                            <tr key={s.id || idx}>
                              <td className="fw-semibold">{idx + 1}</td>
                              <td className="text-start fw-semibold">{s.name}</td>
                              <td className="font-mono-ppsu">{s.enrolmentNumber}</td>
                              <td><span className="badge bg-secondary">{s.batch || 'A'}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>
                  ) : (
                    <div className="text-center py-5 text-muted">
                      <div className="fs-1 mb-2">📄</div>
                      <p className="fw-semibold mb-1">CSV file data is ready for inspection.</p>
                      <p className="small text-secondary mb-3 font-mono-ppsu">{viewingDoc?.fileName}</p>
                      {viewingDoc?.fileUrl && (
                        <a href={getDisplayFileUrl(viewingDoc.fileUrl, true, viewingDoc.fileName)} download={viewingDoc.fileName || 'data.csv'} className="btn btn-primary btn-sm px-3">
                          ⬇ Download CSV File
                        </a>
                      )}
                    </div>
                  )}
                </div>
              );
            }

            return (
              <div style={{ width: '100%', height: '540px' }} className="rounded border bg-white shadow-sm overflow-hidden">
                <iframe
                  src={url}
                  title={viewingDoc?.fileName || 'Document Preview'}
                  width="100%"
                  height="100%"
                  style={{ border: 'none' }}
                />
              </div>
            );
          })()}
        </Modal.Body>
        <Modal.Footer className="py-2">
          <Button variant="secondary" size="sm" onClick={() => setViewingDoc(null)}>Close Viewer</Button>
        </Modal.Footer>
      </Modal>

      {/* SECTION 1: Add Additional Document Modal */}
      <Modal show={activeIaItem !== null} onHide={() => setActiveIaItem(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title className="h6 fw-bold">Add Additional / Optional Document (IA {activeIaItem === 11 ? 1 : 2})</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Form.Group className="mb-3">
            <Form.Label className="small fw-semibold">Activity / Document Name</Form.Label>
            <Form.Control
              type="text"
              placeholder="Enter document or activity name"
              value={addDocName}
              onChange={(e) => setAddDocName(e.target.value)}
            />
          </Form.Group>
          <Form.Group className="mb-3">
            <Form.Label className="small fw-semibold">Upload File</Form.Label>
            <Form.Control
              type="file"
              onChange={(e: any) => setAddDocFile(e.target.files?.[0] || null)}
            />
          </Form.Group>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" size="sm" onClick={() => setActiveIaItem(null)}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={handleAddIaCustomDoc}>Add Document</Button>
        </Modal.Footer>
      </Modal>

      {/* Item 19 Lecture Notes Add Document Modal */}
      <Modal show={item19ModalOpen} onHide={() => setItem19ModalOpen(false)} centered>
        <Modal.Header closeButton>
          <Modal.Title className="h6 fw-bold">Add Document (Item 19 Lecture Notes)</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Form.Group className="mb-3">
            <Form.Label className="small fw-semibold">Document Name / Module / Topic</Form.Label>
            <Form.Control
              type="text"
              placeholder="e.g. Module 1, Unit 3 - Recursion, Chapter 4 Notes"
              value={item19DocName}
              onChange={(e) => setItem19DocName(e.target.value)}
            />
          </Form.Group>
          <Form.Group className="mb-3">
            <Form.Label className="small fw-semibold">Upload File</Form.Label>
            <Form.Control
              type="file"
              onChange={(e: any) => setItem19DocFile(e.target.files?.[0] || null)}
            />
          </Form.Group>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" size="sm" onClick={() => setItem19ModalOpen(false)}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={handleAddItem19Doc}>Add Document</Button>
        </Modal.Footer>
      </Modal>

      {/* SECTION 18: Dynamic Practical Columns Laboratory Rubrics Modal (Item 8) */}
      <Modal show={false && rubricsModalOpen} onHide={() => setRubricsModalOpen(false)} size="xl" centered>
        <Modal.Header closeButton>
          <Modal.Title className="h6 fw-bold">
            Practical Continuous Evaluation — Laboratory Rubrics (Item 8)
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="d-flex justify-content-between align-items-center mb-3">
            <span className="small text-muted fw-semibold">Practical Continuous Evaluation (20 Marks / Practical)</span>
            <Button
              variant="outline-primary"
              size="sm"
              onClick={() => {
                const nextP = `P-${practicalCols.length + 1}`;
                setPracticalCols([...practicalCols, nextP]);
                setRubricStudents(rubricStudents.map(s => ({
                  ...s,
                  scores: { ...s.scores, [nextP]: 18 }
                })));
              }}
            >
              + Add Practical Column
            </Button>
          </div>

          <div style={{ overflowX: 'auto', width: '100%' }} className="mb-3 border rounded">
            <Table bordered hover size="sm" className="small align-middle text-center mb-0" style={{ minWidth: 'max-content', tableLayout: 'fixed' }}>
              <thead className="bg-light">
                <tr>
                  <th style={{ width: '55px', minWidth: '55px' }}>Sr No</th>
                  <th style={{ width: '120px', minWidth: '120px' }}>Enrollment No.</th>
                  <th style={{ width: '180px', minWidth: '180px' }}>Name of Students</th>
                  {practicalCols.map((pCol, cIdx) => (
                    <th key={pCol} style={{ width: '65px', minWidth: '65px', maxWidth: '65px' }}>
                      <div className="d-flex align-items-center justify-content-center gap-1">
                        <span>{pCol}</span>
                        {practicalCols.length > 1 && (
                          <button
                            className="btn btn-link text-danger p-0 border-0"
                            style={{ fontSize: 11, lineHeight: 1 }}
                            title="Remove Practical Column"
                            onClick={() => {
                              const newCols = practicalCols.filter((_, i) => i !== cIdx);
                              setPracticalCols(newCols);
                            }}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                  <th className="bg-warning-subtle" style={{ width: '150px', minWidth: '150px' }}>Average (P-1 to {practicalCols[practicalCols.length - 1]}) Total (20 Marks)</th>
                </tr>
              </thead>
              <tbody>
                {rubricStudents.map((st, idx) => {
                  const sum = practicalCols.reduce((acc, p) => acc + (Number(st?.scores?.[p]) || 0), 0);
                  const avg = practicalCols.length > 0 ? Math.round(sum / practicalCols.length) : 0;
                  return (
                    <tr key={idx}>
                      <td style={{ width: '55px' }}>{idx + 1}</td>
                      <td style={{ width: '120px' }}>
                        <Form.Control type="text" size="sm" value={st.rollNo} onChange={(e) => { const copy = [...rubricStudents]; copy[idx].rollNo = e.target.value; setRubricStudents(copy); }} />
                      </td>
                      <td style={{ width: '180px' }}>
                        <Form.Control type="text" size="sm" value={st.name} onChange={(e) => { const copy = [...rubricStudents]; copy[idx].name = e.target.value; setRubricStudents(copy); }} />
                      </td>
                      {practicalCols.map((pCol) => (
                        <td key={pCol} style={{ width: '65px' }}>
                          <Form.Control
                            type="number"
                            min={0}
                            max={20}
                            size="sm"
                            className="text-center font-mono-ppsu px-1"
                            value={st.scores?.[pCol] ?? 0}
                            onChange={(e) => {
                              const copy = [...rubricStudents];
                              copy[idx].scores = { ...copy[idx].scores, [pCol]: parseInt(e.target.value) || 0 };
                              setRubricStudents(copy);
                            }}
                          />
                        </td>
                      ))}
                      <td className="fw-bold font-mono-ppsu text-primary bg-light" style={{ width: '150px' }}>{avg} / 20</td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>

          <Button variant="outline-secondary" size="sm" onClick={() => {
            const newScores: Record<string, number> = {};
            practicalCols.forEach(p => newScores[p] = 18);
            setRubricStudents([...rubricStudents, { rollNo: String(101 + rubricStudents.length), name: `Student ${rubricStudents.length + 1}`, scores: newScores }]);
          }}>
            + Add Student Row
          </Button>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" size="sm" onClick={() => setRubricsModalOpen(false)}>Cancel</Button>
          <Button variant="success" size="sm" onClick={handleSaveItem8Rubrics}>Save & Attach Marks Matrix</Button>
        </Modal.Footer>
      </Modal>

      {/* SECTION 17: Per-Experiment Continuous Evaluation Sheet Modal (Item 9) */}
      <Modal show={false && item9ModalOpen} onHide={() => setItem9ModalOpen(false)} size="xl" centered>
        <Modal.Header closeButton>
          <Modal.Title className="h6 fw-bold">
            Department of Computer Engineering — Laboratory Continuous Evaluation Sheet (Item 9)
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="d-flex justify-content-between align-items-center mb-3">
            <Tabs activeKey={activeExpTab} onSelect={(k) => k && setActiveExpTab(k)} className="mb-0 border-bottom-0">
              {experimentSheets.map((sheet, index) => (
                <Tab eventKey={sheet.id} title={`${sheet.expNo || `Exp ${index + 1}`}`} key={sheet.id} />
              ))}
            </Tabs>
            <Button
              variant="outline-primary"
              size="sm"
              onClick={() => {
                const newId = `exp-${Date.now()}`;
                const newSheet = {
                  id: newId,
                  labName: courseFile.courseTitle || 'Laboratory',
                  academicYear: courseFile.academicYear || '2026-2027',
                  expNo: `Experiment ${experimentSheets.length + 1}`,
                  expTitle: `Experiment Title ${experimentSheets.length + 1}`,
                  expDate: new Date().toISOString().split('T')[0],
                  students: [
                    { rollNo: '101', name: 'Aarav Patel', a: 5, b: 5, c: 4, d: 5 },
                    { rollNo: '102', name: 'Ananya Sharma', a: 5, b: 5, c: 5, d: 5 }
                  ]
                };
                setExperimentSheets([...experimentSheets, newSheet]);
                setActiveExpTab(newId);
              }}
            >
              + Add Experiment Sheet
            </Button>
          </div>

          {experimentSheets.map((sheet, sIdx) => {
            if (sheet.id !== activeExpTab) return null;
            return (
              <div key={sheet.id} className="p-3 bg-light rounded border">
                <Row className="g-2 mb-3 small">
                  <Col xs={12} md={4}>
                    <Form.Label className="fw-semibold text-secondary mb-1">Name of Laboratory</Form.Label>
                    <Form.Control type="text" size="sm" value={sheet.labName} onChange={(e) => { const copy = [...experimentSheets]; copy[sIdx].labName = e.target.value; setExperimentSheets(copy); }} />
                  </Col>
                  <Col xs={12} md={2}>
                    <Form.Label className="fw-semibold text-secondary mb-1">Academic Year</Form.Label>
                    <Form.Control type="text" size="sm" value={sheet.academicYear} onChange={(e) => { const copy = [...experimentSheets]; copy[sIdx].academicYear = e.target.value; setExperimentSheets(copy); }} />
                  </Col>
                  <Col xs={12} md={2}>
                    <Form.Label className="fw-semibold text-secondary mb-1">Experiment No.</Form.Label>
                    <Form.Control type="text" size="sm" value={sheet.expNo} onChange={(e) => { const copy = [...experimentSheets]; copy[sIdx].expNo = e.target.value; setExperimentSheets(copy); }} />
                  </Col>
                  <Col xs={12} md={2}>
                    <Form.Label className="fw-semibold text-secondary mb-1">Date</Form.Label>
                    <Form.Control type="date" size="sm" value={sheet.expDate} onChange={(e) => { const copy = [...experimentSheets]; copy[sIdx].expDate = e.target.value; setExperimentSheets(copy); }} />
                  </Col>
                  <Col xs={12} md={12}>
                    <Form.Label className="fw-semibold text-secondary mb-1">Title of Experiment</Form.Label>
                    <Form.Control type="text" size="sm" value={sheet.expTitle} onChange={(e) => { const copy = [...experimentSheets]; copy[sIdx].expTitle = e.target.value; setExperimentSheets(copy); }} />
                  </Col>
                </Row>

                <Table responsive bordered hover size="sm" className="small align-middle text-center bg-white mb-2">
                  <thead className="bg-light">
                    <tr>
                      <th style={{ width: '6%' }}>Sr. No.</th>
                      <th style={{ width: '15%' }}>Enrolment No.</th>
                      <th style={{ width: '25%' }}>Name of Student</th>
                      <th style={{ width: '10%' }}>A (Max 5)</th>
                      <th style={{ width: '10%' }}>B (Max 5)</th>
                      <th style={{ width: '10%' }}>C (Max 5)</th>
                      <th style={{ width: '10%' }}>D (Max 5)</th>
                      <th style={{ width: '14%' }} className="bg-warning-subtle">Total Out of (20)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheet.students.map((st: any, idx: number) => {
                      const total = (st.a || 0) + (st.b || 0) + (st.c || 0) + (st.d || 0);
                      return (
                        <tr key={idx}>
                          <td>{idx + 1}</td>
                          <td>
                            <Form.Control type="text" size="sm" value={st.rollNo} onChange={(e) => { const copy = [...experimentSheets]; copy[sIdx].students[idx].rollNo = e.target.value; setExperimentSheets(copy); }} />
                          </td>
                          <td>
                            <Form.Control type="text" size="sm" value={st.name} onChange={(e) => { const copy = [...experimentSheets]; copy[sIdx].students[idx].name = e.target.value; setExperimentSheets(copy); }} />
                          </td>
                          {['a', 'b', 'c', 'd'].map((field) => (
                            <td key={field}>
                              <Form.Control
                                type="number"
                                min={0}
                                max={5}
                                size="sm"
                                className="text-center font-mono-ppsu"
                                value={st[field] ?? 0}
                                onChange={(e) => {
                                  const copy = [...experimentSheets];
                                  copy[sIdx].students[idx][field] = Math.min(5, Math.max(0, parseInt(e.target.value) || 0));
                                  setExperimentSheets(copy);
                                }}
                              />
                            </td>
                          ))}
                          <td className="fw-bold font-mono-ppsu text-primary bg-light">{total} / 20</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>

                <div className="p-2 bg-white rounded border small text-muted font-mono-ppsu">
                  <strong>Criteria Legend:</strong> A. Conduction of Practical (Max 5) &nbsp; B. Regular Record Writing (Max 5) &nbsp; C. Viva Voce (Max 5) &nbsp; D. Understanding of Experiment (Max 5)
                </div>

                <div className="mt-2">
                  <Button variant="outline-secondary" size="sm" onClick={() => {
                    const copy = [...experimentSheets];
                    copy[sIdx].students.push({ rollNo: String(101 + sheet.students.length), name: `Student ${sheet.students.length + 1}`, a: 4, b: 4, c: 4, d: 4 });
                    setExperimentSheets(copy);
                  }}>
                    + Add Student Row
                  </Button>
                </div>
              </div>
            );
          })}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" size="sm" onClick={() => setItem9ModalOpen(false)}>Cancel</Button>
          <Button variant="success" size="sm" onClick={handleSaveItem9Sheets}>Save & Attach Experiment Sheets</Button>
        </Modal.Footer>
      </Modal>

      {/* Excel Preview Modal — Grade Sheet (b) */}
      <Modal show={gradeSheetExcelModal !== null} onHide={() => setGradeSheetExcelModal(null)} size="xl" centered>
        <Modal.Header closeButton className="bg-success text-white py-2">
          <Modal.Title className="h6 fw-bold mb-0">📊 Excel Preview — {gradeSheetExcelModal?.fileName}</Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3 bg-light">
          {gradeSheetExcelModal && (
            <>
              <div className="d-flex justify-content-between align-items-center mb-2">
                <span className="small text-muted">Showing all {Math.max(0, (gradeSheetExcelModal.rows?.length ?? 0) - 1)} data rows</span>
                <a
                  href={getSubItems(15)?.gradeSheetExcel?.fileUrl}
                  download={gradeSheetExcelModal.fileName}
                  className="btn btn-outline-success btn-sm"
                >
                  ⬇ Download .xlsx
                </a>
              </div>
              {gradeSheetExcelModal.rows.length > 0 ? (
                <div className="table-responsive" style={{ maxHeight: '520px', overflowY: 'auto' }}>
                  <Table bordered hover striped size="sm" className="small align-middle mb-0">
                    <thead className="table-success sticky-top">
                      <tr>
                        {(gradeSheetExcelModal.rows[0] || []).map((h, i) => (
                          <th key={i} className="fw-bold text-dark">{String(h)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {gradeSheetExcelModal.rows.slice(1).map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx}>{String(cell ?? '')}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              ) : (
                <div className="text-center text-muted py-5">
                  <div style={{ fontSize: 40 }}>📋</div>
                  <div className="mt-2">This Excel file appears to be empty or could not be parsed.</div>
                </div>
              )}
            </>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" size="sm" onClick={() => setGradeSheetExcelModal(null)}>Close</Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
