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
      {error && (
        <div
          className="alert alert-danger mb-4"
          role="alert"
          style={{ borderRadius: '6px', fontSize: '15px' }}
        >
          {error}
        </div>
      )}

      {/* Four Stat Boxes */}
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

      {/* Section Heading */}
      <div
        className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3"
        style={{ marginBottom: '16px' }}
      >
        <div className="d-flex align-items-baseline gap-2">
          <h1 className="univ-section-title">My Course Files</h1>
          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ppsu-text-secondary)' }}>
            {totalCourses} Allocated
          </span>
        </div>
        <Link href="/faculty/course-files" prefetch={false} className="univ-text-link">
          View All Courses
        </Link>
      </div>

      {/* Course Cards Grid */}
      {loading ? (
        <div className="univ-card-grid">
          {[1, 2, 3].map((i) => (
            <div key={i} className="univ-course-card">
              <div className="skeleton-box" style={{ height: '180px', width: '100%', borderRadius: '6px' }} />
            </div>
          ))}
        </div>
      ) : courses.length === 0 ? (
        <div className="univ-course-card text-center py-5">
          <p className="mb-1" style={{ fontWeight: 600, fontSize: '15px', color: 'var(--ppsu-navy-900)' }}>
            No courses assigned yet
          </p>
          <p className="mb-0" style={{ fontSize: '14px', color: 'var(--ppsu-text-secondary)' }}>
            Assigned subjects for the current semester will appear here once allocated by the coordinator.
          </p>
        </div>
      ) : (
        <div className="univ-card-grid">
          {courses.map((course) => {
            const isLabBatch = course.access?.mode === 'LAB_BATCH';
            const total = isLabBatch ? course.labTotal || 5 : TOTAL_CHECKLIST_ITEMS;
            const completed = isLabBatch
              ? Math.min(total, course.labProgress ?? 0)
              : Math.min(TOTAL_CHECKLIST_ITEMS, course.progress || 0);
            const percent = Math.min(100, Math.round((completed / total) * 100));
            const division = course.division || course.subject?.division;
            const updatedText = timeAgo(course.lastUpdated);

            const metaParts = [
              division ? `Division ${division}` : null,
              course.semester || null,
              course.academicYear || null,
              isLabBatch && course.access?.batch ? `Batch ${course.access.batch}` : null,
            ].filter(Boolean);

            return (
              <article key={course.id} className="univ-course-card">
                <div>
                  {/* 1. Course code on the left, status on the right */}
                  <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                    <span
                      style={{
                        fontSize: '14px',
                        fontWeight: 600,
                        color: 'var(--ppsu-text-secondary)',
                      }}
                    >
                      {course.courseCode}
                    </span>
                    <span className={getStatusBadgeClass(course.status)}>
                      {getStatusLabel(course.status)}
                    </span>
                  </div>

                  {/* 2. Course name, up to 2 lines with reserved height */}
                  <h2 className="univ-course-title mb-2" title={course.courseTitle}>
                    {course.courseTitle}
                  </h2>

                  {/* 3. Division, semester and year on one line */}
                  <div
                    className="text-truncate mb-1"
                    style={{ fontSize: '14px', color: 'var(--ppsu-text-secondary)' }}
                  >
                    {metaParts.join(' · ')}
                  </div>

                  {/* 4. Last updated (+ score if evaluated) */}
                  <div style={{ fontSize: '14px', color: 'var(--ppsu-text-secondary)' }}>
                    {updatedText ? `Updated ${updatedText}` : 'Not updated yet'}
                    {course.totalScore !== undefined && course.totalScore !== null
                      ? ` · Score: ${course.totalScore}/200${course.rating ? ` (${course.rating})` : ''}`
                      : ''}
                  </div>
                </div>

                <div>
                  {/* 5. Progress label on the left, count & percentage on the right, bar below */}
                  <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                    <span style={{ fontSize: '14px', color: 'var(--ppsu-text-secondary)' }}>
                      {isLabBatch ? `Checklist Progress (Batch ${course.access?.batch})` : 'Checklist Progress'}
                    </span>
                    <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ppsu-navy-900)' }}>
                      {completed}/{total} ({percent}%)
                    </span>
                  </div>

                  <div
                    className="univ-progress-track mb-3"
                    style={{ width: '100%' }}
                  >
                    <div
                      className="univ-progress-fill"
                      style={{ width: `${percent}%` }}
                    />
                  </div>

                  {/* 6. Checklist Form button filling the width, print button beside it */}
                  <div className="d-flex align-items-center gap-2">
                    <Link
                      href={`/faculty/course-files/${course.id}`}
                      prefetch={false}
                      className="univ-action-btn flex-grow-1"
                    >
                      Checklist Form
                    </Link>
                    <Link
                      href={`/report/${course.id}`}
                      prefetch={false}
                      className="univ-print-btn"
                      title="Print Course File Report"
                      aria-label={`Print report for ${course.courseCode}`}
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="18"
                        height="18"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M6 9V4h12v5M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v6H6v-6z"
                        />
                      </svg>
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
