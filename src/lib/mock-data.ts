import { PrismaClient } from '@prisma/client';
import { User, CourseFile, ChecklistItem, Notification, Subject } from './db-types';
import { calculateCourseProgress, TOTAL_CHECKLIST_ITEMS } from './course-progress';

export const SAMPLE_PDF_DATA_URL = 'data:application/pdf;base64,JVBERi0xLjQKJSDigqwKMSAwIG9iagoxIDAgb2JqCjw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+CmVuZG9iago yIDAgb2JqCjw8L1R5cGUvUGFnZXMvQ291bnQgMS9LaWRzWzMgMCBSXT4+CmVuZG9iagozIDAgb2JqCjw8L1R5cGUvUGFnZS9NZWRpYUJveFswIDAgNjEyIDc5Ml0vUGFyZW50IDIgMCBSL1Jlc291cmNlczw8L0ZvbnQ8PC9GMSA0IDAgUj4+Pj4vQ29udGVudHMgNSAwIFI+PgplbmRvYmoKNCAwIG9iago8PC9UeXBlL0ZvbnQvU3VidHlwZS9UeXBlMS9CYXNlRm9udC9IZWx2ZXRpY2E+PgplbmRvYmoKNSAwIG9iago8PC9MZW5ndGggNzU+PnN0cmVhbQpCVAovRjEgMTIgVGYKNzIgNzEyIFRkCihQUDMgU2F2YW5pIFVuaXZlcnNpdHkgLSBDb3Vyc2UgRmlsZSBPZmZpY2lhbCBDb3Vyc2UgRmlsZSkgVGoKRW5kCnN0cmVhbQplbmRvYmoKdHJhaWxlcgo8PC9Sb290IDEgMCBSPj4KJSVFT0YK';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
export const prisma = globalForPrisma.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

const toUser = (u: any): User => ({ ...u, assignedCoordinatorId: u.assignedCoordinatorId ?? undefined });
const toCourseFile = (cf: any): CourseFile => ({
  ...cf,
  createdAt: cf.createdAt?.toISOString(),
  lastUpdated: cf.lastUpdated?.toISOString(),
  facultySignedAt: cf.facultySignedAt?.toISOString(),
  reviewerSignedAt: cf.reviewerSignedAt?.toISOString(),
});
const toNotification = (n: any): Notification => ({
  id: n.id, userId: n.userId, message: n.message, read: n.read, timestamp: n.createdAt.toISOString()
});

export const SCHOOL_OPTIONS = [
  { code: 'SOE', label: 'School of Engineering', aliases: ['SOE', 'School of Engineering'] },
  { code: 'IDS', label: 'IDS', aliases: ['IDS'] },
  { code: 'ICA', label: 'ICA', aliases: ['ICA'] }
];

export function normalizeSchoolCode(value?: string | null) {
  const normalized = String(value || '').trim().toLowerCase();
  const match = SCHOOL_OPTIONS.find((school) =>
    school.aliases.some((alias) => alias.toLowerCase() === normalized) ||
    school.code.toLowerCase() === normalized ||
    school.label.toLowerCase() === normalized
  );
  return match?.code || String(value || '').trim();
}



export async function getUsers() {
  const list = await prisma.user.findMany({ orderBy: { name: 'asc' } });
  return list.map(toUser);
}

export async function getUserByEmail(email: string) {
  const searchEmail = email.trim().toLowerCase();
  const user = await prisma.user.findFirst({ where: { email: { equals: searchEmail, mode: 'insensitive' } } });
  return user ? toUser(user) : null;
}

export async function getUserById(id: string) {
  const user = await prisma.user.findUnique({ where: { id } });
  return user ? toUser(user) : null;
}

const courseFileListSelect = {
  id: true,
  courseCode: true,
  courseTitle: true,
  semester: true,
  academicYear: true,
  progress: true,
  status: true,
  facultyId: true,
  facultyName: true,
  department: true,
  school: true,
  division: true,
  subjectId: true,
  createdAt: true,
  lastUpdated: true,
  facultySignatureName: true,
  facultySignatureUrl: true,
  facultySignedAt: true,
  facultyConfirmed: true,
  reviewerSignatureName: true,
  reviewerSignatureUrl: true,
  reviewerSignedAt: true,
  reviewerConfirmed: true,
  totalScore: true,
  rating: true,
  coordinatorRemarks: true,
  generatedReportPath: true,
  faculty: {
    select: {
      id: true,
      name: true,
      employeeId: true,
      department: true,
      school: true,
      assignedCoordinatorId: true
    }
  },
  checklistItems: {
    select: {
      itemIndex: true,
      status: true,
      fileName: true,
      fileUrl: true,
      subItemsJson: true
    }
  },
  labSubmissions: {
    select: {
      batch: true,
      itemIndex: true,
      status: true,
      fileName: true,
      fileUrl: true,
      subItemsJson: true
    }
  },
  subject: {
    select: {
      id: true,
      subjectCode: true,
      subjectName: true,
      division: true,
      semester: true,
      academicYear: true,
      school: true,
      courseCoordinatorId: true,
      courseTeacherId: true,
      labTeacherAId: true,
      labTeacherBId: true,
      labTeacherCId: true,
      evaluatorId: true,
      courseCoordinator: {
        select: { id: true, name: true, email: true, department: true }
      },
      evaluator: {
        select: { id: true, name: true, email: true, department: true }
      }
    }
  }
} as const;

export async function getCourseFiles() {
  const rawFiles = await prisma.courseFile.findMany({
    select: courseFileListSelect,
    orderBy: { lastUpdated: 'desc' }
  });
  return attachCourseFileProgress(rawFiles);
}

export async function getCourseFileById(id: string) {
  let file = await prisma.courseFile.findUnique({ where: { id } });
  if (!file) {
    file = await prisma.courseFile.findFirst({ where: { subjectId: id } });
  }
  if (!file) {
    const subject = await prisma.subject.findUnique({ where: { id } });
    if (subject && subject.courseTeacherId) {
      const teacher = await prisma.user.findUnique({ where: { id: subject.courseTeacherId } });
      if (teacher) {
        file = await prisma.$transaction(async (tx) => {
          return createSubjectCourseFile(tx, subject, teacher);
        });
      }
    }
  }
  return file ? toCourseFile(file) : undefined;
}

