import { SignJWT, jwtVerify } from 'jose';
import { prisma } from '@/lib/mock-data';
import { LAB_ITEMS, getSubjectRoles } from '@/lib/subject-access';

const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || 'ppsu-super-secret-key-1234567890-engine-school'
);

export const PENDING_UPLOAD_COOKIE = 'ppsu_pending_upload';

/**
 * Signs a short-lived (15m) receipt for a newly uploaded, not-yet-saved Blob pathname
 * so only the uploading user can preview it before saving the checklist/form.
 */
export async function signPendingUploadCookie(userId: string, pathname: string): Promise<string> {
  return await new SignJWT({ userId, pathname })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(JWT_SECRET);
}

export async function verifyPendingUploadCookie(
  token: string | undefined,
  userId: string,
  blobUrl: string
): Promise<boolean> {
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    if (payload.userId !== userId || typeof payload.pathname !== 'string') return false;
    const urlPath = new URL(blobUrl).pathname.replace(/^\/+/, '');
    const expected = payload.pathname.replace(/^\/+/, '');
    // Vercel Blob addRandomSuffix transforms `dir/name.pdf` -> `dir/name-<suffix>.pdf`
    const dotIdx = expected.lastIndexOf('.');
    const basePrefix = dotIdx > 0 ? expected.slice(0, dotIdx) : expected;
    return urlPath === expected || urlPath.startsWith(basePrefix);
  } catch {
    return false;
  }
}

/**
 * Validates that a URL points strictly to our configured Vercel Blob store host.
 */
export function isAllowedBlobUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();

    const storeId = process.env.BLOB_STORE_ID?.replace(/^store_/i, '').toLowerCase();
    let slug = storeId;
    if (!slug && process.env.BLOB_READ_WRITE_TOKEN) {
      const m = process.env.BLOB_READ_WRITE_TOKEN.match(/^vercel_blob_rw_([a-z0-9]+)_/i);
      if (m) slug = m[1].toLowerCase();
    }
    if (!slug) slug = 'zjs3zvbcp5dlirxa';

    return (
      host === `${slug}.private.blob.vercel-storage.com` ||
      host === `${slug}.public.blob.vercel-storage.com` ||
      host === `${slug}.blob.vercel-storage.com`
    );
  } catch {
    return false;
  }
}

function canAccessSubjectAsAssignedUser(
  userId: string,
  subject: any,
  faculty?: { assignedCoordinatorId?: string | null } | null,
  courseFileFacultyId?: string | null,
  options?: { itemIndex?: number; batch?: string | null; isSharedDoc?: boolean }
): boolean {
  if (courseFileFacultyId && courseFileFacultyId === userId) return true;
  if (faculty?.assignedCoordinatorId && faculty.assignedCoordinatorId === userId) return true;
  if (!subject) return false;

  const roles = getSubjectRoles(userId, subject);
  if (roles.isCourseTeacher || roles.isCourseCoordinator || roles.isEvaluator) {
    return true;
  }

  if (roles.accessLevel === 'LAB') {
    if (options?.isSharedDoc) {
      // Lab teachers may view shared docs only for their permitted items (e.g., Item 7)
      return options.itemIndex !== undefined ? LAB_ITEMS.includes(options.itemIndex) : false;
    }
    if (options?.itemIndex !== undefined && !LAB_ITEMS.includes(options.itemIndex)) {
      return false;
    }
    if (options?.batch) {
      const normBatch = String(options.batch).toUpperCase().trim();
      if (!roles.ownedBatches.includes(normBatch)) return false;
    }
    return true;
  }

  return false;
}

export interface FileAccessResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Finds which database record(s) own `targetUrlOrId` and verifies whether `user`
 * is authorized to access it. Never trusts client-supplied subject/courseFile IDs.
 */
