export type Item8SectionKey = 'sec21' | 'sec23' | 'sec31' | 'sec32';

export interface GeneratedTemplateFile {
  batch: string; // 'A' | 'B' | 'C' | 'ALL'
  filename: string;
  csvContent: string;
  rowCount: number;
}

export interface BuildItem8TemplatesResult {
  files: GeneratedTemplateFile[];
  errors: string[];
}

function normalizeBatchCode(raw?: string | null): string {
  return String(raw || '')
    .toUpperCase()
    .trim()
    .replace(/^BATCH[-\s]*/i, '');
}

function buildCsvForSection(
  sectionKey: Item8SectionKey,
  students: any[],
  numPracticals: number
): string {
  let headers: string[];
  let emptyCols: string[];

  if (sectionKey === 'sec21') {
    const pHeaders = Array.from({ length: Math.max(1, numPracticals) }, (_, i) => `P${i + 1}`);
    headers = ['Enrollment No', 'Name', ...pHeaders];
    emptyCols = pHeaders.map(() => '');
  } else if (sectionKey === 'sec23') {
    headers = ['Enrollment No', 'Name', 'Internal Viva (20)'];
    emptyCols = [''];
  } else if (sectionKey === 'sec31') {
    headers = ['Enrollment No', 'Name', 'Perf / Quiz (30)'];
    emptyCols = [''];
  } else {
    headers = ['Enrollment No', 'Name', 'Ext Viva (30)'];
    emptyCols = [''];
  }

  const dataRows = students.map((s: any) => {
    const enrol = `"${String(s.enrolmentNumber || '').replace(/"/g, '""')}"`;
    const name = `"${String(s.name || '').replace(/"/g, '""')}"`;
    return [enrol, name, ...emptyCols].join(',');
  });

  return [headers.join(','), ...dataRows].join('\n');
}

function buildTemplateFilename(sectionKey: Item8SectionKey, batchLabel: string): string {
  const prefixMap: Record<Item8SectionKey, string> = {
    sec21: 'Lab_PracticalMarks',
    sec23: 'InternalViva',
    sec31: 'PerfQuiz',
    sec32: 'ExtViva',
  };
  const prefix = prefixMap[sectionKey];
  return batchLabel === 'ALL'
    ? `${prefix}_All.csv`
    : `${prefix}_Batch_${batchLabel}.csv`;
}

export function buildItem8BatchTemplateFiles(
  allStudents: any[],
  options: {
    sectionKey: Item8SectionKey;
    numPracticals: number;
    mode: 'LAB_BATCH' | 'OWNER' | 'READ_ONLY';
    ownedBatches?: string[];
    selectedBatch?: 'ALL' | 'A' | 'B' | 'C';
  }
): BuildItem8TemplatesResult {
  const safeStudents = Array.isArray(allStudents) ? allStudents : [];
  const files: GeneratedTemplateFile[] = [];
  const errors: string[] = [];

  if (options.mode === 'LAB_BATCH') {
    const batches = Array.from(
      new Set((options.ownedBatches || []).map((b) => normalizeBatchCode(b)).filter(Boolean))
    );
    if (batches.length === 0) {
      errors.push('No batch assigned for this teacher.');
      return { files, errors };
    }

    for (const batch of batches) {
      const batchStudents = safeStudents.filter(
        (s) => normalizeBatchCode(s?.batch) === batch
      );
      if (batchStudents.length === 0) {
        errors.push(
          batches.length > 1
            ? `No students found for Batch ${batch}`
            : 'No students found for this batch'
        );
        continue;
      }
      files.push({
        batch,
        filename: buildTemplateFilename(options.sectionKey, batch),
        csvContent: buildCsvForSection(options.sectionKey, batchStudents, options.numPracticals),
        rowCount: batchStudents.length,
      });
    }
    return { files, errors };
  }

  // Course Teacher / Owner mode
  const target = options.selectedBatch || 'ALL';
  if (target !== 'ALL') {
    const normTarget = normalizeBatchCode(target);
    const batchStudents = safeStudents.filter(
      (s) => normalizeBatchCode(s?.batch) === normTarget
    );
    if (batchStudents.length === 0) {
      errors.push('No students found for this batch');
      return { files, errors };
    }
    files.push({
      batch: normTarget,
      filename: buildTemplateFilename(options.sectionKey, normTarget),
      csvContent: buildCsvForSection(options.sectionKey, batchStudents, options.numPracticals),
      rowCount: batchStudents.length,
    });
    return { files, errors };
  }

  if (safeStudents.length === 0) {
    errors.push('No students found for this course file');
    return { files, errors };
  }

  files.push({
    batch: 'ALL',
    filename: buildTemplateFilename(options.sectionKey, 'ALL'),
    csvContent: buildCsvForSection(options.sectionKey, safeStudents, options.numPracticals),
    rowCount: safeStudents.length,
  });
  return { files, errors };
}
