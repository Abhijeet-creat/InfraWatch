import { useCallback, useEffect, useMemo, useState } from "react";
import api, { API } from "./api";
import {
  Cpu,
  MemoryStick,
  RefreshCw,
  Search,
  Server,
} from "lucide-react";


function ProcessMonitoring({
  source,
  enabled = true,
  refreshInterval = 10,
}) {
  const [processes, setProcesses] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);

  const fetchProcesses = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);

    try {
      setError("");

      const response = await api.get(
        `${API}/process-metrics?page=1&limit=30&latest_only=true`,
        { timeout: 10000 }
      );

      setProcesses(response.data.records || []);
      setLastUpdated(new Date());
    } catch (err) {
      console.error("Process monitoring error:", err);
      setError("Unable to retrieve process metrics. Check the backend and Windows agent.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (source !== "host" || !enabled) return;

    // Defer the initial fetch so the synchronous portion of the effect
    // does not trigger state updates directly (satisfies
    // react-hooks/set-state-in-effect while preserving first-load behavior).
    queueMicrotask(() => {
      fetchProcesses();
    });

    const interval = setInterval(
      () => fetchProcesses(),
      refreshInterval * 1000
    );

    return () => clearInterval(interval);
  }, [source, enabled, refreshInterval, fetchProcesses]);

  const filteredProcesses = useMemo(() => {
    return processes
      .filter((process) =>
        process.process_name?.toLowerCase().includes(search.toLowerCase()) ||
        String(process.pid).includes(search)
      )
      .sort((a, b) => b.memory_usage - a.memory_usage);
  }, [processes, search]);

  const topCPU = [...processes].sort(
    (a, b) => b.cpu_usage - a.cpu_usage
  )[0];

  const topMemory = [...processes].sort(
    (a, b) => b.memory_usage - a.memory_usage
  )[0];

  if (source !== "host") {
    return (
      <div className="section-heading">
        <div>
          <h2>Process Monitoring</h2>
          <p>Process-level monitoring is currently available for Windows Host.</p>
        </div>
      </div>
    );
  }

  return (
    <section className="process-monitoring">
      <style>{`
        .process-monitoring { margin-top: 30px; }

        .process-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 15px;
          flex-wrap: wrap;
          margin-bottom: 16px;
        }

        .process-header h2 {
          margin: 0;
          font-family: Georgia, serif;
          font-size: 21px;
          font-weight: 600;
          color: #42342a;
        }

        .process-header p {
          margin: 5px 0 0;
          color: #938477;
          font-size: 12px;
        }

        .process-refresh {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 14px;
          border: 0;
          border-radius: 9px;
          background: #493b31;
          color: white;
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
        }

        .process-refresh:disabled {
          opacity: .6;
          cursor: not-allowed;
        }

        .process-summary {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 15px;
          margin-bottom: 18px;
        }

        .process-card {
          padding: 19px;
          background: #fffdf8;
          border: 1px solid #e9e0d3;
          border-radius: 14px;
          box-shadow: 0 3px 12px rgba(75,55,35,.035);
        }

        .process-card-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
        }

        .process-card-label {
          color: #948578;
          font-size: 12px;
        }

        .process-card-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 38px;
          height: 38px;
          border-radius: 10px;
          background: #f5efe5;
        }

        .process-card h3 {
          margin: 13px 0 5px;
          color: #493b31;
          font-size: 23px;
        }

        .process-card small {
          color: #968779;
          font-size: 11px;
        }

        .process-panel {
          padding: 22px;
          margin-bottom: 20px;
          background: #fffdf8;
          border: 1px solid #e9e0d3;
          border-radius: 15px;
          box-shadow: 0 3px 12px rgba(75,55,35,.035);
        }

        .process-toolbar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
          margin-bottom: 16px;
        }

        .process-toolbar h3 {
          margin: 0;
          font-family: Georgia, serif;
          font-size: 18px;
          color: #45362c;
        }

        .process-search {
          position: relative;
          min-width: 230px;
        }

        .process-search svg {
          position: absolute;
          left: 11px;
          top: 50%;
          transform: translateY(-50%);
          color: #9a8d80;
        }

        .process-search input {
          width: 100%;
          padding: 10px 12px 10px 34px;
          border: 1px solid #e2d6c5;
          border-radius: 9px;
          background: #fffdf8;
          color: #493b31;
          font-size: 12px;
          outline: none;
        }

        .process-table-wrapper {
          width: 100%;
          overflow-x: auto;
          border: 1px solid #eee7dd;
          border-radius: 10px;
        }

        .process-table {
          width: 100%;
          border-collapse: collapse;
          white-space: nowrap;
          text-align: left;
        }

        .process-table th {
          padding: 13px 14px;
          color: #938578;
          font-size: 11px;
          font-weight: 650;
          background: #f8f4ed;
          border-bottom: 1px solid #e9e0d5;
        }

        .process-table td {
          padding: 13px 14px;
          color: #55483e;
          font-size: 12px;
          border-bottom: 1px solid #f0eae1;
        }

        .process-table tbody tr:hover {
          background: #fcf9f3;
        }

        .process-name {
          color: #493b31 !important;
          font-weight: 650;
        }

        .process-number {
          color: #493b31 !important;
          font-weight: 700;
        }

        .process-time {
          color: #968779;
          font-size: 11px;
        }

        .process-empty {
          padding: 30px !important;
          text-align: center;
          color: #9b8d80 !important;
        }

        .process-error {
          padding: 13px 16px;
          margin-bottom: 15px;
          border-radius: 9px;
          background: #f8e5dc;
          color: #963e31;
          font-size: 12px;
        }

        .process-status {
          display: inline-flex;
          padding: 5px 10px;
          border-radius: 20px;
          background: #e8efdf;
          color: #637c53;
          font-size: 11px;
          font-weight: 650;
        }

        @media(max-width: 800px) {
          .process-summary {
            grid-template-columns: 1fr;
          }
        }

        @media(max-width: 600px) {
          .process-panel { padding: 15px; }
          .process-search { width: 100%; }
        }
      `}</style>

      <div className="process-header">
        <div>
          <h2>Process Monitoring â€” Windows Host</h2>
          <p>Monitor individual processes and identify resource-intensive applications</p>
        </div>

        <button
          className="process-refresh"
          onClick={() => fetchProcesses(true)}
          disabled={refreshing}
        >
          <RefreshCw size={14} />
          {refreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {error && <div className="process-error">{error}</div>}

      <div className="process-summary">
        <div className="process-card">
          <div className="process-card-top">
            <span className="process-card-label">Total Processes Monitored</span>
            <div className="process-card-icon">
              <Server size={19} color="#9a8058" />
            </div>
          </div>
          <h3>{processes.length}</h3>
          <small>Latest collected snapshot</small>
        </div>

        <div className="process-card">
          <div className="process-card-top">
            <span className="process-card-label">Highest CPU Usage</span>
            <div className="process-card-icon">
              <Cpu size={19} color="#a36f4f" />
            </div>
          </div>
          <h3>{topCPU ? `${Number(topCPU.cpu_usage).toFixed(1)}%` : "â€”"}</h3>
          <small>{topCPU?.process_name || "No process data"}</small>
        </div>

        <div className="process-card">
          <div className="process-card-top">
            <span className="process-card-label">Highest Memory Usage</span>
            <div className="process-card-icon">
              <MemoryStick size={19} color="#77866b" />
            </div>
          </div>
          <h3>{topMemory ? `${Number(topMemory.memory_usage).toFixed(2)}%` : "â€”"}</h3>
          <small>{topMemory?.process_name || "No process data"}</small>
        </div>
      </div>

      <div className="process-panel">
        <div className="process-toolbar">
          <div>
            <h3>Running Processes</h3>
            <p className="process-time">
              {lastUpdated
                ? `Last updated: ${lastUpdated.toLocaleTimeString()}`
                : "Waiting for process data..."}
            </p>
          </div>

          <div className="process-search">
            <Search size={15} />
            <input
              placeholder="Search process name or PID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="process-table-wrapper">
          <table className="process-table">
            <thead>
              <tr>
                <th>Process Name</th>
                <th>PID</th>
                <th>CPU Usage</th>
                <th>Memory Usage</th>
                <th>Status</th>
                <th>Recorded At</th>
              </tr>
            </thead>

            <tbody>
              {filteredProcesses.length > 0 ? (
                filteredProcesses.map((process) => (
                  <tr key={process.id}>
                    <td className="process-name">{process.process_name}</td>
                    <td>{process.pid}</td>
                    <td className="process-number">
                      {Number(process.cpu_usage).toFixed(1)}%
                    </td>
                    <td className="process-number">
                      {Number(process.memory_usage).toFixed(2)}%
                    </td>
                    <td>
                      <span className="process-status">
                        {process.status}
                      </span>
                    </td>
                    <td>{new Date(process.recorded_at).toLocaleTimeString()}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="6" className="process-empty">
                    {loading
                      ? "Loading process information..."
                      : search
                        ? "No processes match your search."
                        : "No process data available. Check whether the Windows agent is running."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export default ProcessMonitoring;
