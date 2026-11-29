import { NextRequest } from 'next/server';
import { verifyToken } from '@/lib/jwt';
import { noStoreJson } from '@/lib/api-response';
import { stripBase64FromDocRecord, restoreStrippedBase64Updates } from '@/lib/strip-base64';
import {
  prisma,
  getSubjectsByCoordinatorId,
  upsertSubjectSharedDocument,
  getSubjectById,
  SHARED_COORDINATOR_ITEM_INDICES,
  SCHOOL_OPTIONS,
  getSchoolSharedDocumentsForSchools,
  normalizeSchoolCode,
  upsertSchoolSharedDocument
} from '@/lib/mock-data';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get('ppsu_auth_token')?.value;
    if (!token) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    const payload = await verifyToken(token);
    if (!payload) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    const subjects = await getSubjectsByCoordinatorId(payload.userId);
    const subjectSchools = subjects.map((subject: any) => subject.school).filter(Boolean);
    const schoolSharedDocuments = await getSchoolSharedDocumentsForSchools(subjectSchools);
    const strippedSubjects = subjects.map((sub: any) => ({
      ...sub,
      sharedDocuments: Array.isArray(sub.sharedDocuments)
        ? sub.sharedDocuments.map((d: any) =>
            stripBase64FromDocRecord(d, { subject: sub.id, item: d.itemIndex })
          )
        : sub.sharedDocuments,
    }));
    const strippedSchoolDocs = schoolSharedDocuments.map((d: any) =>
      stripBase64FromDocRecord(d, { school: d.school, item: d.itemIndex })
    );
    return noStoreJson({
      subjects: strippedSubjects,
      schools: SCHOOL_OPTIONS,
      schoolSharedDocuments: strippedSchoolDocs,
      sharedIndices: SHARED_COORDINATOR_ITEM_INDICES,
    });
  } catch (error: any) {
    return noStoreJson({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get('ppsu_auth_token')?.value;
    if (!token) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    const payload = await verifyToken(token);
    if (!payload) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const { subjectId, school, itemIndex, status, fileName, fileUrl, subItemsJson } = body;

    if (!itemIndex) {
      return noStoreJson({ error: 'itemIndex is required' }, { status: 400 });
    }

    if (!SHARED_COORDINATOR_ITEM_INDICES.includes(Number(itemIndex))) {
      return noStoreJson({ error: 'This item is not a Course Coordinator shared document.' }, { status: 400 });
    }

    if ([1, 18].includes(Number(itemIndex))) {
      // If subjectId is provided, store per-subject (prevents cross-subject data leakage).
      // If only school is provided (legacy), store at school level.
      if (!subjectId && !school) {
        return noStoreJson({ error: `subjectId or school is required for Item ${itemIndex} shared documents` }, { status: 400 });
      }

      if (!subjectId && school) {
        // Legacy school-level path
        const schoolCode = normalizeSchoolCode(school);
        const coordinatorSubjects = await getSubjectsByCoordinatorId(payload.userId);
        const canUploadForSchool = payload.role === 'ADMIN' || coordinatorSubjects.some((subject: any) => normalizeSchoolCode(subject.school) === schoolCode);
        if (!canUploadForSchool) {
          return noStoreJson({ error: 'Forbidden: You are not assigned as Course Coordinator for this school' }, { status: 403 });
        }
        const existingSchoolDoc = await prisma.schoolSharedDocument.findUnique({
          where: { school_itemIndex: { school: schoolCode, itemIndex: Number(itemIndex) } },
          select: { fileUrl: true, subItemsJson: true },
        });
        const safeSchoolUpdates = restoreStrippedBase64Updates(
          {
            status: status || 'UPLOADED',
            fileName: fileName || null,
            fileUrl: fileUrl || null,
            subItemsJson: subItemsJson !== undefined ? subItemsJson : null,
          },
          existingSchoolDoc
        );
        const doc = await upsertSchoolSharedDocument(schoolCode, Number(itemIndex), safeSchoolUpdates);
        return noStoreJson({
          success: true,
          schoolSharedDocument: stripBase64FromDocRecord(doc, { school: schoolCode, item: Number(itemIndex) }),
        });
      }
      // Fall through to per-subject handling below
    }

    if (!subjectId) {
      return noStoreJson({ error: 'subjectId is required for this shared document' }, { status: 400 });
    }

    const subject = await getSubjectById(subjectId);
    if (!subject) return noStoreJson({ error: 'Subject not found' }, { status: 404 });

    if (payload.role !== 'ADMIN' && subject.courseCoordinatorId !== payload.userId) {
      return noStoreJson({ error: 'Forbidden: You are not the assigned Course Coordinator for this subject' }, { status: 403 });
    }

    const existingSubjectDoc = await prisma.subjectSharedDocument.findUnique({
      where: { subjectId_itemIndex: { subjectId, itemIndex: Number(itemIndex) } },
      select: { fileUrl: true, subItemsJson: true },
    });
    const safeSubjectUpdates = restoreStrippedBase64Updates(
      {
        status: status || 'UPLOADED',
        fileName: fileName || null,
        fileUrl: fileUrl || null,
        subItemsJson: subItemsJson !== undefined ? subItemsJson : null,
      },
      existingSubjectDoc
    );
    const doc = await upsertSubjectSharedDocument(subjectId, Number(itemIndex), safeSubjectUpdates);

    return noStoreJson({
      success: true,
      sharedDocument: stripBase64FromDocRecord(doc, { subject: subjectId, item: Number(itemIndex) }),
    });
  } catch (error: any) {
    return noStoreJson({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
