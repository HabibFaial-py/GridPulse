"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  categories,
  extract,
  type Category,
  type Extraction,
  type PageText,
} from "../../lib/smartscan/extract";
import { fullCrop, type Crop } from "../../lib/smartscan/image";
import type { ScanOptions } from "../../lib/smartscan/recognize";

export type ReviewProps = {
  result: Extraction;
  values: Record<string, string>;
  set: (key: string, value: string) => void;
  scanned: boolean;
};

export function Scanner({
  billOnly = false,
  render,
}: {
  billOnly?: boolean;
  render: (props: ReviewProps) => ReactNode;
}) {
  const [category, setCategory] = useState<Category>(
    billOnly ? "bill" : "unknown",
  );
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [rotation, setRotation] = useState(0);
  const [crop, setCrop] = useState<Crop>(fullCrop);
  const [enhance, setEnhance] = useState(true);
  const [pages, setPages] = useState<PageText[]>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [revision, setRevision] = useState(0);
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [manual, setManual] = useState(false);
  const running = useRef<AbortController | null>(null);
  const previewLoad = useRef<AbortController | null>(null);
  const reviewHeading = useRef<HTMLHeadingElement | null>(null);
  const name = useId();
  const effective = category === "unknown" ? undefined : category;
  const result = useMemo(
    () => extract(pages ?? [], effective),
    [pages, effective],
  );
  const options: ScanOptions = { rotation, crop, enhance };

  useEffect(() => {
    if (!file) return;
    let url = "";
    const control = new AbortController();
    previewLoad.current = control;
    const timer = window.setTimeout(() => {
      import("../../lib/smartscan/recognize")
        .then((module) =>
          module.preview(
            file,
            { rotation, crop, enhance: false },
            AbortSignal.any([control.signal, AbortSignal.timeout(12000)]),
          ),
        )
        .then(
          (blob) => {
            if (control.signal.aborted) return;
            url = URL.createObjectURL(blob);
            setPreview(url);
          },
          () => {
            if (!control.signal.aborted) setPreview("");
          },
        );
    }, 180);
    return () => {
      window.clearTimeout(timer);
      control.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, rotation, crop]);
  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => {
    if ((pages || manual) && !working) reviewHeading.current?.focus();
  }, [pages, manual, working]);
  function updateReview(text: PageText[], choice?: Category) {
    const extraction = extract(text, choice);
    setValues(
      Object.fromEntries(
        Object.entries(extraction.fields).map(([key, f]) => [key, f.value]),
      ),
    );
    setRevision((n) => n + 1);
  }
  function choose(next: Category) {
    setCategory(next);
    if (pages) updateReview(pages, next === "unknown" ? undefined : next);
    else {
      setValues({});
      setRevision((n) => n + 1);
    }
  }
  function select(next?: File) {
    running.current?.abort();
    setFile(next);
    setPreview("");
    setError("");
    setPages(undefined);
    setManual(false);
    setRotation(0);
    setCrop(fullCrop);
    setValues({});
  }
  async function scan() {
    if (!file || working) return;
    const control = new AbortController();
    previewLoad.current?.abort();
    running.current = control;
    setWorking(true);
    setError("");
    setProgress("Checking the document…");
    try {
      const { recognize } = await import("../../lib/smartscan/recognize");
      const text = await recognize(file, options, setProgress, control.signal);
      if (control.signal.aborted) return;
      setPages(text);
      setManual(false);
      updateReview(text, effective);
    } catch (cause) {
      if (!control.signal.aborted) {
        setError(
          cause instanceof Error &&
            /^Choose |^Image dimensions|^Use a still|^The file contents/.test(
              cause.message,
            )
            ? cause.message
            : "This document could not be read. Try a smaller, clearer file or enter the values manually.",
        );
      }
    } finally {
      if (running.current === control) {
        setWorking(false);
        running.current = null;
      }
    }
  }

  return (
    <div className="smartscan">
      <div className="scan-capture">
        <div className="scan-copy">
          <h2>{billOnly ? "SmartScan your bill" : "SmartScan a document"}</h2>
          <p>
            Use a clear photo or PDF up to 10 MB and five pages. Check each highlighted field before confirming.
          </p>
          {!billOnly && <label>
            Document type
            <select
              value={category}
              disabled={working}
              onChange={(e) => choose(e.target.value as Category)}
            >
              {Object.entries(categories)
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {key === "unknown" ? "Detect automatically" : label}
                  </option>
                ))}
            </select>
          </label>}
        </div>
        <div className="scan-file">
          <div className="scan-actions">
            <label htmlFor={name} className={file || manual ? "secondary-action" : "primary-action"}>
              {file ? "Choose another file" : "Choose a file"}
            </label>
            <input
              className="scan-file-input"
              id={name}
              type="file"
              disabled={working}
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => {
                select(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <label htmlFor={name + "-camera"} className="text-action">
              Take a photo
            </label>
            <input
              className="scan-file-input"
              id={name + "-camera"}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              disabled={working}
              onChange={(e) => {
                select(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          {file && <p className="profile-note">{file.name}</p>}
          {preview && (
            <figure className="scan-preview">
              {/* A private vision preview stays in a browser object URL. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Local document preview" />
              <figcaption>First page or photo preview</figcaption>
            </figure>
          )}
          {file && (
            <>
              <details>
                <summary>Adjust photo or scanned pages</summary>
                <div className="scan-actions">
                  <button
                    type="button"
                    className="secondary-action"
                    disabled={working}
                    onClick={() => setRotation((n) => (n + 270) % 360)}
                  >
                    Rotate left
                  </button>
                  <button
                    type="button"
                    className="secondary-action"
                    disabled={working}
                    onClick={() => setRotation((n) => (n + 90) % 360)}
                  >
                    Rotate right
                  </button>
                </div>
                <div className="scan-crop">
                  {(Object.keys(fullCrop) as (keyof Crop)[]).map((edge) => (
                    <label key={edge}>
                      Crop {edge} · {crop[edge]}%
                      <input
                        type="range"
                        min={0}
                        max={40}
                        value={crop[edge]}
                        disabled={working}
                        onChange={(e) =>
                          setCrop((old) => ({
                            ...old,
                            [edge]: Number(e.target.value),
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={enhance}
                    disabled={working}
                    onChange={(e) => setEnhance(e.target.checked)}
                  />{" "}
                  Improve contrast
                </label>
              </details>
              <div className="scan-actions">
                <button
                  type="button"
                    className={pages ? "secondary-action" : "primary-action"}
                  disabled={working}
                  onClick={scan}
                >
                  {pages ? "Scan again" : "Read document"}
                </button>
                <button
                  type="button"
                  className="secondary-action"
                  disabled={working}
                  onClick={() => select()}
                >
                  Remove file
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      {working && (
        <div className="scan-actions" role="status">
          <span>{progress}</span>
          <button
            type="button"
            className="secondary-action"
            onClick={() => running.current?.abort()}
          >
            Cancel scan
          </button>
        </div>
      )}
      {error && (
        <p className="notice card" role="alert">
          {error}
        </p>
      )}
      {!pages && !manual && (
        <button
          type="button"
            className="text-action"
          disabled={working}
          onClick={() => {
            if (category === "unknown")
              setCategory(billOnly ? "bill" : "battery");
            setManual(true);
          }}
        >
          Enter values manually
        </button>
      )}
      {(pages || manual) && !working && (
        <section className="scan-review" key={revision}>
          <h2 tabIndex={-1} ref={reviewHeading}>
            {result.category === "unknown"
              ? "Choose the document type"
              : "Review " + categories[result.category].toLowerCase()}
          </h2>
          {pages && (
            <p className="profile-note">
              {result.methods
                .map((method) =>
                  method === "pdf" ? "Embedded PDF text" : "Photo recognition",
                )
                .join(" + ")}{" "}
              · {pages.length} {pages.length === 1 ? "page" : "pages"}
            </p>
          )}
          {pages &&
            result.warnings.map((note) => (
              <p className="scan-warning" key={note}>
                {note}
              </p>
            ))}
          {result.category !== "unknown" &&
            render({
              result,
              values,
              set: (key, value) =>
                setValues((old) => ({ ...old, [key]: value })),
              scanned: !!pages,
            })}
        </section>
      )}
    </div>
  );
}
