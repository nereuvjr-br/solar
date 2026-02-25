// src/components/ui/Badge.tsx
import clsx from "clsx";

interface BadgeProps {
  label:   string;
  variant: "green" | "yellow" | "red" | "gray" | "blue" | "purple";
  pulse?:  boolean;
}

const variants = {
  green:  "bg-green-500/20  text-green-400  border-green-500/30",
  yellow: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  red:    "bg-red-500/20    text-red-400    border-red-500/30",
  gray:   "bg-gray-700      text-gray-300   border-gray-600",
  blue:   "bg-blue-500/20   text-blue-400   border-blue-500/30",
  purple: "bg-purple-500/20 text-purple-400 border-purple-500/30",
};

export function Badge({ label, variant, pulse }: BadgeProps) {
  return (
    <span className={clsx(
      "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border",
      variants[variant],
    )}>
      {pulse && (
        <span className="relative flex h-2 w-2">
          <span className={clsx(
            "animate-ping absolute inline-flex h-full w-full rounded-full opacity-75",
            variant === "green" ? "bg-green-400" : variant === "red" ? "bg-red-400" : "bg-yellow-400",
          )} />
          <span className={clsx(
            "relative inline-flex rounded-full h-2 w-2",
            variant === "green" ? "bg-green-500" : variant === "red" ? "bg-red-500" : "bg-yellow-500",
          )} />
        </span>
      )}
      {label}
    </span>
  );
}