export async function getCourseFilesByFacultyId(facultyId: string) {
  // Step 1: find all subjects this faculty is directly teaching — 1 query (minimal fields)
  const subjects = await prisma.subject.findMany({
    where: {
      OR: [
        { courseTeacherId: facultyId },
        { labTeacherAId: facultyId },
        { labTeacherBId: facultyId },
        { labTeacherCId: facultyId }
      ]
    },
    select: {
      id: true,
      subjectCode: true,
      subjectName: true,
      department: true,
      school: true,
      division: true,
      semester: true,
      academicYear: true,
      courseTeacherId: true
    }
  });

  if (subjects.length > 0) {
    // Step 2: batch-fetch which of those subjects already have a course file — 1 query (no N+1 loop)
    const subjectIds = subjects.map((s) => s.id);
    const existingFiles = await prisma.courseFile.findMany({
      where: { subjectId: { in: subjectIds } },
      select: { subjectId: true }
    });
    const existingSubjectIds = new Set(existingFiles.map((f) => f.subjectId));

    // Step 3: only create missing ones — batch teacher lookup, then parallel creation
    const missingSubjects = subjects.filter(
      (s) => s.courseTeacherId && !existingSubjectIds.has(s.id)
    );

    if (missingSubjects.length > 0) {
      const teacherIds = [...new Set(missingSubjects.map((s) => s.courseTeacherId!))];
      const teachers = await prisma.user.findMany({
        where: { id: { in: teacherIds } }
      });
      const teacherMap = new Map(teachers.map((t) => [t.id, t]));

      // Create all missing course files in parallel transactions
      await Promise.all(
        missingSubjects.map((subject) => {
          const teacher = teacherMap.get(subject.courseTeacherId!);
          if (!teacher) return Promise.resolve();
          return prisma.$transaction((tx) => createSubjectCourseFile(tx, subject, teacher));
        })
      );
    }
  }

  // Step 4: final fetch with selective projection — strictly direct teaching assignments
  const rawFiles = await prisma.courseFile.findMany({
    where: {
      OR: [
        { facultyId },
        { subject: { OR: [{ courseTeacherId: facultyId }, { labTeacherAId: facultyId }, { labTeacherBId: facultyId }, { labTeacherCId: facultyId }] } }
      ]
    },
    select: courseFileListSelect,
    orderBy: { lastUpdated: 'desc' }
  });
  return attachCourseFileProgress(rawFiles);
}

export async function getCourseFileStatusCountsByFaculty() {
  const grouped = await prisma.courseFile.groupBy({
    by: ['facultyId', 'status'],
    _count: { _all: true }
  });
  return grouped.reduce<Record<string, { completed: number; pending: number; revision: number }>>((counts, row) => {
    const current = counts[row.facultyId] ?? { completed: 0, pending: 0, revision: 0 };
    if (row.status === 'APPROVED') current.completed = row._count._all;
    if (row.status === 'SUBMITTED' || row.status === 'UNDER_REVIEW') current.pending = row._count._all;
    if (row.status === 'NEEDS_REVISION') current.revision = row._count._all;
    counts[row.facultyId] = current;
    return counts;
  }, {});
}

export async function getCourseFilesForCoordinator(coordinatorId: string) {
  const rawFiles = await prisma.courseFile.findMany({
    where: {
      OR: [
        { subject: { evaluatorId: coordinatorId } },
        { subjectId: null, faculty: { assignedCoordinatorId: coordinatorId } }
      ]
    },
    select: courseFileListSelect,
    orderBy: { lastUpdated: 'desc' }
  });
  return attachCourseFileProgress(rawFiles);
}

export async function getAssignedFacultySummary(coordinatorId: string) {
  const subjects = await prisma.subject.findMany({
    where: { evaluatorId: coordinatorId }
  });
  const subjectFacultyIds = subjects
    .map((s) => s.courseCoordinatorId)
    .filter((id): id is string => Boolean(id));

  const faculty = await prisma.user.findMany({
    where: {
      role: 'FACULTY',
      OR: [
        { assignedCoordinatorId: coordinatorId },
        ...(subjectFacultyIds.length ? [{ id: { in: subjectFacultyIds } }] : [])
      ]
    },
    orderBy: { name: 'asc' }
  });

  const courseFiles = faculty.length
    ? await prisma.courseFile.findMany({
        where: { facultyId: { in: faculty.map((member) => member.id) } },
        orderBy: { lastUpdated: 'desc' }
      })
    : [];

  return faculty.map((member) => {
    const files = courseFiles.filter((file) => file.facultyId === member.id);
    const statusCounts = {
      approved: files.filter((file) => file.status === 'APPROVED').length,
      underReview: files.filter((file) => file.status === 'SUBMITTED' || file.status === 'UNDER_REVIEW').length,
      needsRevision: files.filter((file) => file.status === 'NEEDS_REVISION').length,
      notSubmitted: files.filter((file) => file.status === 'DRAFT').length
    };
    return {
      id: member.id,
      name: member.name,
      employeeId: member.employeeId,
      department: member.department,
      school: member.school,
      designation: member.designation,
      totalCourseFiles: files.length,
      statusCounts,
      courseFiles: files.map((file) => ({
        id: file.id,
        courseCode: file.courseCode,
        courseTitle: file.courseTitle,
        semester: file.semester,
        academicYear: file.academicYear,
        status: file.status,
        lastUpdated: file.lastUpdated
      }))
    };
  });
}

export async function getFacultyUnderCourseCoordinator(coordinatorId: string) {
  const subjects = await prisma.subject.findMany({
    where: { courseCoordinatorId: coordinatorId },
    include: {
      courseTeacher: true,
      labTeacherA: true,
      labTeacherB: true,
      labTeacherC: true,
      courseFile: true
    }
  });

  const facultyMap = new Map<string, { user: any; assignments: any[] }>();

  subjects.forEach((subj) => {
    const roles: Array<{ user: any; roleOnSubject: string }> = [
      { user: subj.courseTeacher, roleOnSubject: 'Course Teacher' },
      { user: subj.labTeacherA, roleOnSubject: 'Lab Teacher A' },
      { user: subj.labTeacherB, roleOnSubject: 'Lab Teacher B' },
      { user: subj.labTeacherC, roleOnSubject: 'Lab Teacher C' }
    ];

    // Group roles per user for this specific subject
    const userSubjectRolesMap = new Map<string, { user: any; roles: string[] }>();
    roles.forEach(({ user, roleOnSubject }) => {
      if (!user) return;
      if (!userSubjectRolesMap.has(user.id)) {
        userSubjectRolesMap.set(user.id, { user, roles: [] });
      }
      if (!userSubjectRolesMap.get(user.id)!.roles.includes(roleOnSubject)) {
        userSubjectRolesMap.get(user.id)!.roles.push(roleOnSubject);
      }
    });

    userSubjectRolesMap.forEach(({ user, roles }) => {
      if (!facultyMap.has(user.id)) {
        facultyMap.set(user.id, { user, assignments: [] });
      }
      facultyMap.get(user.id)!.assignments.push({
        subjectId: subj.id,
        subjectCode: subj.subjectCode,
        subjectName: subj.subjectName,
        semester: subj.semester,
        roleOnSubject: roles.join(', '),
        courseFileStatus: subj.courseFile?.status || 'NOT_SUBMITTED',
        courseFileId: subj.courseFile?.id || null
      });
    });
  });

  return Array.from(facultyMap.values()).map(({ user, assignments }) => ({
    id: user.id,
    name: user.name,
    employeeId: user.employeeId,
    department: user.department,
    school: user.school,
    designation: user.designation,
    assignments
  }));
}
export async function assignFacultyCoordinator(facultyId: string, coordinatorId: string) {
  const faculty = await prisma.user.findFirst({ where: { id: facultyId, role: 'FACULTY' } });
  if (!faculty) return false;
  await prisma.user.update({ where: { id: facultyId }, data: { assignedCoordinatorId: coordinatorId || null } });
  return true;
}

