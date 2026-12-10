import { NextRequest, NextResponse } from 'next/server';
import {
  getCourseFileDetailWithChecklist,
  getSubjectById,
  getSubjectSharedDocuments,
  getSchoolSharedDocuments,
  normalizeSchoolCode,
  mergeChecklistItemsInMemory
} from '@/lib/mock-data';
import { verifyToken } from '@/lib/jwt';
import { noStoreJson } from '@/lib/api-response';
import { generatePdfWithReport } from '@/lib/pdf-generator';
import { getSubjectRoles } from '@/lib/subject-access';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  try {
    const token = req.cookies.get('ppsu_auth_token')?.value;
    const payload = token ? await verifyToken(token) : null;
    if (!payload || !['FACULTY', 'COORDINATOR', 'EVALUATOR', 'ADMIN'].includes(payload.role)) {
      return noStoreJson({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await props.params;
    const courseFile = await getCourseFileDetailWithChecklist(id);
    if (!courseFile) {
      return noStoreJson({ error: 'Course file not found' }, { status: 404 });
    }

    const subject = courseFile.subject || (courseFile.subjectId ? await getSubjectById(courseFile.subjectId) : null);
    const faculty = courseFile.faculty;
    const roles = getSubjectRoles(payload.userId, subject);
    const hasSubjectOrFileAccess =
      payload.role === 'ADMIN' ||
      courseFile.facultyId === payload.userId ||
      faculty?.assignedCoordinatorId === payload.userId ||
      roles.isCourseTeacher ||
      roles.isCourseCoordinator ||
      roles.isEvaluator ||
      roles.ownedBatches.length > 0;

    if (!hasSubjectOrFileAccess) {
      return noStoreJson({ error: 'Forbidden' }, { status: 403 });
    }

    const targetSubjectId = subject?.id || courseFile.subjectId;
    const schoolCode = normalizeSchoolCode(subject?.school || courseFile.school);
    const [subjectSharedDocs, schoolSharedDocs] = await Promise.all([
      targetSubjectId ? getSubjectSharedDocuments(targetSubjectId, subject) : Promise.resolve([]),
      schoolCode ? getSchoolSharedDocuments(schoolCode) : Promise.resolve([])
    ]);
    const checklist = mergeChecklistItemsInMemory(
      courseFile.checklistItems || [],
      courseFile.labSubmissions || [],
      subject,
      subjectSharedDocs,
      schoolSharedDocs
    );

    const oidcToken = req.headers.get('x-vercel-oidc-token') || process.env.VERCEL_OIDC_TOKEN;
    const { buffer: pdfBuffer, pageCount, attachments } = await generatePdfWithReport(courseFile, checklist, subject, { oidcToken });
    const safeCode = (courseFile.courseCode || 'course-file').replace(/[^a-z0-9_-]/gi, '_');
    const isDownload = new URL(req.url).searchParams.get('download') === '1';
    const failedAttachments = attachments.filter((a) => a.status === 'failed');
    const includedCount = attachments.filter((a) => a.status === 'included').length;
    const clientReport = attachments.map((a) => ({
      itemIndex: a.itemIndex,
      itemName: a.itemName,
      fileName: a.fileName,
      status: a.status,
      kind: a.kind,
      ...(a.status === 'failed' ? { reason: 'File not available. Please re-upload.' } : {}),
    }));

    // Stream PDF in 64KB chunks using pull() backpressure to support >4.5MB files on Vercel
    const CHUNK_SIZE = 64 * 1024;
    let offset = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset >= pdfBuffer.length) {
          controller.close();
          return;
        }
        const end = Math.min(offset + CHUNK_SIZE, pdfBuffer.length);
        controller.enqueue(new Uint8Array(pdfBuffer.subarray(offset, end)));
        offset = end;
      },
    });

    return new NextResponse(stream as any, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${isDownload ? 'attachment' : 'inline'}; filename="merged-course-file-${safeCode}.pdf"`,
        'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
        'X-Merged-Pdf-Page-Count': String(pageCount),
        'X-Merged-Pdf-Included': String(includedCount),
        'X-Merged-Pdf-Failed': String(failedAttachments.length),
        'X-Merged-Pdf-Report': encodeURIComponent(JSON.stringify(clientReport)),
        Vary: 'Cookie'
      }
    });
  } catch (error: any) {
    console.error('Merged PDF API error:', error);
    const isStorageAuthError = error?.name === 'BlobAuthConfigurationError';
    return noStoreJson(
      {
        error: isStorageAuthError
          ? 'Document storage access is not configured or unavailable. Please contact the administrator.'
          : 'Unable to generate merged PDF',
      },
      { status: 500 }
    );
  }
}
