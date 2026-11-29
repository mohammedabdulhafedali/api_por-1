import { useEffect, useRef } from 'react';
import type { BlockingDependencyGroup } from '../../api/authApi';
import { Button } from './FormControls';

export type CentralModalVariant = 'info' | 'success' | 'warning' | 'error' | 'confirm';

export interface CentralModalDialogProps {
  isOpen: boolean;
  variant: CentralModalVariant;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  closeAriaLabel?: string;
  traceId?: string;
  blockingDependencies?: BlockingDependencyGroup[];
  onNavigateScreen?: (navId: string) => void;
  onConfirm: () => void;
  onCancel?: () => void;
}

/**
 * Unified central Modal dialog for system feedback (success, error, warning, info) and confirmations (U03).
 * Per PRD-06 & 02_UX_UI_v1.2.md: System messages use a central Modal (never bottom Toasts),
 * restores focus when closed, and Create/Edit forms remain standalone pages (never Modals).
 */
export function CentralModalDialog({
  isOpen,
  variant,
  title,
  message,
  confirmLabel,
  cancelLabel,
  closeAriaLabel,
  traceId,
  blockingDependencies,
  onNavigateScreen,
  onConfirm,
  onCancel,
}: CentralModalDialogProps) {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef<boolean>(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    } else if (!isOpen && wasOpenRef.current) {
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && document.contains(target) && document.activeElement === document.body) {
        target.focus();
      }
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (onCancel) {
          onCancel();
        } else {
          onConfirm();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel, onConfirm]);

  if (!isOpen) {
    return null;
  }

  const iconSymbol =
    variant === 'success'
      ? '✓'
      : variant === 'warning' || variant === 'confirm'
        ? '!'
        : variant === 'error'
          ? '✕'
          : 'i';

  const iconClass = variant === 'confirm' ? 'warning' : variant;
  const hasDependencies = Boolean(blockingDependencies && blockingDependencies.length > 0);
  const isEnglish = typeof document !== 'undefined' && document.documentElement.lang === 'en';
  const totalBlockingCount = hasDependencies
    ? blockingDependencies!.reduce((sum, grp) => sum + Math.max(grp.totalCount, grp.items.length), 0)
    : 0;

  const handleOpenScreen = (navId: string) => {
    if (onCancel) {
      onCancel();
    } else {
      onConfirm();
    }
    if (onNavigateScreen) {
      onNavigateScreen(navId);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('api-gov:navigate', { detail: { navId } }));
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="central-modal-title"
      aria-describedby="central-modal-message"
    >
      <div className={`modal-dialog${hasDependencies ? ' modal-dialog-wide' : ''}`}>
        <div className="modal-header">
          <div className={`modal-status-icon ${iconClass}`} aria-hidden="true">
            {iconSymbol}
          </div>
          <h3 id="central-modal-title" className="modal-title heading-font">
            {title}
          </h3>
        </div>
        <p id="central-modal-message" className="modal-body" style={{ whiteSpace: 'pre-line' }}>
          {message}
        </p>

        {hasDependencies && (
          <div className="modal-dependencies-panel" data-testid="blocking-dependencies-panel">
            <div className="modal-dependencies-header">
              <span className="modal-dependencies-heading">
                {isEnglish
                  ? 'Blocking Linked Records (must be unlinked or removed first):'
                  : 'السجلات المرتبطة المانعة للإجراء (يلزم فك ارتباطها أو حذفها أولًا):'}
              </span>
              <span className="modal-dependencies-total-badge">
                {isEnglish ? `${totalBlockingCount} linked` : `${totalBlockingCount} ارتباط`}
              </span>
            </div>

            <div className="modal-dependencies-scroll">
              {blockingDependencies!.map((group) => {
                const groupTitle = isEnglish ? group.labelEn : group.labelAr;
                const screenTitle = isEnglish ? group.screenLabelEn : group.screenLabelAr;
                const remainingCount = Math.max(0, group.totalCount - group.items.length);

                return (
                  <div key={group.kindCode} className="modal-dependency-group">
                    <div className="modal-dependency-group-top">
                      <div className="modal-dependency-group-label-wrap">
                        <span className="modal-dependency-group-title">{groupTitle}</span>
                        <span className="modal-dependency-count-pill">{group.totalCount}</span>
                      </div>

                      {group.screenNavId && (
                        <button
                          type="button"
                          className="modal-dependency-nav-btn"
                          onClick={() => handleOpenScreen(group.screenNavId!)}
                        >
                          <span>
                            {isEnglish
                              ? `Open ${screenTitle || group.screenNavId}`
                              : `فتح شاشة ${screenTitle || group.screenNavId}`}
                          </span>
                          <span aria-hidden="true">{isEnglish ? '→' : '←'}</span>
                        </button>
                      )}
                    </div>

                    {group.items.length > 0 && (
                      <ul className="modal-dependency-items-list">
                        {group.items.map((item, idx) => (
                          <li key={`${group.kindCode}-${idx}`} className="modal-dependency-item-chip">
                            {item}
                          </li>
                        ))}
                        {remainingCount > 0 && (
                          <li className="modal-dependency-more-chip">
                            {isEnglish ? `+${remainingCount} more` : `+${remainingCount} أخرى`}
                          </li>
                        )}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {traceId && (
          <div style={{ marginTop: 8, marginBottom: 4 }}>
            <code className="ltr-code" style={{ fontSize: 11.5 }}>
              traceId: {traceId}
            </code>
          </div>
        )}
        <div className="modal-actions">
          {cancelLabel && onCancel && (
            <Button variant="outline" onClick={onCancel}>
              {cancelLabel}
            </Button>
          )}
          <Button
            variant={variant === 'error' ? 'danger' : 'primary'}
            onClick={onConfirm}
            aria-label={closeAriaLabel || confirmLabel}
            autoFocus
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
