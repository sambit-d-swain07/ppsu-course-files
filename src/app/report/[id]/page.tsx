'use client';

import { useEffect, useState, use } from 'react';
import { useSearchParams } from 'next/navigation';
import { Spinner, Alert, Button } from 'react-bootstrap';
import {
  buildEvaluationSummary,
  EVALUATION_MAX_TOTAL,
  QUALITY_GRADE_GUIDELINES,
} from '@/lib/evaluation-sheet';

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

function isImageUrl(url?: string | null): boolean {
  if (!url) return false;
  return /^(data:image\/|https?:\/\/|\/uploads\/|\/api\/)/i.test(url);
}

export default function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: courseFileId } = use(params);
  const searchParams = useSearchParams();
  const hasUnsavedWarning = searchParams.get('unsaved') === '1';

  const [courseFile, setCourseFile] = useState<any>(null);
  const [checklist, setChecklist] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    fetch(`/api/course-files/${courseFileId}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || 'Failed to load course file evaluation sheet');
        }
        return res.json();
      })
      .then((data) => {
        setCourseFile(data.courseFile);
        setChecklist(Array.isArray(data.checklistItems) ? data.checklistItems : []);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [courseFileId]);

  const handleDownloadPdf = async () => {
    if (!courseFile || downloadingPdf) return;
    setDownloadingPdf(true);
    setDownloadError('');
    try {
      const res = await fetch(`/api/course-files/${courseFileId}/evaluation-pdf`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Failed to generate PDF');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeCode = String(courseFile.courseCode || 'CourseFile').replace(/[^a-zA-Z0-9_-]/g, '_');
      a.href = url;
      a.download = `${safeCode}_Evaluation_Checklist.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setDownloadError(err.message || 'Unable to download PDF');
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (loading) {
    return (
      <div className="d-flex justify-content-center py-5">
        <Spinner animation="border" variant="primary" />
      </div>
    );
  }

  if (error || !courseFile) {
    return (
      <Alert variant="danger" className="m-4">
        {error || 'Course file not found'}
      </Alert>
    );
  }

  const summary = buildEvaluationSummary(courseFile, checklist);
  const schoolName = courseFile.school || courseFile.faculty?.school || 'School of Engineering';
  const facultyName = courseFile.facultyName || courseFile.faculty?.name || 'N/A';
  const department = courseFile.department || courseFile.faculty?.department || 'N/A';
  const semester = courseFile.semester || 'N/A';
  const academicYear = courseFile.academicYear || '';
  const division = courseFile.division || courseFile.subject?.division || 'N/A';
  const evaluatorName =
    courseFile.subject?.evaluator?.name ||
    courseFile.reviewerSignatureName ||
    'Assigned Evaluator';

  const labTeachersList = [
    ['A', courseFile.subject?.labTeacherA],
    ['B', courseFile.subject?.labTeacherB],
    ['C', courseFile.subject?.labTeacherC],
  ]
    .filter(([, t]) => Boolean(t?.name))
    .map(([b, t]) => `Batch ${b}: ${t.name}`);

  return (
    <div style={{ background: '#f5f6f8', minHeight: '100vh', color: '#000000' }}>
      {/* Top Action Bar (hidden in print / PDF) */}
      <div className="no-print d-flex justify-content-between align-items-center px-4 py-3 bg-white border-bottom">
        <div>
          <h6 className="mb-0" style={{ fontWeight: 600, color: '#1B2A6B' }}>
            Course File Evaluation Checklist
          </h6>
          <small className="text-secondary">
            {courseFile.courseCode} — {courseFile.courseTitle}
          </small>
        </div>
        <div className="d-flex gap-2">
          <Button
            variant="outline-secondary"
            size="sm"
            onClick={() => window.history.back()}
          >
            Back
          </Button>
          <Button
            size="sm"
            disabled={downloadingPdf}
            onClick={handleDownloadPdf}
            style={{
              backgroundColor: '#1B2A6B',
              borderColor: '#1B2A6B',
              color: '#ffffff',
              fontWeight: 600,
            }}
          >
            {downloadingPdf ? 'Generating PDF...' : 'Download PDF'}
          </Button>
        </div>
      </div>

      <div className="no-print mx-auto px-3" style={{ maxWidth: '820px' }}>
        {hasUnsavedWarning && (
          <Alert variant="warning" className="mt-3 mb-0">
            Warning: You had unsaved changes in the evaluation form. This checklist and its PDF reflect only your last saved marks.
          </Alert>
        )}
        {downloadError && (
          <Alert variant="danger" className="mt-3 mb-0" dismissible onClose={() => setDownloadError('')}>
            {downloadError}
          </Alert>
        )}
      </div>

      {/* Formal A4 Portrait Document */}
      <div className="py-4 px-2">
        <div
          className="print-container bg-white mx-auto"
          style={{
            maxWidth: '794px',
            padding: '28px 32px',
            border: '1px solid #d1d5db',
            color: '#000000',
            fontFamily: 'Arial, Helvetica, sans-serif',
          }}
        >
          {/* University & Form Header */}
          <div style={{ border: '1px solid #000000', padding: '12px 14px', marginBottom: '12px' }}>
            <div
              className="d-flex justify-content-between align-items-center pb-2 mb-2"
              style={{ borderBottom: '1px solid #000000' }}
            >
              <div className="d-flex align-items-center gap-3">
                <img
                  src="/PPSUNAACA+Logo.png"
                  alt="PPSU Logo"
                  style={{ height: '52px', width: 'auto', objectFit: 'contain' }}
                />
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 700, letterSpacing: '0.4px' }}>
                    P P SAVANI UNIVERSITY
                  </div>
                  <div style={{ fontSize: '13px', fontWeight: 600 }}>{schoolName}</div>
                  <div style={{ fontSize: '10.5px', color: '#333333' }}>
                    NH No.: 8, Village: Dhamdod, Ta. Mangrol, Near Kosamba, Surat - 394 125 (Gujarat)
                  </div>
                </div>
              </div>
              <div
                style={{
                  border: '1px solid #000000',
                  padding: '3px 8px',
                  fontSize: '10.5px',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                }}
              >
                NAAC A+ GRADE
              </div>
            </div>

            <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
              <div style={{ fontSize: '14px', fontWeight: 700, letterSpacing: '0.3px' }}>
                COURSE FILE EVALUATION CHECKLIST
              </div>
              <div style={{ fontSize: '11.5px', fontWeight: 700 }}>
                {summary.isIncomplete
                  ? 'STATUS: DRAFT (INCOMPLETE EVALUATION)'
                  : 'STATUS: COMPLETED'}
              </div>
            </div>
          </div>

          {/* Faculty & Course Details Table */}
          <table className="eval-formal-table mb-3">
            <tbody>
              <tr>
                <th style={{ width: '18%' }}>Faculty Name</th>
                <td style={{ width: '32%' }}>{facultyName}</td>
                <th style={{ width: '16%' }}>Department</th>
                <td style={{ width: '34%' }}>{department}</td>
              </tr>
              <tr>
                <th>School</th>
                <td>{schoolName}</td>
                <th>Semester</th>
                <td>{academicYear ? `${semester} (${academicYear})` : semester}</td>
              </tr>
              <tr>
                <th>Course Code</th>
                <td style={{ fontWeight: 700 }}>{courseFile.courseCode}</td>
                <th>Division</th>
                <td>{division}</td>
              </tr>
              <tr>
                <th>Course Title</th>
                <td style={{ fontWeight: 700 }} colSpan={labTeachersList.length > 0 ? 1 : 3}>
                  {courseFile.courseTitle}
                </td>
                {labTeachersList.length > 0 && (
                  <>
                    <th>Lab Teachers</th>
                    <td>{labTeachersList.join('; ')}</td>
                  </>
                )}
              </tr>
            </tbody>
          </table>

          {/* 19-Item Checklist Table */}
          <table className="eval-formal-table mb-2">
            <thead>
              <tr>
                <th className="text-center" style={{ width: '7%' }}>Sr. No.</th>
                <th style={{ width: '44%' }}>Particulars</th>
                <th className="text-center" style={{ width: '11%' }}>Max Marks</th>
                <th className="text-center" style={{ width: '12%' }}>Marks Obtained</th>
                <th style={{ width: '26%' }}>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((row) => (
                <tr key={row.index}>
                  <td className="text-center">{row.index}</td>
                  <td>{row.name}</td>
                  <td className="text-center">{row.maxScore}</td>
                  <td className="text-center" style={{ fontWeight: row.score !== null ? 700 : 400 }}>
                    {row.scoreDisplay}
                  </td>
                  <td>{row.remarks}</td>
                </tr>
              ))}
              <tr style={{ backgroundColor: '#f9fafb', fontWeight: 700 }}>
                <td />
                <td className="text-end">Total Marks</td>
                <td className="text-center">{EVALUATION_MAX_TOTAL}</td>
                <td className="text-center">{summary.totalDisplay}</td>
                <td>
                  {summary.isIncomplete
                    ? `Draft (${summary.scoredCount}/${summary.totalItems} items marked)`
                    : 'Evaluation Complete'}
                </td>
              </tr>
            </tbody>
          </table>

          <div style={{ fontSize: '11px', fontStyle: 'italic', marginBottom: '12px' }}>
            * Note: All related relevant documents to be attached should be fetched from ERP.
          </div>

          {/* Summary & Rating */}
          <table className="eval-formal-table mb-3">
            <tbody>
              <tr>
                <th style={{ width: '28%' }}>Total Marks Obtained</th>
                <td style={{ width: '22%', fontWeight: 700 }}>
                  {summary.totalDisplay} / {EVALUATION_MAX_TOTAL}
                </td>
                <th style={{ width: '24%' }}>Evaluation Status</th>
                <td style={{ width: '26%', fontWeight: 700 }}>{summary.evaluationStatusLabel}</td>
              </tr>
              <tr>
                <th>Quality of Course File (Rating)</th>
                <td colSpan={3} style={{ fontWeight: 700 }}>
                  {summary.finalRatingDisplay}
                </td>
              </tr>
              {courseFile.coordinatorRemarks ? (
                <tr>
                  <th>Overall Evaluator Remarks</th>
                  <td colSpan={3}>{courseFile.coordinatorRemarks}</td>
                </tr>
              ) : null}
            </tbody>
          </table>

          {/* Quality Grade Guideline Table */}
          <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '6px' }}>
            Guidelines for Quality of Course File
          </div>
          <table className="eval-formal-table text-center mb-3">
            <thead>
              <tr>
                <th className="text-center">Marks Range</th>
                <th className="text-center">Quality of Course File</th>
                <th className="text-center">Marks Range</th>
                <th className="text-center">Quality of Course File</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{QUALITY_GRADE_GUIDELINES[0].range}</td>
                <td>{QUALITY_GRADE_GUIDELINES[0].quality}</td>
                <td>{QUALITY_GRADE_GUIDELINES[1].range}</td>
                <td>{QUALITY_GRADE_GUIDELINES[1].quality}</td>
              </tr>
              <tr>
                <td>{QUALITY_GRADE_GUIDELINES[2].range}</td>
                <td>{QUALITY_GRADE_GUIDELINES[2].quality}</td>
                <td>{QUALITY_GRADE_GUIDELINES[3].range}</td>
                <td>{QUALITY_GRADE_GUIDELINES[3].quality}</td>
              </tr>
              <tr>
                <td colSpan={2}>{QUALITY_GRADE_GUIDELINES[4].range}</td>
                <td colSpan={2} style={{ fontWeight: 700 }}>{QUALITY_GRADE_GUIDELINES[4].quality}</td>
              </tr>
            </tbody>
          </table>

          {/* Faculty and Evaluator Names, Signatures & Dates */}
          <table className="eval-formal-table mb-0">
            <thead>
              <tr>
                <th style={{ width: '50%' }}>Course Faculty Verification</th>
                <th style={{ width: '50%' }}>Evaluator / Reviewer Verification</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ verticalAlign: 'top' }}>
                  <div style={{ marginBottom: '4px' }}>
                    <strong>Name:</strong> {facultyName}
                  </div>
                  {isImageUrl(courseFile.facultySignatureUrl) && (
                    <div style={{ margin: '4px 0' }}>
                      <img
                        src={courseFile.facultySignatureUrl}
                        alt="Faculty Signature"
                        style={{ maxHeight: '36px', maxWidth: '140px', objectFit: 'contain' }}
                        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                      />
                    </div>
                  )}
                  <div style={{ marginBottom: '4px' }}>
                    <strong>Signature:</strong>{' '}
                    {courseFile.facultySignatureName || (courseFile.facultySignedAt ? 'Signed' : 'Pending')}
                  </div>
                  <div>
                    <strong>Date:</strong> {formatDate(courseFile.facultySignedAt)}
                  </div>
                </td>
                <td style={{ verticalAlign: 'top' }}>
                  <div style={{ marginBottom: '4px' }}>
                    <strong>Name:</strong> {evaluatorName}
                  </div>
                  {isImageUrl(courseFile.reviewerSignatureUrl) && (
                    <div style={{ margin: '4px 0' }}>
                      <img
                        src={courseFile.reviewerSignatureUrl}
                        alt="Evaluator Signature"
                        style={{ maxHeight: '36px', maxWidth: '140px', objectFit: 'contain' }}
                        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                      />
                    </div>
                  )}
                  <div style={{ marginBottom: '4px' }}>
                    <strong>Signature:</strong>{' '}
                    {courseFile.reviewerSignatureName || (courseFile.reviewerSignedAt ? 'Signed' : 'Pending')}
                  </div>
                  <div>
                    <strong>Date:</strong> {formatDate(courseFile.reviewerSignedAt)}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <style jsx global>{`
        .eval-formal-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 12px;
          color: #000000;
          background: #ffffff;
        }
        .eval-formal-table th,
        .eval-formal-table td {
          border: 1px solid #000000;
          padding: 6px 8px;
          vertical-align: middle;
        }
        .eval-formal-table th {
          background-color: #f3f4f6;
          font-weight: 700;
          text-align: left;
        }
        .eval-formal-table thead {
          display: table-header-group;
        }
        .eval-formal-table tr {
          break-inside: avoid;
          page-break-inside: avoid;
        }
        @page {
          size: A4 portrait;
          margin: 12mm;
        }
        @media print {
          .no-print {
            display: none !important;
          }
          body {
            background: #ffffff !important;
          }
          .print-container {
            width: 100% !important;
            max-width: none !important;
            border: none !important;
            padding: 0 !important;
            margin: 0 !important;
          }
        }
      `}</style>
    </div>
  );
}
