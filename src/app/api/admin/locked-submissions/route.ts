import { NextRequest } from 'next/server';
import { prisma } from '@/lib/mock-data';
import { verifyToken } from '@/lib/jwt';
import { noStoreJson } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get('ppsu_auth_token')?.value;
    if (!token) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    const payload = await verifyToken(token);
    if (!payload || payload.role !== 'ADMIN') {
      return noStoreJson({ error: 'Forbidden: Admin access required' }, { status: 403 });
    }

    const search = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase();

    const submittedRows = await prisma.labChecklistSubmission.findMany({
      where: { status: 'SUBMITTED' },
      include: {
        faculty: { select: { id: true, name: true, email: true } },
        courseFile: {
          select: {
            id: true,
            courseCode: true,
            courseTitle: true,
            division: true,
            semester: true,
            academicYear: true,
            status: true,
            subject: {
              select: {
                division: true,
              },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    // Group by (courseFileId, batch)
    const groupedMap = new Map<string, any>();
    for (const row of submittedRows) {
      const key = `${row.courseFileId}::${row.batch}`;
      const existing = groupedMap.get(key);
      if (!existing) {
        groupedMap.set(key, {
          courseFileId: row.courseFileId,
          batch: row.batch,
          facultyId: row.facultyId,
          teacherName: row.faculty?.name || 'Unknown Teacher',
          teacherEmail: row.faculty?.email || '',
          courseCode: row.courseFile?.courseCode || '',
          courseTitle: row.courseFile?.courseTitle || '',
          division: row.courseFile?.division || row.courseFile?.subject?.division || 'N/A',
          semester: row.courseFile?.semester || '',
          academicYear: row.courseFile?.academicYear || '',
          courseStatus: row.courseFile?.status || 'DRAFT',
          submittedAt: row.updatedAt.toISOString(),
          itemCount: 1,
        });
      } else {
        existing.itemCount += 1;
        if (row.updatedAt.toISOString() > existing.submittedAt) {
          existing.submittedAt = row.updatedAt.toISOString();
        }
      }
    }

    let items = Array.from(groupedMap.values());
    if (search) {
      items = items.filter((item) =>
        [
          item.courseCode,
          item.courseTitle,
          item.division,
          item.batch,
          item.teacherName,
          item.teacherEmail,
          item.courseStatus,
        ]
          .join(' ')
          .toLowerCase()
          .includes(search)
      );
    }

    let unlockLogs: any[] = [];
    try {
      const logs = await prisma.labBatchUnlockLog.findMany({
        orderBy: { unlockedAt: 'desc' },
        take: 30,
        include: {
          courseFile: {
            select: { courseCode: true, courseTitle: true, division: true },
          },
        },
      });
      unlockLogs = logs.map((l) => ({
        id: l.id,
        courseFileId: l.courseFileId,
        courseCode: l.courseFile?.courseCode || '',
        courseTitle: l.courseFile?.courseTitle || '',
        division: l.courseFile?.division || '',
        batch: l.batch,
        unlockedByName: l.unlockedByName,
        reason: l.reason,
        previousCourseStatus: l.previousCourseStatus,
        unlockedAt: l.unlockedAt.toISOString(),
      }));
    } catch {
      // Table may not exist yet before admin runs the SQL migration
      unlockLogs = [];
    }

    return noStoreJson({ items, unlockLogs });
  } catch (error: any) {
    console.error('[admin/locked-submissions] GET error:', error);
    return noStoreJson({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
