'use client';

import React, { useEffect } from 'react';
import { Spinner } from 'react-bootstrap';

interface UploadLoadingOverlayProps {
  isUploading: boolean;
  message?: string;
  subMessage?: string;
  progress?: number | null;
}

export default function UploadLoadingOverlay({
  isUploading,
  message = 'Uploading...',
  subMessage = 'Please wait while your document is being uploaded and saved.',
  progress = null,
}: UploadLoadingOverlayProps) {
  // Safe cleanup: When an upload concludes, after any modal transition has settled (400ms),
  // verify whether any active modal is still displayed. If none is displayed, ensure
  // any lingering overflow: hidden / modal-open on <body> is cleared.
  // CRITICAL: NEVER remove or alter DOM nodes (like .modal-backdrop) directly —
  // doing so breaks React's portal reconciliation and causes
  // "Failed to execute 'removeChild' on 'Node'" crashes.
  useEffect(() => {
    if (isUploading) return;

    const timer = setTimeout(() => {
      if (typeof document === 'undefined') return;
      const hasVisibleModal = document.querySelector('.modal.show') !== null;
      if (!hasVisibleModal) {
        if (document.body.style.overflow === 'hidden') {
          document.body.style.removeProperty('overflow');
        }
        if (document.body.style.paddingRight) {
          document.body.style.removeProperty('padding-right');
        }
        if (document.body.classList.contains('modal-open')) {
          document.body.classList.remove('modal-open');
        }
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [isUploading]);

  if (!isUploading) return null;

  return (
    <div
      role="status"
      aria-live="assertive"
      aria-label={message}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        zIndex: 99999,
        backgroundColor: 'rgba(15, 23, 42, 0.75)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'column',
        pointerEvents: 'all',
        userSelect: 'none',
        touchAction: 'none',
        overscrollBehavior: 'contain',
      }}
      onWheel={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
    >
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          padding: '36px 48px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          maxWidth: '420px',
          textAlign: 'center',
          border: '1px solid rgba(226, 232, 240, 0.8)',
        }}
      >
        <div style={{ position: 'relative', marginBottom: '20px' }}>
          <Spinner
            animation="border"
            style={{
              width: '3.5rem',
              height: '3.5rem',
              color: '#E8541E',
              borderWidth: '0.25em',
            }}
          />
        </div>
        <h5
          style={{
            fontWeight: 700,
            color: '#1E293B',
            marginBottom: '8px',
            fontSize: '1.25rem',
          }}
        >
          {message}
        </h5>
        <p
          style={{
            color: '#64748B',
            fontSize: '0.875rem',
            margin: 0,
            lineHeight: 1.5,
          }}
        >
          {subMessage}
        </p>
        {typeof progress === 'number' && (
          <div style={{ width: '100%', marginTop: '16px' }}>
            <div className="progress" style={{ height: '8px', borderRadius: '999px' }}>
              <div
                className="progress-bar progress-bar-striped progress-bar-animated"
                role="progressbar"
                style={{ width: `${Math.min(100, Math.max(0, progress))}%`, backgroundColor: '#1E3A8A' }}
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
              />
            </div>
            <div className="small fw-semibold text-primary mt-1" style={{ fontSize: '0.78rem' }}>
              {progress}% uploaded
            </div>
          </div>
        )}
      </div>
    </div>
  );
}



