import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/jwt';
import {
  prisma,
  normalizeSchoolCode,
  normalizeSemesterKey,
  getSubjectSharedDocuments,
} from '@/lib/mock-data';
import { getValueAtFieldPath } from '@/lib/strip-base64';
import { LAB_ITEMS, getSubjectRoles } from '@/lib/subject-access';

export const dynamic = 'force-dynamic';

function decodeDataUrl(dataUrl: string): { mimeType: string; buffer: Buffer } | null {
  if (!dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(5, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const mimeType = header.split(';')[0] || 'application/octet-stream';
  const isBase64 = header.includes(';base64');
  const buffer = isBase64
    ? Buffer.from(body.trim(), 'base64')
    : Buffer.from(decodeURIComponent(body), 'utf8');
  return { mimeType, buffer };
}

function resolveFieldFromRecord(record: any, field: string): string | null {
  if (!record) return null;
  let subItems: any = {};
  if (typeof record.subItemsJson === 'string') {
    try {
      subItems = JSON.parse(record.subItemsJson);
    } catch {}
  }
  const root = {
    fileUrl: record.fileUrl,
    sharedFileUrl: record.sharedFileUrl ?? record.fileUrl,
    subItems,
  };
  const val = getValueAtFieldPath(root, field);
  return typeof val === 'string' && val.startsWith('data:') ? val : null;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const token = req.cookies.get('ppsu_auth_token')?.value;
  if (!token) return new NextResponse('Unauthorized', { status: 401 });
  const payload = await verifyToken(token);
  if (!payload) return new NextResponse('Unauthorized', { status: 401 });

  const { searchParams } = new URL(req.url);
  const cfId = searchParams.get('cf');
  const subjectId = searchParams.get('subject');
  const school = searchParams.get('school');
  const itemStr = searchParams.get('item');
  const batch = searchParams.get('batch');
  const field = searchParams.get('field') || 'fileUrl';
  const isDownload = searchParams.get('download') === '1';
  const customFileName = searchParams.get('filename');

  const itemIndex = itemStr ? Number(itemStr) : NaN;
  if (!Number.isFinite(itemIndex)) {
    return new NextResponse('Missing or invalid item parameter', { status: 400 });
  }

  let dataUrl: string | null = null;
  let fallbackName = 'document.pdf';

  try {
    if (cfId) {
      const cf = await prisma.courseFile.findUnique({
        where: { id: cfId },
        select: {
          id: true,
          facultyId: true,
          school: true,
          semester: true,
          subjectId: true,
          subject: {
            select: {
              id: true,
              school: true,
              subjectCode: true,
              academicYear: true,
              semester: true,
              courseTeacherId: true,
              courseCoordinatorId: true,
              evaluatorId: true,
              labTeacherAId: true,
              labTeacherBId: true,
              labTeacherCId: true,
            },
          },
          faculty: { select: { assignedCoordinatorId: true } },
          checklistItems: {
            where: { itemIndex },
            select: { fileName: true, fileUrl: true, subItemsJson: true },
          },
          ...(batch
            ? {
                labSubmissions: {
                  where: { batch, itemIndex },
                  select: { fileName: true, fileUrl: true, subItemsJson: true },
                },
              }
            : {}),
        },
      });
      if (!cf) return new NextResponse('Not found', { status: 404 });

      const s = cf.subject;
      const roles = getSubjectRoles(payload.userId, s);
      const isDirectTeacherOrCoord =
        payload.role === 'ADMIN' ||
        cf.facultyId === payload.userId ||
        cf.faculty?.assignedCoordinatorId === payload.userId ||
        roles.isCourseTeacher ||
        roles.isCourseCoordinator ||
        roles.isEvaluator;
      const isPermittedLabAccess =
        roles.accessLevel === 'LAB' &&
        LAB_ITEMS.includes(itemIndex) &&
        (!batch || roles.ownedBatches.includes(String(batch).toUpperCase().trim()));

      if (!isDirectTeacherOrCoord && !isPermittedLabAccess) {
        return new NextResponse('Forbidden', { status: 403 });
      }

      if (batch && Array.isArray((cf as any).labSubmissions) && (cf as any).labSubmissions.length > 0) {
        const sub = (cf as any).labSubmissions[0];
        dataUrl = resolveFieldFromRecord(sub, field);
        if (sub?.fileName) fallbackName = sub.fileName;
      }

      if (!dataUrl && Array.isArray(cf.checklistItems) && cf.checklistItems.length > 0) {
        const item = cf.checklistItems[0];
        dataUrl = resolveFieldFromRecord(item, field);
        if (item?.fileName) fallbackName = item.fileName;
      }

      if (!dataUrl && itemIndex !== 5 && (s?.id || cf.subjectId)) {
        const sharedDocs = await getSubjectSharedDocuments(s?.id || cf.subjectId!, s || undefined);
        const shared = sharedDocs.find((d: any) => d.itemIndex === itemIndex);
        dataUrl = resolveFieldFromRecord(shared, field);
        if (shared?.fileName) fallbackName = shared.fileName;
      }

      if (!dataUrl) {
        const schoolCode = normalizeSchoolCode(s?.school || cf.school);
        if (schoolCode) {
          const sDoc = await prisma.schoolSharedDocument.findUnique({
            where: { school_itemIndex: { school: schoolCode, itemIndex } },
            select: { fileName: true, fileUrl: true, subItemsJson: true },
          });
          if (sDoc) {
            dataUrl = resolveFieldFromRecord(sDoc, field);
            // Item 5 Academic Calendar is flattened by mergeChecklistItemsInMemory into `subItems.fileUrl`
            if (!dataUrl && itemIndex === 5 && (field === 'subItems.fileUrl' || field === 'fileUrl')) {
              let adminCal: any = null;
              if (sDoc.subItemsJson) {
                try {
                  const parsed = JSON.parse(sDoc.subItemsJson);
                  const normSem = normalizeSemesterKey(s?.semester || cf.semester);
                  if (parsed.semesters?.[normSem]) {
                    adminCal = parsed.semesters[normSem];
                  } else if (parsed.terms) {
                    for (const t of Object.values(parsed.terms) as any[]) {
                      if (t.semesters?.[normSem]) {
                        adminCal = t.semesters[normSem];
                        break;
                      } else if (t.commonFile?.fileUrl) {
                        adminCal = t.commonFile;
                      }
                    }
                  }
                  if (!adminCal?.fileUrl && parsed.commonFile?.fileUrl) {
                    adminCal = parsed.commonFile;
                  }
                } catch {}
              }
              const resolved = adminCal?.fileUrl || sDoc.fileUrl;
              if (typeof resolved === 'string' && resolved.startsWith('data:')) {
                dataUrl = resolved;
              }
              fallbackName = adminCal?.fileName || sDoc.fileName || fallbackName;
            } else if (sDoc.fileName) {
              fallbackName = sDoc.fileName;
            }
          }
        }
      }
    } else if (subjectId) {
      const s = await prisma.subject.findUnique({
        where: { id: subjectId },
        select: {
          id: true,
          school: true,
          subjectCode: true,
          academicYear: true,
          semester: true,
          courseTeacherId: true,
          courseCoordinatorId: true,
          evaluatorId: true,
          labTeacherAId: true,
          labTeacherBId: true,
          labTeacherCId: true,
        },
      });
      if (!s) return new NextResponse('Not found', { status: 404 });
      const roles = getSubjectRoles(payload.userId, s);
      const isDirectSubjectAccess =
        payload.role === 'ADMIN' ||
        roles.isCourseTeacher ||
        roles.isCourseCoordinator ||
        roles.isEvaluator ||
        (roles.accessLevel === 'LAB' && LAB_ITEMS.includes(itemIndex));
      if (!isDirectSubjectAccess) return new NextResponse('Forbidden', { status: 403 });

      const sharedDocs = await getSubjectSharedDocuments(subjectId, s);
      const shared = sharedDocs.find((d: any) => d.itemIndex === itemIndex);
      dataUrl = resolveFieldFromRecord(shared, field);
      if (shared?.fileName) fallbackName = shared.fileName;
    } else if (school) {
      const code = normalizeSchoolCode(school);
      const doc = await prisma.schoolSharedDocument.findUnique({
        where: { school_itemIndex: { school: code, itemIndex } },
        select: { fileName: true, fileUrl: true, subItemsJson: true },
      });
      dataUrl = resolveFieldFromRecord(doc, field);
      if (doc?.fileName) fallbackName = doc.fileName;
    } else {
      return new NextResponse('Missing target parameter', { status: 400 });
    }

    if (!dataUrl) return new NextResponse('File not found', { status: 404 });

    const decoded = decodeDataUrl(dataUrl);
    if (!decoded) return new NextResponse('Invalid file data', { status: 500 });

    const fileName = customFileName || fallbackName;
    const disposition = isDownload
      ? `attachment; filename="${encodeURIComponent(fileName)}"`
      : `inline; filename="${encodeURIComponent(fileName)}"`;

    return new NextResponse(decoded.buffer as any, {
      status: 200,
      headers: {
        'Content-Type': decoded.mimeType,
        'Content-Disposition': disposition,
        'Cache-Control': 'private, no-cache, must-revalidate',
        Vary: 'Cookie',
      },
    });
  } catch (err: any) {
    console.error('[inline-file error]', err?.message || err);
    return new NextResponse('Failed to load file', { status: 500 });
  }
}
