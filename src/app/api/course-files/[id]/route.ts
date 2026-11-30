import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs';
import {
  getCourseFileById,
  getCourseFileDetailWithChecklist,
  mergeChecklistItemsInMemory,
  getChecklistItemsByCourseFileId,
  getUserById,
  getSubjectById,
  getSubjectForCourseFile,
  getLabBatchForUser,
  getLabSubmission,
  getMergedChecklistItems,
  getSubjectSharedDocuments,
  getSchoolSharedDocuments,
  normalizeSchoolCode,
  updateCourseFile,
  addNotification
} from '@/lib/mock-data';
import { verifyToken } from '@/lib/jwt';
import { noStoreJson } from '@/lib/api-response';
import { stripBase64FromDocRecord } from '@/lib/strip-base64';
import { getSubjectRoles, getBatchOwnerInfo, getLockBannerText, LAB_ITEMS, LAB_VISIBLE_ITEMS } from '@/lib/subject-access';
import { COURSE_TEACHER_ITEM_INDICES } from '@/lib/course-progress';
import { authorizeCourseFileReportAccess } from '@/lib/evaluation-sheet';

export const dynamic = 'force-dynamic';

// ── DOCX generation helper ─────────────────────────────────────────────────
async function generateEvaluationReport(courseFileId: string): Promise<string | null> {
  try {
    const {
      Document,
      Packer,
      Paragraph,
      TextRun,
      Table,
      TableRow,
      TableCell,
      WidthType,
      AlignmentType,
      BorderStyle,
      HeadingLevel
    } = await import('docx');

    const cf = await getCourseFileById(courseFileId);
    if (!cf) return null;
    const faculty = await getUserById(cf.facultyId);
    const subject = cf.subjectId ? await getSubjectById(cf.subjectId) : null;
    const items = (await getChecklistItemsByCourseFileId(courseFileId)).sort(
      (a, b) => a.itemIndex - b.itemIndex
    );

    const checklistNames = [
      'Institute Vision, Mission & PEO, PSO & PO',
      'Time Table of the Faculty',
      'Course information sheet with course objectives, pre-requisites, course outcomes (Syllabus)',
      'Student Name List',
      'Department Academic Calendar',
      'Course delivery details (Lesson Plan of Lecture & Lab/Tutorials)',
      'List of Laboratory Experiments',
      'Laboratory Rubrics',
      'Theory Continuous Evaluation Rubrics',
      'Lab Manuals/Tutorials',
      'Internal Assessment 1',
      'Internal Assessment 2',
      'Guidelines / Documents related to Evaluation Criteria',
      'Attendance register (ERP)',
      'University exam',
      'CO Attainment output sheet',
      'PO Attainment output sheet',
      'Action to be taken for next year based on CO attainment',
      'Lecture notes'
    ];

    const borderNone = {
      top: { style: BorderStyle.NONE, size: 0 },
      bottom: { style: BorderStyle.NONE, size: 0 },
      left: { style: BorderStyle.NONE, size: 0 },
      right: { style: BorderStyle.NONE, size: 0 }
    };

    const headerRow = new TableRow({
      children: [
        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Sr.', bold: true })] })], width: { size: 8, type: WidthType.PERCENTAGE } }),
        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Checklist Item', bold: true })] })], width: { size: 52, type: WidthType.PERCENTAGE } }),
        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Max Marks', bold: true })] })], width: { size: 12, type: WidthType.PERCENTAGE } }),
        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Marks Awarded', bold: true })] })], width: { size: 14, type: WidthType.PERCENTAGE } }),
        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Remarks', bold: true })] })], width: { size: 14, type: WidthType.PERCENTAGE } })
      ],
      tableHeader: true
    });

    const dataRows = items.map((item, idx) => {
      const name = checklistNames[idx] ?? `Item ${item.itemIndex}`;
      return new TableRow({
        children: [
          new TableCell({ children: [new Paragraph({ text: String(item.itemIndex) })] }),
          new TableCell({ children: [new Paragraph({ text: name })] }),
          new TableCell({ children: [new Paragraph({ text: item.itemIndex === 19 ? '20' : '10', alignment: AlignmentType.CENTER })] }),
          new TableCell({ children: [new Paragraph({ text: item.score !== undefined ? String(item.score) : '-', alignment: AlignmentType.CENTER })] }),
          new TableCell({ children: [new Paragraph({ text: item.remarks ?? '' })] })
        ]
      });
    });

    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph({
              text: 'PPSU — P P Savani University — School of Engineering',
              heading: HeadingLevel.HEADING_1,
              alignment: AlignmentType.CENTER
            }),
            new Paragraph({
              text: 'Course File Evaluation Report',
              heading: HeadingLevel.HEADING_2,
              alignment: AlignmentType.CENTER
            }),
            new Paragraph({ text: '' }),
            new Paragraph({ text: 'Faculty & Course Details', heading: HeadingLevel.HEADING_2 }),
            new Paragraph({ children: [new TextRun({ text: `Course Faculty: `, bold: true }), new TextRun(cf.facultyName ?? faculty?.name ?? 'N/A')] }),
            new Paragraph({ children: [new TextRun({ text: `Employee ID: `, bold: true }), new TextRun(faculty?.employeeId ?? 'N/A')] }),
            new Paragraph({ children: [new TextRun({ text: `Department: `, bold: true }), new TextRun(cf.department ?? faculty?.department ?? 'N/A')] }),
            new Paragraph({ children: [new TextRun({ text: `School: `, bold: true }), new TextRun(cf.school ?? faculty?.school ?? 'N/A')] }),
            new Paragraph({ children: [new TextRun({ text: `Division: `, bold: true }), new TextRun(cf.division ?? subject?.division ?? 'N/A')] }),
            new Paragraph({ children: [new TextRun({ text: `Course Code: `, bold: true }), new TextRun(cf.courseCode)] }),
            new Paragraph({ children: [new TextRun({ text: `Course Title: `, bold: true }), new TextRun(cf.courseTitle)] }),
            new Paragraph({ children: [new TextRun({ text: `Semester: `, bold: true }), new TextRun(cf.semester)] }),
            new Paragraph({ children: [new TextRun({ text: `Academic Year: `, bold: true }), new TextRun(cf.academicYear)] }),
            new Paragraph({ children: [new TextRun({ text: `Lab Teachers: `, bold: true }), new TextRun([
              { batch: 'A', teacher: subject?.labTeacherA }, { batch: 'B', teacher: subject?.labTeacherB }, { batch: 'C', teacher: subject?.labTeacherC }
            ].filter(({ teacher }) => teacher).map(({ batch, teacher }) => `Batch ${batch}: ${teacher!.name}`).join(' | ') || 'None assigned')] }),
            new Paragraph({ text: '' }),
            new Paragraph({ text: 'Course File Details & Evaluation Checklist', heading: HeadingLevel.HEADING_2 }),
            new Table({ rows: [headerRow, ...dataRows], width: { size: 100, type: WidthType.PERCENTAGE } }),
            new Paragraph({ text: '' }),
            new Paragraph({ text: 'Verification Details', heading: HeadingLevel.HEADING_2 }),
            new Paragraph({ children: [new TextRun({ text: `Course Faculty Signature: `, bold: true }), new TextRun(cf.facultyName ?? faculty?.name ?? 'N/A')] }),
            new Paragraph({ children: [new TextRun({ text: `Reviewer Signature: `, bold: true }), new TextRun('Dr. S. Iyer')] }),
            new Paragraph({ children: [new TextRun({ text: `Grade/Marks out of 200: `, bold: true }), new TextRun(String(cf.totalScore ?? 0))] }),
            new Paragraph({ children: [new TextRun({ text: `Rating: `, bold: true }), new TextRun(cf.rating ?? 'N/A')] }),
            new Paragraph({ children: [new TextRun({ text: `Quality of Course File: `, bold: true }), new TextRun(cf.rating ?? 'N/A')] }),
            new Paragraph({ children: [new TextRun({ text: `Overall Remarks: `, bold: true }), new TextRun(cf.coordinatorRemarks ?? '')] }),
            new Paragraph({ text: '' }),
            new Paragraph({ children: [new TextRun({ text: `Evaluation Date: `, bold: true }), new TextRun(new Date().toLocaleDateString('en-IN'))] })
          ]
        }
      ]
    });

    const buffer = await Packer.toBuffer(doc);
    const reportDir = path.join(process.cwd(), 'public', 'generated');
    if (!fs.existsSync(reportDir)) fs.mkdirSync(reportDir, { recursive: true });
    const fileName = `evaluation-${courseFileId}.docx`;
    fs.writeFileSync(path.join(reportDir, fileName), buffer);
    return `/generated/${fileName}`;
  } catch (e) {
    console.error('DOCX generation error:', e);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await props.params;
    const token = req.cookies.get('ppsu_auth_token')?.value;
    if (!token) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    const payload = await verifyToken(token);
    if (!payload) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    // Ultra-fast single database round-trip fetching courseFile, faculty, subject, checklistItems, and labSubmissions
    const courseFile = await getCourseFileDetailWithChecklist(id);
    if (!courseFile) {
      return noStoreJson({ error: 'Course file not found' }, { status: 404 });
    }

    const faculty = courseFile.faculty;
    const subject = courseFile.subject;
    const labBatch = payload.role === 'FACULTY' ? getLabBatchForUser(subject, payload.userId) : null;
    const accessCheck = authorizeCourseFileReportAccess(courseFile, payload.userId, payload.role);
    if (!accessCheck.allowed) {
      return noStoreJson({ error: accessCheck.reason || 'Forbidden' }, { status: accessCheck.status });
    }

    const targetSubjectId = subject?.id || courseFile.subjectId;
    const schoolCode = normalizeSchoolCode(subject?.school || courseFile.school);
    const [callerUser, subjectSharedDocs, schoolSharedDocs] = await Promise.all([
      getUserById(payload.userId),
      targetSubjectId ? getSubjectSharedDocuments(targetSubjectId, subject) : Promise.resolve([]),
      schoolCode ? getSchoolSharedDocuments(schoolCode) : Promise.resolve([])
    ]);
    const callerName: string | null = callerUser?.name || faculty?.name || null;
    const mergedChecklist = mergeChecklistItemsInMemory(
      courseFile.checklistItems || [],
      courseFile.labSubmissions || [],
      subject,
      subjectSharedDocs,
      schoolSharedDocs
    );

    const parseSubItems = (item: any) => {
      try { return item?.subItemsJson ? JSON.parse(item.subItemsJson) : {}; } catch (e) { return {}; }
    };
    const filterItemStudentsByBatch = (item: any, batch: string) => {
      const parsed = parseSubItems(item);
      const students = (Array.isArray(parsed.students) ? parsed.students : [])
        .filter((student: any) => String(student?.batch || '').toUpperCase() === batch);
      return {
        ...item,
        status: students.length || item?.fileName ? 'UPLOADED' : item?.status || 'EMPTY',
        subItemsJson: JSON.stringify({ ...parsed, students, batch, filteredByBatch: true })
      };
    };

    let checklist: any[];
    if (labBatch) {
      const submissions = courseFile.labSubmissions || [];
      checklist = LAB_VISIBLE_ITEMS.map((itemIndex) => {
        const submission = submissions.find((s: any) => s.batch === labBatch && s.itemIndex === itemIndex);
        if ([4, 8].includes(itemIndex)) {
          const mergedItem = mergedChecklist.find((item: any) => item.itemIndex === itemIndex);
          const filteredItem = filterItemStudentsByBatch(mergedItem, labBatch);
          if (itemIndex === 8) {
            const baseParsed = parseSubItems(filteredItem);
            const submissionParsed = submission ? parseSubItems(submission) : {};
            const criteria = Array.isArray(submissionParsed.criteria) && submissionParsed.criteria.length
              ? submissionParsed.criteria
              : baseParsed.criteria;
            const storedById = new Map((Array.isArray(submissionParsed.students) ? submissionParsed.students : []).map((row: any) => [row.studentId || row.id || row.enrolmentNumber, row]));
            const students = (Array.isArray(baseParsed.students) ? baseParsed.students : []).map((student: any) => {
              const existing = storedById.get(student.studentId || student.id || student.enrolmentNumber) || {};
              return { ...student, ...existing, batch: labBatch };
            });
            const rawBatchSecFiles =
              (submissionParsed.sectionFiles && typeof submissionParsed.sectionFiles === 'object'
                ? submissionParsed.sectionFiles
                : null) ||
              (baseParsed.sectionFilesByBatch?.[labBatch] && typeof baseParsed.sectionFilesByBatch[labBatch] === 'object'
                ? baseParsed.sectionFilesByBatch[labBatch]
                : {});

            // Guard against legacy pre-fix leaks where Course Teacher / Batch A's flat sectionFiles
            // got copied into Batch B/C's LabChecklistSubmission.subItemsJson
            const legacyFlatUrls = new Set(
              Object.values(baseParsed.sectionFiles || {})
                .map((f: any) => f?.fileUrl)
                .filter(Boolean)
            );
            const batchSecFiles: Record<string, any> = {};
            for (const [sKey, sVal] of Object.entries(rawBatchSecFiles)) {
              const entry = sVal as any;
              if (!entry || !entry.fileUrl) continue;
              if (entry.batch && String(entry.batch).toUpperCase().trim() !== labBatch) continue;
              if (!entry.batch && labBatch !== 'A' && legacyFlatUrls.has(entry.fileUrl)) continue;
              batchSecFiles[sKey] = entry;
            }
            const { sectionFilesByBatch: _omitByBatch, sectionFiles: _omitFlat, ...cleanBaseParsed } = baseParsed;
            return {
              ...filteredItem,
              ...(submission || {}),
              itemIndex,
              batch: labBatch,
              subItemsJson: JSON.stringify({
                ...cleanBaseParsed,
                ...submissionParsed,
                sectionFiles: batchSecFiles,
                criteria,
                students,
                batch: labBatch,
                filteredByBatch: true,
              })
            };
          }
          if (submission) {
            return { ...filteredItem, ...submission, itemIndex, batch: labBatch };
          }
          return { ...filteredItem, itemIndex, batch: labBatch };
        }
        const baseItem = mergedChecklist.find((item: any) => item.itemIndex === itemIndex);
        return submission
          ? { ...(baseItem || {}), ...submission, itemIndex, batch: labBatch }
          : { ...(baseItem || {}), itemIndex, status: baseItem?.status || 'EMPTY', batch: labBatch, subItemsJson: JSON.stringify({ batch: labBatch }) };
      });
    } else {
      checklist = mergedChecklist;
    }

    return noStoreJson({
      courseFile: {
        id: courseFile.id,
        courseCode: courseFile.courseCode,
        courseTitle: courseFile.courseTitle,
        semester: courseFile.semester,
        academicYear: courseFile.academicYear,
        progress: courseFile.progress,
        status: courseFile.status,
        facultyId: courseFile.facultyId,
        facultyName: courseFile.facultyName,
        department: courseFile.department,
        school: courseFile.school,
        division: courseFile.division,
        subjectId: courseFile.subjectId,
        createdAt: courseFile.createdAt?.toISOString ? courseFile.createdAt.toISOString() : courseFile.createdAt,
        lastUpdated: courseFile.lastUpdated?.toISOString ? courseFile.lastUpdated.toISOString() : courseFile.lastUpdated,
        facultySignatureName: courseFile.facultySignatureName,
        facultySignatureUrl: courseFile.facultySignatureUrl,
        facultySignedAt: courseFile.facultySignedAt?.toISOString ? courseFile.facultySignedAt.toISOString() : courseFile.facultySignedAt,
        facultyConfirmed: courseFile.facultyConfirmed,
        reviewerSignatureName: courseFile.reviewerSignatureName,
        reviewerSignatureUrl: courseFile.reviewerSignatureUrl,
        reviewerSignedAt: courseFile.reviewerSignedAt?.toISOString ? courseFile.reviewerSignedAt.toISOString() : courseFile.reviewerSignedAt,
        reviewerConfirmed: courseFile.reviewerConfirmed,
        totalScore: courseFile.totalScore,
        rating: courseFile.rating,
        coordinatorRemarks: courseFile.coordinatorRemarks,
        generatedReportPath: courseFile.generatedReportPath,
        faculty: faculty
          ? {
              id: faculty.id,
              name: faculty.name,
              employeeId: faculty.employeeId,
              department: faculty.department,
              school: faculty.school,
              designation: faculty.designation,
              email: faculty.email,
              assignedCoordinatorId: faculty.assignedCoordinatorId
            }
          : null,
        subject: subject ? {
          division: subject.division,
          evaluator: subject.evaluator ? { name: subject.evaluator.name, designation: subject.evaluator.designation } : null,
          courseCoordinator: subject.courseCoordinator ? { name: subject.courseCoordinator.name } : null,
          labTeacherAId: subject.labTeacherAId,
          labTeacherBId: subject.labTeacherBId,
          labTeacherCId: subject.labTeacherCId,
          labTeacherA: subject.labTeacherA ? { name: subject.labTeacherA.name, department: subject.labTeacherA.department } : null,
          labTeacherB: subject.labTeacherB ? { name: subject.labTeacherB.name, department: subject.labTeacherB.department } : null,
          labTeacherC: subject.labTeacherC ? { name: subject.labTeacherC.name, department: subject.labTeacherC.department } : null
        } : null,
        access: (() => {
          const roles = getSubjectRoles(payload.userId, subject);
          const labSubmissions = courseFile.labSubmissions || [];
          const submittedBatchesMap: Record<string, boolean> = {};
          labSubmissions.forEach((sub: any) => {
            if (sub.status === 'SUBMITTED') {
              submittedBatchesMap[sub.batch] = true;
            }
          });

          const primaryBatch = roles.ownedBatches[0] || 'A';
          const isUserBatchSubmitted = Boolean(submittedBatchesMap[primaryBatch]);

          return {
            mode: roles.accessLevel === 'FULL' ? 'OWNER' : (roles.accessLevel === 'LAB' ? 'LAB_BATCH' : 'READ_ONLY'),
            accessLevel: roles.accessLevel,
            rolesSummary: roles.rolesSummary,
            batch: primaryBatch,
            ownedBatches: roles.ownedBatches,
            allowedItems: roles.accessLevel === 'LAB' ? LAB_ITEMS : COURSE_TEACHER_ITEM_INDICES,
            editableItems: roles.accessLevel === 'LAB' ? (isUserBatchSubmitted ? [] : LAB_ITEMS) : COURSE_TEACHER_ITEM_INDICES,
            isSubmitted: isUserBatchSubmitted,
            lockBannerText: (roles.accessLevel === 'LAB' && isUserBatchSubmitted) ? getLockBannerText(primaryBatch) : null,
            submittedBatchesMap,
            role: payload.role,
            isAdmin: payload.role === 'ADMIN',
            facultyName: callerName
          };
        })()
      },
      checklistItems: checklist
        .sort((a, b) => a.itemIndex - b.itemIndex)
        .map((item) =>
          stripBase64FromDocRecord(item, {
            cf: courseFile.id,
            item: item.itemIndex,
            ...(labBatch ? { batch: labBatch } : {}),
          })
        )
    });
  } catch (error: any) {
    return noStoreJson({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await props.params;
    const token = req.cookies.get('ppsu_auth_token')?.value;
    if (!token) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    const payload = await verifyToken(token);
    if (!payload) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    const courseFile = await getCourseFileById(id);
    if (!courseFile) {
      return noStoreJson({ error: 'Course file not found' }, { status: 404 });
    }

    const faculty = await getUserById(courseFile.facultyId);
    const subject = courseFile.subjectId ? await getSubjectById(courseFile.subjectId) : null;
    const isOwner = courseFile.facultyId === payload.userId;
    const isCourseTeacher = subject?.courseTeacherId === payload.userId;
    const isCourseCoordinator = subject?.courseCoordinatorId === payload.userId;
    const isAssignedEvaluator =
      (subject?.evaluatorId && subject.evaluatorId === payload.userId) ||
      (faculty?.assignedCoordinatorId && faculty.assignedCoordinatorId === payload.userId);
    const isLabTeacher = Boolean(
      subject && (
        subject.labTeacherAId === payload.userId ||
        subject.labTeacherBId === payload.userId ||
        subject.labTeacherCId === payload.userId
      )
    );
    const isCoordinator =
      payload.role === 'COORDINATOR' ||
      payload.role === 'EVALUATOR' ||
      payload.role === 'ADMIN' ||
      isAssignedEvaluator ||
      isCourseCoordinator;

    if (!isCoordinator && courseFile.status === 'APPROVED') {
      return noStoreJson({ error: 'This approved course file is permanently locked.' }, { status: 409 });
    }

    if ((payload.role === 'COORDINATOR' || payload.role === 'EVALUATOR') && courseFile.status === 'APPROVED') {
      return noStoreJson({ error: 'This course file has already been approved and is locked.' }, { status: 409 });
    }

    if (!isCoordinator && payload.role === 'FACULTY' && !isOwner && !isCourseTeacher && !isCourseCoordinator && !isAssignedEvaluator && !isLabTeacher) {
      return noStoreJson({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const {
      status,
      totalScore,
      rating,
      coordinatorRemarks,
      facultyName,
      department,
      school,
      semester,
      courseCode,
      courseTitle,
      facultySignatureName,
      facultySignatureUrl,
      facultySignedAt,
      facultyConfirmed,
      reviewerSignatureName,
      reviewerSignatureUrl,
      reviewerSignedAt,
      reviewerConfirmed,
      division
    } = body;

    const isUpdatingHeaderDetails =
      facultyName !== undefined ||
      department !== undefined ||
      school !== undefined ||
      semester !== undefined ||
      courseCode !== undefined ||
      courseTitle !== undefined ||
      division !== undefined;

    if (isUpdatingHeaderDetails && payload.role !== 'ADMIN') {
      return noStoreJson({ error: 'Only administrators can edit Faculty & Course Details.' }, { status: 403 });
    }

    if (!isCoordinator && status !== 'SUBMITTED' && status !== undefined) {
      return noStoreJson({ error: 'Faculty may only submit a completed course file.' }, { status: 403 });
    }

    if (status === 'SUBMITTED') {
      // IMPORTANT: getCourseFileById (used above) has no `include`, so courseFile.checklistItems
      // and courseFile.subject are always undefined. We use:
      //   - `subject` from line 364 (already correctly fetched via getSubjectById)
      //   - checklistItems fetched directly here
      const targetSubjectId = subject?.id || courseFile.subjectId;
      const schoolCode = normalizeSchoolCode(subject?.school || courseFile.school);
      const [subjectSharedDocs, schoolSharedDocs, checklistItems] = await Promise.all([
        targetSubjectId ? getSubjectSharedDocuments(targetSubjectId) : Promise.resolve([]),
        schoolCode ? getSchoolSharedDocuments(schoolCode) : Promise.resolve([]),
        getChecklistItemsByCourseFileId(courseFile.id)
      ]);
      // labSubmissions are not needed to validate Items 1 and 18 (those are lab-batch items)
      const items = mergeChecklistItemsInMemory(
        checklistItems,
        [],
        subject,
        subjectSharedDocs,
        schoolSharedDocs
      );

      const missingShared: string[] = [];

      const item1 = items.find((i: any) => i.itemIndex === 1);
      let parsedItem1: any = {};
      try { if (item1?.subItemsJson) parsedItem1 = JSON.parse(item1.subItemsJson); } catch (e) {}
      const item1Keys = ['vision', 'mission', 'deptVision', 'deptMission', 'peo', 'pso', 'po'];
      const item1AllText = item1Keys.every((k: string) => parsedItem1[k]?.textContent?.trim());
      const item1AllFile = item1Keys.every((k: string) => parsedItem1[k]?.fileName);
      const item1HasAnyContent = item1Keys.some((k: string) => parsedItem1[k]?.textContent?.trim() || parsedItem1[k]?.fileName);

      const isItem1Valid = Boolean(
        item1 && (
          item1.status === 'UPLOADED' ||
          item1.coordinatorUploaded ||
          item1.fileName ||
          item1.fileUrl ||
          item1.sharedFileName ||
          item1AllText ||
          item1AllFile ||
          item1HasAnyContent
        )
      );

      if (!isItem1Valid) {
        missingShared.push('Item 1 (Vision/Mission/Dept Vision/Dept Mission/PEO/PSO/PO)');
      }

      const item18 = items.find((i: any) => i.itemIndex === 18);
      const isItem18Valid = Boolean(
        item18 && (
          item18.status === 'UPLOADED' ||
          item18.coordinatorUploaded ||
          item18.fileName ||
          item18.fileUrl ||
          item18.sharedFileName
        )
      );

      if (!isItem18Valid) {
        missingShared.push('Item 18 (CO Attainment Action Plan)');
      }

      if (missingShared.length > 0) {
        // Name the coordinator so Faculty knows who to contact
        const coordinatorName = subject
          ? (subject as any).courseCoordinator?.name || (subject as any).evaluator?.name || null
          : faculty?.assignedCoordinatorId
            ? (await getUserById(faculty.assignedCoordinatorId))?.name || null
            : null;
        const contactHint = coordinatorName
          ? ` Please contact Course Coordinator ${coordinatorName} to complete these before submitting.`
          : ' Please ask your Course Coordinator to upload these shared documents before submitting.';
        return noStoreJson({
          error: `Cannot submit course file: The Course Coordinator has not completed all required shared uploads. Missing: ${missingShared.join(', ')}.${contactHint}`
        }, { status: 400 });
      }
    }

    const updates: any = {};
    if (status) updates.status = status;
    if (totalScore !== undefined) updates.totalScore = totalScore;
    if (rating !== undefined) updates.rating = rating;
    if (coordinatorRemarks !== undefined) updates.coordinatorRemarks = coordinatorRemarks;
    if (facultyName !== undefined) updates.facultyName = facultyName;
    if (department !== undefined) updates.department = department;
    if (school !== undefined) updates.school = school;
    if (semester !== undefined) updates.semester = semester;
    if (courseCode !== undefined) updates.courseCode = courseCode;
    if (courseTitle !== undefined) updates.courseTitle = courseTitle;
    if (division !== undefined) updates.division = division;

    if (facultySignatureName !== undefined) updates.facultySignatureName = facultySignatureName;
    if (facultySignatureUrl !== undefined) updates.facultySignatureUrl = facultySignatureUrl;
    if (facultySignedAt !== undefined) updates.facultySignedAt = facultySignedAt;
    if (facultyConfirmed !== undefined) updates.facultyConfirmed = facultyConfirmed;

    if (reviewerSignatureName !== undefined) updates.reviewerSignatureName = reviewerSignatureName;
    if (reviewerSignatureUrl !== undefined) updates.reviewerSignatureUrl = reviewerSignatureUrl;
    if (reviewerSignedAt !== undefined) updates.reviewerSignedAt = reviewerSignedAt;
    if (reviewerConfirmed !== undefined) updates.reviewerConfirmed = reviewerConfirmed;

    // SECTION 30: Score-Based Auto-Routing
    if (isCoordinator && (totalScore !== undefined || status === 'APPROVED')) {
      const wouldApprove = status === 'APPROVED' || (totalScore !== undefined && totalScore > 150);
      if (wouldApprove) {
        try {
          const { prisma } = await import('@/lib/mock-data');
          const unlockLogs = await prisma.labBatchUnlockLog.findMany({
            where: { courseFileId: id },
            select: { batch: true },
          });
          if (unlockLogs.length > 0) {
            const batches = Array.from(new Set(unlockLogs.map((l) => l.batch)));
            const subs = await prisma.labChecklistSubmission.findMany({
              where: { courseFileId: id, batch: { in: batches } },
              select: { batch: true, status: true },
            });
            const pendingBatches = batches.filter((b) =>
              subs.some((s) => s.batch === b && s.status !== 'SUBMITTED')
            );
            if (pendingBatches.length > 0) {
              return noStoreJson(
                { error: `Cannot approve course file while Batch ${pendingBatches.join(', ')} is unlocked and awaiting resubmission.` },
                { status: 409 }
              );
            }
          }
        } catch (err) {
          console.error('[course-files PUT] unlock check failed:', err);
        }
      }
    }

    if (isCoordinator && totalScore !== undefined) {
      if (totalScore < 126) {
        updates.status = 'NEEDS_REVISION';
        await addNotification(
          courseFile.facultyId,
          `Your course file ${courseFile.courseCode} (${courseFile.courseTitle}) scored ${totalScore}/200 and has been returned for revision.`
        );
      } else if (totalScore >= 126 && totalScore <= 150) {
        updates.status = 'UNDER_REVIEW';
        await addNotification(
          'user-admin',
          `Course file ${courseFile.courseCode} (${courseFile.courseTitle}) scored ${totalScore}/200 and requires Admin secondary review.`
        );
      } else {
        updates.status = 'APPROVED';
        const reportPath = await generateEvaluationReport(id);
        if (reportPath) {
          updates.generatedReportPath = reportPath;
        }
        await addNotification(
          courseFile.facultyId,
          `Congratulations! Your course file ${courseFile.courseCode} (${courseFile.courseTitle}) has been approved (Score: ${totalScore}/200).`
        );
      }
      await updateCourseFile(id, updates);
    } else {
      await updateCourseFile(id, updates);
      if (status === 'SUBMITTED') {
        await addNotification(
          subject?.evaluatorId || faculty?.assignedCoordinatorId || 'user-2',
          `Course file ${courseFile.courseCode} submitted by ${faculty?.name || 'Faculty'}.`
        );
      }
    }

    const updated = await getCourseFileById(id);
    return noStoreJson({ success: true, courseFile: updated });
  } catch (error: any) {
    return noStoreJson({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
