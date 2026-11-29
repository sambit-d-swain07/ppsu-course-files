export interface ChecklistParticular {
  index: number;
  name: string;
  maxScore: number;
}

export const EVALUATION_CHECKLIST_ITEMS: ChecklistParticular[] = [
  { index: 1, name: 'Institute Vision, Mission & PEO, PSO & PO', maxScore: 10 },
  { index: 2, name: 'Time Table of the Faculty', maxScore: 10 },
  { index: 3, name: 'Course information sheet with course objectives, course pre-requisites, course outcomes, i.e. Syllabus', maxScore: 10 },
  { index: 4, name: 'Student Name List', maxScore: 10 },
  { index: 5, name: 'Department Academic Calendar', maxScore: 10 },
  { index: 6, name: 'Course delivery details (Lesson Plan of Lecture & Lab/Tutorials)', maxScore: 10 },
  { index: 7, name: 'List of Laboratory (or Experiments)', maxScore: 10 },
  { index: 8, name: 'Laboratory Rubrics', maxScore: 10 },
  { index: 9, name: 'Theory Continuous Evaluation Rubrics', maxScore: 10 },
  { index: 10, name: 'Lab Manuals/Tutorials', maxScore: 10 },
  { index: 11, name: 'Internal Assessment 1', maxScore: 10 },
  { index: 12, name: 'Internal Assessment 2', maxScore: 10 },
  { index: 13, name: 'Guidelines / Documents related to Evaluation Criteria', maxScore: 10 },
  { index: 14, name: 'Attendance register (ERP)', maxScore: 10 },
  { index: 15, name: 'University exam', maxScore: 10 },
  { index: 16, name: 'CO Attainment output sheet', maxScore: 10 },
  { index: 17, name: 'PO Attainment output sheet', maxScore: 10 },
  { index: 18, name: 'Action to be taken for next year based on CO attainment', maxScore: 10 },
  { index: 19, name: 'Lecture notes (Out of 20 Marks)', maxScore: 20 },
];

export const EVALUATION_MAX_TOTAL = 200;

export const QUALITY_GRADE_GUIDELINES = [
  { range: 'Up to 100', quality: 'Poor & Revise' },
  { range: '101 - 125', quality: 'Fair & Revise' },
  { range: '126 - 150', quality: 'Moderate & Update' },
  { range: '151 - 175', quality: 'Good' },
  { range: '> 175', quality: 'Excellent' },
];

export function computeQualityRating(totalScore: number): string {
  if (totalScore > 175) return 'Excellent';
  if (totalScore >= 151) return 'Good';
  if (totalScore >= 126) return 'Moderate & Update';
  if (totalScore >= 101) return 'Fair & Revise';
  return 'Poor & Revise';
}

export interface EvaluationItemRow {
  index: number;
  name: string;
  maxScore: number;
  score: number | null;
  scoreDisplay: string;
  remarks: string;
}

export interface EvaluationSummary {
  rows: EvaluationItemRow[];
  scoredCount: number;
  totalItems: number;
  totalScore: number | null;
  totalDisplay: string;
  isIncomplete: boolean;
  evaluationStatusLabel: 'Draft' | 'Completed';
  finalRating: string | null;
  finalRatingDisplay: string;
}

export function buildEvaluationSummary(courseFile: any, checklistItems: any[]): EvaluationSummary {
  const itemsList = Array.isArray(checklistItems) ? checklistItems : [];

  const rows: EvaluationItemRow[] = EVALUATION_CHECKLIST_ITEMS.map((item) => {
    const dbItem = itemsList.find((c: any) => c?.itemIndex === item.index);
    const hasScore = dbItem && dbItem.score !== null && dbItem.score !== undefined && !Number.isNaN(Number(dbItem.score));
    const score = hasScore ? Number(dbItem.score) : null;
    const remarks = dbItem?.remarks && String(dbItem.remarks).trim() ? String(dbItem.remarks).trim() : '-';

    return {
      index: item.index,
      name: item.name,
      maxScore: item.maxScore,
      score,
      scoreDisplay: score !== null ? String(score) : '-',
      remarks,
    };
  });

  const scoredCount = rows.filter((r) => r.score !== null).length;
  const totalItems = EVALUATION_CHECKLIST_ITEMS.length;
  const summedScore = rows.reduce((sum, r) => sum + (r.score ?? 0), 0);

  const courseStatus = String(courseFile?.status || 'DRAFT').toUpperCase();
  const isIncomplete =
    scoredCount < totalItems ||
    courseStatus === 'DRAFT' ||
    courseStatus === 'NOT_SUBMITTED';

  const finalTotal = scoredCount === 0 ? null : summedScore;
  const finalRating = isIncomplete
    ? null
    : (courseFile?.rating ? String(courseFile.rating) : computeQualityRating(summedScore));

  return {
    rows,
    scoredCount,
    totalItems,
    totalScore: finalTotal,
    totalDisplay: finalTotal !== null ? String(finalTotal) : '-',
    isIncomplete,
    evaluationStatusLabel: isIncomplete ? 'Draft' : 'Completed',
    finalRating,
    finalRatingDisplay: finalRating || '-',
  };
}

export function authorizeCourseFileReportAccess(
  courseFile: any,
  userId: string,
  role: string
): { allowed: boolean; status: number; reason?: string } {
  const faculty = courseFile?.faculty;
  const subject = courseFile?.subject;

  const isOwner = courseFile?.facultyId === userId;
  const isCourseTeacher = subject?.courseTeacherId === userId;
  const isSubjectCoordinator = subject?.courseCoordinatorId === userId;
  const isAssignedEvaluator = Boolean(
    (subject?.evaluatorId && subject.evaluatorId === userId) ||
    (faculty?.assignedCoordinatorId && faculty.assignedCoordinatorId === userId)
  );
  const isLabTeacher = Boolean(
    subject && (
      subject.labTeacherAId === userId ||
      subject.labTeacherBId === userId ||
      subject.labTeacherCId === userId
    )
  );

  if (role === 'ADMIN') {
    return { allowed: true, status: 200 };
  }

  if (isOwner || isCourseTeacher) {
    return { allowed: true, status: 200 };
  }

  if (role === 'COORDINATOR' || role === 'EVALUATOR') {
    if (!isAssignedEvaluator && !isSubjectCoordinator) {
      return {
        allowed: false,
        status: 403,
        reason: 'Forbidden: You are not assigned to evaluate this course file.',
      };
    }
    if (['DRAFT', 'NOT_SUBMITTED'].includes(courseFile?.status)) {
      return {
        allowed: false,
        status: 403,
        reason: 'This course file is still in draft mode and has not been submitted for review yet.',
      };
    }
    return { allowed: true, status: 200 };
  }

  if (role === 'FACULTY') {
    if (isAssignedEvaluator || isSubjectCoordinator || isLabTeacher) {
      if ((isAssignedEvaluator || isSubjectCoordinator) && ['DRAFT', 'NOT_SUBMITTED'].includes(courseFile?.status)) {
        return {
          allowed: false,
          status: 403,
          reason: 'This course file is still in draft mode and has not been submitted for review yet.',
        };
      }
      return { allowed: true, status: 200 };
    }
  }

  return { allowed: false, status: 403, reason: 'Forbidden' };
}
