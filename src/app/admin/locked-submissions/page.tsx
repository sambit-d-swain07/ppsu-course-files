'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, Form, Modal, Spinner, Table } from 'react-bootstrap';

interface LockedSubmissionRow {
  courseFileId: string;
  batch: string;
  facultyId: string;
  teacherName: string;
  teacherEmail: string;
  courseCode: string;
  courseTitle: string;
  division: string;
  semester: string;
  academicYear: string;
  courseStatus: string;
  submittedAt: string;
  itemCount: number;
}

interface UnlockLogRow {
  id: string;
  courseFileId: string;
  courseCode: string;
  courseTitle: string;
  division: string;
  batch: string;
  unlockedByName: string;
  reason: string;
  previousCourseStatus: string;
  unlockedAt: string;
}

function statusLabel(status: string) {
  const map: Record<string, string> = {
    DRAFT: 'Draft',
    SUBMITTED: 'Submitted',
    UNDER_REVIEW: 'Under Review',
    NEEDS_REVISION: 'Needs Revision',
    APPROVED: 'Approved',
  };
  return map[status] ?? status;
}

export default function AdminLockedSubmissionsPage() {
  const [items, setItems] = useState<LockedSubmissionRow[]>([]);
  const [unlockLogs, setUnlockLogs] = useState<UnlockLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [selected, setSelected] = useState<LockedSubmissionRow | null>(null);
  const [reason, setReason] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const loadData = async (query = '') => {
    setLoading(true);
    setError('');
    try {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
      const res = await fetch(`/api/admin/locked-submissions${qs}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load locked submissions');
      setItems(data.items || []);
      setUnlockLogs(data.unlockLogs || []);
    } catch (err: any) {
      setError(err.message || 'Unable to load locked submissions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadData(search);
  };

  const handleConfirmUnlock = async () => {
    if (!selected || unlocking) return;
    if (reason.trim().length < 3) {
      setError('Please enter a reason (at least 3 characters) to unlock this batch.');
      return;
    }
    setUnlocking(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch('/api/admin/locked-submissions/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseFileId: selected.courseFileId,
          batch: selected.batch,
          reason: reason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to unlock batch');

      setSuccess(
        `Unlocked Batch ${selected.batch} for ${selected.courseCode} (${selected.teacherName}). The teacher has been notified.`
      );
      setSelected(null);
      setReason('');
      await loadData(search);
    } catch (err: any) {
      setError(err.message || 'Failed to unlock batch');
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div>
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
        <h4 className="mb-0" style={{ fontWeight: 600, color: 'var(--ppsu-navy-900)' }}>
          Locked Lab Submissions
        </h4>
        <Form onSubmit={handleSearchSubmit} className="d-flex gap-2" style={{ minWidth: '280px' }}>
          <Form.Control
            type="search"
            size="sm"
            placeholder="Search subject, division, batch, teacher..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button type="submit" size="sm" variant="primary" style={{ backgroundColor: 'var(--ppsu-primary)', borderColor: 'var(--ppsu-primary)' }}>
            Search
          </Button>
        </Form>
      </div>

      {error && (
        <Alert variant="danger" dismissible onClose={() => setError('')}>
          {error}
        </Alert>
      )}
      {success && (
        <Alert variant="success" dismissible onClose={() => setSuccess('')}>
          {success}
        </Alert>
      )}

      <div className="card-custom p-0 overflow-hidden mb-4">
        {loading ? (
          <div className="d-flex justify-content-center py-5">
            <Spinner animation="border" variant="primary" />
          </div>
        ) : items.length === 0 ? (
          <div className="p-4 text-center text-secondary">
            No locked lab batch submissions found.
          </div>
        ) : (
          <div className="table-responsive">
            <Table hover className="mb-0 align-middle" style={{ fontSize: '14px' }}>
              <thead className="bg-light">
                <tr>
                  <th>Subject</th>
                  <th>Division</th>
                  <th>Batch</th>
                  <th>Lab Teacher</th>
                  <th>Submitted Date</th>
                  <th>File Status</th>
                  <th className="text-end">Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => {
                  const isApproved = row.courseStatus === 'APPROVED';
                  return (
                    <tr key={`${row.courseFileId}-${row.batch}`}>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--ppsu-navy-900)' }}>
                          {row.courseCode} — {row.courseTitle}
                        </div>
                        <div className="text-secondary" style={{ fontSize: '13px' }}>
                          {row.semester} · {row.academicYear}
                        </div>
                      </td>
                      <td>{row.division}</td>
                      <td>
                        <strong>Batch {row.batch}</strong>
                      </td>
                      <td>
                        <div>{row.teacherName}</div>
                        <div className="text-secondary" style={{ fontSize: '13px' }}>
                          {row.teacherEmail}
                        </div>
                      </td>
                      <td>
                        {new Date(row.submittedAt).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td>{statusLabel(row.courseStatus)}</td>
                      <td className="text-end">
                        <Button
                          size="sm"
                          variant={isApproved ? 'outline-secondary' : 'outline-danger'}
                          disabled={isApproved}
                          title={isApproved ? 'Approved files cannot be unlocked' : `Unlock Batch ${row.batch}`}
                          onClick={() => {
                            setSelected(row);
                            setReason('');
                          }}
                        >
                          {isApproved ? 'Approved (Locked)' : 'Unlock'}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
        )}
      </div>

      {unlockLogs.length > 0 && (
        <div className="card-custom p-0 overflow-hidden">
          <div className="px-3 py-2 border-bottom bg-light" style={{ fontWeight: 600, fontSize: '15px' }}>
            Recent Unlock History
          </div>
          <div className="table-responsive">
            <Table className="mb-0 align-middle" style={{ fontSize: '13px' }}>
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Batch</th>
                  <th>Unlocked By</th>
                  <th>Previous Status</th>
                  <th>Reason</th>
                  <th>Unlocked At</th>
                </tr>
              </thead>
              <tbody>
                {unlockLogs.map((log) => (
                  <tr key={log.id}>
                    <td>
                      {log.courseCode} ({log.division || 'N/A'})
                    </td>
                    <td>Batch {log.batch}</td>
                    <td>{log.unlockedByName}</td>
                    <td>{statusLabel(log.previousCourseStatus)}</td>
                    <td>{log.reason}</td>
                    <td>
                      {new Date(log.unlockedAt).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </div>
      )}

      {/* Unlock Confirmation & Reason Modal */}
      <Modal show={selected !== null} onHide={() => !unlocking && setSelected(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title className="h6" style={{ fontWeight: 600 }}>
            Unlock Batch {selected?.batch} Submission
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="mb-2" style={{ fontSize: '14px' }}>
            You are unlocking <strong>Batch {selected?.batch}</strong> for{' '}
            <strong>{selected?.courseCode}</strong> ({selected?.teacherName}). Other batches will remain locked.
          </p>
          {selected && ['SUBMITTED', 'UNDER_REVIEW'].includes(selected.courseStatus) && (
            <Alert variant="warning" className="py-2" style={{ fontSize: '13px' }}>
              This course file is currently <strong>{statusLabel(selected.courseStatus)}</strong>. Unlocking will move the file to <strong>Needs Revision</strong> while keeping all existing scores, remarks, and signatures. Re-review will be needed after resubmission.
            </Alert>
          )}
          <Form.Group>
            <Form.Label style={{ fontSize: '14px', fontWeight: 600 }}>
              Reason for unlocking <span className="text-danger">*</span>
            </Form.Label>
            <Form.Control
              as="textarea"
              rows={3}
              placeholder="Enter reason (e.g., Missing practical marks for Batch B)..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Form.Group>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" size="sm" disabled={unlocking} onClick={() => setSelected(null)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={unlocking || reason.trim().length < 3}
            onClick={handleConfirmUnlock}
          >
            {unlocking ? 'Unlocking...' : `Confirm Unlock Batch ${selected?.batch}`}
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
