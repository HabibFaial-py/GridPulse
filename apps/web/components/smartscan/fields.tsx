import { useId } from "react";
import type { Field } from "../../lib/smartscan/extract";

export function ReviewField({
  label,
  unit,
  value,
  set,
  evidence,
  type = "text",
  readOnly = false,
}: {
  label: string;
  unit: string;
  value: string;
  set: (value: string) => void;
  evidence?: Field;
  type?: string;
  readOnly?: boolean;
}) {
  const id = useId();
  return (
    <div className="scan-field">
      <label htmlFor={id}>
        {label}
        {unit && " (" + unit + ")"}
      </label>
      <div>
        <input
          id={id}
          type={type}
          readOnly={readOnly}
          value={value}
          maxLength={64}
          onChange={(e) => set(e.target.value)}
        />
        {value && !readOnly && (
          <button
            type="button"
            className="scan-clear"
            aria-label={"Discard " + label}
            onClick={() => set("")}
          >
            Clear
          </button>
        )}
      </div>
      {evidence && (
        <details>
          <summary>
            Page {evidence.page}
            {evidence.originalUnit &&
              " · " + evidence.originalUnit + " as printed"}
          </summary>
          <p>{evidence.evidence}</p>
        </details>
      )}
      {evidence?.warning && <p className="scan-warning">{evidence.warning}</p>}
    </div>
  );
}