export async function createCourseFile(data: {
  courseCode: string; courseTitle: string; semester: string; academicYear: string; facultyId: string;
  facultyName?: string; department?: string; school?: string;
  division?: string;
}) {
  const faculty = await getUserById(data.facultyId);
  const subItems = (i: number) => i === 1
    ? JSON.stringify({ vision: null, mission: null, deptVision: null, deptMission: null, peo: null, pso: null, po: null })
    : i === 11 || i === 12
      ? JSON.stringify({ timetable: null, questionPaper: null, sampleAnswerSheet: null, additionalDocuments: [{ id: `doc-new-${i}-1`, name: 'Mark Statement & Result Analysis', fileName: null, fileUrl: null, fileType: null, uploadDate: null }] })
      : i === 15 ? JSON.stringify({ questionPaper: null, gradeSheet: null, resultAnalysis: null }) : null;
  const file = await prisma.$transaction(async tx => {
    const created = await tx.courseFile.create({ data: {
      ...data, facultyName: data.facultyName || faculty?.name, department: data.department || faculty?.department,
    school: data.school || faculty?.school, progress: 0, status: 'DRAFT'
    } });
    await tx.checklistItem.createMany({ data: Array.from({ length: TOTAL_CHECKLIST_ITEMS }, (_, index) => ({
      courseFileId: created.id, itemIndex: index + 1, status: 'EMPTY', subItemsJson: subItems(index + 1)
    })) });
    return created;
  });
  return toCourseFile(file);
}

const checklistSubItems = (i: number) => i === 1
  ? JSON.stringify({ vision: null, mission: null, deptVision: null, deptMission: null, peo: null, pso: null, po: null })
  : i === 11 || i === 12
    ? JSON.stringify({ timetable: null, questionPaper: null, sampleAnswerSheet: null, additionalDocuments: [{ id: `doc-new-${i}-1`, name: 'Mark Statement & Result Analysis', fileName: null, fileUrl: null, fileType: null, uploadDate: null }] })
    : i === 15 ? JSON.stringify({ questionPaper: null, gradeSheet: null, resultAnalysis: null }) : null;

async function createSubjectCourseFile(tx: any, subject: any, teacher: any) {
  const created = await tx.courseFile.create({ data: {
    courseCode: subject.subjectCode, courseTitle: subject.subjectName,
    semester: subject.semester, academicYear: subject.academicYear,
    facultyId: subject.courseTeacherId, facultyName: teacher.name,
    department: subject.department, school: subject.school, division: subject.division,
    subjectId: subject.id, progress: 0, status: 'DRAFT'
  } });
  await tx.checklistItem.createMany({ data: Array.from({ length: TOTAL_CHECKLIST_ITEMS }, (_, index) => ({
    courseFileId: created.id, itemIndex: index + 1, status: 'EMPTY', subItemsJson: checklistSubItems(index + 1)
  })) });
  return created;
}

const subjectInclude = {
  courseCoordinator: true, courseTeacher: true, labTeacherA: true, labTeacherB: true, labTeacherC: true, evaluator: true,
  courseFile: { select: { id: true, status: true } }
};

export async function getSubjects() {
  const list = await prisma.subject.findMany({ include: subjectInclude, orderBy: { createdAt: 'desc' } });
  return list as unknown as Subject[];
}

export async function getSubjectById(id: string) {
  return prisma.subject.findUnique({ where: { id }, include: subjectInclude });
}

export async function deleteSubject(id: string) {
  // Delete associated course file checklist items, then course file, then subject
  const courseFile = await prisma.courseFile.findFirst({ where: { subjectId: id } });
  if (courseFile) {
    await prisma.checklistItem.deleteMany({ where: { courseFileId: courseFile.id } });
    await prisma.labChecklistSubmission.deleteMany({ where: { courseFileId: courseFile.id } });
    await prisma.courseFile.delete({ where: { id: courseFile.id } });
  }
  await prisma.subjectSharedDocument.deleteMany({ where: { subjectId: id } });
  return prisma.subject.delete({ where: { id } });
}

export async function getSubjectForCourseFile(courseFileId: string) {
  const file = await prisma.courseFile.findUnique({ where: { id: courseFileId }, select: { subjectId: true } });
  return file?.subjectId ? getSubjectById(file.subjectId) : null;
}

export function getLabBatchForUser(subject: any, userId: string) {
  if (!subject || subject.courseTeacherId === userId || subject.courseCoordinatorId === userId) return null;
  if (subject.labTeacherAId === userId) return 'A';
  if (subject.labTeacherBId === userId) return 'B';
  if (subject.labTeacherCId === userId) return 'C';
  return undefined;
}

export async function getLabSubmission(courseFileId: string, batch: string, itemIndex: number) {
  return prisma.labChecklistSubmission.findUnique({ where: { courseFileId_batch_itemIndex: { courseFileId, batch, itemIndex } } });
}

export async function upsertLabSubmission(courseFileId: string, facultyId: string, batch: string, itemIndex: number, updates: Record<string, unknown>) {
  return prisma.labChecklistSubmission.upsert({
    where: { courseFileId_batch_itemIndex: { courseFileId, batch, itemIndex } },
    create: { courseFileId, facultyId, batch, itemIndex, ...updates },
    update: { facultyId, ...updates }
  });
}

export async function getLabSubmissions(courseFileId: string) {
  return prisma.labChecklistSubmission.findMany({ where: { courseFileId }, orderBy: [{ itemIndex: 'asc' }, { batch: 'asc' }] });
}

export const SHARED_COORDINATOR_ITEM_INDICES = [1, 3, 5, 6, 7, 10, 11, 12, 15, 18];

