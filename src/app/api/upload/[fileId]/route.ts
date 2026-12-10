import { NextRequest, NextResponse } from 'next/server';
import { getFileFromStoreAsync } from '@/lib/file-storage';
import { verifyToken } from '@/lib/jwt';
import { authorizeFileAccess } from '@/lib/file-access';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, props: { params: Promise<{ fileId: string }> }) {
  try {
    const authToken = req.cookies.get('ppsu_auth_token')?.value;
    if (!authToken) {
      return new NextResponse('Unauthorized', { status: 401 });
    }
    const payload = await verifyToken(authToken);
    if (!payload) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const { fileId } = await props.params;
    const authz = await authorizeFileAccess(payload, `/api/upload/${fileId}`);
    if (!authz.allowed) {
      return new NextResponse(authz.reason || 'Forbidden', { status: 403 });
    }

    const file = await getFileFromStoreAsync(fileId);

    if (file) {
      const uint8Array = new Uint8Array(file.buffer);
      return new NextResponse(uint8Array, {
        status: 200,
        headers: {
          'Content-Type': file.mimeType || 'application/pdf',
          'Content-Disposition': `inline; filename="${encodeURIComponent(file.fileName)}"`,
          'Cache-Control': 'private, no-cache, must-revalidate',
          Vary: 'Cookie',
        },
      });
    }

    return new NextResponse('File not found', { status: 404 });
  } catch (err: any) {
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

