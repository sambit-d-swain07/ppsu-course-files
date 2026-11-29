import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/jwt';
import { getCourseFileDetailWithChecklist } from '@/lib/mock-data';
import { authorizeCourseFileReportAccess } from '@/lib/evaluation-sheet';
import { generateEvaluationChecklistPdfBuffer } from '@/lib/evaluation-pdf';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await props.params;
    const token = req.cookies.get('ppsu_auth_token')?.value;
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const payload = await verifyToken(token);
    if (!payload) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const courseFile = await getCourseFileDetailWithChecklist(id);
    if (!courseFile) {
      return NextResponse.json({ error: 'Course file not found' }, { status: 404 });
    }

    const accessCheck = authorizeCourseFileReportAccess(
      courseFile,
      payload.userId,
      payload.role
    );
    if (!accessCheck.allowed) {
      return NextResponse.json(
        { error: accessCheck.reason || 'Forbidden' },
        { status: accessCheck.status }
      );
    }

    const pdfBuffer = await generateEvaluationChecklistPdfBuffer(
      courseFile,
      courseFile.checklistItems || []
    );

    const safeCode = String(courseFile.courseCode || 'CourseFile').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `${safeCode}_Evaluation_Checklist.pdf`;

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: any) {
    console.error('[evaluation-pdf] error:', err);
    return NextResponse.json(
      { error: 'Failed to generate evaluation checklist PDF' },
      { status: 500 }
    );
  }
}
