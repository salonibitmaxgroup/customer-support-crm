"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  pending?: boolean;
  onCancel: () => void;
}

/**
 * Accessible confirmation dialog built on the native dialog element.
 * GSAP animates its entrance and useGSAP cleans the tween up on close.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  pendingLabel,
  cancelLabel = "Cancel",
  tone = "danger",
  pending = false,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useGSAP(
    () => {
      const dialog = dialogRef.current;
      if (!open || !dialog) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      gsap.fromTo(dialog, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2, ease: "power1.out" });
      gsap.fromTo(
        dialog.querySelector(".dialog-panel"),
        { autoAlpha: 0, y: 18, scale: 0.97 },
        { autoAlpha: 1, y: 0, scale: 1, duration: 0.3, ease: "power2.out" },
      );
    },
    { dependencies: [open] },
  );

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby="confirm-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
      onClose={() => {
        if (!pending) onCancel();
      }}
    >
      <div className="dialog-panel">
        <h2 className="dialog-title" id="confirm-dialog-title">
          {title}
        </h2>
        <div className="dialog-description muted small">{description}</div>
        <div className="dialog-actions">
          <button className="btn btn--ghost" type="button" onClick={onCancel} disabled={pending}>
            {cancelLabel}
          </button>
          <button className={`btn btn--${tone}`} type="submit" disabled={pending}>
            {pending ? (pendingLabel ?? confirmLabel) : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}