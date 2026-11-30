import { NextRequest } from 'next/server';
import { prisma, getUserById, addNotification } from '@/lib/mock-data';
import { verifyToken } from '@/lib/jwt';
import { noStoreJson } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

const ALLOWED_UNLOCK_STATUSES = ['DRAFT', 'NEEDS_REVISION', 'SUBMITTED', 'UNDER_REVIEW'];

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get('ppsu_auth_token')?.value;
    if (!token) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    const payload = await verifyToken(token);
    if (!payload || payload.role !== 'ADMIN') {
      return noStoreJson({ error: 'Forbidden: Only administrators can unlock submissions.' }, { status: 403 });
    }

    const body = await req.json();
    const courseFileId = String(body?.courseFileId || '').trim();
    const batch = String(body?.batch || '').trim().toUpperCase();
    const reason = String(body?.reason || '').trim();

    if (!courseFileId || !['A', 'B', 'C'].includes(batch)) {
      return noStoreJson({ error: 'Invalid course file ID or batch (must be A, B, or C).' }, { status: 400 });
    }
    if (!reason || reason.length < 3) {
      return noStoreJson({ error: 'Please provide a clear reason for unlocking this batch.' }, { status: 400 });
    }

    const courseFile = await prisma.courseFile.findUnique({
      where: { id: courseFileId },
      include: {
        subject: {
          select: {
            evaluatorId: true,
            courseCoordinatorId: true,
          },
        },
      },
    });

    if (!courseFile) {
      return noStoreJson({ error: 'Course file not found.' }, { status: 404 });
    }

    if (courseFile.status === 'APPROVED') {
      return noStoreJson(
        { error: 'Approved course files are permanently locked and cannot be unlocked.' },
        { status: 409 }
      );
    }

    if (!ALLOWED_UNLOCK_STATUSES.includes(courseFile.status)) {
      return noStoreJson(
        { error: `Cannot unlock batch when course file status is ${courseFile.status}.` },
        { status: 409 }
      );
    }

    const lockedRows = await prisma.labChecklistSubmission.findMany({
      where: { courseFileId, batch, status: 'SUBMITTED' },
      select: { id: true, facultyId: true },
    });

    if (lockedRows.length === 0) {
      return noStoreJson(
        { error: `Batch ${batch} is not currently locked.` },
        { status: 400 }
      );
    }

    const adminUser = await getUserById(payload.userId);
    const adminName = adminUser?.name || 'Administrator';
    const labTeacherId = lockedRows[0].facultyId;
    const previousCourseStatus = courseFile.status;
    const shouldMoveToNeedsRevision = ['SUBMITTED', 'UNDER_REVIEW'].includes(previousCourseStatus);

    await prisma.$transaction(async (tx) => {
      await tx.labChecklistSubmission.updateMany({
        where: { courseFileId, batch, status: 'SUBMITTED' },
        data: { status: 'UPLOADED' },
      });

      if (shouldMoveToNeedsRevision) {
        await tx.courseFile.update({
          where: { id: courseFileId },
          data: { status: 'NEEDS_REVISION' },
        });
      }

      await tx.labBatchUnlockLog.create({
        data: {
          courseFileId,
          batch,
          facultyId: labTeacherId,
          unlockedById: payload.userId,
          unlockedByName: adminName,
          reason,
          previousCourseStatus,
        },
      });
    });

    await addNotification(
      labTeacherId,
      `Admin (${adminName}) unlocked your Batch ${batch} submission for ${courseFile.courseCode} (${courseFile.courseTitle}). Reason: ${reason}. Please edit and resubmit.`
    );

    if (shouldMoveToNeedsRevision) {
      const reviewerId = courseFile.subject?.evaluatorId || courseFile.subject?.courseCoordinatorId;
      if (reviewerId) {
        await addNotification(
          reviewerId,
          `Batch ${batch} of ${courseFile.courseCode} was unlocked by Admin (${adminName}) for edits (Reason: ${reason}). Course file moved to Needs Revision; re-review will be needed once resubmitted.`
        );
      }
    }

    return noStoreJson({
      success: true,
      courseFileId,
      batch,
      newCourseStatus: shouldMoveToNeedsRevision ? 'NEEDS_REVISION' : previousCourseStatus,
    });
  } catch (error: any) {
    console.error('[admin/locked-submissions/unlock] POST error:', error);
    return noStoreJson({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
