"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";

/**
 * Filters for the document table.
 *
 * They live in the URL rather than in component state, so a filtered view can be linked,
 * reloaded and shared — and so the filtering itself stays on the server, where the query
 * belongs. The alternative, shipping all 142 rows to the browser and hiding some, works at
 * this size and stops working at any other.
 */
const DOC_TYPES = [
  "REFERENCE",
  "GUIDE",
  "CHANGELOG",
  "CLIENT_BRIEF",
  "DELIVERY_REPORT",
  "MEETING_NOTE",
  "POSTMORTEM",
];

const INDEX_STATES = ["INDEXED", "PENDING", "FAILED", "REMOVED"];

export function DocumentFilters(): React.JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const [search, setSearch] = useState(params.get("search") ?? "");

  function apply(key: string, value: string): void {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  // Typing should not fire a request per keystroke, and it should not require pressing
  // enter either. Three hundred milliseconds is long enough to finish a word.
  //
  // The early return is what keeps this from looping: once the URL has caught up, the
  // effect re-runs on the new params, finds nothing to change, and stops.
  useEffect(() => {
    const current = params.get("search") ?? "";
    if (search === current) return;

    const timer = setTimeout(() => {
      const next = new URLSearchParams(params.toString());
      if (search) next.set("search", search);
      else next.delete("search");
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    }, 300);

    return () => clearTimeout(timer);
  }, [search, params, pathname, router]);

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <Input
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Filter by title or path"
        className="sm:max-w-xs"
        aria-label="Filter documents by title or path"
      />

      <Select
        label="Type"
        value={params.get("docType") ?? ""}
        options={DOC_TYPES}
        onChange={(value) => apply("docType", value)}
      />

      <Select
        label="State"
        value={params.get("indexState") ?? ""}
        options={INDEX_STATES}
        onChange={(value) => apply("indexState", value)}
      />
    </div>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}): React.JSX.Element {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted sr-only sm:not-sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          "border-border bg-surface text-ink h-10 rounded-md border px-2 text-sm",
          "focus:ring-accent focus:ring-2 focus:ring-offset-2 focus:ring-offset-canvas focus:outline-none",
        )}
      >
        <option value="">All</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option.toLowerCase().replace(/_/g, " ")}
          </option>
        ))}
      </select>
    </label>
  );
}