const sharedDocSelect = {
  id: true,
  subjectId: true,
  itemIndex: true,
  status: true,
  fileName: true,
  fileUrl: true,
  subItemsJson: true,
  createdAt: true,
  updatedAt: true
} as const;

export async function getSubjectSharedDocuments(
  subjectId: string,
  knownSubject?: { subjectCode: string; academicYear: string; semester: string } | null
) {
  const subject = knownSubject ?? await prisma.subject.findUnique({
    where: { id: subjectId },
    select: { subjectCode: true, academicYear: true, semester: true }
  });

  if (!subject) {
    return prisma.subjectSharedDocument.findMany({
      where: { subjectId },
      select: sharedDocSelect,
      orderBy: { itemIndex: 'asc' }
    });
  }

  const siblings = await prisma.subject.findMany({
    where: {
      subjectCode: subject.subjectCode,
      academicYear: subject.academicYear,
      semester: subject.semester
    },
    select: { id: true }
  });

  const siblingIds = siblings.map(s => s.id);
  if (!siblingIds.includes(subjectId)) siblingIds.push(subjectId);

  const docs = await prisma.subjectSharedDocument.findMany({
    where: { subjectId: { in: siblingIds } },
    select: sharedDocSelect,
    orderBy: [{ itemIndex: 'asc' }, { updatedAt: 'desc' }]
  });

  // Deduplicate by itemIndex: prefer the document directly belonging to subjectId, or the most recent one
  const map = new Map<number, typeof docs[0]>();
  for (const doc of docs) {
    const existing = map.get(doc.itemIndex);
    if (!existing) {
      map.set(doc.itemIndex, doc);
    } else if (doc.subjectId === subjectId) {
      map.set(doc.itemIndex, doc);
    }
  }

  return Array.from(map.values()).sort((a, b) => a.itemIndex - b.itemIndex);
}

export async function getSubjectSharedDocumentsBatch(
  subjects: Array<{ id: string; subjectCode: string; academicYear: string; semester: string }>
): Promise<Map<string, any[]>> {
  const result = new Map<string, any[]>();
  if (!subjects.length) return result;

  const uniqueTuplesMap = new Map<string, { subjectCode: string; academicYear: string; semester: string }>();
  for (const s of subjects) {
    const key = `${s.subjectCode}__${s.academicYear}__${s.semester}`;
    if (!uniqueTuplesMap.has(key)) {
      uniqueTuplesMap.set(key, {
        subjectCode: s.subjectCode,
        academicYear: s.academicYear,
        semester: s.semester
      });
    }
  }

  const allSiblings = await prisma.subject.findMany({
    where: { OR: Array.from(uniqueTuplesMap.values()) },
    select: { id: true, subjectCode: true, academicYear: true, semester: true }
  });

  const groupIdsByTuple = new Map<string, string[]>();
  const allSubjectIds = new Set<string>(subjects.map(s => s.id));
  for (const sib of allSiblings) {
    allSubjectIds.add(sib.id);
    const key = `${sib.subjectCode}__${sib.academicYear}__${sib.semester}`;
    const list = groupIdsByTuple.get(key) || [];
    list.push(sib.id);
    groupIdsByTuple.set(key, list);
  }

  const allDocs = allSubjectIds.size > 0
    ? await prisma.subjectSharedDocument.findMany({
        where: { subjectId: { in: Array.from(allSubjectIds) } },
        select: sharedDocSelect,
        orderBy: [{ itemIndex: 'asc' }, { updatedAt: 'desc' }]
      })
    : [];

  const docsBySubjectId = new Map<string, any[]>();
  for (const doc of allDocs) {
    const list = docsBySubjectId.get(doc.subjectId) || [];
    list.push(doc);
    docsBySubjectId.set(doc.subjectId, list);
  }

  for (const s of subjects) {
    const key = `${s.subjectCode}__${s.academicYear}__${s.semester}`;
    const siblingIds = groupIdsByTuple.get(key) || [s.id];
    const map = new Map<number, any>();
    for (const sid of siblingIds) {
      for (const doc of docsBySubjectId.get(sid) || []) {
        const existing = map.get(doc.itemIndex);
        if (!existing || doc.subjectId === s.id) {
          map.set(doc.itemIndex, doc);
        }
      }
    }
    result.set(s.id, Array.from(map.values()).sort((a, b) => a.itemIndex - b.itemIndex));
  }

  return result;
}

export async function getSchoolSharedDocuments(school?: string | null) {
  const code = normalizeSchoolCode(school);
  if (!code) return [];
  return prisma.schoolSharedDocument.findMany({
    where: { school: code },
    orderBy: { itemIndex: 'asc' }
  });
}

export async function getSchoolSharedDocumentsForSchools(schools: string[]) {
  const codes = [...new Set(schools.map(normalizeSchoolCode).filter(Boolean))];
  if (!codes.length) return [];
  return prisma.schoolSharedDocument.findMany({
    where: { school: { in: codes } },
    orderBy: [{ school: 'asc' }, { itemIndex: 'asc' }]
  });
}

export async function upsertSchoolSharedDocument(
  school: string,
  itemIndex: number,
  updates: { status?: string; fileName?: string | null; fileUrl?: string | null; subItemsJson?: string | null }
) {
  const code = normalizeSchoolCode(school);
  return prisma.schoolSharedDocument.upsert({
    where: { school_itemIndex: { school: code, itemIndex } },
    create: { school: code, itemIndex, status: updates.status || 'EMPTY', ...updates },
    update: updates
  });
}

export async function upsertSubjectSharedDocument(
  subjectId: string,
  itemIndex: number,
  updates: { status?: string; fileName?: string | null; fileUrl?: string | null; subItemsJson?: string | null }
) {
  const primaryDoc = await prisma.subjectSharedDocument.upsert({
    where: { subjectId_itemIndex: { subjectId, itemIndex } },
    create: { subjectId, itemIndex, status: updates.status || 'EMPTY', ...updates },
    update: updates
  });

  try {
    const subject = await prisma.subject.findUnique({
      where: { id: subjectId },
      select: { subjectCode: true, academicYear: true, semester: true }
    });
    if (subject) {
      const siblings = await prisma.subject.findMany({
        where: {
          subjectCode: subject.subjectCode,
          academicYear: subject.academicYear,
          semester: subject.semester,
          id: { not: subjectId }
        },
        select: { id: true }
      });
      for (const sibling of siblings) {
        await prisma.subjectSharedDocument.upsert({
          where: { subjectId_itemIndex: { subjectId: sibling.id, itemIndex } },
          create: { subjectId: sibling.id, itemIndex, status: updates.status || 'EMPTY', ...updates },
          update: updates
        });
      }
    }
  } catch (err) {
    console.error('Error syncing shared document to sibling subjects:', err);
  }

  return primaryDoc;
}

