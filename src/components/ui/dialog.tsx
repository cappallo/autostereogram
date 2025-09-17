import * as React from "react";
import { cn } from "@/lib/utils";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
  align?: 'center' | 'top';
}

interface DialogContentProps {
  className?: string;
  children: React.ReactNode;
}

interface DialogHeaderProps {
  className?: string;
  children: React.ReactNode;
}

interface DialogTitleProps {
  className?: string;
  children: React.ReactNode;
}

interface DialogFooterProps {
  className?: string;
  children: React.ReactNode;
}

function Dialog({ open, onOpenChange, children, align = 'center' }: DialogProps) {
  if (!open) return null;

  return (
    <div className={cn(
      "fixed inset-0 z-50 flex justify-center",
      align === 'top' ? 'items-start' : 'items-center'
    )}>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50"
        onClick={() => onOpenChange(false)}
      />
      {/* Dialog content */}
      <div className={cn("relative z-50", align === 'top' ? 'mt-[20vh]' : undefined)}>
        {children}
      </div>
    </div>
  );
}

function DialogContent({ className, children }: DialogContentProps) {
  return (
    <div className={cn(
      "bg-background border rounded-lg shadow-lg p-4 w-full max-w-sm mx-2",
      className
    )}>
      {children}
    </div>
  );
}

function DialogHeader({ className, children }: DialogHeaderProps) {
  return (
    <div className={cn("flex flex-col space-y-1.5 text-center sm:text-left mb-4", className)}>
      {children}
    </div>
  );
}

function DialogTitle({ className, children }: DialogTitleProps) {
  return (
    <h3 className={cn("text-lg font-semibold leading-none tracking-tight", className)}>
      {children}
    </h3>
  );
}

function DialogFooter({ className, children }: DialogFooterProps) {
  return (
    <div className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2 mt-4", className)}>
      {children}
    </div>
  );
}

export { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter };
