"use client";
import { useActionState, useTransition } from "react";
import { deleteFileAction, uploadFileAction } from "@/app/actions";
import { DASHBOARD } from "@/content/words";

type F = { id: number; name: string; size: number; addedAt: string };

const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function FilesPanel({ files }: { files: F[] }) {
  const [state, upload, uploading] = useActionState(uploadFileAction, {});
  const [pending, start] = useTransition();
  return (
    <section className="card">
      <div className="card-head">
        <h2>Files</h2>
      </div>
      <form action={upload} className="row" style={{ marginBottom: "0.75rem" }}>
        <input type="file" name="file" required aria-label="Choose a file" className="grow" />
        <button className="btn" disabled={uploading}>
          {uploading ? "Uploading…" : "Upload"}
        </button>
        <small className="muted" style={{ width: "100%" }}>Up to 4 MB.</small>
      </form>
      {state.error && <div className="error">{state.error}</div>}
      {files.length === 0 ? (
        <div className="empty green">{DASHBOARD.filesEmpty}</div>
      ) : (
        <table className="simple">
          <tbody>
            {files.map((f) => (
              <tr key={f.id}>
                <td style={{ overflowWrap: "anywhere" }}>
                  <a href={`/api/files/${f.id}`}>{f.name}</a>
                  <div className="muted" style={{ fontSize: "0.8rem" }}>
                    {size(f.size)} · {new Date(f.addedAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" })}
                  </div>
                </td>
                <td style={{ textAlign: "right" }}>
                  <button className="btn small outline" disabled={pending} onClick={() => confirm(`Delete ${f.name}?`) && start(async () => void (await deleteFileAction(f.id)))}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