export async function getSubjectsByCoordinatorId(coordinatorId: string) {
  const list = await prisma.subject.findMany({
    where: { courseCoordinatorId: coordinatorId },
    include: {
      ...subjectInclude,
      sharedDocuments: { orderBy: { itemIndex: 'asc' } }
    },
    orderBy: { createdAt: 'desc' }
  });

  // Group by (subjectCode, academicYear, semester) so shared docs uploaded once appear across all divisions
  const sharedDocsByGroup = new Map<string, Map<number, any>>();
  for (const s of list) {
    const key = `${s.subjectCode}_${s.academicYear}_${s.semester}`;
    if (!sharedDocsByGroup.has(key)) sharedDocsByGroup.set(key, new Map());
    const groupMap = sharedDocsByGroup.get(key)!;
    for (const doc of s.sharedDocuments || []) {
      if (!groupMap.has(doc.itemIndex) || doc.status === 'UPLOADED') {
        groupMap.set(doc.itemIndex, doc);
      }
    }
  }

  return list.map((s) => {
    const key = `${s.subjectCode}_${s.academicYear}_${s.semester}`;
    const groupMap = sharedDocsByGroup.get(key);
    if (!groupMap) return s;
    const mergedDocs = Array.from(groupMap.values()).sort((a, b) => a.itemIndex - b.itemIndex);
    return {
      ...s,
      sharedDocuments: mergedDocs
    };
  });
}

function withBatchJson(item: any, batch: string, facultyName?: string) {
  let parsed: any = {};
  try { parsed = item?.subItemsJson ? JSON.parse(item.subItemsJson) : {}; } catch (e) {}
  return { ...item, batch, facultyName, subItemsJson: JSON.stringify({ ...parsed, batch }) };
}

export function normalizeSemesterKey(value?: string | null): string {
  if (!value) return '';
  const str = String(value).trim();
  const numMatch = str.match(/\d+/);
  if (numMatch) return `SEM ${numMatch[0]}`;
  return str.toUpperCase();
}

