// src/components/ui/Card.tsx
import { type ReactNode } from "react";
import clsx from "clsx";

interface CardProps {
  className?: string;
  children:   ReactNode;
}

export function Card({ className, children }: CardProps) {
  return (
    <div className={clsx("bg-gray-900 border border-gray-800 rounded-xl p-4", className)}>
      {children}
    </div>
  );
}

interface StatCardProps {
  label:     string;
  value:     string | number;
  unit?:     string;
  icon?:     ReactNode;
  color?:    string;
  sub?:      string;
  sublabel?: string; // alias para sub
}

export function StatCard({ label, value, unit, icon, color = "text-white", sub, sublabel }: StatCardProps) {
  const subtitle = sub || sublabel;
  return (
    <Card className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-gray-400 text-xs uppercase tracking-wider">
        <span>{label}</span>
        {icon && <span className="opacity-60">{icon}</span>}
      </div>
      <div className={clsx("text-2xl font-bold", color)}>
        {value}
        {unit && <span className="text-sm font-normal text-gray-400 ml-1">{unit}</span>}
      </div>
      {subtitle && <div className="text-xs text-gray-500">{subtitle}</div>}
    </Card>
  );
}
