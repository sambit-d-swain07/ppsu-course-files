'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { TOTAL_CHECKLIST_ITEMS } from '@/lib/course-progress';

function getStatusBadgeClass(status: string) {
  switch (status) {
    case 'APPROVED':
      return 'badge-custom badge-custom-approved';
    case 'SUBMITTED':
    case 'UNDER_REVIEW':
      return 'badge-custom badge-custom-review';
    case 'NEEDS_REVISION':
      return 'badge-custom badge-custom-revision';
    default:
      return 'badge-custom badge-custom-draft';
  }
}

function getStatusLabel(status: string) {
  if (status === 'UNDER_REVIEW') return 'Under Review';
  if (status === 'NEEDS_REVISION') return 'Needs Revision';
  if (status === 'SUBMITTED') return 'Submitted';
  if (status === 'APPROVED') return 'Approved';
  return 'Draft';
}

function timeAgo(iso: string | undefined): string {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function FacultyDashboard() {
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/course-files?scope=faculty', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('Unable to load assigned courses.');
        return res.json();
      })
      .then((data) => {
        if (data?.courseFiles) {
          setCourses(data.courseFiles);
        }
        setLoading(false);
      })
      .catch((err) => {
        console.error(err);
        setError('Unable to load your assigned courses. Please refresh the page.');
        setLoading(false);
      });
  }, []);

  const totalCourses = courses.length;
  const approvedCount = courses.filter((c) => c.status === 'APPROVED').length;
  const submittedCount = courses.filter(
    (c) => c.status === 'SUBMITTED' || c.status === 'UNDER_REVIEW'
  ).length;
  const revisionCount = courses.filter((c) => c.status === 'NEEDS_REVISION').length;

  return (
    <div>
      <div className="univ-page-header">
        <h1 className="univ-page-title">Faculty Dashboard</h1>
      </div>

      {error && (
        <div
          className="alert alert-danger mb-4"
          role="alert"
          style={{ borderRadius: '6px', fontSize: '15px' }}
        >
          {error}
        </div>
      )}

      {/* Summary Strip */}
      <div className="univ-summary-strip">
        <div className="univ-summary-cell">
          <div className="univ-summary-label">Assigned Courses</div>
          <div className="univ-summary-value">{totalCourses}</div>
        </div>
        <div className="univ-summary-cell">
          <div className="univ-summary-label">Approved</div>
          <div className="univ-summary-value" style={{ color: 'var(--ppsu-success-text)' }}>
            {approvedCount}
          </div>
        </div>
        <div className="univ-summary-cell">
          <div className="univ-summary-label">In Review</div>
          <div className="univ-summary-value" style={{ color: 'var(--ppsu-warning-text)' }}>
            {submittedCount}
          </div>
        </div>
        <div className="univ-summary-cell">
          <div className="univ-summary-label">Needs Revision</div>
          <div className="univ-summary-value" style={{ color: 'var(--ppsu-danger-text)' }}>
            {revisionCount}
          </div>
        </div>
      </div>

      {/* Course Files Panel */}
      <section className="univ-panel" aria-labelledby="my-course-files-heading">
        <div className="univ-panel-header">
          <h2 id="my-course-files-heading" className="univ-section-title">
            My Course Files
          </h2>
          <Link href="/faculty/course-files" prefetch={false} className="univ-text-link">
            View All Courses
          </Link>
        </div>

        {loading ? (
          <div className="p-4 d-flex flex-column gap-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="skeleton-box"
                style={{ height: '56px', width: '100%', borderRadius: '6px' }}
              />
            ))}
          </div>
        ) : courses.length === 0 ? (
          <div className="p-4 text-center">
            <p className="mb-1" style={{ fontWeight: 600, fontSize: '15px', color: 'var(--ppsu-navy-900)' }}>
              No courses assigned yet
            </p>
            <p className="univ-meta-text mb-0">
              Assigned subjects for the current semester will appear here once allocated by the coordinator.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="table-responsive d-none d-md-block">
              <table className="univ-table">
                <thead>
                  <tr>
                    <th>Course</th>
                    <th>Term &amp; Division</th>
                    <th>Checklist Progress</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {courses.map((course) => {
                    const isLabBatch = course.access?.mode === 'LAB_BATCH';
                    const total = isLabBatch ? course.labTotal || 5 : TOTAL_CHECKLIST_ITEMS;
                    const completed = isLabBatch
                      ? Math.min(total, course.labProgress ?? 0)
                      : Math.min(TOTAL_CHECKLIST_ITEMS, course.progress || 0);
                    const percent = Math.min(100, Math.round((completed / total) * 100));
                    const division = course.division || course.subject?.division;
                    const updatedText = timeAgo(course.lastUpdated);

                    return (
                      <tr key={course.id}>
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--ppsu-navy-900)' }}>
                            {course.courseCode} — {course.courseTitle}
                          </div>
                          {(updatedText || (course.totalScore !== undefined && course.totalScore !== null)) && (
                            <div className="univ-meta-text">
                              {updatedText ? `Updated ${updatedText}` : ''}
                              {updatedText && course.totalScore !== undefined && course.totalScore !== null ? ' · ' : ''}
                              {course.totalScore !== undefined && course.totalScore !== null
                                ? `Score: ${course.totalScore}/200${course.rating ? ` (${course.rating})` : ''}`
                                : ''}
                            </div>
                          )}
                        </td>
                        <td>
                          <div>
                            {division ? `Division ${division}` : 'All Divisions'}
                            {isLabBatch && course.access?.batch ? ` · Batch ${course.access.batch}` : ''}
                          </div>
                          <div className="univ-meta-text">
                            {course.semester} · {course.academicYear}
                          </div>
                        </td>
                        <td>
                          <div className="d-flex align-items-center gap-2 mb-1">
                            <span style={{ fontWeight: 600 }}>{percent}%</span>
                            <span className="univ-meta-text">
                              ({completed}/{total} items)
                            </span>
                          </div>
                          <div className="univ-progress-track">
                            <div
                              className="univ-progress-fill"
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                        </td>
                        <td>
                          <span className={getStatusBadgeClass(course.status)}>
                            {getStatusLabel(course.status)}
                          </span>
                        </td>
                        <td>
                          <div className="d-flex align-items-center gap-3">
                            <Link
                              href={`/faculty/course-files/${course.id}`}
                              prefetch={false}
                              className="univ-action-btn"
                            >
                              Open Checklist
                            </Link>
                            <Link
                              href={`/report/${course.id}`}
                              prefetch={false}
                              className="univ-text-link"
                            >
                              Report
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile List */}
            <div className="d-md-none">
              {courses.map((course, idx) => {
                const isLabBatch = course.access?.mode === 'LAB_BATCH';
                const total = isLabBatch ? course.labTotal || 5 : TOTAL_CHECKLIST_ITEMS;
                const completed = isLabBatch
                  ? Math.min(total, course.labProgress ?? 0)
                  : Math.min(TOTAL_CHECKLIST_ITEMS, course.progress || 0);
                const percent = Math.min(100, Math.round((completed / total) * 100));
                const division = course.division || course.subject?.division;
                const updatedText = timeAgo(course.lastUpdated);

                return (
                  <div
                    key={course.id}
                    className="p-3"
                    style={{
                      borderBottom: idx < courses.length - 1 ? '1px solid var(--ppsu-border)' : 'none',
                    }}
                  >
                    <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                      <div>
                        <div style={{ fontWeight: 600, color: 'var(--ppsu-navy-900)' }}>
                          {course.courseCode} — {course.courseTitle}
                        </div>
                        <div className="univ-meta-text">
                          {division ? `Division ${division} · ` : ''}
                          {course.semester} · {course.academicYear}
                          {isLabBatch && course.access?.batch ? ` · Batch ${course.access.batch}` : ''}
                        </div>
                      </div>
                      <span className={getStatusBadgeClass(course.status)}>
                        {getStatusLabel(course.status)}
                      </span>
                    </div>

                    <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
                      <span className="univ-meta-text">
                        Checklist: {completed}/{total} ({percent}%)
                      </span>
                      {updatedText && (
                        <span className="univ-meta-text">Updated {updatedText}</span>
                      )}
                    </div>

                    <div className="d-flex align-items-center gap-3">
                      <Link
                        href={`/faculty/course-files/${course.id}`}
                        prefetch={false}
                        className="univ-action-btn flex-grow-1"
                      >
                        Open Checklist
                      </Link>
                      <Link
                        href={`/report/${course.id}`}
                        prefetch={false}
                        className="univ-text-link"
                      >
                        Report
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