export function mergeChecklistItemsInMemory(items: any[], submissions: any[], subject?: any, sharedDocs: any[] = [], schoolSharedDocs: any[] = []) {
  const facultyNames = new Map<string, string>();
  if (subject?.labTeacherA) facultyNames.set('A', subject.labTeacherA.name);
  if (subject?.labTeacherB) facultyNames.set('B', subject.labTeacherB.name);
  if (subject?.labTeacherC) facultyNames.set('C', subject.labTeacherC.name);
  const sharedMap = new Map(sharedDocs.map((sd: any) => [sd.itemIndex, sd]));
  const schoolSharedMap = new Map(schoolSharedDocs.map((sd: any) => [sd.itemIndex, sd]));

  return items.map((item: any) => {
    let currentItem = { ...item };

    // Item 5 (Department Academic Calendar) is managed centrally by Admin per School & Semester
    if (item.itemIndex === 5) {
      const item5Doc = schoolSharedMap.get(5);
      let adminCal: any = null;
      if (item5Doc?.subItemsJson) {
        try {
          const parsed = JSON.parse(item5Doc.subItemsJson);
          const semKey = subject?.semester || item.semester || items.find((i: any) => i.semester)?.semester;
          const normSem = normalizeSemesterKey(semKey);
          if (parsed.semesters && parsed.semesters[normSem]) {
            adminCal = parsed.semesters[normSem];
          } else if (parsed.terms) {
            for (const t of Object.values(parsed.terms) as any[]) {
              if (t.semesters && t.semesters[normSem]) {
                adminCal = t.semesters[normSem];
                break;
              } else if (t.commonFile) {
                adminCal = t.commonFile;
              }
            }
          }
        } catch (e) {}
      }
      if (!adminCal && item5Doc && (item5Doc.fileName || item5Doc.fileUrl)) {
        adminCal = { fileName: item5Doc.fileName, fileUrl: item5Doc.fileUrl };
      }

      const resolvedFileUrl = adminCal?.fileUrl || item5Doc?.fileUrl || (() => {
        if (!item5Doc?.subItemsJson) return null;
        try {
          const parsed = JSON.parse(item5Doc.subItemsJson);
          if (parsed.terms) {
            for (const t of Object.values(parsed.terms) as any[]) {
              if (t?.commonFile?.fileUrl) return t.commonFile.fileUrl;
            }
          }
          if (parsed.commonFile?.fileUrl) return parsed.commonFile.fileUrl;
        } catch (e) {}
        return null;
      })();

      const resolvedFileName = adminCal?.fileName || item5Doc?.fileName || 'Academic_Calendar.pdf';

      if (adminCal || item5Doc) {
        currentItem = {
          ...currentItem,
          status: 'UPLOADED',
          fileName: resolvedFileName,
          fileUrl: resolvedFileUrl,
          isAdminPublished: true,
          isLocked: true,
          subItemsJson: JSON.stringify({
            isAdminPublished: true,
            termType: adminCal?.termType,
            fileName: resolvedFileName,
            fileUrl: resolvedFileUrl,
            updatedAt: adminCal?.updatedAt || item5Doc?.updatedAt
          })
        };
      } else {
        currentItem = {
          ...currentItem,
          status: 'EMPTY',
          fileName: null,
          fileUrl: null,
          isAdminPublished: false,
          isLocked: true,
          subItemsJson: JSON.stringify({ isAdminPublished: false, pendingMessage: 'Not uploaded yet — pending Admin' })
        };
      }
    }

    // Merge Course Coordinator shared document if item is in SHARED_COORDINATOR_ITEM_INDICES
    // Note: Item 5 is admin-managed (handled above) and must NOT be treated as coordinator-shared.
    if (SHARED_COORDINATOR_ITEM_INDICES.includes(item.itemIndex) && item.itemIndex !== 5) {
      const shared = sharedMap.get(item.itemIndex) || schoolSharedMap.get(item.itemIndex);

      let sharedParsed: any = {};
      if (shared?.subItemsJson) {
        try {
          sharedParsed = JSON.parse(shared.subItemsJson);
        } catch (e) {}
      }

      // Check if uploaded either via shared.status === 'UPLOADED', shared.fileName, or sub-item uploads/texts
      let isSharedUploaded: boolean;
      if (item.itemIndex === 1) {
        // For Item 1, respect the active mode (TEXT vs UPLOAD)
        const mode: string = sharedParsed?.item1Mode || 'TEXT';
        const subKeys = ['vision', 'mission', 'deptVision', 'deptMission', 'peo', 'pso', 'po'];
        if (mode === 'UPLOAD') {
          const hasFile = subKeys.some((k: string) => sharedParsed?.[k]?.fileUrl || sharedParsed?.[k]?.fileName);
          isSharedUploaded = Boolean(hasFile || shared?.fileName || shared?.fileUrl);
        } else {
          const hasText = subKeys.some((k: string) => sharedParsed?.[k]?.textContent?.trim());
          isSharedUploaded = Boolean(hasText || shared?.fileName || shared?.fileUrl);
        }
      } else {
        const hasSubContent = sharedParsed && typeof sharedParsed === 'object' && Object.values(sharedParsed).some((val: any) => val && (val.fileName || val.fileUrl || val.textContent));
        isSharedUploaded = Boolean(shared && (shared.status === 'UPLOADED' || shared.fileName || shared.fileUrl || hasSubContent));
      }

      let teacherParsed: any = {};
      if (item.subItemsJson) {
        try {
          teacherParsed = JSON.parse(item.subItemsJson);
        } catch (e) {}
      }

      const mergedSubItemsJson = JSON.stringify({
        ...teacherParsed,
        ...sharedParsed,
        isCoordinatorShared: true,
        school: (item.itemIndex === 1 || item.itemIndex === 18) ? shared?.school || normalizeSchoolCode(subject?.school) : undefined,
        coordinatorUploaded: isSharedUploaded,
        sharedFileName: shared?.fileName || null,
        sharedFileUrl: shared?.fileUrl || null
      });

      currentItem = {
        ...currentItem,
        subItemsJson: mergedSubItemsJson,
        isCoordinatorShared: true,
        school: (item.itemIndex === 1 || item.itemIndex === 18) ? shared?.school || normalizeSchoolCode(subject?.school) : undefined,
        coordinatorUploaded: isSharedUploaded,
        sharedStatus: isSharedUploaded ? 'UPLOADED' : 'PENDING',
        sharedFileName: shared?.fileName || null,
        sharedFileUrl: shared?.fileUrl || null,
        status: isSharedUploaded ? 'UPLOADED' : (currentItem.status || 'EMPTY'),
        fileName: shared?.fileName || currentItem.fileName || (isSharedUploaded ? 'Coordinator Shared Document' : null),
        fileUrl: shared?.fileUrl || currentItem.fileUrl || null
      };
    }

    if (![2, 4, 8, 9, 14].includes(item.itemIndex)) return currentItem;

    const related = submissions.filter((submission: any) => submission.itemIndex === item.itemIndex);
    const assignedBatches = ['B', 'C'].filter((batch) => batch === 'B' ? Boolean(subject?.labTeacherBId) : Boolean(subject?.labTeacherCId));
    const existingBatches = new Set(related.map((submission: any) => submission.batch));
    const pending = assignedBatches.filter((batch) => !existingBatches.has(batch)).map((batch) => ({ batch, status: 'PENDING', subItemsJson: JSON.stringify({ batch, pending: true }), facultyName: facultyNames.get(batch) }));
    
    const batchSubmissions = [
      withBatchJson(currentItem, 'A', facultyNames.get('A')),
      ...related.map((submission: any) => withBatchJson(submission, submission.batch, facultyNames.get(submission.batch))),
      ...pending
    ];

    // For Item 4, auto-merge all batch student lists into one combined list in subItemsJson
    let subItemsJson = currentItem.subItemsJson;
    if (item.itemIndex === 4) {
      let combinedStudents: any[] = [];
      const seenIds = new Set();

      const parseStudents = (jsonStr?: string) => {
        if (!jsonStr) return [];
        try {
          const parsed = JSON.parse(jsonStr);
          return Array.isArray(parsed.students) ? parsed.students : [];
        } catch (e) {
          return [];
        }
      };

      // Add main/Course Teacher item students first
      parseStudents(currentItem.subItemsJson).forEach((st: any) => {
        const id = st.id || st.studentId || st.enrolmentNumber;
        if (id && !seenIds.has(id)) {
          seenIds.add(id);
          combinedStudents.push(st);
        }
      });

      // Add lab batch submissions students
      related.forEach((sub: any) => {
        parseStudents(sub.subItemsJson).forEach((st: any) => {
          const id = st.id || st.enrolmentNumber;
          if (id && !seenIds.has(id)) {
            seenIds.add(id);
            combinedStudents.push(st);
          }
        });
      });

      let existingSubItems: any = {};
      try { existingSubItems = currentItem.subItemsJson ? JSON.parse(currentItem.subItemsJson) : {}; } catch (e) {}
      subItemsJson = JSON.stringify({ ...existingSubItems, students: combinedStudents });
    } else if (item.itemIndex === 8 || item.itemIndex === 9) {
      let existingSubItems: any = {};
      try { existingSubItems = currentItem.subItemsJson ? JSON.parse(currentItem.subItemsJson) : {}; } catch (e) {}

      // Get master student list from Item 4
      const item4 = items.find((i: any) => i.itemIndex === 4);
      let masterStudents: any[] = [];
      const masterSeen = new Set<string>();

      const parseStudents = (jsonStr?: string) => {
        if (!jsonStr) return [];
        try {
          const parsed = JSON.parse(jsonStr);
          return Array.isArray(parsed.students) ? parsed.students : [];
        } catch (e) {
          return [];
        }
      };

      if (item4) {
        parseStudents(item4.subItemsJson).forEach((st: any) => {
          const id = st.id || st.studentId || st.enrolmentNumber;
          if (id && !masterSeen.has(id)) {
            masterSeen.add(id);
            masterStudents.push({ id, studentId: id, name: st.name || '', enrolmentNumber: st.enrolmentNumber || '', batch: st.batch || 'A' });
          }
        });
        const item4Submissions = submissions.filter((s: any) => s.itemIndex === 4);
        item4Submissions.forEach((sub: any) => {
          parseStudents(sub.subItemsJson).forEach((st: any) => {
            const id = st.id || st.studentId || st.enrolmentNumber;
            if (id && !masterSeen.has(id)) {
              masterSeen.add(id);
              masterStudents.push({ id, studentId: id, name: st.name || '', enrolmentNumber: st.enrolmentNumber || '', batch: st.batch || sub.batch || 'A' });
            }
          });
        });
      }

      // Collect data maps per batch submission
      const batchDataMap = new Map<string, any>();
      related.forEach((sub: any) => {
        parseStudents(sub.subItemsJson).forEach((st: any) => {
          const id = st.id || st.studentId || st.enrolmentNumber;
          if (id) {
            batchDataMap.set(id, { ...st, batch: sub.batch || st.batch });
          }
        });
      });

      const mainStudentsMap = new Map<string, any>();
      parseStudents(currentItem.subItemsJson).forEach((st: any) => {
        const id = st.id || st.studentId || st.enrolmentNumber;
        if (id) mainStudentsMap.set(id, st);
      });

      const mergedStudents: any[] = masterStudents.map((st: any) => {
        const batchData = batchDataMap.get(st.id);
        const mainData = mainStudentsMap.get(st.id);
        return {
          ...st,
          ...mainData,
          ...batchData,
          id: st.id,
          studentId: st.id,
          name: st.name,
          enrolmentNumber: st.enrolmentNumber,
          batch: st.batch || batchData?.batch || mainData?.batch || 'A'
        };
      });

      const mergedSeen = new Set(mergedStudents.map((st: any) => st.id));
      mainStudentsMap.forEach((st: any, id: string) => {
        if (st?.isManual && !mergedSeen.has(id)) {
          mergedSeen.add(id);
          mergedStudents.push(st);
        }
      });
      batchDataMap.forEach((st: any, id: string) => {
        if (st?.isManual && !mergedSeen.has(id)) {
          mergedSeen.add(id);
          mergedStudents.push(st);
        }
      });

      // Merge per-batch sectionFiles (A, B, C) while preserving any legacy flat sectionFiles untouched
      const sectionFilesByBatch: Record<string, Record<string, any>> = {};
      if (existingSubItems.sectionFilesByBatch && typeof existingSubItems.sectionFilesByBatch === 'object') {
        for (const [bKey, bFiles] of Object.entries(existingSubItems.sectionFilesByBatch)) {
          if (bFiles && typeof bFiles === 'object') {
            sectionFilesByBatch[bKey] = { ...(bFiles as Record<string, any>) };
          }
        }
      }
      related.forEach((sub: any) => {
        if (!sub?.subItemsJson) return;
        try {
          const parsedSub = JSON.parse(sub.subItemsJson);
          if (parsedSub?.sectionFiles && typeof parsedSub.sectionFiles === 'object') {
            const bKey = String(sub.batch || parsedSub.batch || 'A').toUpperCase().trim();
            sectionFilesByBatch[bKey] = {
              ...(sectionFilesByBatch[bKey] || {}),
              ...parsedSub.sectionFiles,
            };
          }
        } catch {}
      });

      subItemsJson = JSON.stringify({
        ...existingSubItems,
        sectionFilesByBatch,
        students: mergedStudents,
        merged: true
      });
    }

    return {
      ...currentItem,
      subItemsJson,
      batchSubmissions,
      merged: true
    };
  });
}

