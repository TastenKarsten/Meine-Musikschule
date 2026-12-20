import { titleCase } from "@/lib/format";

export function StatusPill({ value }: { value: string }) {
  const normalized = value.toLowerCase().replaceAll("_", "-");
  return <span className={`pill pill-${normalized}`}>{titleCase(value)}</span>;
}
