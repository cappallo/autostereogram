import * as React from "react";
import { cn } from "@/lib/utils";

interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  children: React.ReactNode;
}

interface SelectTriggerProps {
  className?: string;
  children: React.ReactNode;
}

interface SelectContentProps {
  className?: string;
  children: React.ReactNode;
}

interface SelectItemProps {
  value: string;
  className?: string;
  children: React.ReactNode;
  onSelect?: () => void;
}

interface SelectValueProps {
  placeholder?: string;
}

type SelectContextType = {
  value: string;
  onValueChange: (value: string) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  options: Record<string, string>;
  registerOption: (value: string, label: string) => void;
  unregisterOption: (value: string) => void;
};

const SelectContext = React.createContext<SelectContextType | null>(null);

function Select({ value, onValueChange, children }: SelectProps) {
  const [open, setOpen] = React.useState(false);
  const [options, setOptions] = React.useState<Record<string, string>>({});

  const registerOption = React.useCallback((val: string, label: string) => {
    setOptions(prev => (prev[val] === label ? prev : { ...prev, [val]: label }));
  }, []);

  const unregisterOption = React.useCallback((val: string) => {
    setOptions(prev => {
      if (!(val in prev)) return prev;
      const next = { ...prev };
      delete next[val];
      return next;
    });
  }, []);

  return (
    <SelectContext.Provider value={{ value, onValueChange, open, setOpen, options, registerOption, unregisterOption }}>
      <div className="relative">
        {children}
      </div>
    </SelectContext.Provider>
  );
}

function SelectTrigger({ className, children }: SelectTriggerProps) {
  const context = React.useContext(SelectContext);
  if (!context) throw new Error("SelectTrigger must be used within Select");

  return (
    <button
      type="button"
      className={cn(
        "flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      onClick={() => context.setOpen(!context.open)}
    >
      {children}
      <svg
        className="h-4 w-4 opacity-50"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M19 9l-7 7-7-7"
        />
      </svg>
    </button>
  );
}

function SelectContent({ className, children }: SelectContentProps) {
  const context = React.useContext(SelectContext);
  if (!context) throw new Error("SelectContent must be used within Select");

  return (
    <>
      {context.open && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => context.setOpen(false)}
        />
      )}
      <div
        className={cn(
          "absolute top-full left-0 z-50 w-full mt-1 rounded-md border bg-popover text-popover-foreground shadow-md",
          !context.open && "invisible opacity-0 pointer-events-none -z-10",
          className
        )}
        aria-hidden={!context.open}
      >
        <div className="p-1">
          {children}
        </div>
      </div>
    </>
  );
}

function SelectItem({ value, className, children, onSelect }: SelectItemProps) {
  const context = React.useContext(SelectContext);
  if (!context) throw new Error("SelectItem must be used within Select");

  // Register option label for pretty display
  React.useEffect(() => {
    const label = typeof children === "string" ? children : React.Children.toArray(children).join(" ");
    context.registerOption(value, String(label));
    return () => context.unregisterOption(value);
  }, [children, context, value]);

  return (
    <div
      className={cn(
        "relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        className
      )}
      onClick={() => {
        context.onValueChange(value);
        context.setOpen(false);
        onSelect?.();
      }}
    >
      {children}
      {context.value === value && (
        <span className="absolute right-2 flex h-3.5 w-3.5 items-center justify-center">
          <svg
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M5 13l4 4L19 7"
            />
          </svg>
        </span>
      )}
    </div>
  );
}

function SelectValue({ placeholder }: SelectValueProps) {
  const context = React.useContext(SelectContext);
  if (!context) throw new Error("SelectValue must be used within Select");

  const display = context.options[context.value] || (context.value ? context.value : placeholder);
  return (
    <span className={context.value ? "" : "text-muted-foreground"}>
      {display}
    </span>
  );
}

export { Select, SelectTrigger, SelectContent, SelectItem, SelectValue };