export async function getCourseFileDetailWithChecklist(id: string) {
  const detailInclude = {
    faculty: true,
    subject: { include: subjectInclude },
    checklistItems: { orderBy: { itemIndex: 'asc' as const } },
    labSubmissions: { orderBy: [{ itemIndex: 'asc' as const }, { batch: 'asc' as const }] }
  };

  // Fast-path 1: Try primary key lookup by courseFile.id (~15ms on indexed PK)
  let file: any = await prisma.courseFile.findUnique({ where: { id }, include: detailInclude });

  // Fast-path 2: Try lookup by subjectId if id was a subject ID instead of courseFile ID
  if (!file) {
    file = await prisma.courseFile.findFirst({ where: { subjectId: id }, include: detailInclude });
  }

  // Fallback: If subject exists but course file hasn't been auto-created yet
  if (!file) {
    const subject = await prisma.subject.findUnique({ where: { id } });
    if (subject?.courseTeacherId) {
      const teacher = await prisma.user.findUnique({ where: { id: subject.courseTeacherId } });
      if (teacher) {
        await prisma.$transaction((tx) => createSubjectCourseFile(tx, subject, teacher));
        file = await prisma.courseFile.findFirst({ where: { subjectId: id }, include: detailInclude });
      }
    }
  }

  return file ?? null;
}

export async function getMergedChecklistItems(courseFileId: string) {
  const [items, submissions] = await Promise.all([getChecklistItemsByCourseFileId(courseFileId), getLabSubmissions(courseFileId)]);
  const subject = await getSubjectForCourseFile(courseFileId);
  const cf = await getCourseFileById(courseFileId);
  const sharedDocs = subject?.id ? await getSubjectSharedDocuments(subject.id, subject) : [];
  const schoolCode = normalizeSchoolCode(subject?.school || cf?.school);
  const schoolSharedDocs = schoolCode ? await getSchoolSharedDocuments(schoolCode) : [];
  return mergeChecklistItemsInMemory(items, submissions, subject, sharedDocs, schoolSharedDocs);
}

export async function createSubject(data: {
  subjectCode: string; subjectName: string; department: string; school: string;
  division: string;
  semester: string; academicYear: string; courseCoordinatorId: string;
  courseTeacherId: string; labTeacherAId?: string | null; labTeacherBId?: string | null; labTeacherCId?: string | null; evaluatorId: string;
}) {
  // Resolve the teacher BEFORE opening the transaction — saves one round-trip inside the tx.
  const teacher = await prisma.user.findUnique({ where: { id: data.courseTeacherId } });
  if (!teacher) throw new Error('Course Teacher not found');

  // Transaction only performs the atomic writes: subject + courseFile + 19 checklist rows.
  const subject = await prisma.$transaction(async tx => {
    const created = await tx.subject.create({ data: { ...data, labTeacherAId: data.labTeacherAId || null, labTeacherBId: data.labTeacherBId || null, labTeacherCId: data.labTeacherCId || null } });
    await createSubjectCourseFile(tx, created, teacher);
    return created;
  }, { timeout: 20000, maxWait: 10000 });

  // Fetch the full subject with relations AFTER the transaction — saves one more round-trip inside the tx.
  return prisma.subject.findUnique({ where: { id: subject.id }, include: subjectInclude });
}

export async function updateSubject(id: string, data: {
  subjectCode: string; subjectName: string; department: string; school: string;
  division: string;
  semester: string; academicYear: string; courseCoordinatorId: string;
  courseTeacherId: string; labTeacherAId?: string | null; labTeacherBId?: string | null; labTeacherCId?: string | null; evaluatorId: string;
}) {
  // Resolve reads BEFORE the transaction to minimise round-trips inside the tx.
  const [teacher, existingFile] = await Promise.all([
    prisma.user.findUnique({ where: { id: data.courseTeacherId } }),
    prisma.courseFile.findUnique({ where: { subjectId: id } }),
  ]);
  if (!teacher) throw new Error('Course Teacher not found');

  // Transaction only performs the atomic writes: subject update + courseFile create/update.
  const subject = await prisma.$transaction(async tx => {
    const updated = await tx.subject.update({ where: { id }, data: { ...data, labTeacherAId: data.labTeacherAId || null, labTeacherBId: data.labTeacherBId || null, labTeacherCId: data.labTeacherCId || null } });
    if (!existingFile) {
      await createSubjectCourseFile(tx, updated, teacher);
    } else if (existingFile.status === 'DRAFT') {
      await tx.courseFile.update({ where: { id: existingFile.id }, data: {
        courseCode: updated.subjectCode, courseTitle: updated.subjectName,
        department: updated.department, school: updated.school, division: updated.division, semester: updated.semester,
        academicYear: updated.academicYear, facultyId: updated.courseTeacherId, facultyName: teacher.name
      } });
    }
    return updated;
  }, { timeout: 20000, maxWait: 10000 });

  // Fetch the full subject with relations AFTER the transaction.
  return prisma.subject.findUnique({ where: { id: subject.id }, include: subjectInclude });
}

