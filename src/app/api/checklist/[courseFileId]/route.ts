import { NextRequest, NextResponse } from 'next/server';
import { prisma, updateChecklistItem, updateChecklistItemsBatch, getCourseFileById, getSubjectForCourseFile, getLabBatchForUser, getLabSubmission, upsertLabSubmission, addNotification, syncCourseFileProgress } from '@/lib/mock-data';
import { verifyToken } from '@/lib/jwt';
import { noStoreJson } from '@/lib/api-response';
import { getSubjectRoles, canUserEditItem, canUserEditBatchData, getBatchOwnerInfo, LAB_ITEMS } from '@/lib/subject-access';
import { INLINE_FILE_PREFIX, isStrippedInlineUrl, restoreStrippedBase64Updates, stripBase64FromDocRecord } from '@/lib/strip-base64';
import { validateWholeNumberMark } from '@/lib/rubric-math';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, props: { params: Promise<{ courseFileId: string }> }) {
  try {
    const resolvedParams = await props.params;
    const { courseFileId } = resolvedParams;
    const token = req.cookies.get('ppsu_auth_token')?.value;
    if (!token) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    const payload = await verifyToken(token);
    if (!payload) return noStoreJson({ error: 'Unauthorized' }, { status: 401 });

    const courseFile = await getCourseFileById(courseFileId);
    if (!courseFile) return noStoreJson({ error: 'Course file not found' }, { status: 404 });

    const subject = await getSubjectForCourseFile(courseFileId);
    const labBatch = payload.role === 'FACULTY' ? getLabBatchForUser(subject, payload.userId) : null;

    if ((payload.role === 'COORDINATOR' || payload.role === 'EVALUATOR') && courseFile.status === 'APPROVED') {
      return noStoreJson({ error: 'This course file has already been approved and is locked.' }, { status: 409 });
    }

    const body = await req.json();

    // Batch items processing for Coordinator Evaluation scoring
    if (Array.isArray(body.items)) {
      const isReviewer =
        payload.role === 'COORDINATOR' ||
        payload.role === 'EVALUATOR' ||
        payload.role === 'ADMIN' ||
        subject?.evaluatorId === payload.userId ||
        subject?.courseCoordinatorId === payload.userId;
      if (!isReviewer) {
        return noStoreJson({ error: 'Forbidden' }, { status: 403 });
      }
      const batchList = body.items.map((it: any) => ({
        itemIndex: Number(it.itemIndex),
        updates: {
          score: it.score,
          remarks: it.remarks
        }
      }));
      const items = await updateChecklistItemsBatch(courseFileId, batchList);
      return noStoreJson({ success: true, checklistItems: items });
    }

    const { itemIndex, status, fileName, fileUrl, subItemsJson, score, remarks } = body;

    if (itemIndex === undefined || itemIndex < 1 || itemIndex > 19) {
      return noStoreJson({ error: 'Invalid item index' }, { status: 400 });
    }

    const isCoordinator = payload.role === 'COORDINATOR' || payload.role === 'ADMIN';
    const numItem = Number(itemIndex);

    // Compute subject roles for current user
    const roles = getSubjectRoles(payload.userId, subject);

    if (!isCoordinator) {
      if (roles.accessLevel === 'NONE') {
        return noStoreJson({ error: 'Forbidden: You have no active teaching role on this subject.' }, { status: 403 });
      }
      if (!['DRAFT', 'NEEDS_REVISION'].includes(courseFile.status)) {
        return noStoreJson({ error: 'This course file is locked after submission.' }, { status: 409 });
      }
      // Check if user is allowed to edit this item index
      if (!canUserEditItem(payload.userId, subject, numItem)) {
        if (roles.accessLevel === 'LAB') {
          return noStoreJson({ error: `Lab Teachers may only edit Items ${LAB_ITEMS.join(', ')}. Item ${numItem} is locked.` }, { status: 403 });
        }
        return noStoreJson({ error: `You do not have permission to edit Item ${numItem}.` }, { status: 403 });
      }
    }

    if (numItem === 5 && payload.role !== 'ADMIN') {
      return noStoreJson({ error: 'Item 5 (Department Academic Calendar) is managed centrally by Admin only.' }, { status: 403 });
    }

    const isSubjectCoordinator = roles.isCourseCoordinator || payload.role === 'ADMIN';
    const isSharedCoordinatorItem = [1, 3, 6, 7, 10, 11, 12, 15].includes(numItem);
    const isLabTeacherItem = roles.accessLevel === 'LAB' && LAB_ITEMS.includes(numItem);
    if (isSharedCoordinatorItem && !isSubjectCoordinator && !isLabTeacherItem) {
      const isTeacherSubFieldOnly = [6, 11, 12, 15].includes(numItem) && Boolean(subItemsJson);
      if (!isTeacherSubFieldOnly) {
        return noStoreJson({ error: 'This item is centrally managed by the Course Coordinator.' }, { status: 403 });
      }
    }

    if (!isCoordinator && (score !== undefined || remarks !== undefined)) {
      return noStoreJson({ error: 'Only coordinators can score checklist items.' }, { status: 403 });
    }

    const updates: any = {};
    if (status !== undefined) updates.status = status;
    if (fileName !== undefined) updates.fileName = fileName;
    if (fileUrl !== undefined) updates.fileUrl = fileUrl;
    if (subItemsJson !== undefined) updates.subItemsJson = subItemsJson;
    if (score !== undefined) updates.score = score;
    if (remarks !== undefined) updates.remarks = remarks;

    // Server-side whole-number validation for rubric marks (Items 8 and 9)
    if ([8, 9].includes(numItem) && typeof subItemsJson === 'string') {
      try {
        const parsed = JSON.parse(subItemsJson);
        if (Array.isArray(parsed.students)) {
          for (const st of parsed.students) {
            const label = st?.enrolmentNumber || st?.name || st?.studentId || 'Student';
            if (numItem === 8) {
              if (st?.practicals && typeof st.practicals === 'object') {
                for (const [pKey, pVal] of Object.entries(st.practicals)) {
                  const chk = validateWholeNumberMark(pVal, 10);
                  if (!chk.valid) {
                    return noStoreJson(
                      { error: `${label} (${pKey}): ${chk.error || 'Enter a whole number'}` },
                      { status: 400 }
                    );
                  }
                }
              }
              const ivChk = validateWholeNumberMark(st?.internalViva, 20);
              if (!ivChk.valid) {
                return noStoreJson(
                  { error: `${label} (Internal Viva): ${ivChk.error || 'Enter a whole number'}` },
                  { status: 400 }
                );
              }
              const pqChk = validateWholeNumberMark(st?.esePerformance, 30);
              if (!pqChk.valid) {
                return noStoreJson(
                  { error: `${label} (Perf / Quiz): ${pqChk.error || 'Enter a whole number'}` },
                  { status: 400 }
                );
              }
              const evChk = validateWholeNumberMark(st?.eseExternalViva, 30);
              if (!evChk.valid) {
                return noStoreJson(
                  { error: `${label} (External Viva): ${evChk.error || 'Enter a whole number'}` },
                  { status: 400 }
                );
              }
            } else if (numItem === 9 && st?.marks && typeof st.marks === 'object') {
              const criteriaList = Array.isArray(parsed.criteria) ? parsed.criteria : [];
              for (const [cKey, cVal] of Object.entries(st.marks)) {
                const crit = criteriaList.find((c: any) => c.id === cKey);
                const maxCap = crit?.max ? Number(crit.max) : (cKey.startsWith('internal-') ? 30 : 100);
                const chk = validateWholeNumberMark(cVal, maxCap);
                if (!chk.valid) {
                  return noStoreJson(
                    { error: `${label} (${cKey}): ${chk.error || 'Enter a whole number'}` },
                    { status: 400 }
                  );
                }
              }
            }
          }
        }
      } catch {}
    }

    // Student Batch Row Ownership Enforcement for Items 4, 7, 8
    if (roles.accessLevel === 'LAB' && [4, 7, 8].includes(numItem) && subItemsJson) {
      try {
        const parsed = JSON.parse(subItemsJson);
        if (Array.isArray(parsed.students)) {
          const userBatches = roles.ownedBatches;
          for (const studentRow of parsed.students) {
            const rowBatch = String(studentRow.batch || 'A').toUpperCase().trim().replace(/^BATCH[-\s]*/i, '');
            if (!userBatches.includes(rowBatch)) {
              return noStoreJson({ error: `Forbidden: You are assigned to Batch ${userBatches.join(', ')} and cannot modify data for Batch ${rowBatch}.` }, { status: 403 });
            }
          }
        }
      } catch (e) {}
    }

    if (roles.accessLevel === 'LAB') {
      const primaryBatch = roles.ownedBatches[0] || 'A';

      // Reject cross-batch sectionFiles writes or attempts to reference another batch's fileUrl
      if (subItemsJson) {
        try {
          const parsed = JSON.parse(subItemsJson);
          if (parsed?.sectionFilesByBatch && typeof parsed.sectionFilesByBatch === 'object') {
            for (const bKey of Object.keys(parsed.sectionFilesByBatch)) {
              if (!roles.ownedBatches.includes(String(bKey).toUpperCase().trim())) {
                return noStoreJson(
                  { error: `Forbidden: You cannot modify Batch ${bKey} files.` },
                  { status: 403 }
                );
              }
            }
          }
          if (numItem === 8 && parsed?.sectionFiles && typeof parsed.sectionFiles === 'object') {
            for (const [, secVal] of Object.entries(parsed.sectionFiles)) {
              const entry = secVal as any;
              if (entry?.batch && !roles.ownedBatches.includes(String(entry.batch).toUpperCase().trim())) {
                return noStoreJson(
                  { error: `Forbidden: You cannot modify Batch ${entry.batch} files.` },
                  { status: 403 }
                );
              }
            }
            // Verify none of the URLs in sectionFiles belong to another batch's submission or ChecklistItem
            const incomingUrls = Object.values(parsed.sectionFiles)
              .map((f: any) => f?.fileUrl)
              .filter(Boolean);
            if (incomingUrls.length > 0) {
              const [mainItem, otherSubs] = await Promise.all([
                prisma.checklistItem.findUnique({
                  where: { courseFileId_itemIndex: { courseFileId, itemIndex: 8 } },
                  select: { subItemsJson: true },
                }),
                prisma.labChecklistSubmission.findMany({
                  where: { courseFileId, itemIndex: 8, batch: { not: primaryBatch } },
                  select: { batch: true, subItemsJson: true },
                }),
              ]);
              const forbiddenUrls = new Set<string>();
              if (mainItem?.subItemsJson) {
                try {
                  const mainParsed = JSON.parse(mainItem.subItemsJson);
                  if (primaryBatch !== 'A' && mainParsed?.sectionFiles) {
                    Object.values(mainParsed.sectionFiles).forEach((f: any) => {
                      if (f?.fileUrl) forbiddenUrls.add(f.fileUrl);
                    });
                  }
                  if (mainParsed?.sectionFilesByBatch) {
                    for (const [bKey, bMap] of Object.entries(mainParsed.sectionFilesByBatch)) {
                      if (bKey !== primaryBatch && bMap && typeof bMap === 'object') {
                        Object.values(bMap as Record<string, any>).forEach((f: any) => {
                          if (f?.fileUrl) forbiddenUrls.add(f.fileUrl);
                        });
                      }
                    }
                  }
                } catch {}
              }
              otherSubs.forEach((os) => {
                if (!os.subItemsJson) return;
                try {
                  const osParsed = JSON.parse(os.subItemsJson);
                  if (osParsed?.sectionFiles) {
                    Object.values(osParsed.sectionFiles).forEach((f: any) => {
                      if (f?.fileUrl) forbiddenUrls.add(f.fileUrl);
                    });
                  }
                } catch {}
              });
              // Only block if this URL isn't already in this batch's own existing submission
              const ownSub = await getLabSubmission(courseFileId, primaryBatch, 8);
              const ownUrls = new Set<string>();
              if (ownSub?.subItemsJson) {
                try {
                  const ownParsed = JSON.parse(ownSub.subItemsJson);
                  if (ownParsed?.sectionFiles) {
                    Object.values(ownParsed.sectionFiles).forEach((f: any) => {
                      if (f?.fileUrl && f?.batch === primaryBatch) ownUrls.add(f.fileUrl);
                    });
                  }
                } catch {}
              }
              for (const u of incomingUrls) {
                if (forbiddenUrls.has(u) && !ownUrls.has(u)) {
                  return noStoreJson(
                    { error: 'Forbidden: You cannot attach or replace another batch’s uploaded file.' },
                    { status: 403 }
                  );
                }
              }
            }
          }
        } catch {}
      }

      const submission = await prisma.$transaction(async (tx) => {
        // Row-lock any existing submission rows for this batch to serialize concurrent saves/submits
        const lockedRows: Array<{ id: string; status: string; subItemsJson: string | null }> = await tx.$queryRawUnsafe(
          'SELECT id, status, "subItemsJson" FROM "LabChecklistSubmission" WHERE "courseFileId" = $1 AND "batch" = $2 FOR UPDATE',
          courseFileId,
          primaryBatch
        );

        if (lockedRows.some((r) => r.status === 'SUBMITTED')) {
          const err: any = new Error(
            `Batch ${primaryBatch} has already been submitted and is locked. An administrator must unlock it before you can edit or resubmit.`
          );
          err.statusCode = 409;
          throw err;
        }

        const existingRow = await tx.labChecklistSubmission.findUnique({
          where: { courseFileId_batch_itemIndex: { courseFileId, batch: primaryBatch, itemIndex: numItem } },
        });

        let taggedSubItems = subItemsJson;
        if (typeof taggedSubItems === 'string') {
          try {
            const incomingObj = JSON.parse(taggedSubItems);
            let existingObj: any = {};
            if (existingRow?.subItemsJson) {
              try { existingObj = JSON.parse(existingRow.subItemsJson); } catch {}
            }
            const mergedSectionFiles =
              incomingObj.sectionFiles !== undefined
                ? incomingObj.sectionFiles
                : existingObj.sectionFiles;
            const { sectionFilesByBatch: _omit, ...cleanIncoming } = incomingObj;
            taggedSubItems = JSON.stringify({
              ...existingObj,
              ...cleanIncoming,
              ...(mergedSectionFiles !== undefined ? { sectionFiles: mergedSectionFiles } : {}),
              batch: primaryBatch,
            });
          } catch {
            taggedSubItems = JSON.stringify({ batch: primaryBatch });
          }
        } else if (existingRow?.subItemsJson) {
          try {
            taggedSubItems = JSON.stringify({ ...JSON.parse(existingRow.subItemsJson), batch: primaryBatch });
          } catch {}
        }

        const txUpdates: any = { ...updates };
        if (taggedSubItems !== undefined) txUpdates.subItemsJson = taggedSubItems;

        const needsRestore =
          isStrippedInlineUrl(txUpdates.fileUrl) ||
          (typeof txUpdates.subItemsJson === 'string' && txUpdates.subItemsJson.includes(INLINE_FILE_PREFIX));
        const safeUpdates = needsRestore
          ? restoreStrippedBase64Updates(txUpdates, existingRow)
          : txUpdates;

        return tx.labChecklistSubmission.upsert({
          where: { courseFileId_batch_itemIndex: { courseFileId, batch: primaryBatch, itemIndex: numItem } },
          create: {
            courseFileId,
            facultyId: payload.userId,
            batch: primaryBatch,
            itemIndex: numItem,
            status: safeUpdates.status ?? 'UPLOADED',
            ...safeUpdates,
          },
          update: safeUpdates,
        });
      }).catch((err: any) => {
        if (err?.statusCode === 409) {
          return { __conflictError: err.message };
        }
        throw err;
      });

      if ((submission as any)?.__conflictError) {
        return noStoreJson({ error: (submission as any).__conflictError }, { status: 409 });
      }

      // If this batch just finished submitting and the course file was moved to NEEDS_REVISION
      // by an Admin unlock from SUBMITTED/UNDER_REVIEW, return CourseFile.status to SUBMITTED
      // once all unlocked batches have resubmitted.
      if (updates.status === 'SUBMITTED' && courseFile.status === 'NEEDS_REVISION') {
        try {
          const allBatchSubs = await prisma.labChecklistSubmission.findMany({
            where: { courseFileId, batch: primaryBatch },
            select: { itemIndex: true, status: true },
          });
          const submittedSet = new Set(allBatchSubs.filter((s) => s.status === 'SUBMITTED').map((s) => s.itemIndex));
          const allItemsSubmittedForBatch = LAB_ITEMS.every((idx) => submittedSet.has(idx));

          if (allItemsSubmittedForBatch) {
            const unlockLogs = await prisma.labBatchUnlockLog.findMany({
              where: { courseFileId },
              orderBy: { unlockedAt: 'desc' },
            });
            const latestLog = unlockLogs[0];
            if (latestLog && ['SUBMITTED', 'UNDER_REVIEW'].includes(latestLog.previousCourseStatus)) {
              const unlockedBatches = new Set(unlockLogs.map((l) => l.batch));
              const otherSubs = await prisma.labChecklistSubmission.findMany({
                where: { courseFileId, batch: { in: Array.from(unlockedBatches) } },
                select: { batch: true, status: true },
              });
              const anyStillUnlocked = otherSubs.some((s) => s.status !== 'SUBMITTED');
              if (!anyStillUnlocked) {
                await prisma.courseFile.update({
                  where: { id: courseFileId },
                  data: { status: 'SUBMITTED' },
                });
                const evaluatorId = subject?.evaluatorId || subject?.courseCoordinatorId;
                if (evaluatorId) {
                  await addNotification(
                    evaluatorId,
                    `Batch ${primaryBatch} of ${courseFile.courseCode} has been resubmitted after Admin unlock. Re-review is required.`
                  );
                }
              }
            }
          }
        } catch (err) {
          console.error('[checklist] unlock-resubmit status check failed:', err);
        }
      }

      return noStoreJson({
        success: true,
        batch: primaryBatch,
        checklistItem: stripBase64FromDocRecord(submission, { cf: courseFileId, item: numItem, batch: primaryBatch }),
      });
    }

    const item = await prisma.$transaction(async (tx) => {
      const lockedItems: Array<{ id: string; fileName: string | null; fileUrl: string | null; subItemsJson: string | null }> = await tx.$queryRawUnsafe(
        'SELECT id, "fileName", "fileUrl", "subItemsJson" FROM "ChecklistItem" WHERE "courseFileId" = $1 AND "itemIndex" = $2 FOR UPDATE',
        courseFileId,
        numItem
      );
      const existingRow = lockedItems[0] || null;

      const needsRestore =
        isStrippedInlineUrl(updates.fileUrl) ||
        (typeof updates.subItemsJson === 'string' && updates.subItemsJson.includes(INLINE_FILE_PREFIX));
      const safeUpdates = needsRestore
        ? restoreStrippedBase64Updates(updates, existingRow)
        : { ...updates };

      if (typeof safeUpdates.subItemsJson === 'string' && existingRow?.subItemsJson && [4, 7, 8, 9].includes(numItem)) {
        try {
          const existingObj = JSON.parse(existingRow.subItemsJson);
          const incomingObj = JSON.parse(safeUpdates.subItemsJson);

          // Merge per-batch sectionFilesByBatch without clobbering other batches or legacy flat sectionFiles
          const mergedByBatch: Record<string, Record<string, any>> = {};
          if (existingObj.sectionFilesByBatch && typeof existingObj.sectionFilesByBatch === 'object') {
            for (const [bKey, bMap] of Object.entries(existingObj.sectionFilesByBatch)) {
              if (bMap && typeof bMap === 'object') mergedByBatch[bKey] = { ...(bMap as Record<string, any>) };
            }
          }
          if (incomingObj.sectionFilesByBatch && typeof incomingObj.sectionFilesByBatch === 'object') {
            for (const [bKey, bMap] of Object.entries(incomingObj.sectionFilesByBatch)) {
              if (bMap && typeof bMap === 'object') {
                const nextMap = { ...(mergedByBatch[bKey] || {}) };
                for (const [secKey, secVal] of Object.entries(bMap as Record<string, any>)) {
                  if (secVal === null) delete nextMap[secKey];
                  else if (secVal !== undefined) nextMap[secKey] = secVal;
                }
                mergedByBatch[bKey] = nextMap;
              }
            }
          }

          // Preserve locked lab batch students if Course Teacher saves Item 8
          let mergedStudents = incomingObj.students;
          if (Array.isArray(incomingObj.students) && Array.isArray(existingObj.students)) {
            const submittedLabRows = await tx.labChecklistSubmission.findMany({
              where: { courseFileId, itemIndex: numItem, status: 'SUBMITTED' },
              select: { batch: true },
            });
            const lockedBatches = new Set(submittedLabRows.map((r) => String(r.batch).toUpperCase().trim()));
            if (lockedBatches.size > 0) {
              const existingById = new Map(
                existingObj.students.map((s: any) => [s.studentId || s.id || s.enrolmentNumber, s])
              );
              mergedStudents = incomingObj.students.map((s: any) => {
                const b = String(s.batch || 'A').toUpperCase().trim();
                const id = s.studentId || s.id || s.enrolmentNumber;
                if (lockedBatches.has(b) && id && existingById.has(id)) {
                  return existingById.get(id);
                }
                return s;
              });
            }
          }

          const preservedLegacySectionFiles =
            incomingObj.sectionFiles !== undefined ? incomingObj.sectionFiles : existingObj.sectionFiles;
          const preservedLegacyFile =
            incomingObj.file !== undefined ? incomingObj.file : existingObj.file;

          if (
            existingRow?.fileName &&
            !existingRow.fileName.endsWith('structured-data.json') &&
            typeof safeUpdates.fileName === 'string' &&
            safeUpdates.fileName.endsWith('structured-data.json')
          ) {
            safeUpdates.fileName = existingRow.fileName;
          }

          safeUpdates.subItemsJson = JSON.stringify({
            ...existingObj,
            ...incomingObj,
            ...(preservedLegacyFile !== undefined ? { file: preservedLegacyFile } : {}),
            ...(preservedLegacySectionFiles !== undefined ? { sectionFiles: preservedLegacySectionFiles } : {}),
            ...(Object.keys(mergedByBatch).length > 0 ? { sectionFilesByBatch: mergedByBatch } : {}),
            ...(mergedStudents !== undefined ? { students: mergedStudents } : {}),
          });
        } catch {}
      }

      const upserted = await tx.checklistItem.upsert({
        where: { courseFileId_itemIndex: { courseFileId, itemIndex: numItem } },
        create: { courseFileId, itemIndex: numItem, status: safeUpdates.status ?? 'EMPTY', ...safeUpdates },
        update: safeUpdates,
      });
      await syncCourseFileProgress(tx, courseFileId);
      return upserted;
    });

    return noStoreJson({
      success: true,
      checklistItem: stripBase64FromDocRecord(item, { cf: courseFileId, item: numItem }),
    });
  } catch (error: any) {
    return noStoreJson({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
