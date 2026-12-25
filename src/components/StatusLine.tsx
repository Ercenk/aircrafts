import type { ConnectionState } from "../domain";

interface StatusLineProps {
  connection: ConnectionState;
  lastUpdated: Date | null;
}

export function StatusLine({ connection, lastUpdated }: StatusLineProps) {
  if (connection === "error") {
    return (
      <div className="status-line status-line--error" role="status">
        Connection error - retrying{lastUpdated ? " (showing stale data)" : ""}
      </div>
    );
  }

  return (
    <div className="status-line" role="status">
      {connection === "loading"
        ? "Connecting..."
        : `Live · Updated ${lastUpdated?.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`}
    </div>
  );
}