export async function getChecklistItemsByCourseFileId(courseFileId: string) {
  return prisma.checklistItem.findMany({ where: { courseFileId }, orderBy: { itemIndex: 'asc' } });
}

export async function attachCourseFileProgress(courseFiles: any[]) {
  if (!courseFiles || courseFiles.length === 0) return courseFiles;

  const schools = [...new Set(
    courseFiles.map((cf: any) => normalizeSchoolCode(cf.subject?.school || cf.school)).filter(Boolean)
  )] as string[];

  const subjectMap = new Map<string, { id: string; subjectCode: string; academicYear: string; semester: string }>();
  for (const cf of courseFiles) {
    const sub = cf.subject;
    if (sub?.id && sub.subjectCode && sub.academicYear && sub.semester) {
      subjectMap.set(sub.id, {
        id: sub.id,
        subjectCode: sub.subjectCode,
        academicYear: sub.academicYear,
        semester: sub.semester
      });
    }
  }

  const [schoolSharedDocs, sharedDocsBySubjectId] = await Promise.all([
    getSchoolSharedDocumentsForSchools(schools),
    getSubjectSharedDocumentsBatch(Array.from(subjectMap.values()))
  ]);

  return courseFiles.map((cf: any) => {
    const subjectId = cf.subjectId || cf.subject?.id;
    const schoolCode = normalizeSchoolCode(cf.subject?.school || cf.school);
    const subjectShared = subjectId ? (sharedDocsBySubjectId.get(subjectId) || []) : [];
    const schoolShared = schoolSharedDocs.filter((d: any) => d.school === schoolCode);

    const merged = mergeChecklistItemsInMemory(
      cf.checklistItems || [],
      cf.labSubmissions || [],
      cf.subject,
      subjectShared,
      schoolShared
    );

    const { completed } = calculateCourseProgress(merged, cf);
    return {
      ...cf,
      progress: completed
    };
  });
}

export async function syncCourseFileProgress(tx: any, courseFileId: string) {
  const cf = await tx.courseFile.findUnique({
    where: { id: courseFileId },
    include: {
      checklistItems: true,
      labSubmissions: true,
      subject: { include: { ...subjectInclude, sharedDocuments: true } }
    }
  });
  if (!cf) return;
  const schoolSharedDocs = await tx.schoolSharedDocument.findMany();
  const schoolCode = normalizeSchoolCode(cf.subject?.school || cf.school);
  const subjectShared = cf.subject?.sharedDocuments || [];
  const schoolShared = schoolSharedDocs.filter((d: any) => d.school === schoolCode);

  const merged = mergeChecklistItemsInMemory(
    cf.checklistItems || [],
    cf.labSubmissions || [],
    cf.subject,
    subjectShared,
    schoolShared
  );

  const { completed } = calculateCourseProgress(merged, cf);
  await tx.courseFile.update({ where: { id: courseFileId }, data: { progress: completed } });
}

export async function updateChecklistItem(courseFileId: string, itemIndex: number, updates: Partial<Omit<ChecklistItem, 'id' | 'courseFileId' | 'itemIndex'>>) {
  return prisma.$transaction(async tx => {
    const item = await tx.checklistItem.upsert({
      where: { courseFileId_itemIndex: { courseFileId, itemIndex } },
      create: { courseFileId, itemIndex, status: updates.status ?? 'EMPTY', ...updates },
      update: updates
    });
    await syncCourseFileProgress(tx, courseFileId);
    return item;
  }, { timeout: 20000, maxWait: 10000 });
}

export async function updateChecklistItemsBatch(courseFileId: string, updatesList: Array<{ itemIndex: number; updates: Partial<Omit<ChecklistItem, 'id' | 'courseFileId' | 'itemIndex'>> }>) {
  return prisma.$transaction(async tx => {
    for (const { itemIndex, updates } of updatesList) {
      await tx.checklistItem.upsert({
        where: { courseFileId_itemIndex: { courseFileId, itemIndex } },
        create: { courseFileId, itemIndex, status: updates.status ?? 'EMPTY', ...updates },
        update: updates
      });
    }
    await syncCourseFileProgress(tx, courseFileId);
    return tx.checklistItem.findMany({ where: { courseFileId } });
  }, { timeout: 20000, maxWait: 10000 });
}


export async function updateCourseFile(courseFileId: string, updates: Partial<Omit<CourseFile, 'id'>>) {
  const current = await prisma.courseFile.findUnique({ where: { id: courseFileId } });
  if (!current) return undefined;
  const data: Record<string, unknown> = { ...updates };
  delete data.createdAt; delete data.lastUpdated;
  for (const key of ['facultySignedAt', 'reviewerSignedAt']) {
    if (typeof data[key] === 'string') data[key] = new Date(data[key] as string);
  }
  const updated = await prisma.courseFile.update({ where: { id: courseFileId }, data });
  if (updates.status === 'SUBMITTED' && updates.status !== current.status) {
    const faculty = await getUserById(current.facultyId);
    if (current.subjectId) {
      const subject = await prisma.subject.findUnique({ where: { id: current.subjectId }, select: { evaluatorId: true } });
      if (subject?.evaluatorId) {
        await addNotification(subject.evaluatorId, `${faculty?.name || 'Faculty'} submitted ${current.courseCode} for review`);
        return toCourseFile(updated);
      }
    }
    await addNotification(faculty?.assignedCoordinatorId || 'user-2', `${faculty?.name || 'Faculty'} submitted ${current.courseCode} — ${current.courseTitle} for review`);
  }
  return toCourseFile(updated);
}
export async function getNotifications(userId: string) {
  return (await prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } })).map(toNotification);
}
export async function addNotification(userId: string, message: string) {
  return toNotification(await prisma.notification.create({ data: { userId, message } }));
}
export async function markNotificationsAsRead(userId: string) {
  await prisma.notification.updateMany({ where: { userId }, data: { read: true } });
}