export async function authorizeFileAccess(
  user: { userId: string; role: string },
  targetUrlOrId: string,
  pendingUploadToken?: string
): Promise<FileAccessResult> {
  if (user.role === 'ADMIN') {
    return { allowed: true };
  }

  const searchTokens = [targetUrlOrId];
  // For `/api/upload/file_...`, also match bare `file_...`
  const uploadMatch = targetUrlOrId.match(/\/api\/upload\/([a-zA-Z0-9_-]+)/);
  if (uploadMatch) searchTokens.push(uploadMatch[1]);

  const orUrlEquals = (field: 'fileUrl') =>
    searchTokens.map((t) => ({ [field]: t }));
  const orSubContains = searchTokens.map((t) => ({
    subItemsJson: { contains: t },
  }));

  const subjectSelect = {
    id: true,
    subjectCode: true,
    academicYear: true,
    semester: true,
    courseTeacherId: true,
    courseCoordinatorId: true,
    evaluatorId: true,
    labTeacherAId: true,
    labTeacherBId: true,
    labTeacherCId: true,
  } as const;

  // Run short-circuiting sequential lookups instead of 5 parallel queries per file request
  // to avoid exhausting small Postgres connection pools when previewing many files.
  let anyOwnerFound = false;

  const checklistMatches = await prisma.checklistItem.findMany({
    where: { OR: [...orUrlEquals('fileUrl'), ...orSubContains] },
    select: {
      itemIndex: true,
      subItemsJson: true,
      courseFile: {
        select: {
          facultyId: true,
          faculty: { select: { assignedCoordinatorId: true } },
          subject: { select: subjectSelect },
        },
      },
    },
  });
  if (checklistMatches.length > 0) {
    anyOwnerFound = true;
    for (const item of checklistMatches) {
      let batchHint: string | null = null;
      if (item.itemIndex === 8 && item.subItemsJson) {
        try {
          const parsed = JSON.parse(item.subItemsJson);
          if (parsed?.sectionFilesByBatch && typeof parsed.sectionFilesByBatch === 'object') {
            for (const [bKey, bMap] of Object.entries(parsed.sectionFilesByBatch)) {
              const bJson = bMap ? JSON.stringify(bMap) : '';
              if (bJson && searchTokens.some((t) => bJson.includes(t))) {
                batchHint = bKey;
                break;
              }
            }
          }
          // Legacy flat sectionFiles on Item 8 belong to Course Teacher / Batch A, not Batch B/C
          if (!batchHint && parsed?.sectionFiles && typeof parsed.sectionFiles === 'object') {
            const flatJson = JSON.stringify(parsed.sectionFiles);
            if (flatJson && searchTokens.some((t) => flatJson.includes(t))) {
              batchHint = 'A';
            }
          }
        } catch {}
      }
      if (
        canAccessSubjectAsAssignedUser(
          user.userId,
          item.courseFile?.subject,
          item.courseFile?.faculty,
          item.courseFile?.facultyId,
          { itemIndex: item.itemIndex, batch: batchHint }
        )
      ) {
        return { allowed: true };
      }
    }
  }

  const schoolSharedMatches = await prisma.schoolSharedDocument.findFirst({
    where: { OR: [...orUrlEquals('fileUrl'), ...orSubContains] },
    select: { id: true },
  });
  if (schoolSharedMatches) {
    return { allowed: true };
  }

  const labMatches = await prisma.labChecklistSubmission.findMany({
    where: { OR: [...orUrlEquals('fileUrl'), ...orSubContains] },
    select: {
      itemIndex: true,
      batch: true,
      facultyId: true,
      courseFile: {
        select: {
          facultyId: true,
          faculty: { select: { assignedCoordinatorId: true } },
          subject: { select: subjectSelect },
        },
      },
    },
  });
  if (labMatches.length > 0) {
    anyOwnerFound = true;
    for (const sub of labMatches) {
      if (
        sub.facultyId === user.userId ||
        canAccessSubjectAsAssignedUser(
          user.userId,
          sub.courseFile?.subject,
          sub.courseFile?.faculty,
          sub.courseFile?.facultyId,
          { itemIndex: sub.itemIndex, batch: sub.batch }
        )
      ) {
        return { allowed: true };
      }
    }
  }

  const subjectSharedMatches = await prisma.subjectSharedDocument.findMany({
    where: { OR: [...orUrlEquals('fileUrl'), ...orSubContains] },
    select: {
      itemIndex: true,
      subject: { select: subjectSelect },
    },
  });
  if (subjectSharedMatches.length > 0) {
    anyOwnerFound = true;
    for (const sDoc of subjectSharedMatches) {
      if (!sDoc.subject) continue;
      if (
        canAccessSubjectAsAssignedUser(user.userId, sDoc.subject, null, null, {
          itemIndex: sDoc.itemIndex,
          isSharedDoc: true,
        })
      ) {
        return { allowed: true };
      }
      const siblingSubjects = await prisma.subject.findMany({
        where: {
          subjectCode: sDoc.subject.subjectCode,
          academicYear: sDoc.subject.academicYear,
          semester: sDoc.subject.semester,
        },
        select: subjectSelect,
      });
      for (const sib of siblingSubjects) {
        if (
          canAccessSubjectAsAssignedUser(user.userId, sib, null, null, {
            itemIndex: sDoc.itemIndex,
            isSharedDoc: true,
          })
        ) {
          return { allowed: true };
        }
      }
    }
  }

  const courseFileMatches = await prisma.courseFile.findMany({
    where: {
      OR: searchTokens.flatMap((t) => [
        { facultySignatureUrl: t },
        { reviewerSignatureUrl: t },
        { generatedReportPath: t },
      ]),
    },
    select: {
      facultyId: true,
      faculty: { select: { assignedCoordinatorId: true } },
      subject: { select: subjectSelect },
    },
  });
  if (courseFileMatches.length > 0) {
    anyOwnerFound = true;
    for (const cf of courseFileMatches) {
      if (
        canAccessSubjectAsAssignedUser(
          user.userId,
          cf.subject,
          cf.faculty,
          cf.facultyId
        )
      ) {
        return { allowed: true };
      }
    }
  }

  // No DB owner yet -> allow only if user holds a valid pending-upload receipt for this blob
  if (!anyOwnerFound) {
    if (
      targetUrlOrId.startsWith('https://') &&
      (await verifyPendingUploadCookie(pendingUploadToken, user.userId, targetUrlOrId))
    ) {
      return { allowed: true };
    }
    return { allowed: false, reason: 'No database owner found for this file' };
  }

  return { allowed: false, reason: 'You are not authorized to access this subject file' };
}
