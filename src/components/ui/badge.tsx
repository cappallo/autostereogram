import * as React from "react"

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "secondary" | "destructive" | "outline"
}

const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant = "default", ...props }, ref) => {
    const variantClasses = {
      default: "border-transparent bg-primary text-primary-foreground hover:bg-primary/90",
      secondary: "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/90",
      destructive: "border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/90",
      outline: "text-foreground"
    }

    const baseClasses = "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
    const combinedClasses = `${baseClasses} ${variantClasses[variant]} ${className || ''}`

    return (
      <span
        ref={ref}
        className={combinedClasses}
        {...props}
      />
    )
  }
)
Badge.displayName = "Badge"

export { Badge }
